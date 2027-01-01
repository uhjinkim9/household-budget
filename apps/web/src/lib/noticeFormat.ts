/**
 * 홈(/home) 팝업 공지와 어드민 편집 화면이 함께 쓰는 순수 함수 모음.
 * React·네트워크에 기대지 않아 node --test로 그대로 검증한다.
 */

export type NoticeHideSelection = "day" | "week" | null;
export type NoticeCloseReason = "button" | "escape" | "backdrop";
export type NoticeDismissMode = "once" | "day" | "week";
export type NoticeStatus = "inactive" | "scheduled" | "active" | "ended";

export type NoticePolicy = { allowHideDay: boolean; allowHideWeek: boolean };
export type NoticeSchedule = {
  isActive: boolean;
  startsAt: string;
  endsAt: string;
};

export type NoticeDraft = {
  title: string;
  body: string;
  /** `<input type="datetime-local">` 값. 항상 KST로 해석한다. */
  startsAtLocal: string;
  endsAtLocal: string;
  /** 실제로 저장할 썸네일: https URL, data URL, 또는 null. */
  thumbnailUrl: string | null;
  /** 주소 입력칸에 보여줄 값(https URL). data URL은 여기에 넣지 않는다. */
  thumbnailUrlInput: string;
  allowHideDay: boolean;
  allowHideWeek: boolean;
  isActive: boolean;
  /** 입력칸 글자 그대로(정수 검증은 buildNoticeInput에서). */
  priority: string;
  ctaLabel: string;
  ctaUrl: string;
};

export type NoticeDraftInput = {
  title: string;
  body: string;
  thumbnailUrl: string | null;
  startsAt: string;
  endsAt: string;
  allowHideDay: boolean;
  allowHideWeek: boolean;
  isActive: boolean;
  priority: number;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

export type NoticeDraftResult =
  | { ok: true; input: NoticeDraftInput }
  | { ok: false; message: string };

export type NoticeSourceForDraft = {
  title: string;
  body: string;
  startsAt: string;
  endsAt: string;
  thumbnailUrl: string | null;
  allowHideDay: boolean;
  allowHideWeek: boolean;
  isActive: boolean;
  priority: number;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TITLE_MAX = 100;
const BODY_MAX = 2000;
const CTA_LABEL_MAX = 30;
const PRIORITY_MIN = -1000;
const PRIORITY_MAX = 1000;
const THUMBNAIL_DATA_MAX = 700_000;
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const HTTPS_URL = /^https:\/\/[^\s]+$/;
const INTERNAL_PATH = /^\/(?!\/)[^\s\\]*$/;

export const NOTICE_STATUS_LABEL: Record<NoticeStatus, string> = {
  inactive: "비활성",
  scheduled: "예정",
  active: "노출 중",
  ended: "종료",
};

/** 하루/일주일 숨김 옵션이 하나도 없으면 '일회용 공지'(닫으면 영구히 다시 안 뜸). */
export function isOneTimeNotice(notice: NoticePolicy): boolean {
  return !notice.allowHideDay && !notice.allowHideWeek;
}

/**
 * 목록 배지: 비활성 → 예정 → 노출 중 → 종료.
 * 비활성은 기간과 상관없이 가장 먼저 표시한다.
 */
export function noticeStatus(
  notice: NoticeSchedule,
  now: Date | number = Date.now(),
): NoticeStatus {
  if (!notice.isActive) return "inactive";
  const current = typeof now === "number" ? now : now.getTime();
  const starts = Date.parse(notice.startsAt);
  const ends = Date.parse(notice.endsAt);
  if (!Number.isFinite(starts) || !Number.isFinite(ends)) return "inactive";
  if (current < starts) return "scheduled";
  if (current >= ends) return "ended";
  return "active";
}

export function noticeStatusLabel(
  notice: NoticeSchedule,
  now: Date | number = Date.now(),
): string {
  return NOTICE_STATUS_LABEL[noticeStatus(notice, now)];
}

/** 관리자 목록에 보여줄 숨김 옵션 요약. */
export function hidePolicyLabel(notice: NoticePolicy): string {
  if (isOneTimeNotice(notice)) return "일회용 · 닫으면 다시 안 보임";
  const parts: string[] = [];
  if (notice.allowHideDay) parts.push("하루 동안 보지 않기");
  if (notice.allowHideWeek) parts.push("일주일 동안 보지 않기");
  return parts.join(" · ");
}

/**
 * 닫기 동작 결정.
 * - 일회용 공지: 닫기 버튼·ESC·바깥 클릭 어느 쪽이든 `once`로 서버에 영구 저장한다.
 * - 기간 숨김을 허용한 공지: '닫기' 버튼 + 체크박스를 고른 경우에만 `day`/`week`로 저장한다.
 *   체크박스 없이 닫거나 ESC·바깥 클릭으로 닫으면 서버에 남기지 않고 이번 화면에서만 닫는다(null).
 */
export function resolveNoticeCloseAction(
  notice: NoticePolicy,
  selection: NoticeHideSelection,
  reason: NoticeCloseReason,
): NoticeDismissMode | null {
  if (isOneTimeNotice(notice)) return "once";
  if (reason !== "button") return null;
  if (selection === "week" && notice.allowHideWeek) return "week";
  if (selection === "day" && notice.allowHideDay) return "day";
  return null;
}

/** 두 체크박스는 동시에 고를 수 없다(하나를 고르면 다른 하나는 풀린다). */
export function toggleHideSelection(
  selection: NoticeHideSelection,
  toggled: "day" | "week",
): NoticeHideSelection {
  return selection === toggled ? null : toggled;
}

const kstDateTimeFormatter = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Seoul",
});

/** ISO 시각을 한국 시간(KST)으로 표시한다. */
export function formatKstDateTime(
  value: string | null | undefined,
  fallback = "미정",
): string {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? fallback
    : kstDateTimeFormatter.format(date);
}

export function formatNoticePeriod(startsAt: string, endsAt: string): string {
  return `${formatKstDateTime(startsAt)} ~ ${formatKstDateTime(endsAt)}`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** ISO 시각을 `<input type="datetime-local">` 값(KST 기준)으로 바꾼다. */
export function toKstDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const kst = new Date(date.getTime() + KST_OFFSET_MS);
  return `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}-${pad2(
    kst.getUTCDate(),
  )}T${pad2(kst.getUTCHours())}:${pad2(kst.getUTCMinutes())}`;
}

/**
 * `<input type="datetime-local">` 값(KST로 입력)을 시간대가 있는 ISO 시각으로 바꾼다.
 * 형식이 다르거나 2027-02-30처럼 달력에 없는 날짜면 null.
 */
export function fromKstDateTimeLocal(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+09:00`);
  if (Number.isNaN(date.getTime())) return null;
  const iso = date.toISOString();
  // 2월 30일 같은 값은 다음 달로 넘어가므로 왕복해 확인한다.
  return toKstDateTimeLocal(iso) === value ? iso : null;
}

/** 새 공지 폼 기본값: 지금(KST, 분 단위)부터 7일 뒤까지 노출. */
export function defaultNoticeRange(now: Date | number = Date.now()): {
  startsAt: string;
  endsAt: string;
} {
  const current = typeof now === "number" ? now : now.getTime();
  const base = Math.floor(current / 60_000) * 60_000;
  return {
    startsAt: toKstDateTimeLocal(new Date(base).toISOString()),
    endsAt: toKstDateTimeLocal(new Date(base + 7 * DAY_MS).toISOString()),
  };
}

/** 새 공지 작성 폼의 빈 초안. */
export function emptyNoticeDraft(now: Date | number = Date.now()): NoticeDraft {
  const range = defaultNoticeRange(now);
  return {
    title: "",
    body: "",
    startsAtLocal: range.startsAt,
    endsAtLocal: range.endsAt,
    thumbnailUrl: null,
    thumbnailUrlInput: "",
    allowHideDay: true,
    allowHideWeek: true,
    isActive: true,
    priority: "0",
    ctaLabel: "",
    ctaUrl: "",
  };
}

/** 저장된 공지를 편집 폼 초안으로 바꾼다. */
export function noticeToDraft(notice: NoticeSourceForDraft): NoticeDraft {
  const thumbnailUrl = notice.thumbnailUrl ?? null;
  const isData = thumbnailUrl?.startsWith("data:") ?? false;
  return {
    title: notice.title,
    body: notice.body,
    startsAtLocal: toKstDateTimeLocal(notice.startsAt),
    endsAtLocal: toKstDateTimeLocal(notice.endsAt),
    thumbnailUrl,
    thumbnailUrlInput: thumbnailUrl && !isData ? thumbnailUrl : "",
    allowHideDay: notice.allowHideDay,
    allowHideWeek: notice.allowHideWeek,
    isActive: notice.isActive,
    priority: String(notice.priority),
    ctaLabel: notice.ctaLabel ?? "",
    ctaUrl: notice.ctaUrl ?? "",
  };
}

function isThumbnailValue(value: string): boolean {
  if (value.startsWith("data:")) {
    return value.length <= THUMBNAIL_DATA_MAX && DATA_IMAGE.test(value);
  }
  return value.length <= 2048 && HTTPS_URL.test(value);
}

function isCtaUrlValue(value: string): boolean {
  if (value.length > 1024) return false;
  if (value.startsWith("/")) {
    return INTERNAL_PATH.test(value) && !/[\u0000-\u001f]/.test(value);
  }
  return HTTPS_URL.test(value);
}

/** 편집 폼 초안을 서버로 보낼 입력으로 바꾼다. 잘못된 값은 한국어 안내 문구를 돌려준다. */
export function buildNoticeInput(draft: NoticeDraft): NoticeDraftResult {
  const title = draft.title.trim();
  if (!title) return { ok: false, message: "공지 제목을 입력해 주세요." };
  if (title.length > TITLE_MAX)
    return { ok: false, message: `공지 제목은 ${TITLE_MAX}자 이하로 입력해 주세요.` };

  const body = draft.body.replace(/\r\n/g, "\n").trim();
  if (!body) return { ok: false, message: "공지 본문을 입력해 주세요." };
  if (body.length > BODY_MAX)
    return { ok: false, message: `공지 본문은 ${BODY_MAX}자 이하로 입력해 주세요.` };

  const startsAt = fromKstDateTimeLocal(draft.startsAtLocal);
  const endsAt = fromKstDateTimeLocal(draft.endsAtLocal);
  if (!startsAt || !endsAt)
    return { ok: false, message: "노출 시작·종료 시각을 올바르게 입력해 주세요." };
  if (Date.parse(endsAt) <= Date.parse(startsAt))
    return { ok: false, message: "종료 시각은 시작 시각보다 늦어야 해요." };

  const priorityText = draft.priority.trim();
  const priority = priorityText === "" ? 0 : Number(priorityText);
  if (
    !Number.isInteger(priority) ||
    priority < PRIORITY_MIN ||
    priority > PRIORITY_MAX
  )
    return {
      ok: false,
      message: `우선순위는 ${PRIORITY_MIN}~${PRIORITY_MAX} 사이 정수로 입력해 주세요.`,
    };

  const ctaLabel = draft.ctaLabel.trim();
  const ctaUrl = draft.ctaUrl.trim();
  if (ctaLabel && !ctaUrl)
    return { ok: false, message: "CTA 버튼에는 이동할 URL도 함께 입력해 주세요." };
  if (!ctaLabel && ctaUrl)
    return { ok: false, message: "CTA 버튼에는 라벨도 함께 입력해 주세요." };
  if (ctaLabel.length > CTA_LABEL_MAX)
    return {
      ok: false,
      message: `CTA 라벨은 ${CTA_LABEL_MAX}자 이하로 입력해 주세요.`,
    };
  if (ctaUrl && !isCtaUrlValue(ctaUrl))
    return {
      ok: false,
      message:
        "CTA URL은 /로 시작하는 내부 경로 또는 https:// 주소만 쓸 수 있어요.",
    };

  const thumbnailUrl = draft.thumbnailUrl?.trim() || null;
  if (thumbnailUrl && !isThumbnailValue(thumbnailUrl))
    return {
      ok: false,
      message:
        "썸네일은 https:// 이미지 주소 또는 500KB 이하의 png·jpeg·webp·gif 이미지만 쓸 수 있어요.",
    };

  return {
    ok: true,
    input: {
      title,
      body,
      thumbnailUrl,
      startsAt,
      endsAt,
      allowHideDay: draft.allowHideDay,
      allowHideWeek: draft.allowHideWeek,
      isActive: draft.isActive,
      priority,
      ctaLabel: ctaLabel || null,
      ctaUrl: ctaUrl || null,
    },
  };
}

/** 썸네일 값 종류: 없음 · https 주소 · data URL. */
export function thumbnailKind(
  value: string | null | undefined,
): "none" | "url" | "data" {
  if (!value) return "none";
  return value.startsWith("data:") ? "data" : "url";
}

/** data URL에 담긴 이미지의 대략적인 크기(KB). */
export function dataUrlApproxKb(value: string): number {
  const comma = value.indexOf(",");
  if (comma < 0) return 0;
  const base64 = value.slice(comma + 1);
  return Math.round(((base64.length * 3) / 4 / 1024) * 10) / 10;
}
