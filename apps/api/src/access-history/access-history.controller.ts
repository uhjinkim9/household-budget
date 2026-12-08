import { Controller, Get, Header, HttpCode, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { IsIn, IsOptional, Matches } from "class-validator";
import { AuthUser } from "../auth/auth-user.decorator";
import { AccessHistoryService, type AccessEventType } from "./access-history.service";

class AccessHistoryQueryDto {
  @IsOptional()
  @Matches(/^(?:[1-9][0-9]?|100)$/)
  limit?: string;

  @IsOptional()
  @IsIn(["LOGIN", "APP_OPEN"])
  type?: AccessEventType;
}

@Controller("auth")
@UseGuards(AuthGuard("jwt"))
export class AccessHistoryController {
  constructor(private readonly history: AccessHistoryService) {}

  @Post("app-open")
  @HttpCode(204)
  async appOpen(@AuthUser() user: { id: string }) {
    await this.history.record(user.id, "APP_OPEN");
  }

  @Get("access-history")
  @Header("Cache-Control", "no-store")
  accessHistory(@AuthUser() user: { id: string }, @Query() query: AccessHistoryQueryDto) {
    return this.history.list(user.id, Number(query.limit ?? 30), query.type);
  }
}
