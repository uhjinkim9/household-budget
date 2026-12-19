import { IsDateString, IsUUID, Matches } from "class-validator";

const DATE_ONLY_PATTERN = /^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export class DashboardBalanceQueryDto {
  @IsUUID()
  workspaceId!: string;

  @Matches(DATE_ONLY_PATTERN)
  @IsDateString({ strict: true })
  asOf!: string;
}

export class DashboardDateRangeQueryDto {
  @IsUUID()
  workspaceId!: string;

  @Matches(DATE_ONLY_PATTERN)
  @IsDateString({ strict: true })
  from!: string;

  @Matches(DATE_ONLY_PATTERN)
  @IsDateString({ strict: true })
  to!: string;
}
