import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import type { Response } from "express";
import { AuthUser } from "../auth/auth-user.decorator";
import { todayInKorea } from "../notifications/loan-payment-reminder.util";
import { WorkspaceExportService } from "./workspace-export.service";

@UseGuards(AuthGuard("jwt"))
@Controller("workspaces")
export class WorkspaceExportController {
  constructor(private readonly exports: WorkspaceExportService) {}

  @Get(":id/export")
  async exportWorkspace(
    @AuthUser() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Query("format") format: string | undefined,
    @Res() res: Response,
  ) {
    const normalized = (format ?? "json").toLowerCase();
    if (normalized !== "json" && normalized !== "csv")
      throw new BadRequestException(
        "format은 json 또는 csv만 지원합니다.",
      );
    const today = todayInKorea();
    res.setHeader("Cache-Control", "no-store");
    if (normalized === "csv") {
      const csv = await this.exports.exportTransactionsCsv(user.id, id);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="household-budget-${today}.csv"`,
      );
      res.send(csv);
      return;
    }
    const payload = await this.exports.exportJson(user.id, id);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="household-budget-${today}.json"`,
    );
    res.send(JSON.stringify(payload, null, 2));
  }
}
