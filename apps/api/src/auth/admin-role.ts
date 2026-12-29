/** Keycloak realm에서 Mercury 관리자에게만 부여하는 역할. */
export const MERCURY_ADMIN_ROLE = "mercury-admin";

export interface RealmRoleClaims {
  realm_access?: { roles?: string[] };
}

/**
 * 씀씀이표 관리자 콘솔은 Keycloak realm 역할 `mercury-admin`을 가진
 * Mercury 계정만 사용할 수 있다. 클라이언트 역할이나 DB의 과거 역할 기록이
 * 아니라 지금 검증한 Access Token의 realm_access.roles로 판정한다.
 */
export function hasMercuryAdminRole(
  claims: RealmRoleClaims | null | undefined,
): boolean {
  const roles = claims?.realm_access?.roles;
  return Array.isArray(roles) && roles.includes(MERCURY_ADMIN_ROLE);
}
