import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get,
  NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Transform } from "class-transformer";
import { IsBoolean, IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { DataSource } from "typeorm";
import { AuthUser } from "../auth/auth-user.decorator";
import { recordActivity } from "../monitoring/record-activity";
import { WorkspaceAccessService } from "../workspaces/workspace-access.service";
import { KoreanBusinessDayService } from "../holidays/korean-business-day.service";

class SavingsPlanDto {
  @Transform(({ value }) => typeof value === "string" ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(100)
  name!: string;

  @Transform(({ value }) => typeof value === "string" ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(100)
  bank!: string;

  @IsInt() @Min(1) @Max(2147483647)
  monthlyAmount!: number;

  @IsInt() @Min(1) @Max(31)
  transferDay!: number;

  @IsOptional() @IsBoolean()
  rollToBusinessDay?: boolean;

  @Matches(/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/)
  @IsDateString({ strict: true })
  startDate!: string;

  @IsInt() @Min(1) @Max(50)
  termYears!: number;
}

@UseGuards(AuthGuard("jwt"))
@Controller("savings")
export class SavingsController {
  constructor(
    private readonly db: DataSource,
    private readonly access: WorkspaceAccessService,
    private readonly businessDays: KoreanBusinessDayService,
  ) {}

  @Get()
  async list(@AuthUser() user: { id: string }, @Query("workspaceId", ParseUUIDPipe) workspaceId: string) {
    await this.access.assertEditor(user.id, workspaceId);
    const plans: { startDate: string; maturityDate: string; transferDay: number; rollToBusinessDay: boolean; today: string }[] = await this.db.query(
      `SELECT p.id, p.name, p.bank, p.monthly_amount AS "monthlyAmount",
              p.transfer_day AS "transferDay", p.start_date::text AS "startDate",
              p.roll_to_business_day AS "rollToBusinessDay",
              ((now() AT TIME ZONE 'Asia/Seoul')::date)::text AS today,
              p.term_years AS "termYears",
              (p.start_date + make_interval(years => p.term_years))::date::text AS "maturityDate",
              (p.monthly_amount::bigint * p.term_years * 12)::text AS "plannedAmount",
              payments.total::text AS "paidAmount", payments.count AS "paymentCount"
       FROM savings_plans p
       CROSS JOIN LATERAL (
         SELECT COALESCE(sum(t.amount), 0) AS total, count(*)::int AS count
         FROM transactions t
         WHERE t.workspace_id = p.workspace_id AND t.savings_plan_id = p.id
           AND t.approval_status = 'APPROVED'
           AND (t.recurrence_stop_date IS NULL OR t.date < t.recurrence_stop_date)
           AND NOT (t.date::text = ANY(t.recurrence_exceptions))
       ) payments
       WHERE p.workspace_id = $1 ORDER BY p.start_date DESC, p.id`,
      [workspaceId],
    );
    return Promise.all(plans.map(async ({ today, ...plan }) => ({
      ...plan,
      nextTransferDate: await this.nextTransferDate(plan, today),
    })));
  }

  private async nextTransferDate(
    plan: { startDate: string; maturityDate: string; transferDay: number; rollToBusinessDay: boolean },
    today: string,
  ) {
    const reference = today > plan.startDate ? today : plan.startDate;
    const [year, month] = reference.split("-").map(Number);
    for (const offset of [-1, 0, 1]) {
      const lastDay = new Date(Date.UTC(year, month + offset, 0));
      const scheduled = `${lastDay.toISOString().slice(0, 7)}-${String(Math.min(lastDay.getUTCDate(), plan.transferDay)).padStart(2, "0")}`;
      if (scheduled < plan.startDate || scheduled > plan.maturityDate) continue;
      const actual = plan.rollToBusinessDay ? await this.businessDays.nextBusinessDay(scheduled) : scheduled;
      if (actual >= today) return actual;
    }
    return null;
  }

  @Post()
  create(@AuthUser() user: { id: string }, @Query("workspaceId", ParseUUIDPipe) workspaceId: string, @Body() dto: SavingsPlanDto) {
    return this.save(user.id, workspaceId, dto);
  }

  @Patch(":id")
  update(@AuthUser() user: { id: string }, @Param("id", ParseUUIDPipe) id: string,
    @Query("workspaceId", ParseUUIDPipe) workspaceId: string, @Body() dto: SavingsPlanDto) {
    return this.save(user.id, workspaceId, dto, id);
  }

  private async save(userId: string, workspaceId: string, dto: SavingsPlanDto, id?: string) {
    await this.access.assertEditor(userId, workspaceId);
    if (Number(dto.startDate.slice(0, 4)) + dto.termYears > 9999)
      throw new BadRequestException("만기일이 지원 범위를 벗어납니다.");
    return this.db.transaction(async (manager) => {
      const params = [workspaceId, dto.name, dto.bank, dto.monthlyAmount, dto.transferDay, dto.startDate, dto.termYears, dto.rollToBusinessDay ?? null];
      const rows = await manager.query(id
        ? `WITH saved AS (UPDATE savings_plans SET name=$2, bank=$3, monthly_amount=$4,
             transfer_day=$5, start_date=$6, term_years=$7, roll_to_business_day=COALESCE($8, roll_to_business_day)
             WHERE workspace_id=$1 AND id=$9 RETURNING id)
           SELECT id FROM saved`
        : `INSERT INTO savings_plans (workspace_id, name, bank, monthly_amount, transfer_day, start_date, term_years, roll_to_business_day)
           VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8,false)) RETURNING id`, id ? [...params, id] : params);
      if (!rows.length) throw new NotFoundException();
      await recordActivity(manager, userId);
      return rows[0] as { id: string };
    });
  }

  @Delete(":id")
  async remove(@AuthUser() user: { id: string }, @Param("id", ParseUUIDPipe) id: string,
    @Query("workspaceId", ParseUUIDPipe) workspaceId: string) {
    await this.access.assertEditor(user.id, workspaceId);
    try {
      const rows = await this.db.query(
        `WITH removed AS (DELETE FROM savings_plans WHERE workspace_id=$1 AND id=$2 RETURNING id)
         SELECT id FROM removed`, [workspaceId, id]);
      if (!rows.length) throw new NotFoundException();
      return { id };
    } catch (error) {
      if ((error as { driverError?: { code?: string } }).driverError?.code === "23503")
        throw new ConflictException("연결된 지출이 있어 삭제할 수 없어요. 지출에서 연결을 먼저 해제해주세요.");
      throw error;
    }
  }
}
