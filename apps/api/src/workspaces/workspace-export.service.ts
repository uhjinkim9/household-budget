import { Injectable, NotFoundException } from "@nestjs/common";
import { DataSource } from "typeorm";
import { WorkspaceAccessService } from "./workspace-access.service";
import {
  buildTransactionsCsv,
  EXPORT_FORMAT_VERSION,
  type ExportTransactionRow,
} from "./workspace-export.util";

/**
 * 가계의 거래 내역을 내보내기·가져오기 양쪽에서 같은 모양으로 읽는다.
 * 외부 금융 연동 식별자(external_transaction_id, raw_data)는 다른 서비스의
 * 식별자라 내보내지 않는다.
 */
export const WORKSPACE_TRANSACTIONS_SQL = `SELECT t.id, t.type, t.amount::float8 AS amount,
       t.title, t.category, t.memo, t.date::text AS date,
       t.payment_method_id AS "paymentMethodId",
       t.approval_status AS "approvalStatus",
       t.recurrence_rule AS "recurrenceRule",
       t.roll_to_business_day AS "rollToBusinessDay",
       t.recurrence_stop_date::text AS "recurrenceStopDate",
       t.savings_plan_id AS "savingsPlanId",
       t.balance_mode AS "balanceMode",
       t.is_performance_excluded AS "isPerformanceExcluded",
       coalesce(t.recurrence_exceptions, '{}') AS "recurrenceExceptions",
       (SELECT coalesce(json_agg(json_build_object(
            'name', f.name, 'unitPrice', f.unit_price::float8,
            'quantity', f.quantity, 'expirationDate', f.expiration_date::text
          ) ORDER BY f.created_at ASC, f.id ASC), '[]')
          FROM transaction_food_items f WHERE f.transaction_id = t.id) AS "foodItems"
FROM transactions t
WHERE t.workspace_id = $1
ORDER BY t.date ASC, t.created_at ASC, t.id ASC`;

@Injectable()
export class WorkspaceExportService {
  constructor(
    private readonly db: DataSource,
    private readonly access: WorkspaceAccessService,
  ) {}

  async exportJson(userId: string, workspaceId: string) {
    await this.access.assertViewer(userId, workspaceId);
    const [
      workspaceRows,
      categories,
      transactions,
      paymentMethods,
      savingsPlans,
      loans,
      dailyNotes,
    ] = await Promise.all([
      this.db.query("SELECT id, name FROM workspaces WHERE id = $1", [
        workspaceId,
      ]),
      this.db.query(
        `SELECT name, color, sort_order AS "sortOrder", is_active AS "isActive"
         FROM workspace_categories
         WHERE workspace_id = $1
         ORDER BY sort_order ASC, created_at ASC, name ASC`,
        [workspaceId],
      ),
      this.db.query(WORKSPACE_TRANSACTIONS_SQL, [workspaceId]),
      this.db.query(
        `SELECT id, name, type, billing_day AS "billingDay",
                roll_to_business_day AS "rollToBusinessDay",
                card_issuer AS "cardIssuer",
                target_performance::float8 AS "targetPerformance",
                annual_fee::float8 AS "annualFee"
         FROM payment_methods
         WHERE workspace_id = $1
         ORDER BY created_at ASC, id ASC`,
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
                   'id', p.id, 'date', p.paid_on, 'principal', p.principal,
                   'interest', p.interest, 'transactionId', p.transaction_id
                 ) ORDER BY p.paid_on DESC, p.id ASC), '[]')
                   FROM loan_payments p WHERE p.loan_id = l.id) AS payments
         FROM loans l
         WHERE l.workspace_id = $1
         ORDER BY l.created_at DESC, l.id ASC`,
        [workspaceId],
      ),
      this.db.query(
        `SELECT date::text AS date, content
         FROM daily_notes
         WHERE workspace_id = $1
         ORDER BY date ASC`,
        [workspaceId],
      ),
    ]);
    const workspace = workspaceRows[0];
    if (!workspace)
      throw new NotFoundException("가계를 찾을 수 없습니다.");
    return {
      formatVersion: EXPORT_FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      workspace: { name: workspace.name },
      categories,
      transactions,
      payment_methods: paymentMethods,
      savings_plans: savingsPlans,
      loans,
      daily_notes: dailyNotes,
    };
  }

  async exportTransactionsCsv(userId: string, workspaceId: string) {
    await this.access.assertViewer(userId, workspaceId);
    const transactions: ExportTransactionRow[] = await this.db.query(
      WORKSPACE_TRANSACTIONS_SQL,
      [workspaceId],
    );
    return buildTransactionsCsv(transactions);
  }
}
