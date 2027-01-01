/**
 * 홈(/home) 팝업 공지의 입력·노출 규칙.
 * 컨트롤러 검증·서비스·테스트가 같은 기준을 쓰도록 한곳에 모은다.
 */

export type NoticeDismissMode = "once" | "day" | "week";

/** `once`는 일회용 공지의 영구 닫기, `day`/`week`는 정해진 기간 동안만 숨긴다. */
export const NOTICE_DISMISS_MODES: readonly NoticeDismissMode[] = [
  "once",
  "day",
  "week",
];

export const NOTICE_TITLE_MAX = 100;
export const NOTICE_BODY_MAX = 2000;
export const NOTICE_CTA_LABEL_MAX = 30;
export const NOTICE_CTA_URL_MAX = 1024;
export const NOTICE_HTTPS_URL_MAX = 2048;
export const NOTICE_PRIORITY_MIN = -1000;
export const NOTICE_PRIORITY_MAX = 1000;

/** 썸네일 이미지 원본(디코딩 기준) 최대 용량: 500KB. */
export const NOTICE_THUMBNAIL_MAX_BYTES = 500 * 1024;
/** 500KB(512,000바이트) 이미지의 base64 문자열(약 682,668자)과 data URL 헤더를 담을 수 있는 상한. */
export const NOTICE_THUMBNAIL_DATA_URL_MAX = 700_000;
/** 썸네일 필드(https URL 또는 data URL) 문자열 최대 길이. */
export const NOTICE_THUMBNAIL_URL_MAX = NOTICE_THUMBNAIL_DATA_URL_MAX;

export const NOTICE_HIDE_DAY_MS = 24 * 60 * 60 * 1000;
export const NOTICE_HIDE_WEEK_MS = 7 * NOTICE_HIDE_DAY_MS;

/** 시간대가 명시된 ISO 8601 시각만 받는다(예: 2027-01-01T09:00:00.000Z, 2027-01-01T18:00:00+09:00). */
const ISO_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T((?:[01]\d|2[0-3])):([0-5]\d):([0-5]\d)(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

const DATA_IMAGE =
  /^data:image\/(?:png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;

/** `/`로 시작하는 내부 경로. `//host`(프로토콜 상대 주소)와 역슬래시는 막는다. */
const INTERNAL_PATH = /^\/(?!\/)[^\s\\]*$/;

export function isNoticeTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_TIMESTAMP.exec(value);
  if (!match) return false;
  // 2027-02-30처럼 달력에 없는 날짜는 Date.parse가 다음 달로 넘겨 버리므로
  // 연·월·일이 그대로 남는지 왕복해 확인한다.
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day
  )
    return false;
  return Number.isFinite(Date.parse(value));
}

function isHttpsUrl(value: string, maxLength: number): boolean {
  if (value.length > maxLength || /\s/.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (!url.hostname) return false;
  // 자격 증명이 주소에 담긴 링크는 받지 않는다.
  return url.username === "" && url.password === "";
}

function dataUrlBytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/**
 * 썸네일은 `https://` 이미지 주소이거나,
 * `image/png|jpeg|webp|gif`만 담은 500KB 이하의 base64 data URL이다.
 * `javascript:`·`data:text/html`·`http://` 주소는 거부한다.
 */
export function isAllowedThumbnailUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (value.startsWith("data:")) {
    if (value.length > NOTICE_THUMBNAIL_DATA_URL_MAX) return false;
    const match = DATA_IMAGE.exec(value);
    if (!match) return false;
    const bytes = dataUrlBytes(match[1]);
    return bytes > 0 && bytes <= NOTICE_THUMBNAIL_MAX_BYTES;
  }
  return isHttpsUrl(value, NOTICE_HTTPS_URL_MAX);
}

/**
 * CTA 버튼 주소는 `/...` 내부 경로 또는 `https://...` 외부 링크만 허용한다.
 * `javascript:`·`data:`·`http://`와 `//...` 프로토콜 상대 주소는 거부한다.
 */
export function isAllowedCtaUrl(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > NOTICE_CTA_URL_MAX
  )
    return false;
  if (value.startsWith("/")) {
    return INTERNAL_PATH.test(value) && !/[\u0000-\u001f]/.test(value);
  }
  return isHttpsUrl(value, NOTICE_CTA_URL_MAX);
}

export type NoticeCtaCheck =
  | { ok: true; ctaLabel: string | null; ctaUrl: string | null }
  | { ok: false; message: string };

/** CTA는 라벨·URL을 함께 입력하거나 함께 비운다. */
export function checkNoticeCta(
  ctaLabel: string | null | undefined,
  ctaUrl: string | null | undefined,
): NoticeCtaCheck {
  const label = ctaLabel?.trim() ?? "";
  const url = ctaUrl?.trim() ?? "";
  if (!label && !url) return { ok: true, ctaLabel: null, ctaUrl: null };
  if (!label)
    return { ok: false, message: "CTA 버튼에는 라벨도 함께 입력해 주세요." };
  if (!url)
    return { ok: false, message: "CTA 버튼에는 이동할 URL도 함께 입력해 주세요." };
  if (label.length > NOTICE_CTA_LABEL_MAX)
    return {
      ok: false,
      message: `CTA 라벨은 ${NOTICE_CTA_LABEL_MAX}자 이하로 입력해 주세요.`,
    };
  if (!isAllowedCtaUrl(url))
    return {
      ok: false,
      message:
        "CTA URL은 /로 시작하는 내부 경로 또는 https:// 주소만 쓸 수 있어요.",
    };
  return { ok: true, ctaLabel: label, ctaUrl: url };
}

/** 노출 기간은 종료 시각이 시작 시각보다 반드시 늦어야 한다. */
export function checkNoticePeriod(startsAt: Date, endsAt: Date): string | null {
  if (
    !Number.isFinite(startsAt.getTime()) ||
    !Number.isFinite(endsAt.getTime())
  )
    return "노출 기간을 올바른 날짜로 입력해 주세요.";
  if (endsAt.getTime() <= startsAt.getTime())
    return "종료 시각은 시작 시각보다 늦어야 해요.";
  return null;
}

/** 시작 시각 이상, 종료 시각 미만이면 노출 기간이다. */
export function isNoticeInPeriod(
  notice: { startsAt: Date; endsAt: Date },
  now: Date,
): boolean {
  return (
    notice.startsAt.getTime() <= now.getTime() &&
    now.getTime() < notice.endsAt.getTime()
  );
}

/** dismissedUntil이 NULL이면 영구 닫기, 시각이 있으면 그 시각까지 숨긴다. */
export function isDismissalActive(
  dismissal: { dismissedUntil: Date | null },
  now: Date,
): boolean {
  if (dismissal.dismissedUntil === null) return true;
  return dismissal.dismissedUntil.getTime() > now.getTime();
}

/** 하루/일주일 숨김 옵션이 하나도 없으면 '일회용 공지'(닫으면 영구히 다시 안 뜸). */
export function isOneTimeNotice(notice: {
  allowHideDay: boolean;
  allowHideWeek: boolean;
}): boolean {
  return !notice.allowHideDay && !notice.allowHideWeek;
}
