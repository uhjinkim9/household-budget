import { Body, Controller, Get, GoneException, Header, HttpCode, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { AuthUser } from "./auth-user.decorator";
import { IsEmail, IsIn, IsOptional, IsString, Matches } from "class-validator";
import type { Request, Response } from "express";
import { AuthCookieService } from "./auth-cookie.service";
import { OidcService } from "./oidc.service";
import { AuthService } from "./auth.service";

class LoginDto {
  @IsEmail()
  email!: string;
  @IsString()
  password!: string;
}

class AccessHistoryQueryDto {
  @IsOptional()
  @Matches(/^(?:[1-9][0-9]?|100)$/)
  limit?: string;

  @IsOptional()
  @IsIn(["LOGIN", "APP_OPEN"])
  type?: "LOGIN" | "APP_OPEN";
}
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: AuthCookieService,
    private readonly oidc: OidcService,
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
    await this.oidc.ensureActive(
      this.cookies.read(request, "budget-oidc-session"),
    );
    const session = await this.auth.refresh(
      this.cookies.read(request, "budget-refresh-token"),
    );
    this.cookies.setAccessToken(response, session.accessToken);
    return { user: session.user };
  }

  @UseGuards(AuthGuard("jwt"))
  @Post("app-open")
  @HttpCode(204)
  async appOpen(@AuthUser() user: { id: string }) {
    await this.auth.recordAppOpen(user.id);
  }

  @UseGuards(AuthGuard("jwt"))
  @Get("access-history")
  @Header("Cache-Control", "no-store")
  accessHistory(
    @AuthUser() user: { id: string },
    @Query() query: AccessHistoryQueryDto,
  ) {
    return this.auth.listAccessHistory(user.id, Number(query.limit ?? 30), query.type);
  }

  @Post("logout")
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.logout(this.cookies.read(request, "budget-refresh-token"));
    const logoutUrl = await this.oidc.logoutUrl(
      this.cookies.read(request, "budget-oidc-session"),
      process.env.OIDC_POST_LOGOUT_REDIRECT_URI ?? "http://localhost:3000/",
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
