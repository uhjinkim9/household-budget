import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { isUUID } from "class-validator";
import type { Request } from "express";
import { DataSource } from "typeorm";
import { AuthCookieService } from "../auth/auth-cookie.service";
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TYPE,
  AdminSessionService,
} from "../auth/admin-session.service";
import { hasMercuryAdminRole } from "../auth/admin-role";
import { OidcService } from "../auth/oidc.service";

export type AdminPrincipal = {
  userId: string | null;
  mercurySubject: string | null;
  email: string | null;
  name: string | null;
};

export type AdminAccess =
  | { authenticated: false; admin: false }
  | { authenticated: true; admin: false; principal: AdminPrincipal }
  | {
      authenticated: true;
      admin: true;
      principal: AdminPrincipal;
      accessToken: string;
    };

export type AdminRequest = Request & {
  adminPrincipal?: AdminPrincipal;
  adminAccessToken?: string;
};

type AppTokenPayload = {
  sub?: unknown;
  sessionVersion?: unknown;
  typ?: unknown;
};

type AdminUserRow = {
  id: string;
  email: string | null;
  name: string | null;
  accountStatus: "ACTIVE" | "DORMANT";
  sessionVersion: number;
};

/**
 * 씀씀이표 관리자 콘솔 인증.
 * 1. 앱 세션(budget-access-token)으로 로그인한 로컬 사용자를 확인한다.
 * 2. 그 사용자의 최신 Keycloak OIDC 세션에서 Access Token을 꺼내
 *    JWKS 서명·발급자·audience(mercury-api)·만료를 검증한다(OidcService.adminAccess).
 * 3. 검증된 토큰의 realm_access.roles에 mercury-admin이 있을 때만 관리자로 인정한다.
 */
@Injectable()
export class AdminAuthService {
  private readonly jwtSecret: string;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService,
    private readonly db: DataSource,
    private readonly cookies: AuthCookieService,
    private readonly oidc: OidcService,
    private readonly adminSessions?: AdminSessionService,
  ) {
    this.jwtSecret = config.get<string>("JWT_SECRET") ?? "dev-only-secret";
  }

  async resolve(request: AdminRequest): Promise<AdminAccess> {
    // 로컬 가계부 계정과 연결하지 않은 관리자 전용 세션(/admin 복귀 로그인)을 먼저 확인한다.
    const adminOnly = await this.resolveAdminOnly(request);
    if (adminOnly) return adminOnly;

    const token = this.readAppToken(request);
    if (!token) return { authenticated: false, admin: false };
    let payload: AppTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AppTokenPayload>(token, {
        secret: this.jwtSecret,
      });
    } catch {
      return { authenticated: false, admin: false };
    }
    if (
      payload.typ === ADMIN_SESSION_TYPE ||
      typeof payload.sub !== "string" ||
      !isUUID(payload.sub)
    ) {
      return { authenticated: false, admin: false };
    }
    const [user] = await this.db.query<AdminUserRow[]>(
      `SELECT id, email, name,
              account_status AS "accountStatus",
              session_version AS "sessionVersion"
         FROM users
        WHERE id = $1`,
      [payload.sub],
    );
    if (
      !user ||
      user.accountStatus === "DORMANT" ||
      (typeof payload.sessionVersion === "number" ? payload.sessionVersion : 0) !==
        user.sessionVersion
    ) {
      return { authenticated: false, admin: false };
    }
    const principal: AdminPrincipal = {
      userId: user.id,
      mercurySubject: null,
      email: user.email ?? null,
      name: user.name ?? null,
    };
    const adminAccess = await this.oidc.adminAccess(user.id);
    if (!adminAccess || !hasMercuryAdminRole(adminAccess.claims)) {
      return { authenticated: true, admin: false, principal };
    }
    return {
      authenticated: true,
      admin: true,
      principal: {
        ...principal,
        mercurySubject: adminAccess.mercurySubject,
      },
      accessToken: adminAccess.accessToken,
    };
  }

  /**
   * 서명된 관리자 전용 세션 쿠키(budget-admin-session)를 확인한다.
   * 쿠키는 OIDC 세션 id만 가리키고, 실제 관리자 권한은 그 세션의 Keycloak Access Token을
   * JWKS·issuer·audience(mercury-api)·만료 검증한 뒤 realm_access.roles로 판정한다.
   */
  private async resolveAdminOnly(
    request: AdminRequest,
  ): Promise<AdminAccess | null> {
    if (!this.adminSessions) return null;
    const token = this.cookies.read(request, ADMIN_SESSION_COOKIE);
    if (!token) return null;
    const claim = await this.adminSessions.verify(token);
    if (!claim) return null;
    const access = await this.oidc.adminSessionAccess?.(
      claim.oidcSessionId,
      claim.mercurySubject,
    );
    if (!access) return null;
    const principal: AdminPrincipal = {
      userId: null,
      mercurySubject: access.mercurySubject,
      email: access.claims.email ?? null,
      name: access.claims.name ?? access.claims.preferred_username ?? null,
    };
    if (!hasMercuryAdminRole(access.claims)) {
      return { authenticated: true, admin: false, principal };
    }
    return {
      authenticated: true,
      admin: true,
      principal,
      accessToken: access.accessToken,
    };
  }

  private readAppToken(request: AdminRequest) {
    const cookie = this.cookies.read(request, "budget-access-token");
    if (cookie) return cookie;
    const header = request.headers?.authorization;
    if (typeof header === "string" && header.startsWith("Bearer ")) {
      return header.slice(7).trim();
    }
    return "";
  }
}
