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
  async accounts(@Query("after") after?: string) {
    if (after !== undefined && (typeof after !== "string" || after.length > 255)) {
      throw new BadRequestException("Invalid cursor");
    }
    return this.monitoring.accounts(after);
  }

}
