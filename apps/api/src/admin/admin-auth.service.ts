import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { isUUID } from "class-validator";
import type { Request } from "express";
import { DataSource } from "typeorm";
import { AuthCookieService } from "../auth/auth-cookie.service";
import { hasMercuryAdminRole } from "../auth/admin-role";
import { OidcService } from "../auth/oidc.service";

export type AdminPrincipal = {
  userId: string;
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
  ) {
    this.jwtSecret = config.get<string>("JWT_SECRET") ?? "dev-only-secret";
  }

  async resolve(request: AdminRequest): Promise<AdminAccess> {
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
    if (typeof payload.sub !== "string" || !isUUID(payload.sub)) {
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
