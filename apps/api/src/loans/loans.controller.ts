import {
    BadRequestException,
    Body,
    ConflictException,
    Controller,
    Delete,
    Get,
    NotFoundException,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
    Query,
    UseGuards,
} from "@nestjs/common";
import {AuthGuard} from "@nestjs/passport";
import {Transform} from "class-transformer";
import {
    IsBoolean,
    IsDateString,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsString,
    Matches,
    Max,
    MaxLength,
    Min,
    IsIn,
    IsNumber,
    ValidateIf,
    ValidateBy,
} from "class-validator";
import {DataSource} from "typeorm";
import {AuthUser} from "../auth/auth-user.decorator";
import {recordActivity} from "../monitoring/record-activity";
import {WorkspaceAccessService} from "../workspaces/workspace-access.service";

const datePattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;
const limit = 9999999999999;
export class LoanDto {
    @Transform(({value}) => (typeof value === "string" ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    name!: string;
    @Transform(({value}) => (typeof value === "string" ? value.trim() : value))
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    bank!: string;
    @IsOptional() @IsString() @MaxLength(50) owner?: string;
    @IsInt() @Min(1) @Max(limit) principalAmount!: number;
    @ValidateBy(
        {
            name: "withinPrincipal",
            validator: {
                validate: (value, args) =>
                    value <= (args!.object as LoanDto).principalAmount,
            },
        },
        {message: "잔액은 최초 원금 또는 한도를 초과할 수 없어요."},
    )
    @IsInt()
    @Min(0)
    remainingBalance!: number;
    @IsNumber({maxDecimalPlaces: 2}) @Min(0) @Max(100) interestRate!: number;
    @IsIn(["FIXED", "VARIABLE"]) rateType!: string;
    @IsOptional() @IsIn(["SIMPLE", "COMPOUND"]) interestMethod?: string;
    @IsIn([
        "EQUAL_PRINCIPAL_AND_INTEREST",
        "EQUAL_PRINCIPAL",
        "BULLET",
        "CREDIT_LINE",
    ])
    repaymentType!: string;
    @IsOptional()
    @Matches(datePattern)
    @IsDateString({strict: true})
    startDate?: string;
    @ValidateIf((_, value) => value !== null)
    @Matches(datePattern) @IsDateString({strict: true}) maturityDate!: string | null;
    @IsOptional()
    @Matches(datePattern)
    @IsDateString({strict: true})
    graceEndDate?: string;
    @ValidateIf((_, value) => value !== null)
    @IsInt() @Min(1) @Max(31) paymentDay!: number | null;
    @IsOptional() @IsInt() @Min(0) @Max(limit) monthlyPayment?: number;
    @IsOptional()
    @IsNumber({maxDecimalPlaces: 2})
    @Min(0)
    @Max(100)
    earlyRepaymentFeeRate?: number;
    @IsOptional() @IsString() @MaxLength(500) memo?: string;
}
export class UpdateLoanDto extends LoanDto {
    @IsInt() @Min(1) version!: number;
}
export class PaymentDto {
    @IsInt() @Min(0) @Max(limit) principal!: number;
    @IsInt() @Min(0) @Max(limit) interest!: number;
    @IsBoolean() expense!: boolean;
    @IsInt() @Min(1) version!: number;
}
@UseGuards(AuthGuard("jwt"))
@Controller("loans")
export class LoansController {
    constructor(
        private readonly db: DataSource,
        private readonly access: WorkspaceAccessService,
    ) {}
    @Get()
    async list(
        @AuthUser() user: {id: string},
        @Query("workspaceId", ParseUUIDPipe) workspace: string,
    ) {
        await this.access.assertViewer(user.id, workspace);
        return this.db.query(
            `SELECT id,version,
 name AS "name",
 bank AS "bank",
 owner AS "owner",
 principal_amount::float8 AS "principalAmount",
 remaining_balance::float8 AS "remainingBalance",
 interest_rate::float8 AS "interestRate",
 rate_type AS "rateType",
 interest_method AS "interestMethod",
 repayment_type AS "repaymentType",
 start_date::text AS "startDate",
 maturity_date::text AS "maturityDate",
 payment_day AS "paymentDay",
 monthly_payment::float8 AS "monthlyPayment",
 early_repayment_fee_rate::float8 AS "earlyRepaymentFeeRate",
 memo AS "memo",
 grace_end_date::text AS "graceEndDate",
 (SELECT coalesce(json_agg(json_build_object('id',p.id,'date',paid_on,'principal',principal,'interest',interest) ORDER BY paid_on DESC),'[]') FROM loan_payments p WHERE p.loan_id=l.id) payments
 FROM loans l WHERE workspace_id=$1 ORDER BY created_at DESC`,
            [workspace],
        );
    }
    @Post()
    create(
        @AuthUser() user: {id: string},
        @Query("workspaceId", ParseUUIDPipe) workspace: string,
        @Body() dto: LoanDto,
    ) {
        return this.save(user.id, workspace, dto);
    }
    @Patch(":id")
    update(
        @AuthUser() user: {id: string},
        @Query("workspaceId", ParseUUIDPipe) workspace: string,
        @Body() dto: UpdateLoanDto,
        @Param("id", ParseUUIDPipe) id: string,
    ) {
        return this.save(user.id, workspace, dto, id, dto.version);
    }
    private async save(
        user: string,
        workspace: string,
        dto: LoanDto,
        id?: string,
        version?: number,
    ) {
        await this.access.assertEditor(user, workspace);
        if (
            (dto.maturityDate && dto.startDate && dto.startDate > dto.maturityDate) ||
            (dto.graceEndDate &&
                ((dto.maturityDate && dto.graceEndDate > dto.maturityDate) ||
                    dto.graceEndDate < (dto.startDate ?? "")))
        )
            throw new BadRequestException(
                "실행일, 거치 종료일, 만기일 순서를 확인하세요.",
            );
        return this.db.transaction(async (m) => {
            const values = [
                workspace,
                dto.name,
                dto.bank,
                dto.owner,
                dto.principalAmount,
                dto.remainingBalance,
                dto.interestRate,
                dto.rateType,
                dto.interestMethod ?? "SIMPLE",
                dto.repaymentType,
                dto.startDate,
                dto.maturityDate,
                dto.paymentDay,
                dto.monthlyPayment,
                dto.earlyRepaymentFeeRate,
                dto.memo,
                dto.graceEndDate,
            ];
            const [row] = await m.query(
                id
                    ? `WITH updated AS (UPDATE loans SET name=$2,bank=$3,owner=$4,principal_amount=$5,remaining_balance=$6,interest_rate=$7,rate_type=$8,interest_method=$9,repayment_type=$10,start_date=$11,maturity_date=$12,payment_day=$13,monthly_payment=$14,early_repayment_fee_rate=$15,memo=$16,grace_end_date=$17,version=version+1 WHERE workspace_id=$1 AND id=$18 AND version=$19 RETURNING id) SELECT * FROM updated`
                    : `INSERT INTO loans(workspace_id,name,bank,owner,principal_amount,remaining_balance,interest_rate,rate_type,interest_method,repayment_type,start_date,maturity_date,payment_day,monthly_payment,early_repayment_fee_rate,memo,grace_end_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
                id ? [...values, id, version] : values,
            );
            if (!row)
                throw new ConflictException(
                    "대출이 변경됐어요. 새로고침 후 다시 시도하세요.",
                );
            await recordActivity(m, user);
            return row;
        });
    }
    @Post(":id/payments")
    async pay(
        @AuthUser() user: {id: string},
        @Query("workspaceId", ParseUUIDPipe) workspace: string,
        @Param("id", ParseUUIDPipe) id: string,
        @Body() dto: PaymentDto,
    ) {
        await this.access.assertEditor(user.id, workspace);
        const {principal, interest, expense, version} = dto;
        const total = principal + interest;
        if (!total || (expense && total > limit))
            throw new BadRequestException("납입 금액을 확인하세요.");
        return this.db.transaction(async (m) => {
            const [loan] = await m.query(
                `WITH paid AS (UPDATE loans SET remaining_balance=remaining_balance-$3,version=version+1
 WHERE workspace_id=$1 AND id=$2 AND ($3 = 0 OR remaining_balance >= $3) AND version=$4 RETURNING name)
 SELECT name,(now() AT TIME ZONE 'Asia/Seoul')::date::text AS today FROM paid`,
                [workspace, id, principal, version],
            );
            if (!loan)
                throw new ConflictException(
                    "대출 잔액이 변경됐거나 납입 원금이 잔액을 초과해요.",
                );
            const [tx] = expense
                ? await m.query(
                      `INSERT INTO transactions(workspace_id,type,amount,title,category,memo,date)
 VALUES($1,'VARIABLE',$2,$3,'대출상환',$4,$5) RETURNING id`,
                      [
                          workspace,
                          total,
                          loan.name + " 상환",
                          `원금 ${principal}원 · 이자 ${interest}원`,
                          loan.today,
                      ],
                  )
                : [];
            const [payment] = await m.query(
                "INSERT INTO loan_payments(loan_id,principal,interest,paid_on,transaction_id) VALUES($1,$2,$3,$4,$5) RETURNING id",
                [id, principal, interest, loan.today, tx?.id],
            );
            await recordActivity(m, user.id);
            return payment;
        });
    }
    @Delete(":id")
    async remove(
        @AuthUser() user: {id: string},
        @Query("workspaceId", ParseUUIDPipe) workspace: string,
        @Param("id", ParseUUIDPipe) id: string,
    ) {
        await this.access.assertEditor(user.id, workspace);
        return this.db.transaction(async (m) => {
            const [row] = await m.query(
                "WITH removed AS (DELETE FROM loans WHERE workspace_id=$1 AND id=$2 RETURNING id) SELECT * FROM removed",
                [workspace, id],
            );
            if (!row) throw new NotFoundException();
            await recordActivity(m, user.id);
            return row;
        });
    }
}
