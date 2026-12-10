import { Module } from "@nestjs/common";
import { AccessHistoryController } from "./access-history.controller";
import { AccessHistoryService } from "./access-history.service";
import { AccountDormancyScheduler } from "./account-dormancy.scheduler";

@Module({
  controllers: [AccessHistoryController],
  providers: [AccessHistoryService, AccountDormancyScheduler],
  exports: [AccessHistoryService],
})
export class AccessHistoryModule {}
