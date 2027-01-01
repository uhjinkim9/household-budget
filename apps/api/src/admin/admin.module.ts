import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AdminAuthService } from "./admin-auth.service";
import { AdminController } from "./admin.controller";
import { AdminGuard } from "./admin.guard";
import { AdminService } from "./admin.service";

@Module({
  imports: [AuthModule],
  controllers: [AdminController],
  providers: [AdminGuard, AdminAuthService, AdminService],
  // 팝업 공지 관리 API(NoticesModule)도 같은 관리자 가드를 재사용한다.
  exports: [AdminGuard, AdminAuthService],
})
export class AdminModule {}
