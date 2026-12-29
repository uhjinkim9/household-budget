import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuthGuard } from "@nestjs/passport";
import { IsEmail, IsString, MinLength } from "class-validator";
import type { Request, Response } from "express";
import { AuthCookieService } from "./auth-cookie.service";
import { AdminSessionService } from "./admin-session.service";
import { AuthUser } from "./auth-user.decorator";
import { AuthService } from "./auth.service";
import { OidcService } from "./oidc.service";
import { DormantAccountException } from "./require-active-user";
import { resolveWebUrl } from "../config/public-url.util";

class LinkAccountDto {
  @IsString()
  @MinLength(8)
  password!: string;
}

class RelinkAccountDto extends LinkAccountDto {
  @IsEmail()
  email!: string;
}

@Controller("auth")
export class OidcController {
  private readonly webOrigin: string;

  constructor(
    config: ConfigService,
    private readonly oidc: OidcService,
    private readonly auth: AuthService,
    private readonly cookies: AuthCookieService,
    private readonly adminSessions: AdminSessionService,
  ) {
    const redirectUri = config.get<string>("OIDC_REDIRECT_URI");
    this.webOrigin = redirectUri
      ? new URL(redirectUri).origin
      : resolveWebUrl(config.get<string>("WEB_URL"));
  }

  @Get("oidc/login")
  async login(
    @Query("returnUrl") returnUrl: string | undefined,
    @Query("returnTo") returnTo: string | undefined,
    @Query("prompt") prompt: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    if (this.cookies.read(request, "budget-dormant") === "1") {
      response.redirect(`${this.webOrigin}/profile?dormant=1`);
      return;
    }
    // 기존 앱은 returnUrl을 쓰고, /admin 관리자 콘솔은 returnTo=/admin으로 복귀한다.
    const login = await this.oidc.begin(
      returnTo ?? returnUrl,
      "login",
      "login",
      prompt === "login",
    );
    this.cookies.setAttempt(response, login.attemptId);
    response.redirect(login.url);
  }

  @Get("dormant/reactivate")
  async reactivate(@Query("returnTo") returnTo: string | undefined, @Res() response: Response) {
    const attempt = await this.oidc.begin(returnTo ?? "/profile", "login", "reactivate");
    this.cookies.setAttempt(response, attempt.attemptId);
    response.redirect(attempt.url);
  }

  @Get("oidc/register")
  async register(
    @Query("returnUrl") returnUrl: string | undefined,
    @Res() response: Response,
  ) {
    const registration = await this.oidc.begin(returnUrl, "register");
    this.cookies.setAttempt(response, registration.attemptId);
    response.redirect(registration.url);
  }

  @Get("oidc/callback")
  async callback(
    @Req() request: Request,
    @Res() response: Response,
    @Query("code") code?: string,
    @Query("state") state?: string,
    @Query("error") error?: string,
  ) {
    try {
      if (error || !code || !state)
        throw new Error(error || "authorization_code_missing");
      const result = await this.oidc.callback(
        this.cookies.read(request, "budget-oidc-attempt"),
        code,
        state,
      );
      this.cookies.clearAttempt(response);
      if (result.kind === "admin-only") {
        // 로컬 가계부 계정과 연결하지 않은 관리자 전용 OIDC 세션.
        // 일반 앱 세션 쿠키는 지우고 서명된 관리자 세션 쿠키만 발급해 /admin으로 돌려보낸다.
        this.cookies.clearAppSession(response);
        this.cookies.setAdminSession(
          response,
          await this.adminSessions.sign({
            oidcSessionId: result.oidcSessionId,
            mercurySubject: result.mercurySubject,
          }),
          this.adminSessions.maxAgeMs,
        );
        response.redirect(new URL(result.returnUrl, this.webOrigin).toString());
        return;
      }
      if (result.kind === "link-required") {
        this.cookies.setOidcSession(response, result.oidcSessionId, true);
        const linkUrl = new URL("/auth/link-account", this.webOrigin);
        if (result.returnUrl && result.returnUrl !== "/home") {
          linkUrl.searchParams.set("returnUrl", result.returnUrl);
        }
        response.redirect(linkUrl.toString());
        return;
      }
      const session = result.kind === "reactivated" ? result.appSession : await this.auth.issueForUser(result.userId);
      this.cookies.setOidcSession(response, result.oidcSessionId);
      this.cookies.clearDormant(response);
      this.cookies.clearAdminSession(response);
      this.cookies.setAppSession(
        response,
        session.response.accessToken,
        session.refreshToken,
      );
      const completeUrl = new URL("/auth/oidc/complete", this.webOrigin);
      completeUrl.searchParams.set("returnUrl", result.returnUrl);
      response.redirect(completeUrl.toString());
    } catch (caught) {
      if (caught instanceof DormantAccountException) {
        this.cookies.setDormant(response);
        response.redirect(`${this.webOrigin}/profile?dormant=1`);
        return;
      }
      this.cookies.clearAttempt(response);
      const message =
        caught instanceof Error ? caught.message : "OIDC 로그인 실패";
      const destination = this.cookies.read(request, "budget-dormant") === "1"
        ? "/profile?dormant=1&"
        : "/login?";
      response.redirect(
        `${this.webOrigin}${destination}oidcError=${encodeURIComponent(message)}`,
      );
    }
  }

  @Post("oidc/link-account")
  async linkAccount(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: LinkAccountDto,
  ) {
    const oidcSessionId = this.cookies.read(request, "budget-oidc-pending");
    const linked = await this.oidc.linkExisting(oidcSessionId, dto.password);
    const session = await this.auth.issueForUser(linked.userId);
    this.cookies.clearPending(response);
    this.cookies.clearAdminSession(response);
    this.cookies.setOidcSession(response, oidcSessionId);
    this.cookies.setAppSession(
      response,
      session.response.accessToken,
      session.refreshToken,
    );
    return { user: session.response.user };
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("oidc/relink-account")
  async relinkAccount(
    @AuthUser() user: { id: string },
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: RelinkAccountDto,
  ) {
    const oidcSessionId = this.cookies.read(request, "budget-oidc-session");
    await this.oidc.ensureActive(oidcSessionId);
    const linked = await this.oidc.relinkExisting(
      user.id,
      oidcSessionId,
      dto.email,
      dto.password,
    );
    const session = await this.auth.issueForUser(linked.userId);
    this.cookies.setAppSession(
      response,
      session.response.accessToken,
      session.refreshToken,
    );
    return { user: session.response.user };
  }
}
