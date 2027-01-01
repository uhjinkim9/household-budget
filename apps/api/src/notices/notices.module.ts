import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { AdminModule } from "../admin/admin.module";
import { AuthModule } from "../auth/auth.module";
import { PopupNoticeDismissal } from "../entities/popup-notice-dismissal.entity";
import { PopupNotice } from "../entities/popup-notice.entity";
import { AdminNoticesController } from "./admin-notices.controller";
import { NoticesController } from "./notices.controller";
import { NoticesService } from "./notices.service";

@Module({
  imports: [
    AuthModule,
    AdminModule,
    TypeOrmModule.forFeature([PopupNotice, PopupNoticeDismissal]),
  ],
  controllers: [NoticesController, AdminNoticesController],
  providers: [NoticesService],
})
export class NoticesModule {}
