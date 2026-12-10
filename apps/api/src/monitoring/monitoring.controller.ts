import { BadRequestException, Controller, Get, Header, Query, UseGuards } from "@nestjs/common";
import { UsageMetricsQueryDto } from "./dto/usage-metrics-query.dto";
import { MonitoringGuard } from "./monitoring.guard";
import { MonitoringService } from "./monitoring.service";

@Controller("monitoring/v1")
export class MonitoringController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Get("usage")
  @UseGuards(MonitoringGuard)
  @Header("Cache-Control", "no-store")
  usage(@Query() query: UsageMetricsQueryDto) {
    return this.monitoring.usage(Number(query.days ?? 30), query.to);
  }
  @Get("accounts")
  @UseGuards(MonitoringGuard)
  @Header("Cache-Control", "no-store")
  async accounts(@Query("after") after?: string, @Query("date") date?: string) {
    if (after !== undefined && (typeof after !== "string" || after.length > 255)) {
      throw new BadRequestException("Invalid cursor");
    }
    if (date !== undefined && (
      typeof date !== "string" ||
      !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date) ||
      new Date(date + "T00:00:00.000Z").toJSON()?.slice(0, 10) !== date
    )) {
      throw new BadRequestException("Invalid date");
    }
    return this.monitoring.accounts(after, date);
  }

  @Get("inactive-accounts")
  @UseGuards(MonitoringGuard)
  @Header("Cache-Control", "no-store")
  inactiveAccounts(@Query("after") after?: string) {
    if (after !== undefined && (
      typeof after !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(after) ||
      after.length !== 36
    )) {
      throw new BadRequestException("Invalid cursor");
    }
    return this.monitoring.inactiveAccounts(after);
  }

  @Get("access-logs")
  @UseGuards(MonitoringGuard)
  @Header("Cache-Control", "no-store")
  accessLogs(@Query("after") after?: string) {
    if (after === undefined) return this.monitoring.accessLogs();
    const match = typeof after === "string"
      ? /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(after)
      : null;
    if (!match || match[0] !== after || match[1].startsWith("0000") ||
        new Date(match[1]).toJSON() !== match[1].slice(0, 23) + "Z") {
      throw new BadRequestException("Invalid cursor");
    }
    return this.monitoring.accessLogs({ timestamp: match[1], id: match[2] });
  }
}
