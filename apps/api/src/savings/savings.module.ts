import { Module } from "@nestjs/common";
import { WorkspaceModule } from "../workspaces/workspace.module";
import { SavingsController } from "./savings.controller";
import { HolidayModule } from "../holidays/holiday.module";

@Module({ imports: [WorkspaceModule, HolidayModule], controllers: [SavingsController] })
export class SavingsModule {}
