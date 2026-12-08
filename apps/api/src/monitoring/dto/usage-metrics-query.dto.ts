import { IsDateString, IsOptional, IsString, Matches } from "class-validator";

export class UsageMetricsQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^(?:[1-9]|[1-8][0-9]|90)$/)
  days?: string;

  @IsOptional()
  @IsString()
  @Matches(/^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  @IsDateString({ strict: true })
  to?: string;
}
