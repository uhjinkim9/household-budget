import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { AdminGuard } from "../admin/admin.guard";
import { parseCreateNotice, parseUpdateNotice } from "./notice-input";
import { NoticesService } from "./notices.service";

/**
 * 어드민 팝업 공지 관리 API.
 * 기존 `/admin` 권한 가드(Keycloak mercury-admin 역할)를 그대로 쓴다.
 */
@Controller("admin/notices")
@UseGuards(AdminGuard)
export class AdminNoticesController {
  constructor(private readonly notices: NoticesService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async list() {
    return { notices: await this.notices.listAll() };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  create(@Body() body: unknown) {
    return this.notices.create(parseCreateNotice(body));
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.notices.update(id, parseUpdateNotice(body));
  }

  @Delete(":id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async remove(@Param("id", ParseUUIDPipe) id: string) {
    await this.notices.remove(id);
  }
}
