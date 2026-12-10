import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import type { Request } from "express";
import { ExtractJwt, Strategy } from "passport-jwt";
import { isUUID } from "class-validator";
import { DataSource } from "typeorm";
import { inactiveAccountError, requireActiveUser } from "./require-active-user";

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService, private readonly db: DataSource) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: Request) => readCookie(request, "budget-access-token"),
        ExtractJwt.fromAuthHeaderAsBearerToken(),
      ]),
      ignoreExpiration: false,
      secretOrKey: config.get("JWT_SECRET") ?? "dev-only-secret",
    });
  }

  async validate(payload: { sub: string; email: string }) {
    if (!isUUID(payload.sub)) throw inactiveAccountError();
    await requireActiveUser(this.db.manager, payload.sub);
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
