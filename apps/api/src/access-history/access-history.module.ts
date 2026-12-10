import { Module } from "@nestjs/common";
import { AccessHistoryController } from "./access-history.controller";
import { AccessHistoryService } from "./access-history.service";
import { AccountDormancyService } from "./account-dormancy.service";
import { AccountDormancyController } from "./account-dormancy.controller";

@Module({
  controllers: [AccessHistoryController, AccountDormancyController],
  providers: [AccessHistoryService, AccountDormancyService],
  exports: [AccessHistoryService],
})
export class AccessHistoryModule {}
