import { Body, Controller, GoneException, HttpCode, Post, Req, Res } from "@nestjs/common";
import { IsEmail, IsString, IsTimeZone, MaxLength } from "class-validator";
import type { Request, Response } from "express";
import { AuthCookieService } from "./auth-cookie.service";
import { AdminSessionService } from "./admin-session.service";
import { OidcService } from "./oidc.service";
import { AuthService } from "./auth.service";
import { DormantAccountException } from "./require-active-user";
import { resolvePublicUrl } from "../config/public-url.util";

class PresenceDto {
  @IsString()
  @MaxLength(128)
  @IsTimeZone()
  timeZone!: string;
}

class LoginDto {
  @IsEmail()
  email!: string;
  @IsString()
  password!: string;
}

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: AuthCookieService,
    private readonly oidc: OidcService,
    private readonly adminSessions: AdminSessionService,
  ) {}

  @Post("register")
  register() {
    throw this.registrationMoved();
  }

  @Post("verify-email")
  verify() {
    throw this.registrationMoved();
  }

  @Post("resend-verification")
  resend() {
    throw this.registrationMoved();
  }

  @Post("login")
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.auth.login(dto.email, dto.password);
    this.cookies.setAppSession(
      response,
      session.response.accessToken,
      session.refreshToken,
    );
    return { user: session.response.user };
  }

  @Post("refresh")
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    try {
      if (this.cookies.read(request, "budget-dormant") === "1") throw new DormantAccountException();
      await this.oidc.ensureActive(this.cookies.read(request, "budget-oidc-session"));
      const session = await this.auth.refresh(this.cookies.read(request, "budget-refresh-token"));
      this.cookies.setAccessToken(response, session.accessToken);
      return { user: session.user };
    } catch (error) {
      if (error instanceof DormantAccountException) this.cookies.setDormant(response);
      throw error;
    }
  }

  @Post("presence")
  @HttpCode(204)
  async presence(@Req() request: Request, @Body() dto: PresenceDto) {
    try {
      const id = this.cookies.read(request, "budget-oidc-session");
      if (!id || this.cookies.read(request, "budget-dormant") === "1") return;
      const user = await this.auth.sessionUser(this.cookies.read(request, "budget-refresh-token"));
      await this.oidc.presence(id, user.id, dto.timeZone);
    } catch {
      // Presence is best effort and must never change the browser's session.
    }
  }

  @Post("logout")
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.logout(this.cookies.read(request, "budget-refresh-token"));
    let oidcSessionId = this.cookies.read(request, "budget-oidc-session");
    const adminToken = this.cookies.read(request, "budget-admin-session");
    if (adminToken && this.adminSessions) {
      // 관리자 전용 로그인은 앱 세션 대신 서명된 관리자 세션 쿠키만 가진다.
      const adminSession = await this.adminSessions.verify(adminToken);
      if (adminSession) oidcSessionId = adminSession.oidcSessionId;
    }
    const logoutUrl = await this.oidc.logoutUrl(
      oidcSessionId,
      resolvePublicUrl(
        "OIDC_POST_LOGOUT_REDIRECT_URI",
        process.env.OIDC_POST_LOGOUT_REDIRECT_URI,
        "http://localhost:3000/",
      ),
    );
    this.cookies.clearAll(response);
    return { success: true, logoutUrl };
  }

  private registrationMoved() {
    return new GoneException(
      "신규 회원가입은 Mercury Lab 통합 회원가입을 이용해주세요.",
    );
  }
}
