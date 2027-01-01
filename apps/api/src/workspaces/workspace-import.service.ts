import { Injectable } from "@nestjs/common";
import { DataSource, type EntityManager } from "typeorm";
import { recordActivity } from "../admin/record-activity";
import { WorkspaceAccessService } from "./workspace-access.service";
import { WORKSPACE_TRANSACTIONS_SQL } from "./workspace-export.service";
import { EXPORT_FORMAT_VERSION } from "./workspace-export.util";
import {
  loanImportKey,
  parseWorkspaceExportPayload,
  paymentMethodImportKey,
  savingsPlanImportKey,
  transactionImportKey,
  type ImportDailyNote,
  type ImportLoanPayment,
  type ImportPayload,
  type ImportPaymentMethod,
  type ImportSavingsPlan,
  type ImportTransaction,
} from "./workspace-import-payload";

export type ExportImportDomain =
  | "categories"
  | "paymentMethods"
  | "savingsPlans"
  | "loans"
  | "loanPayments"
  | "transactions"
  | "dailyNotes";

export interface ExportImportDomainResult {
  added: number;
  skipped: number;
}

export type ExportImportResults = Record<
  ExportImportDomain,
  ExportImportDomainResult
>;

/** `POST /workspaces/:id/import` 결과. 항목별로 새로 추가한 건수와 건너뛴 건수를 돌려준다. */
export interface ExportImportResult {
  formatVersion: number;
  importedAt: string;
  summary: { added: number; skipped: number };
  results: ExportImportResults;
}

function emptyResults(): ExportImportResults {
  return {
    categories: { added: 0, skipped: 0 },
    paymentMethods: { added: 0, skipped: 0 },
    savingsPlans: { added: 0, skipped: 0 },
    loans: { added: 0, skipped: 0 },
    loanPayments: { added: 0, skipped: 0 },
    transactions: { added: 0, skipped: 0 },
    dailyNotes: { added: 0, skipped: 0 },
  };
}

function enqueue(map: Map<string, string[]>, key: string, id: string) {
  const queue = map.get(key);
  if (queue) queue.push(id);
  else map.set(key, [id]);
}

interface PendingLoanPayments {
  loanId: string;
  payments: ImportLoanPayment[];
}

interface ExistingTransactionRow {
  id: string;
  type: string;
  amount: number;
  title: string;
  category: string;
  memo: string | null;
  date: string;
  paymentMethodId: string | null;
  approvalStatus: string;
  recurrenceRule: string | null;
  rollToBusinessDay: boolean;
  recurrenceStopDate: string | null;
  savingsPlanId: string | null;
  recurrenceExceptions: string[] | null;
  balanceMode: string | null;
  isPerformanceExcluded: boolean;
  foodItems: Array<{
    name: string;
    unitPrice: number;
    quantity: number;
    expirationDate: string | null;
  }> | null;
}

@Injectable()
export class WorkspaceImportService {
  constructor(
    private readonly db: DataSource,
    private readonly access: WorkspaceAccessService,
  ) {}

  /**
   * 로그인한 사용자가 편집 권한을 가진 가계로 내보내기 JSON을 가져온다.
   * - 편집 권한(OWNER·MEMBER)만 허용하고 조회자·타 가계는 403으로 거절한다.
   * - 이미 있는 항목은 내용이 같은 것끼리 짝지어 건너뛰고 새 항목만 추가한다(멱등).
   * - 검증에 실패하면 아무것도 저장하지 않으며, 모든 저장은 한 트랜잭션에서 처리한다.
   */
  async importWorkspace(
    userId: string,
    workspaceId: string,
    rawPayload: unknown,
  ): Promise<ExportImportResult> {
    await this.access.assertEditor(userId, workspaceId);
    const payload = parseWorkspaceExportPayload(rawPayload);
    const results = emptyResults();

    await this.db.transaction(async (manager) => {
      await this.importCategories(manager, workspaceId, payload, results);
      const paymentMethodIds = await this.importPaymentMethods(
        manager,
        workspaceId,
        payload.paymentMethods,
        results,
      );
      const savingsPlanIds = await this.importSavingsPlans(
        manager,
        workspaceId,
        payload.savingsPlans,
        results,
      );
      const pendingLoanPayments = await this.importLoans(
        manager,
        workspaceId,
        payload,
        results,
      );
      const transactionIds = await this.importTransactions(
        manager,
        workspaceId,
        payload.transactions,
        paymentMethodIds,
        savingsPlanIds,
        results,
      );
      await this.importLoanPayments(
        manager,
        pendingLoanPayments,
        transactionIds,
        results,
      );
      await this.importDailyNotes(
        manager,
        workspaceId,
        userId,
        payload.dailyNotes,
        results,
      );
      const added = Object.values(results).reduce(
        (total, domain) => total + domain.added,
        0,
      );
      if (added > 0) await recordActivity(manager, userId);
    });

    const summary = Object.values(results).reduce(
      (total, domain) => ({
        added: total.added + domain.added,
        skipped: total.skipped + domain.skipped,
      }),
      { added: 0, skipped: 0 },
    );

    return {
      formatVersion: EXPORT_FORMAT_VERSION,
      importedAt: new Date().toISOString(),
      summary,
      results,
    };
  }

  private async importCategories(
    manager: EntityManager,
    workspaceId: string,
    payload: ImportPayload,
    results: ExportImportResults,
  ) {
    if (!payload.categories.length) return;
    const existing: Array<{ name: string; sortOrder: number | null }> =
      await manager.query(
        `SELECT name, max(sort_order) AS "sortOrder"
         FROM workspace_categories WHERE workspace_id = $1 GROUP BY name`,
        [workspaceId],
      );
    const names = new Set(existing.map((row) => row.name.trim()));
    let nextSortOrder =
      existing.reduce(
        (max, row) => Math.max(max, row.sortOrder ?? -1),
        -1,
      ) + 1;
    for (const category of payload.categories) {
      if (names.has(category.name)) {
        results.categories.skipped += 1;
        continue;
      }
      names.add(category.name);
      await manager.query(
        `INSERT INTO workspace_categories (workspace_id, name, color, sort_order, is_active)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          workspaceId,
          category.name,
          category.color,
          nextSortOrder,
          category.isActive,
        ],
      );
      nextSortOrder += 1;
      results.categories.added += 1;
    }
  }

  private async importPaymentMethods(
    manager: EntityManager,
    workspaceId: string,
    items: ImportPaymentMethod[],
    results: ExportImportResults,
  ): Promise<Map<string, string>> {
    const idMap = new Map<string, string>();
    if (!items.length) return idMap;
    const existing: Array<{ id: string; name: string; type: string }> =
      await manager.query(
        `SELECT id, name, type FROM payment_methods
         WHERE workspace_id = $1 ORDER BY created_at ASC, id ASC`,
        [workspaceId],
      );
    const queues = new Map<string, string[]>();
    for (const row of existing)
      enqueue(queues, paymentMethodImportKey(row.type, row.name), row.id);
    for (const item of items) {
      const reused = queues
        .get(paymentMethodImportKey(item.type, item.name))
        ?.shift();
      if (reused) {
        idMap.set(item.id, reused);
        results.paymentMethods.skipped += 1;
        continue;
      }
      const [inserted]: Array<{ id: string }> = await manager.query(
        `INSERT INTO payment_methods
           (workspace_id, name, type, billing_day, roll_to_business_day,
            target_performance, card_issuer, annual_fee)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          workspaceId,
          item.name,
          item.type,
          item.billingDay,
          item.rollToBusinessDay,
          item.targetPerformance,
          item.cardIssuer,
          item.annualFee,
        ],
      );
      idMap.set(item.id, inserted.id);
      results.paymentMethods.added += 1;
    }
    return idMap;
  }

  private async importSavingsPlans(
    manager: EntityManager,
    workspaceId: string,
    items: ImportSavingsPlan[],
    results: ExportImportResults,
  ): Promise<Map<string, string>> {
    const idMap = new Map<string, string>();
    if (!items.length) return idMap;
    const existing: Array<{
      id: string;
      name: string;
      bank: string;
      monthlyAmount: number;
      transferDay: number;
      rollToBusinessDay: boolean;
      startDate: string;
      termYears: number;
    }> = await manager.query(
      `SELECT id, name, bank, monthly_amount AS "monthlyAmount",
              transfer_day AS "transferDay",
              roll_to_business_day AS "rollToBusinessDay",
              start_date::text AS "startDate", term_years AS "termYears"
       FROM savings_plans WHERE workspace_id = $1
       ORDER BY start_date ASC, id ASC`,
      [workspaceId],
    );
    const queues = new Map<string, string[]>();
    for (const row of existing)
      enqueue(queues, savingsPlanImportKey(row), row.id);
    for (const item of items) {
      const reused = queues.get(savingsPlanImportKey(item))?.shift();
      if (reused) {
        idMap.set(item.id, reused);
        results.savingsPlans.skipped += 1;
        continue;
      }
      const [inserted]: Array<{ id: string }> = await manager.query(
        `INSERT INTO savings_plans
           (workspace_id, name, bank, monthly_amount, transfer_day,
            roll_to_business_day, start_date, term_years)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          workspaceId,
          item.name,
          item.bank,
          item.monthlyAmount,
          item.transferDay,
          item.rollToBusinessDay,
          item.startDate,
          item.termYears,
        ],
      );
      idMap.set(item.id, inserted.id);
      results.savingsPlans.added += 1;
    }
    return idMap;
  }

  private async importLoans(
    manager: EntityManager,
    workspaceId: string,
    payload: ImportPayload,
    results: ExportImportResults,
  ): Promise<PendingLoanPayments[]> {
    const pending: PendingLoanPayments[] = [];
    if (!payload.loans.length) return pending;
    const existing: Array<{
      name: string;
      bank: string;
      principalAmount: number;
      startDate: string | null;
      maturityDate: string | null;
    }> = await manager.query(
      `SELECT name, bank, principal_amount::float8 AS "principalAmount",
              start_date::text AS "startDate",
              maturity_date::text AS "maturityDate"
       FROM loans WHERE workspace_id = $1`,
      [workspaceId],
    );
    const existingKeys = new Map<string, number>();
    for (const row of existing)
      existingKeys.set(
        loanImportKey(row),
        (existingKeys.get(loanImportKey(row)) ?? 0) + 1,
      );
    for (const loan of payload.loans) {
      const key = loanImportKey(loan);
      const remaining = existingKeys.get(key) ?? 0;
      if (remaining > 0) {
        // 같은 대출이 여러 건이면 기존 건수만큼만 건너뛴다.
        existingKeys.set(key, remaining - 1);
        results.loans.skipped += 1;
        results.loanPayments.skipped += loan.payments.length;
        continue;
      }
      const [inserted]: Array<{ id: string }> = await manager.query(
        `INSERT INTO loans
           (workspace_id, name, bank, owner, principal_amount, remaining_balance,
            interest_rate, rate_type, interest_method, repayment_type,
            start_date, maturity_date, payment_day, monthly_payment,
            early_repayment_fee_rate, memo, grace_end_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING id`,
        [
          workspaceId,
          loan.name,
          loan.bank,
          loan.owner,
          loan.principalAmount,
          loan.remainingBalance,
          loan.interestRate,
          loan.rateType,
          loan.interestMethod,
          loan.repaymentType,
          loan.startDate,
          loan.maturityDate,
          loan.paymentDay,
          loan.monthlyPayment,
          loan.earlyRepaymentFeeRate,
          loan.memo,
          loan.graceEndDate,
        ],
      );
      results.loans.added += 1;
      if (loan.payments.length)
        pending.push({ loanId: inserted.id, payments: loan.payments });
    }
    return pending;
  }

  private async importTransactions(
    manager: EntityManager,
    workspaceId: string,
    items: ImportTransaction[],
    paymentMethodIds: Map<string, string>,
    savingsPlanIds: Map<string, string>,
    results: ExportImportResults,
  ): Promise<Map<string, string>> {
    const idMap = new Map<string, string>();
    if (!items.length) return idMap;
    const existing: ExistingTransactionRow[] = await manager.query(
      WORKSPACE_TRANSACTIONS_SQL,
      [workspaceId],
    );
    const queues = new Map<string, string[]>();
    for (const row of existing)
      enqueue(queues, transactionImportKey(row), row.id);

    for (const item of items) {
      const paymentMethodId = item.paymentMethodId
        ? paymentMethodIds.get(item.paymentMethodId) ?? null
        : null;
      const savingsPlanId = item.savingsPlanId
        ? savingsPlanIds.get(item.savingsPlanId) ?? null
        : null;
      const key = transactionImportKey({
        ...item,
        paymentMethodId,
        savingsPlanId,
      });
      const reused = queues.get(key)?.shift();
      if (reused) {
        idMap.set(item.id, reused);
        results.transactions.skipped += 1;
        continue;
      }
      const [inserted]: Array<{ id: string }> = await manager.query(
        `INSERT INTO transactions
           (workspace_id, payment_method_id, type, amount, title, category,
            memo, date, recurrence_rule, roll_to_business_day,
            recurrence_stop_date, savings_plan_id, recurrence_exceptions,
            balance_mode, is_performance_excluded, approval_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING id`,
        [
          workspaceId,
          paymentMethodId,
          item.type,
          item.amount,
          item.title,
          item.category,
          item.memo,
          item.date,
          item.recurrenceRule,
          item.rollToBusinessDay,
          item.recurrenceStopDate,
          savingsPlanId,
          item.recurrenceExceptions,
          item.balanceMode,
          item.isPerformanceExcluded,
          item.approvalStatus,
        ],
      );
      for (const food of item.foodItems) {
        await manager.query(
          `INSERT INTO transaction_food_items
             (transaction_id, name, unit_price, quantity, expiration_date)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            inserted.id,
            food.name,
            food.unitPrice,
            food.quantity,
            food.expirationDate,
          ],
        );
      }
      idMap.set(item.id, inserted.id);
      results.transactions.added += 1;
    }
    return idMap;
  }

  private async importLoanPayments(
    manager: EntityManager,
    pending: PendingLoanPayments[],
    transactionIds: Map<string, string>,
    results: ExportImportResults,
  ) {
    for (const { loanId, payments } of pending) {
      for (const payment of payments) {
        const transactionId = payment.transactionId
          ? transactionIds.get(payment.transactionId) ?? null
          : null;
        await manager.query(
          `INSERT INTO loan_payments
             (loan_id, principal, interest, paid_on, transaction_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [loanId, payment.principal, payment.interest, payment.date, transactionId],
        );
        results.loanPayments.added += 1;
      }
    }
  }

  private async importDailyNotes(
    manager: EntityManager,
    workspaceId: string,
    userId: string,
    notes: ImportDailyNote[],
    results: ExportImportResults,
  ) {
    if (!notes.length) return;
    const existing: Array<{ date: string }> = await manager.query(
      `SELECT date::text AS date FROM daily_notes WHERE workspace_id = $1`,
      [workspaceId],
    );
    const dates = new Set(existing.map((row) => row.date));
    for (const note of notes) {
      if (dates.has(note.date)) {
        results.dailyNotes.skipped += 1;
        continue;
      }
      dates.add(note.date);
      await manager.query(
        `INSERT INTO daily_notes (workspace_id, date, content, created_by)
         VALUES ($1, $2, $3, $4)`,
        [workspaceId, note.date, note.content, userId],
      );
      results.dailyNotes.added += 1;
    }
  }
}
