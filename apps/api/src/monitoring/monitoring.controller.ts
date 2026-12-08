import { Controller, Get, Header, Query, UseGuards } from "@nestjs/common";
import { UsageMetricsQueryDto } from "./dto/usage-metrics-query.dto";
import { MonitoringGuard } from "./monitoring.guard";
import { MonitoringService } from "./monitoring.service";

@Controller("monitoring/v1")
@UseGuards(MonitoringGuard)
export class MonitoringController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Get("usage")
  @Header("Cache-Control", "no-store")
  usage(@Query() query: UsageMetricsQueryDto) {
    return this.monitoring.usage(Number(query.days ?? 30), query.to);
  }
}
