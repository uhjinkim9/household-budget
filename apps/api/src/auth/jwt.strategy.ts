import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import type { Request } from "express";
import { ExtractJwt, Strategy } from "passport-jwt";
import { isUUID } from "class-validator";
import { DataSource } from "typeorm";
import { DormantAccountException, inactiveAccountError, requireActiveUser } from "./require-active-user";
import { AuthCookieService } from "./auth-cookie.service";

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService, private readonly db: DataSource, private readonly cookies: AuthCookieService) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: Request) => readCookie(request, "budget-access-token"),
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      passReqToCallback: true,
      secretOrKey: config.get("JWT_SECRET") ?? "dev-only-secret",
    });
  }

  async validate(request: Request, payload: { sub: string; email: string; sessionVersion?: number; typ?: string }) {
    // 관리자 전용 세션 토큰은 일반 가계부 API에 절대 쓸 수 없다.
    if (payload.typ === "admin-session" || !isUUID(payload.sub)) throw inactiveAccountError();
    const user = await requireActiveUser(this.db.manager, payload.sub).catch((error: unknown) => {
      if (error instanceof DormantAccountException && request.res) this.cookies.setDormant(request.res);
      throw error;
    });
    if ((payload.sessionVersion ?? 0) !== user.sessionVersion) throw inactiveAccountError();
    return { id: payload.sub, email: payload.email };
  }
}

function readCookie(request: Request, name: string) {
  for (const cookie of request.headers.cookie?.split(";") ?? []) {
    const trimmed = cookie.trim();
    const separator = trimmed.indexOf("=");

    if (separator < 0) continue;
    if (trimmed.slice(0, separator) !== name) continue;

    return decodeURIComponent(trimmed.slice(separator + 1));
  }

  return null;
}
