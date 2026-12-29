import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";

export const ADMIN_SESSION_COOKIE = "budget-admin-session";
export const ADMIN_SESSION_TYPE = "admin-session";

export interface AdminSessionClaim {
  oidcSessionId: string;
  mercurySubject: string;
}

/**
 * 관리자 콘솔(`/admin`) 전용 세션 쿠키.
 * 로컬 가계부 계정(users)과 연결하지 않은 OIDC 세션을 서명된 쿠키로 가리킨다.
 * 이 쿠키는 일반 앱 세션(budget-access-token)과 이름·용도가 분리되어 있고,
 * AdminGuard가 OIDC Access Token의 Keycloak JWKS 검증과 mercury-admin 역할을
 * 다시 확인할 때만 관리자 권한을 준다.
 */
@Injectable()
export class AdminSessionService {
  private readonly secret: string;
  private readonly ttlSeconds: number;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.secret = config.get<string>("JWT_SECRET") ?? "dev-only-secret";
    this.ttlSeconds =
      Number(config.get("JWT_REFRESH_DAYS", 30)) * 24 * 60 * 60;
  }

  get maxAgeMs() {
    return this.ttlSeconds * 1000;
  }

  async sign(claim: AdminSessionClaim) {
    return this.jwt.signAsync(
      { typ: ADMIN_SESSION_TYPE, ...claim },
      { secret: this.secret, expiresIn: this.ttlSeconds },
    );
  }

  async verify(token: string): Promise<AdminSessionClaim | null> {
    if (!token) return null;
    try {
      const payload = await this.jwt.verifyAsync<{
        typ?: unknown;
        oidcSessionId?: unknown;
        mercurySubject?: unknown;
      }>(token, { secret: this.secret });
      if (
        payload.typ !== ADMIN_SESSION_TYPE ||
        typeof payload.oidcSessionId !== "string" ||
        typeof payload.mercurySubject !== "string"
      ) {
        return null;
      }
      return {
        oidcSessionId: payload.oidcSessionId,
        mercurySubject: payload.mercurySubject,
      };
    } catch {
      return null;
    }
  }
}
