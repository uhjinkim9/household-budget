import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Patch,
  Res,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { IsOptional, IsString, MinLength } from "class-validator";
import type { Response } from "express";
import { AuthCookieService } from "../auth/auth-cookie.service";
import { AuthUser } from "../auth/auth-user.decorator";
import { UsersService } from "./users.service";

class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() profileImageUrl?: string | null;
  @IsOptional() @IsString() currentPassword?: string;
  @IsOptional() @IsString() @MinLength(8) newPassword?: string;
}

@UseGuards(AuthGuard("jwt"))
@Controller("users")
export class UsersController {
  constructor(
    private users: UsersService,
    private cookies: AuthCookieService,
  ) {}

  @Get("me")
  me(@AuthUser() user: { id: string }) {
    return this.users.me(user.id);
  }

  @Patch("me")
  update(@AuthUser() user: { id: string }, @Body() body: UpdateProfileDto) {
    return this.users.update(user.id, body);
  }

  /**
   * 씀씀이표 앱 계정과 데이터를 삭제한다. Mercury Lab 통합계정(Keycloak)은 유지된다.
   * 삭제 직후 앱 세션 쿠키를 만료시켜 로그아웃 상태로 만든다. Keycloak end_session 은
   * 호출하지 않으므로 푸 다이어리 등 다른 Mercury Lab 서비스의 로그인은 유지된다.
   */
  @Delete("me")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async deleteAccount(
    @AuthUser() user: { id: string },
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.users.deleteAccount(user.id);
    this.cookies.clearAll(response);
    this.cookies.clearDormant(response);
    return { deleted: true, ...result };
  }
}
