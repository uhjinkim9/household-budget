import { BadRequestException } from "@nestjs/common";

export const ADMIN_ACCESS_LOG_CURSOR =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export const ADMIN_UUID =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const ADMIN_DELETE_ACTION = "delete-inactive-account";

export type AccessLogCursor = { timestamp: string; id: string };

/** KST 기준 조회 일수. 기본 30일. */
export function parseAdminDays(
  value: unknown,
  { fallback = 30, min = 1, max = 90 }: { fallback?: number; min?: number; max?: number } = {},
): number {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9][0-9]{0,3}$/.test(value)) {
    throw new BadRequestException(`days must be an integer between ${min} and ${max}`);
  }
  const days = Number(value);
  if (days < min || days > max) {
    throw new BadRequestException(`days must be between ${min} and ${max}`);
  }
  return days;
}

/** 활성 사용자 목록을 거를 KST 날짜(YYYY-MM-DD). */
export function parseActivityDate(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== "string" ||
    !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) ||
    new Date(`${value}T00:00:00.000Z`).toJSON()?.slice(0, 10) !== value
  ) {
    throw new BadRequestException("Invalid activity date");
  }
  return value;
}

/** 목록 페이지 커서. 빈 문자열과 과도하게 긴 값을 거부한다. */
export function parseAfterCursor(
  value: unknown,
  maxLength = 255,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
    throw new BadRequestException("Invalid cursor");
  }
  return value;
}

/** 접속 기록 페이지 커서(마이크로초 UTC 시각 + UUID). */
export function parseAccessCursor(value: unknown): AccessLogCursor | undefined {
  if (value === undefined) return undefined;
  const match =
    typeof value === "string" ? ADMIN_ACCESS_LOG_CURSOR.exec(value) : null;
  if (
    !match ||
    match[0] !== value ||
    match[1].startsWith("0000") ||
    new Date(match[1]).toJSON() !== `${match[1].slice(0, 23)}Z`
  ) {
    throw new BadRequestException("Invalid cursor");
  }
  return { timestamp: match[1], id: match[2] };
}

/** 실시간 활동 집계 범위(최근 N분, 1~60). */
export function parseActiveMinutes(value: unknown): number {
  if (value === undefined) return 5;
  if (typeof value !== "string" || !/^[1-9][0-9]?$/.test(value)) {
    throw new BadRequestException("activeWithinMinutes must be between 1 and 60");
  }
  const minutes = Number(value);
  if (minutes < 1 || minutes > 60) {
    throw new BadRequestException("activeWithinMinutes must be between 1 and 60");
  }
  return minutes;
}

/**
 * 비활성 계정 영구 삭제 요청의 안전장치.
 * - `X-Mercury-Admin-Action: delete-inactive-account` 헤더가 있어야 한다.
 * - 본문의 email과 confirmationEmail이 정확히 같아야 한다.
 * - id는 Keycloak sub 또는 로컬 연결 ID인 UUID여야 한다.
 */
export function parseInactiveAccountDelete(
  action: string | undefined,
  body: unknown,
): { id: string; email: string } {
  if (action !== ADMIN_DELETE_ACTION) {
    throw new BadRequestException("Invalid admin action");
  }
  const { id, email, confirmationEmail } = (body ?? {}) as {
    id?: unknown;
    email?: unknown;
    confirmationEmail?: unknown;
  };
  if (
    typeof id !== "string" ||
    !ADMIN_UUID.test(id) ||
    typeof email !== "string" ||
    email.length === 0 ||
    email.length > 320 ||
    confirmationEmail !== email
  ) {
    throw new BadRequestException("Invalid account confirmation");
  }
  return { id, email };
}
