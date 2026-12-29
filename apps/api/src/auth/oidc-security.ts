import { createHash } from "crypto";

export function createPkceChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function safeAppReturnUrl(value?: string) {
  return typeof value === "string" && /^\/(?!\/)/.test(value) && !/[\\\u0000-\u0020]/.test(value) ? value : "/home";
}

export function isAdminReturnUrl(value?: string | null) {
  if (typeof value !== "string" || !value.startsWith("/")) return false;
  const path = value.split(/[?#]/, 1)[0];
  return path === "/admin" || path.startsWith("/admin/");
}

export function hasAudience(
  tokenAudience: string | string[] | undefined,
  expected: string,
) {
  const audiences = Array.isArray(tokenAudience)
    ? tokenAudience
    : [tokenAudience];
  return audiences.includes(expected);
}
