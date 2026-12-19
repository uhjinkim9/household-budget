import {Module} from "@nestjs/common";
import {WorkspaceModule} from "../workspaces/workspace.module";
import {LoansController} from "./loans.controller";
@Module({imports: [WorkspaceModule], controllers: [LoansController]})
export class LoansModule {}
