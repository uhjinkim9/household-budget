import { EXPORT_IMPORT_BODY_LIMIT_BYTES } from "../workspaces/workspace-export.util";

/**
 * 요청 빈도 제한과 본문 크기 한도 정책.
 * main.ts의 미들웨어가 이 함수들을 쓰고, 테스트도 같은 함수를 확인한다.
 */

export const AUTH_RATE_LIMIT = 30;
export const API_RATE_LIMIT = 180;
// 계정 삭제처럼 되돌릴 수 없는 요청은 IP당 분당 5회로 제한한다.
export const ACCOUNT_DELETE_RATE_LIMIT = 5;
// 가계 데이터 가져오기는 큰 본문을 저장하므로 IP당 분당 5회로 제한한다.
export const WORKSPACE_IMPORT_RATE_LIMIT = 5;
// 어드민 팝업 공지 저장(썸네일 이미지 본문 포함)은 IP당 분당 30회로 제한한다.
export const NOTICE_ADMIN_RATE_LIMIT = 30;

export const ACCOUNT_DELETE_PATH = "/api/users/me";
export const RATE_LIMIT_EXCLUDED_PATHS = ["/api/health", "/api/metrics"];

/** `POST /api/workspaces/:id/import` 경로. 가져오기 전용 본문 한도를 적용한다. */
export const WORKSPACE_IMPORT_PATH_PATTERN =
  /^\/api\/workspaces\/[^/]+\/import$/;

/** 가져오기 요청 본문의 최대 크기(12MB). 화면에서 고르는 파일 상한(10MB)보다 여유를 둔다. */
export const WORKSPACE_IMPORT_BODY_LIMIT_BYTES = EXPORT_IMPORT_BODY_LIMIT_BYTES;

/** `POST/PATCH/DELETE /api/admin/notices` 또는 `.../notices/:id` 경로. */
export const ADMIN_NOTICE_WRITE_PATH_PATTERN =
  /^\/api\/admin\/notices(?:\/[^/]+)?$/;

/**
 * 어드민 팝업 공지 저장(POST·PATCH) 요청 본문의 최대 크기(2MB).
 * 썸네일 data URL 상한(700,000자, 500KB 이미지)과 공지 본문을 함께 담을 수 있다.
 */
export const NOTICE_ADMIN_BODY_LIMIT_BYTES = 2 * 1024 * 1024;

export type RateLimitBucket =
  | "auth"
  | "account-delete"
  | "workspace-import"
  | "notice-admin"
  | "api";

export interface RateLimitPolicy {
  bucket: RateLimitBucket;
  limit: number;
}

export function rateLimitPath(url: string): string {
  const path = url.split("?")[0].split("#")[0];
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

export function isWorkspaceImportRequest(
  method: string | undefined,
  url: string | undefined,
): boolean {
  if ((method ?? "").toUpperCase() !== "POST") return false;
  return WORKSPACE_IMPORT_PATH_PATTERN.test(rateLimitPath(url ?? ""));
}

/** 어드민 팝업 공지 저장(POST·PATCH) 본문에만 2MB 한도를 준다. */
export function isAdminNoticeBodyRequest(
  method: string | undefined,
  url: string | undefined,
): boolean {
  const upper = (method ?? "").toUpperCase();
  if (upper !== "POST" && upper !== "PATCH") return false;
  return ADMIN_NOTICE_WRITE_PATH_PATTERN.test(rateLimitPath(url ?? ""));
}

/** 어드민 팝업 공지 생성·수정·삭제 요청인지. */
export function isAdminNoticeWriteRequest(
  method: string | undefined,
  url: string | undefined,
): boolean {
  const upper = (method ?? "").toUpperCase();
  if (upper !== "POST" && upper !== "PATCH" && upper !== "DELETE") return false;
  return ADMIN_NOTICE_WRITE_PATH_PATTERN.test(rateLimitPath(url ?? ""));
}

/**
 * 요청 하나가 어느 한도 통에 들어가는지 돌려준다.
 * `/api/` 밖의 요청과 헬스체크·메트릭은 제한하지 않으므로 null이다.
 */
export function rateLimitPolicy(
  method: string | undefined,
  url: string | undefined,
): RateLimitPolicy | null {
  const path = rateLimitPath(url ?? "");
  if (
    !path.startsWith("/api/") ||
    RATE_LIMIT_EXCLUDED_PATHS.includes(path)
  ) {
    return null;
  }
  if (path === "/api/auth" || path.startsWith("/api/auth/"))
    return { bucket: "auth", limit: AUTH_RATE_LIMIT };
  if ((method ?? "").toUpperCase() === "DELETE" && path === ACCOUNT_DELETE_PATH)
    return { bucket: "account-delete", limit: ACCOUNT_DELETE_RATE_LIMIT };
  if (isWorkspaceImportRequest(method, url))
    return { bucket: "workspace-import", limit: WORKSPACE_IMPORT_RATE_LIMIT };
  if (isAdminNoticeWriteRequest(method, url))
    return { bucket: "notice-admin", limit: NOTICE_ADMIN_RATE_LIMIT };
  return { bucket: "api", limit: API_RATE_LIMIT };
}
