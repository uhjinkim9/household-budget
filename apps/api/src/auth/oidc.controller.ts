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
import { AuthUser } from "./auth-user.decorator";
import { AuthService } from "./auth.service";
import { OidcService } from "./oidc.service";

class LinkAccountDto {
  @IsString()
  @MinLength(8)
  password!: string;
}

class RelinkAccountDto extends LinkAccountDto {
  @IsEmail()
  email!: string;
}

@Controller("auth/oidc")
export class OidcController {
  private readonly webOrigin: string;

  constructor(
    config: ConfigService,
    private readonly oidc: OidcService,
    private readonly auth: AuthService,
    private readonly cookies: AuthCookieService,
  ) {
    const redirectUri = config.get<string>("OIDC_REDIRECT_URI");
    this.webOrigin = redirectUri
      ? new URL(redirectUri).origin
      : config.get<string>("WEB_URL", "http://localhost:3000");
  }

  @Get("login")
  async login(
    @Query("returnUrl") returnUrl: string | undefined,
    @Res() response: Response,
  ) {
    const login = await this.oidc.begin(returnUrl);
    this.cookies.setAttempt(response, login.attemptId);
    response.redirect(login.url);
  }

  @Get("register")
  async register(
    @Query("returnUrl") returnUrl: string | undefined,
    @Res() response: Response,
  ) {
    const registration = await this.oidc.begin(returnUrl, "register");
    this.cookies.setAttempt(response, registration.attemptId);
    response.redirect(registration.url);
  }

  @Get("callback")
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
      if (result.kind === "link-required") {
        this.cookies.setOidcSession(response, result.oidcSessionId, true);
        response.redirect(`${this.webOrigin}/auth/link-account`);
        return;
      }
      const session = await this.auth.issueForUser(result.userId);
      this.cookies.setOidcSession(response, result.oidcSessionId);
      this.cookies.setAppSession(
        response,
        session.response.accessToken,
        session.refreshToken,
      );
      const completeUrl = new URL("/auth/oidc/complete", this.webOrigin);
      completeUrl.searchParams.set("returnUrl", result.returnUrl);
      response.redirect(completeUrl.toString());
    } catch (caught) {
      this.cookies.clearAttempt(response);
      const message =
        caught instanceof Error ? caught.message : "OIDC 로그인 실패";
      response.redirect(
        `${this.webOrigin}/login?oidcError=${encodeURIComponent(message)}`,
      );
    }
  }

  @Post("link-account")
  async linkAccount(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: LinkAccountDto,
  ) {
    const oidcSessionId = this.cookies.read(request, "budget-oidc-pending");
    const linked = await this.oidc.linkExisting(oidcSessionId, dto.password);
    const session = await this.auth.issueForUser(linked.userId);
    this.cookies.clearPending(response);
    this.cookies.setOidcSession(response, oidcSessionId);
    this.cookies.setAppSession(
      response,
      session.response.accessToken,
      session.refreshToken,
    );
    return { user: session.response.user };
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("relink-account")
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
