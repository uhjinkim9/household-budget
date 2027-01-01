"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  adminApi,
  AdminRequestError,
  type AdminNotice,
} from "@/lib/adminApi";
import {
  buildNoticeInput,
  dataUrlApproxKb,
  emptyNoticeDraft,
  formatNoticePeriod,
  hidePolicyLabel,
  NOTICE_STATUS_LABEL,
  noticeStatus,
  noticeToDraft,
  thumbnailKind,
  type NoticeDraft,
  type NoticeHideSelection,
  type NoticeStatus,
} from "@/lib/noticeFormat";
import {
  fileToNoticeThumbnail,
  NOTICE_THUMBNAIL_ACCEPT,
  NoticeImageError,
} from "@/lib/noticeImage";
import { NoticeModalView } from "@/components/notice/NoticeModalView";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { FormField } from "@/components/ui/FormField";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { AdminErrorNote, AdminLoadingNote } from "./AdminErrorNote";
import s from "./Admin.module.scss";
import n from "./AdminNoticesPanel.module.scss";

const STATUS_STYLE: Record<NoticeStatus, string> = {
  active: n.badgeActive,
  scheduled: n.badgeScheduled,
  ended: n.badgeEnded,
  inactive: n.badgeInactive,
};

function sortNotices(list: AdminNotice[]): AdminNotice[] {
  return [...list].sort(
    (a, b) =>
      b.priority - a.priority ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      b.id.localeCompare(a.id),
  );
}

function errorText(caught: unknown, fallback: string): string {
  if (caught instanceof AdminRequestError || caught instanceof Error)
    return caught.message || fallback;
  return fallback;
}

type EditorState =
  | { mode: "create"; draft: NoticeDraft }
  | { mode: "edit"; id: string; draft: NoticeDraft };

/**
 * 어드민 콘솔의 `팝업 공지` 탭.
 * 목록(상태 배지·기간·우선순위·숨김 옵션) + 생성/수정 폼 + 실제 홈 모달과 같은 미리보기.
 */
export function AdminNoticesPanel() {
  const [notices, setNotices] = useState<AdminNotice[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [previewing, setPreviewing] = useState<NoticeDraft | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async (signal: AbortSignal) => {
    setError(null);
    try {
      const data = await adminApi.notices(signal);
      if (!signal.aborted) setNotices(sortNotices(data.notices));
    } catch (caught) {
      if (!signal.aborted) setError(caught);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, attempt]);

  function upsertLocal(saved: AdminNotice) {
    setNotices((list) => {
      const base = list ?? [];
      const exists = base.some((item) => item.id === saved.id);
      return sortNotices(
        exists
          ? base.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...base],
      );
    });
  }

  async function toggleActive(row: AdminNotice) {
    setRowBusy(row.id);
    setRowError(null);
    setFlash(null);
    try {
      const saved = await adminApi.updateNotice(row.id, {
        isActive: !row.isActive,
      });
      upsertLocal(saved);
      setFlash(
        saved.isActive
          ? `'${row.title}' 공지를 다시 노출했어요.`
          : `'${row.title}' 공지를 내렸어요(비활성).`,
      );
    } catch (caught) {
      setRowError(errorText(caught, "공지 상태를 바꾸지 못했어요."));
    } finally {
      setRowBusy(null);
    }
  }

  async function remove(row: AdminNotice) {
    if (
      !window.confirm(
        `'${row.title}' 공지를 삭제할까요?\n사용자들의 닫기 기록도 함께 지워지며 되돌릴 수 없어요.`,
      )
    )
      return;
    setRowBusy(row.id);
    setRowError(null);
    setFlash(null);
    try {
      await adminApi.deleteNotice(row.id);
      setNotices((list) =>
        list ? list.filter((item) => item.id !== row.id) : list,
      );
      setFlash(`'${row.title}' 공지를 삭제했어요.`);
    } catch (caught) {
      setRowError(errorText(caught, "공지를 삭제하지 못했어요."));
    } finally {
      setRowBusy(null);
    }
  }

  function handleSaved(saved: AdminNotice, mode: "create" | "edit") {
    upsertLocal(saved);
    setEditor(null);
    setFlash(
      mode === "create"
        ? `'${saved.title}' 공지를 만들었어요.`
        : `'${saved.title}' 공지를 저장했어요.`,
    );
  }

  return (
    <section className={s.panel} aria-labelledby="admin-notices-title">
      <div className={s.panelHead}>
        <div>
          <h2 id="admin-notices-title" className={s.panelTitle}>
            팝업 공지
          </h2>
          <p className={s.panelDescription}>
            홈(/home)에 들어올 때 우선순위가 높은 공지부터 하나씩 팝업으로
            보여줘요. 거래 입력·리포트 화면에는 뜨지 않아요.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditor({ mode: "create", draft: emptyNoticeDraft() });
            setFlash(null);
            setRowError(null);
          }}
        >
          ＋ 새 공지 만들기
        </Button>
      </div>

      {flash && (
        <p role="status" className={`${s.successNote} ${s.panelBody}`}>
          {flash}
        </p>
      )}
      {rowError && (
        <p role="alert" className={n.alert}>
          {rowError}
        </p>
      )}

      {editor && (
        <AdminNoticeForm
          key={editor.mode === "edit" ? editor.id : "new"}
          initial={editor.draft}
          editingId={editor.mode === "edit" ? editor.id : null}
          onCancel={() => setEditor(null)}
          onPreview={(draft) => setPreviewing(draft)}
          onSaved={(saved) => handleSaved(saved, editor.mode)}
        />
      )}

      <div className={s.panelBody}>
        {error ? (
          <AdminErrorNote error={error} onRetry={() => setAttempt((v) => v + 1)} />
        ) : !notices ? (
          <AdminLoadingNote />
        ) : notices.length === 0 ? (
          <p className={s.emptyText}>
            아직 등록한 팝업 공지가 없어요. ‘새 공지 만들기’로 첫 공지를
            등록해 보세요.
          </p>
        ) : (
          <ul className={n.list}>
            {notices.map((row) => {
              const status = noticeStatus(row);
              const busy = rowBusy === row.id;
              return (
                <li key={row.id} className={n.item}>
                  <div className={n.itemHead}>
                    {row.thumbnailUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={row.thumbnailUrl}
                        alt=""
                        className={n.thumb}
                      />
                    )}
                    <div className={n.itemMain}>
                      <div className={n.badges}>
                        <span className={`${n.badge} ${STATUS_STYLE[status]}`}>
                          {NOTICE_STATUS_LABEL[status]}
                        </span>
                        <span className={n.badge}>우선순위 {row.priority}</span>
                        <span className={n.badge}>{hidePolicyLabel(row)}</span>
                      </div>
                      <h3 className={n.itemTitle}>{row.title}</h3>
                      <p className={n.itemBody}>{row.body}</p>
                      <p className={n.meta}>
                        <span className={n.metaLabel}>노출 기간</span>{" "}
                        {formatNoticePeriod(row.startsAt, row.endsAt)} (KST)
                      </p>
                      {row.ctaLabel && row.ctaUrl && (
                        <p className={n.meta}>
                          <span className={n.metaLabel}>CTA</span>{" "}
                          {row.ctaLabel} → {row.ctaUrl}
                        </p>
                      )}
                      {row.thumbnailUrl && (
                        <p className={n.meta}>
                          <span className={n.metaLabel}>썸네일</span>{" "}
                          {thumbnailKind(row.thumbnailUrl) === "data"
                            ? `업로드한 이미지 (약 ${dataUrlApproxKb(row.thumbnailUrl)}KB)`
                            : row.thumbnailUrl}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className={n.actions}>
                    <button
                      type="button"
                      className={s.smallButton}
                      onClick={() => {
                        setEditor({
                          mode: "edit",
                          id: row.id,
                          draft: noticeToDraft(row),
                        });
                        setFlash(null);
                        setRowError(null);
                      }}
                    >
                      편집
                    </button>
                    <button
                      type="button"
                      className={s.smallButton}
                      onClick={() => setPreviewing(noticeToDraft(row))}
                    >
                      미리보기
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={s.smallButton}
                      onClick={() => void toggleActive(row)}
                    >
                      {row.isActive ? "비활성으로 내리기" : "다시 활성화"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={`${s.deleteButton} ${busy ? n.disabled : ""}`}
                      onClick={() => void remove(row)}
                    >
                      삭제
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {previewing && (
        <NoticePreviewOverlay
          draft={previewing}
          onClose={() => setPreviewing(null)}
        />
      )}
    </section>
  );
}

/** 실제 홈 모달(NoticeModalView)을 그대로 띄우는 미리보기. */
function NoticePreviewOverlay({
  draft,
  onClose,
}: {
  draft: NoticeDraft;
  onClose: () => void;
}) {
  const [selection, setSelection] = useState<NoticeHideSelection>(null);
  const notice = useMemo(
    () => ({
      title: draft.title.trim() || "(제목 없음)",
      body: draft.body.trim() || "(본문 없음)",
      thumbnailUrl: draft.thumbnailUrl,
      allowHideDay: draft.allowHideDay,
      allowHideWeek: draft.allowHideWeek,
      ctaLabel: draft.ctaUrl.trim()
        ? draft.ctaLabel.trim() || "(CTA 라벨)"
        : null,
      ctaUrl: draft.ctaUrl.trim() || null,
    }),
    [draft],
  );
  return (
    <NoticeModalView
      notice={notice}
      selection={selection}
      onToggleHide={setSelection}
      onClose={() => onClose()}
      preview
    />
  );
}

function AdminNoticeForm({
  initial,
  editingId,
  onCancel,
  onPreview,
  onSaved,
}: {
  initial: NoticeDraft;
  editingId: string | null;
  onCancel: () => void;
  onPreview: (draft: NoticeDraft) => void;
  onSaved: (notice: AdminNotice) => void;
}) {
  const [draft, setDraft] = useState<NoticeDraft>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function update(patch: Partial<NoticeDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function handleUrlChange(value: string) {
    const trimmed = value.trim();
    update({ thumbnailUrlInput: value, thumbnailUrl: trimmed || null });
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setImageBusy(true);
    try {
      const result = await fileToNoticeThumbnail(file);
      update({ thumbnailUrl: result.dataUrl, thumbnailUrlInput: "" });
      if (fileRef.current) fileRef.current.value = "";
    } catch (caught) {
      setError(
        caught instanceof NoticeImageError
          ? caught.message
          : "이미지를 처리하지 못했어요. 다른 파일을 골라 주세요.",
      );
    } finally {
      setImageBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || imageBusy) return;
    const built = buildNoticeInput(draft);
    if (!built.ok) {
      setError(built.message);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = editingId
        ? await adminApi.updateNotice(editingId, built.input)
        : await adminApi.createNotice(built.input);
      onSaved(saved);
    } catch (caught) {
      setError(errorText(caught, "공지를 저장하지 못했어요."));
    } finally {
      setSaving(false);
    }
  }

  const oneTime = !draft.allowHideDay && !draft.allowHideWeek;
  const thumbKind = thumbnailKind(draft.thumbnailUrl);

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className={n.form}
      aria-label={editingId ? "팝업 공지 편집" : "새 팝업 공지"}
    >
      <h3 className={n.formTitle}>
        {editingId ? "공지 편집" : "새 팝업 공지"}
      </h3>

      {error && (
        <p role="alert" className={n.alert}>
          {error}
        </p>
      )}

      <FormField label="제목">
        <Input
          type="text"
          value={draft.title}
          maxLength={100}
          placeholder="예: 1월 7일 새벽 서버 점검 안내"
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            update({ title: event.target.value })
          }
        />
      </FormField>

      <FormField
        label="본문"
        hint={`${draft.body.length}/2000자 · 줄바꿈은 그대로 유지되고 HTML 태그는 실행되지 않아요.`}
      >
        <Textarea
          rows={5}
          value={draft.body}
          maxLength={2000}
          placeholder={"링크·버튼은 아래 CTA 버튼으로 넣어 주세요."}
          onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
            update({ body: event.target.value })
          }
        />
      </FormField>

      <div className={n.grid2}>
        <FormField label="노출 시작 (KST)">
          <Input
            type="datetime-local"
            value={draft.startsAtLocal}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              update({ startsAtLocal: event.target.value })
            }
          />
        </FormField>
        <FormField label="노출 종료 (KST)">
          <Input
            type="datetime-local"
            value={draft.endsAtLocal}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              update({ endsAtLocal: event.target.value })
            }
          />
        </FormField>
      </div>
      <p className={n.note}>
        입력한 시각은 한국 시간(KST)으로 해석해 저장해요. 종료 시각은 시작
        시각보다 늦어야 해요.
      </p>

      <fieldset className={n.fieldset}>
        <legend className={n.legend}>숨김 옵션</legend>
        <Checkbox
          checked={draft.allowHideDay}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            update({ allowHideDay: event.target.checked })
          }
        >
          ‘하루 동안 보지 않기’ 선택 박스 보여주기
        </Checkbox>
        <Checkbox
          checked={draft.allowHideWeek}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            update({ allowHideWeek: event.target.checked })
          }
        >
          ‘일주일 동안 보지 않기’ 선택 박스 보여주기
        </Checkbox>
        <p className={oneTime ? n.noteStrong : n.note}>
          {oneTime
            ? "둘 다 끄면 일회용 공지예요. 사용자가 닫으면 그 계정에서는 다시 보지 않아요(기기를 바꿔도 유지)."
            : "선택 박스를 고르고 닫으면 그 기간(24시간·7일) 동안 보이지 않아요. 고르지 않고 닫으면 이번 화면에서만 닫혀요."}
        </p>
      </fieldset>

      <div className={n.grid2}>
        <FormField
          label="우선순위"
          hint="클수록 먼저 떠요. 같으면 최신 공지가 먼저예요."
        >
          <Input
            type="number"
            inputMode="numeric"
            step={1}
            min={-1000}
            max={1000}
            value={draft.priority}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              update({ priority: event.target.value })
            }
          />
        </FormField>
        <div>
          <Checkbox
            checked={draft.isActive}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              update({ isActive: event.target.checked })
            }
          >
            활성
          </Checkbox>
          <p className={`${n.note} ${n.noteSpacing}`}>
            시간을 지정하지 않고도 바로 노출하거나 잠시 내려둘 수 있어요.
          </p>
        </div>
      </div>

      <fieldset className={n.fieldset}>
        <legend className={n.legend}>하단 버튼 (선택)</legend>
        <div className={n.grid2}>
          <FormField label="버튼 라벨">
            <Input
              type="text"
              value={draft.ctaLabel}
              maxLength={30}
              placeholder="예: 자세히 보기"
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                update({ ctaLabel: event.target.value })
              }
            />
          </FormField>
          <FormField label="버튼 URL">
            <Input
              type="text"
              value={draft.ctaUrl}
              maxLength={1024}
              placeholder="/transactions 또는 https://..."
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                update({ ctaUrl: event.target.value })
              }
            />
          </FormField>
        </div>
        <p className={n.note}>
          내부 경로(/...)는 같은 탭에서, https:// 외부 링크는 새 탭에서 열려요.
          라벨과 URL을 함께 입력하거나 함께 비워 주세요.
        </p>
      </fieldset>

      <fieldset className={n.fieldset}>
        <legend className={n.legend}>썸네일 (선택)</legend>
        {draft.thumbnailUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={draft.thumbnailUrl}
            alt="썸네일 미리보기"
            className={n.thumbPreview}
          />
        )}
        <div className={n.grid2}>
          <FormField label="이미지 파일 업로드">
            <input
              ref={fileRef}
              type="file"
              accept={NOTICE_THUMBNAIL_ACCEPT}
              disabled={imageBusy || saving}
              onChange={(event) =>
                void handleFile(event.target.files?.[0])
              }
              className={n.fileInput}
            />
          </FormField>
          <FormField label="또는 이미지 URL (https)">
            <Input
              type="text"
              value={draft.thumbnailUrlInput}
              placeholder="https://..."
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                handleUrlChange(event.target.value)
              }
            />
          </FormField>
        </div>
        <p className={n.note}>
          {imageBusy
            ? "이미지를 줄이는 중이에요…"
            : thumbKind === "data"
              ? `업로드한 이미지를 ${dataUrlApproxKb(draft.thumbnailUrl ?? "")}KB로 줄여 저장할 예정이에요.`
              : "파일은 브라우저에서 가로세로 800px 이하로 줄이고 압축해 500KB 이하 png·jpeg·webp·gif로 저장해요. 큰 파일은 자동으로 JPEG로 바뀌어요."}
        </p>
        {draft.thumbnailUrl && (
          <div>
            <button
              type="button"
              onClick={() => {
                update({ thumbnailUrl: null, thumbnailUrlInput: "" });
                if (fileRef.current) fileRef.current.value = "";
              }}
              className={s.smallButton}
            >
              썸네일 지우기
            </button>
          </div>
        )}
      </fieldset>

      <div className={n.formActions}>
        <Button type="submit" disabled={saving || imageBusy}>
          {saving ? "저장 중…" : editingId ? "수정 저장" : "공지 만들기"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => onPreview(draft)}
        >
          미리보기
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
          취소
        </Button>
      </div>
    </form>
  );
}
