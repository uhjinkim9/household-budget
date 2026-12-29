import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MonitoringModule } from "../monitoring/monitoring.module";
import { AdminAuthService } from "./admin-auth.service";
import { AdminController } from "./admin.controller";
import { AdminGuard } from "./admin.guard";
import { AdminService } from "./admin.service";

@Module({
  imports: [AuthModule, MonitoringModule],
  controllers: [AdminController],
  providers: [AdminGuard, AdminAuthService, AdminService],
})
export class AdminModule {}
