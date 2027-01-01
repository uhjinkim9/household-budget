import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { AuthUser } from "../auth/auth-user.decorator";
import { parseDismissNotice } from "./notice-input";
import { NoticesService } from "./notices.service";

/**
 * 홈(/home) 팝업 공지 조회·닫기.
 * 공지는 홈 진입 시에만 조회하며 로그인한 사용자(users.id) 기준으로 내려준다.
 */
@UseGuards(AuthGuard("jwt"))
@Controller("notices")
export class NoticesController {
  constructor(private readonly notices: NoticesService) {}

  /** 지금 이 사용자에게 보여줄 수 있는 공지를 우선순위 순으로 돌려준다. */
  @Get("active")
  @Header("Cache-Control", "no-store")
  async active(@AuthUser() user: { id: string }) {
    return { notices: await this.notices.listActive(user.id) };
  }

  /** 닫기(일회용 공지는 영구) · 하루 동안 보지 않기 · 일주일 동안 보지 않기. */
  @Post(":id/dismiss")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  dismiss(
    @AuthUser() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.notices.dismiss(user.id, id, parseDismissNotice(body));
  }
}
