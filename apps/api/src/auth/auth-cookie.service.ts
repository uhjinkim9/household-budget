import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { CookieOptions, Request, Response } from "express";

@Injectable()
export class AuthCookieService {
  private readonly secure: boolean;
  constructor(private readonly config: ConfigService) {
    this.secure = config.get("NODE_ENV") === "production";
  }

  setAppSession(response: Response, accessToken: string, refreshToken: string) {
    response.cookie(
      "budget-access-token",
      accessToken,
      this.options("/api", 15 * 60_000),
    );
    response.cookie(
      "budget-refresh-token",
      refreshToken,
      this.options("/api/auth", this.refreshMaxAge),
    );
  }

  setAccessToken(response: Response, accessToken: string) {
    response.cookie(
      "budget-access-token",
      accessToken,
      this.options("/api", 15 * 60_000),
    );
  }

  setAttempt(response: Response, id: string) {
    response.cookie(
      "budget-oidc-attempt",
      id,
      this.options("/api/auth", 10 * 60_000),
    );
  }

  /** 관리자 콘솔(/admin) 전용 세션 쿠키. 일반 앱 세션 쿠키와 분리되어 있다. */
  setAdminSession(response: Response, token: string, maxAge: number) {
    response.cookie(
      "budget-admin-session",
      token,
      this.options("/api", maxAge),
    );
  }

  clearAdminSession(response: Response) {
    response.clearCookie("budget-admin-session", this.options("/api"));
  }

  /** 일반 앱 세션 쿠키만 지운다(관리자 전용 로그인으로 전환할 때 사용). */
  clearAppSession(response: Response) {
    response.clearCookie("budget-access-token", this.options("/api"));
    response.clearCookie("budget-refresh-token", this.options("/api/auth"));
    response.clearCookie("budget-oidc-session", this.options("/api/auth"));
  }

  setOidcSession(response: Response, id: string, pending = false) {
    response.cookie(
      pending ? "budget-oidc-pending" : "budget-oidc-session",
      id,
      this.options("/api/auth", this.refreshMaxAge),
    );
  }

  read(request: Request, name: string) {
    for (const cookie of request.headers.cookie?.split(";") ?? []) {
      const trimmed = cookie.trim();
      const separator = trimmed.indexOf("=");

      if (separator < 0) continue;
      if (trimmed.slice(0, separator) !== name) continue;

      return decodeURIComponent(trimmed.slice(separator + 1));
    }

    return "";
  }

  clearAll(response: Response) {
    for (const [name, path] of [
      ["budget-access-token", "/api"],
      ["budget-refresh-token", "/api/auth"],
      ["budget-oidc-session", "/api/auth"],
      ["budget-oidc-pending", "/api/auth"],
      ["budget-oidc-attempt", "/api/auth"],
      ["budget-admin-session", "/api"],
    ] as const) {
      response.clearCookie(name, this.options(path));
    }
  }

  clearAttempt(response: Response) {
    response.clearCookie("budget-oidc-attempt", this.options("/api/auth"));
  }

  clearPending(response: Response) {
    response.clearCookie("budget-oidc-pending", this.options("/api/auth"));
  }

  setDormant(response: Response) {
    this.clearAll(response);
    response.cookie("budget-dormant", "1", this.options("/api/auth", this.refreshMaxAge));
  }

  clearDormant(response: Response) {
    response.clearCookie("budget-dormant", this.options("/api/auth"));
  }

  private options(path: string, maxAge?: number): CookieOptions {
    return {
      httpOnly: true,
      secure: this.secure,
      sameSite: "lax",
      path,
      ...(maxAge ? { maxAge } : {}),
    };
  }

  private get refreshMaxAge() {
    return (
      Number(this.config.get("JWT_REFRESH_DAYS", 30)) * 24 * 60 * 60 * 1000
    );
  }
}
