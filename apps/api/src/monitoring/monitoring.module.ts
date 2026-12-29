import { Module } from "@nestjs/common";
import { MonitoringController } from "./monitoring.controller";
import { MonitoringGuard } from "./monitoring.guard";
import { MonitoringService } from "./monitoring.service";

@Module({
  controllers: [MonitoringController],
  providers: [MonitoringGuard, MonitoringService],
  exports: [MonitoringService],
})
export class MonitoringModule {}
