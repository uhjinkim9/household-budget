import { Injectable, NotFoundException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { WorkspaceAccessService } from "./workspace-access.service";
import {
  buildTransactionsCsv,
  type ExportTransactionRow,
} from "./workspace-export.util";

const TRANSACTIONS_SQL = `SELECT id, type, amount::float8 AS amount, title, category, memo,
       date::text AS date, payment_method_id AS "paymentMethodId",
       approval_status AS "approvalStatus", recurrence_rule AS "recurrenceRule",
       roll_to_business_day AS "rollToBusinessDay",
       recurrence_stop_date::text AS "recurrenceStopDate",
       savings_plan_id AS "savingsPlanId", balance_mode AS "balanceMode",
       is_performance_excluded AS "isPerformanceExcluded"
FROM transactions
WHERE workspace_id = $1
ORDER BY date ASC, created_at ASC, id ASC`;

@Injectable()
export class WorkspaceExportService {
  constructor(
    private readonly db: DataSource,
    private readonly access: WorkspaceAccessService,
  ) {}

  async exportJson(userId: string, workspaceId: string) {
    await this.access.assertViewer(userId, workspaceId);
    const [workspaceRows, transactions, paymentMethods, savingsPlans, loans] =
      await Promise.all([
        this.db.query("SELECT id, name FROM workspaces WHERE id = $1", [
          workspaceId,
        ]),
        this.db.query(TRANSACTIONS_SQL, [workspaceId]),
        this.db.query(
          `SELECT id, name, type, billing_day AS "billingDay",
                  roll_to_business_day AS "rollToBusinessDay",
                  card_issuer AS "cardIssuer",
                  target_performance::float8 AS "targetPerformance",
                  annual_fee::float8 AS "annualFee"
           FROM payment_methods
           WHERE workspace_id = $1
           ORDER BY created_at ASC`,
          [workspaceId],
        ),
        this.db.query(
          `SELECT id, name, bank, monthly_amount AS "monthlyAmount",
                  transfer_day AS "transferDay",
                  roll_to_business_day AS "rollToBusinessDay",
                  start_date::text AS "startDate", term_years AS "termYears"
           FROM savings_plans
           WHERE workspace_id = $1
           ORDER BY start_date ASC, id ASC`,
          [workspaceId],
        ),
        this.db.query(
          `SELECT l.id, l.name, l.bank, l.owner,
                  l.principal_amount::float8 AS "principalAmount",
                  l.remaining_balance::float8 AS "remainingBalance",
                  l.interest_rate::float8 AS "interestRate",
                  l.rate_type AS "rateType",
                  l.interest_method AS "interestMethod",
                  l.repayment_type AS "repaymentType",
                  l.start_date::text AS "startDate",
                  l.maturity_date::text AS "maturityDate",
                  l.payment_day AS "paymentDay",
                  l.monthly_payment::float8 AS "monthlyPayment",
                  l.early_repayment_fee_rate::float8 AS "earlyRepaymentFeeRate",
                  l.memo, l.grace_end_date::text AS "graceEndDate",
                  (SELECT coalesce(json_agg(json_build_object(
                     'id', p.id, 'date', p.paid_on, 'principal', p.principal, 'interest', p.interest
                   ) ORDER BY p.paid_on DESC), '[]')
                   FROM loan_payments p WHERE p.loan_id = l.id) AS payments
           FROM loans l
           WHERE l.workspace_id = $1
           ORDER BY l.created_at DESC`,
          [workspaceId],
        ),
      ]);
    const workspace = workspaceRows[0];
    if (!workspace)
      throw new NotFoundException("가계를 찾을 수 없습니다.");
    return {
      exportedAt: new Date().toISOString(),
      workspace: { id: workspace.id, name: workspace.name },
      transactions,
      payment_methods: paymentMethods,
      savings_plans: savingsPlans,
      loans,
    };
  }

  async exportTransactionsCsv(userId: string, workspaceId: string) {
    await this.access.assertViewer(userId, workspaceId);
    const transactions: ExportTransactionRow[] = await this.db.query(
      TRANSACTIONS_SQL,
      [workspaceId],
    );
    return buildTransactionsCsv(transactions);
  }
}
