"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AdminRequestError,
  adminApi,
  type AdminInactive,
  type AdminInactiveAccount,
} from "@/lib/adminApi";
import {
  accountStatusLabel,
  formatAdminDateTime,
} from "@/lib/adminFormat";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { AdminErrorNote, AdminLoadingNote } from "./AdminErrorNote";
import s from "./Admin.module.scss";

export function AdminInactivePanel() {
  const [after, setAfter] = useState<string | null>(null);
  const [data, setData] = useState<AdminInactive | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState<AdminInactiveAccount | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(
    (signal: AbortSignal) => {
      setError(null);
      return adminApi
        .inactive({ days: 30, after }, signal)
        .then((next) => {
          if (!signal.aborted) setData(next);
        })
        .catch((caught: unknown) => {
          if (!signal.aborted) setError(caught);
        });
    },
    [after],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, attempt]);

  function openDelete(account: AdminInactiveAccount) {
    setTarget(account);
    setConfirmationEmail("");
    setDeleteError("");
    setNotice("");
  }

  function closeDelete() {
    if (pending) return;
    setTarget(null);
    setConfirmationEmail("");
    setDeleteError("");
  }

  async function confirmDelete() {
    if (!target?.email || confirmationEmail !== target.email || pending) return;
    setPending(true);
    setDeleteError("");
    try {
      await adminApi.deleteInactiveAccount({
        id: target.id,
        email: target.email,
        confirmationEmail,
      });
      setNotice(`${target.email} 계정을 삭제했어요.`);
      setPending(false);
      setTarget(null);
      setConfirmationEmail("");
      setAfter(null);
      setAttempt((value) => value + 1);
    } catch (caught) {
      if (caught instanceof AdminRequestError) {
        if (caught.status === 409) {
          setDeleteError(
            "계정 상태가 바뀌었거나 소유한 가계가 있어 삭제할 수 없어요. 목록을 새로고침한 뒤 다시 확인해 주세요.",
          );
        } else if (caught.status === 401) {
          setDeleteError("세션이 만료됐어요. 다시 로그인해 주세요.");
        } else if (caught.status === 403) {
          setDeleteError("Mercury 관리자 권한이 필요해요.");
        } else if (caught.status === 400) {
          setDeleteError("삭제 확인 정보가 올바르지 않아요.");
        } else {
          setDeleteError("삭제 결과를 확인하지 못했어요. 목록을 새로고침해 주세요.");
        }
      } else {
        setDeleteError("삭제 결과를 확인하지 못했어요. 목록을 새로고침해 주세요.");
      }
      setPending(false);
    }
  }

  return (
    <section className={s.panel} aria-labelledby="admin-inactive-title">
      <h2 id="admin-inactive-title" className={s.panelTitle}>
        30일 이상 미접속
      </h2>
      <p className={s.panelDescription}>
        실제 접속 기록이 있는 계정만 집계해요. 365일 이상 미접속한 계정은 매일
        새벽 씀씀이표 휴면으로 전환돼요.
      </p>
      {data && (
        <p className={s.hint}>
          기준 시각 {formatAdminDateTime(data.cutoff)} (KST)
        </p>
      )}

      <div className={s.panelBody}>
        {notice && (
          <p role="status" className={s.successNote}>
            {notice}
          </p>
        )}
        {error ? (
          <AdminErrorNote error={error} onRetry={() => setAttempt((v) => v + 1)} />
        ) : !data ? (
          <AdminLoadingNote />
        ) : data.accounts.length === 0 ? (
          <p className={s.emptyText}>표시할 미접속 계정이 없어요.</p>
        ) : (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <caption className={`${s.hint} ${s.tableCaption}`}>
                30일 이상 미접속 계정
              </caption>
              <thead>
                <tr>
                  <th scope="col">이메일</th>
                  <th scope="col">마지막 접속 (KST)</th>
                  <th scope="col" className={s.numeric}>
                    미접속 기간
                  </th>
                  <th scope="col">상태</th>
                  <th scope="col">관리</th>
                </tr>
              </thead>
              <tbody>
                {data.accounts.map((account) => {
                  const statusLabel = accountStatusLabel(account.status);
                  return (
                    <tr key={account.id}>
                      <td>
                        <span className={s.email}>
                          {account.email ?? "이메일 미확인"}
                        </span>
                        {account.displayName && (
                          <span className={s.name}> · {account.displayName}</span>
                        )}
                      </td>
                      <td className={s.nowrap}>
                        {formatAdminDateTime(
                          account.lastAccessedAt,
                          "접속 기록 없음",
                        )}
                      </td>
                      <td className={s.numeric}>{account.inactiveForDays}일</td>
                      <td>
                        <span
                          className={`${s.statusBadge} ${
                            statusLabel === "휴면"
                              ? s.statusDormant
                              : statusLabel === "활성"
                                ? s.statusActive
                                : s.statusUnknown
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </td>
                      <td>
                        {account.email ? (
                          <button
                            type="button"
                            className={s.deleteButton}
                            onClick={() => openDelete(account)}
                          >
                            계정 삭제
                          </button>
                        ) : (
                          <span className={s.mutedText}>삭제 불가</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(after || data?.nextCursor) && (
        <div className={s.pagination}>
          {after ? (
            <button
              type="button"
              onClick={() => setAfter(null)}
              className={s.smallButton}
            >
              ← 첫 페이지
            </button>
          ) : (
            <span />
          )}
          {data?.nextCursor && (
            <button
              type="button"
              onClick={() => setAfter(data.nextCursor)}
              className={s.smallButton}
            >
              다음 페이지 →
            </button>
          )}
        </div>
      )}

      <Modal
        open={Boolean(target)}
        title="비활성 계정 영구 삭제"
        onClose={closeDelete}
      >
        {target && (
          <div className={s.modalBody}>
            <p className={s.modalLead}>
              <strong className={s.email}>{target.email}</strong>
              {target.displayName && (
                <span className={s.name}> · {target.displayName}</span>
              )}
              <br />
              마지막 접속 {formatAdminDateTime(target.lastAccessedAt, "접속 기록 없음")}{" "}
              · {target.inactiveForDays}일 미접속
            </p>
            <p className={s.modalWarning}>
              이 작업은 되돌릴 수 없어요. 씀씀이표 계정과 연결된 로그인·세션,
              가계 구성원 연결이 삭제되고 참여 중인 가계에서 제외돼요. 소유한
              가계가 있으면 삭제할 수 없어요. Mercury 통합 계정은 유지돼요.
            </p>
            <label className={s.confirmField}>
              <span>확인을 위해 계정 이메일을 그대로 입력해 주세요</span>
              <Input
                type="email"
                value={confirmationEmail}
                onChange={(event) => setConfirmationEmail(event.target.value)}
                placeholder={target.email ?? ""}
                autoComplete="off"
                disabled={pending}
                aria-invalid={
                  confirmationEmail.length > 0 &&
                  confirmationEmail !== target.email
                }
              />
            </label>
            {deleteError && (
              <p role="alert" className={s.errorNote}>
                {deleteError}
                {deleteError.includes("새로고침") && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className={s.smallButton}
                      disabled={pending}
                      onClick={() => {
                        setTarget(null);
                        setAfter(null);
                        setAttempt((value) => value + 1);
                      }}
                    >
                      목록 새로고침
                    </button>
                  </>
                )}
              </p>
            )}
            <div className={s.modalActions}>
              <Button
                type="button"
                variant="ghost"
                onClick={closeDelete}
                disabled={pending}
              >
                취소
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => void confirmDelete()}
                disabled={
                  pending ||
                  !target.email ||
                  confirmationEmail !== target.email
                }
              >
                {pending ? "삭제 중…" : "영구 삭제"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
