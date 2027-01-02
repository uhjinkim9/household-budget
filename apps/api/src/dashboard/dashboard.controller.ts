import {
  expandMonthlyOccurrences,
  monthlyOccurrences,
} from "../transactions/monthly-occurrences";
import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { InjectRepository } from "@nestjs/typeorm";
import { Between, In, LessThanOrEqual, Repository } from "typeorm";
import {
  BalanceMode,
  Transaction,
  TransactionType,
} from "../entities/transaction.entity";
import {
  PaymentMethod,
  PaymentMethodType,
} from "../entities/payment-method.entity";
import { AuthUser } from "../auth/auth-user.decorator";
import { WorkspaceAccessService } from "../workspaces/workspace-access.service";
import { KoreanBusinessDayService } from "../holidays/korean-business-day.service";
import {
  DashboardBalanceQueryDto,
  DashboardDateRangeQueryDto,
} from "./dto/dashboard-query.dto";

@UseGuards(AuthGuard("jwt"))
@Controller("dashboard")
export class DashboardController {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    @InjectRepository(PaymentMethod)
    private readonly paymentMethods: Repository<PaymentMethod>,
    private readonly access: WorkspaceAccessService,
    private readonly businessDays: KoreanBusinessDayService,
  ) {}

  @Get("balance")
  async balance(
    @AuthUser() user: { id: string },
    @Query() query: DashboardBalanceQueryDto,
  ) {
    const { workspaceId, asOf } = query;
    await this.access.assertViewer(user.id, workspaceId);
    const eligible = { workspaceId };
    const rows = await this.transactions.find({
      where: [
        { ...eligible, date: LessThanOrEqual(asOf) },
        { ...eligible, type: TransactionType.BALANCE, balanceMode: BalanceMode.MONTHLY_RESET },
      ],
      order: { createdAt: "ASC" },
    });
    const methods = await this.paymentMethods.findBy({ workspaceId });
    const methodById = new Map(methods.map((method) => [method.id, method]));
    const creditCards = methods.filter(
      (method) => method.type === PaymentMethodType.CREDIT_CARD,
    );
    let reset: Transaction | undefined;
    let resetAt: string | null = null;
    let nextResetAt: string | null = null;
    for (const row of rows) {
      if (row.type !== TransactionType.BALANCE || row.balanceMode !== BalanceMode.MONTHLY_RESET) continue;
      const occurrence = monthlyOccurrences(row, row.date, asOf).at(-1);
      if (occurrence && (!resetAt || occurrence >= resetAt)) {
        reset = row;
        resetAt = occurrence;
      }
      const [year, month] = (row.date > asOf ? row.date : asOf).split("-").map(Number);
      // Each skipped occurrence can delay the next reset by at most one month.
      const horizon = new Date(Date.UTC(year, month + (row.recurrenceExceptions?.length ?? 0) + 1, 0))
        .toISOString().slice(0, 10);
      const next = monthlyOccurrences(row, asOf, horizon).find((date) => date > asOf);
      if (next && (!nextResetAt || next < nextResetAt)) nextResetAt = next;
    }
    const from = resetAt ?? "0001-01-01";
    const base = reset ? Number(reset.amount) : 0;
    const accumulated = rows
      .filter(
        (row) =>
          row.type === TransactionType.BALANCE &&
          row.balanceMode !== BalanceMode.MONTHLY_RESET &&
          row.date >= from,
      )
      .reduce((sum, row) => sum + Number(row.amount), 0);
    const immediateSpending = new Map<string | null, number>();
    for (const row of rows) {
      if (
        row.type === TransactionType.BALANCE ||
        row.type === TransactionType.INCOME ||
        row.date > asOf
      ) continue;
      const method = row.paymentMethodId
        ? methodById.get(row.paymentMethodId)
        : undefined;
      if (method?.type === PaymentMethodType.CREDIT_CARD) continue;
      let count = row.date >= from ? 1 : 0;
      if (row.recurrenceRule === "MONTHLY") {
        const rollover = resetAt && row.type === TransactionType.FIXED && row.rollToBusinessDay;
        const [year, month] = from.split("-").map(Number);
        const scheduledFrom = rollover
          ? new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10)
          : from;
        const scheduled = monthlyOccurrences(row, scheduledFrom, asOf);
        const dates = rollover
          ? await Promise.all(scheduled.map((date) => this.businessDays.nextBusinessDay(date)))
          : scheduled;
        count = dates.filter((date) => date >= from && date <= asOf).length;
      }
      const amount = Number(row.amount) * count;
      if (!amount) continue;
      const key = method?.id ?? null;
      immediateSpending.set(key, (immediateSpending.get(key) ?? 0) + amount);
    }
    const spendingByPaymentMethod = [...immediateSpending.entries()].map(
      ([paymentMethodId, amount]) => {
        const method = paymentMethodId
          ? methodById.get(paymentMethodId)
          : undefined;
        return {
          paymentMethodId,
          name: method?.name ?? "결제수단 미지정",
          type: method?.type ?? "UNASSIGNED",
          amount,
        };
      },
    );
    const immediateSpent = spendingByPaymentMethod.reduce(
      (sum, item) => sum + item.amount,
      0,
    );
    const checkCardSpent = spendingByPaymentMethod
      .filter((item) => item.type === PaymentMethodType.CHECK_CARD)
      .reduce((sum, item) => sum + item.amount, 0);
    const unassignedSpent = spendingByPaymentMethod
      .filter((item) => item.type === "UNASSIGNED")
      .reduce((sum, item) => sum + item.amount, 0);
    const creditCardIds = new Set(creditCards.map((card) => card.id));
    // 수입은 지출·카드 실적과 섞이지 않게 같은 기간(from~asOf) 기준으로 따로 합산합니다.
    const incomeTotal = await this.sumIncomeInRange(rows, from, asOf);
    const creditCardPrepaid = rows
      .filter(
        (row) =>
          row.type === TransactionType.BALANCE &&
          row.balanceMode !== BalanceMode.MONTHLY_RESET &&
          Boolean(row.paymentMethodId) &&
          creditCardIds.has(row.paymentMethodId!) &&
          Number(row.amount) < 0 &&
          row.date >= from,
      )
      .reduce(
        (sum, row) => sum + Math.abs(Number(row.amount)),
        0,
      );
    return {
      balance: base + accumulated + incomeTotal - immediateSpent,
      mode: reset ? BalanceMode.MONTHLY_RESET : BalanceMode.CUMULATIVE,
      resetAt,
      budgetPeriod: resetAt ? { from: resetAt, nextResetAt } : null,
      breakdown: {
        budgetInput:
          base + accumulated + creditCardPrepaid,
        resetBase: base,
        budgetAdjustments:
          accumulated + creditCardPrepaid,
        incomeTotal,
        checkCardSpent,
        unassignedSpent,
        spendingByPaymentMethod,
        creditCardPaid: 0,
        creditCardGross: 0,
        creditCardPrepaid,
        calculationFrom: resetAt,
      },
    };
  }

  @Get("summary")
  async summary(
    @AuthUser() user: { id: string },
    @Query() query: DashboardDateRangeQueryDto,
  ) {
    const { workspaceId, from, to } = query;
    await this.access.assertViewer(user.id, workspaceId);
    const rows = await this.transactions.find({
      where: [
        {
          workspaceId,
          date: Between(from, to),
        },
        {
          workspaceId,
          date: LessThanOrEqual(to),
          recurrenceRule: "MONTHLY",
        },
      ],
    });
    // 매월 반복되는 정기 지출은 등록일이 조회 기간보다 이전이어도
    // 기간 안에 발생하는 회차를 합산합니다.
    const occurrences = expandMonthlyOccurrences(rows, from, to);
    const methods = await this.paymentMethods.findBy({ workspaceId });
    const spent = occurrences
      .filter(
        (row) =>
          row.type === TransactionType.FIXED || row.type === TransactionType.VARIABLE,
      )
      .reduce((sum, row) => sum + Number(row.amount), 0);
    const fixed = occurrences
      .filter((row) => row.type === TransactionType.FIXED)
      .reduce((sum, row) => sum + Number(row.amount), 0);
    const { balance } = await this.balance(user, { workspaceId, asOf: to });
    const incomeTotal = await this.sumIncomeInRange(rows, from, to);

    const cards = methods
      .filter((method) =>
        [PaymentMethodType.CREDIT_CARD, PaymentMethodType.CHECK_CARD].includes(
          method.type,
        ),
      )
      .map((card) => {
        const used = occurrences
          .filter(
            (row) =>
              row.paymentMethodId === card.id &&
              (row.type === TransactionType.FIXED || row.type === TransactionType.VARIABLE) &&
              !row.isPerformanceExcluded,
          )
          .reduce((sum, row) => sum + Number(row.amount), 0);
        const target = Number(card.targetPerformance);
        return {
          id: card.id,
          name: card.name,
          billingDay: card.billingDay,
          target,
          used,
          progress: target ? Math.min(100, (used / target) * 100) : 0,
        };
      });

    return {
      spent,
      fixed,
      variable: spent - fixed,
      incomeTotal,
      netCashFlow: incomeTotal - spent,
      balance,
      count: occurrences.length,
      cards,
    };
  }

  @Get("next-card-payment-balance")
  async nextCardPaymentBalance(
    @AuthUser() user: { id: string },
    @Query() query: DashboardBalanceQueryDto,
  ) {
    const { workspaceId, asOf } = query;
    await this.access.assertViewer(user.id, workspaceId);
    const cards = await this.paymentMethods.findBy({
      workspaceId,
      type: PaymentMethodType.CREDIT_CARD,
    });
    const paymentDate = await this.nextCreditCardPaymentDate(cards, asOf);
    if (!paymentDate) return null;
    const { balance } = await this.balance(user, { workspaceId, asOf: paymentDate });
    return { paymentDate, balance };
  }

  @Get("category-report")
  async categoryReport(
    @AuthUser() user: { id: string },
    @Query() query: DashboardDateRangeQueryDto,
  ) {
    const { workspaceId, from, to } = query;
    await this.access.assertViewer(user.id, workspaceId);
    const rows = await this.transactions.find({
      where: {
        workspaceId,
        date: LessThanOrEqual(to),
        type: In([TransactionType.FIXED, TransactionType.VARIABLE]),
      },
      relations: { foodItems: true },
    });
    const totals = new Map<string, number>();
    const transactions: Array<{
      id: string;
      title: string;
      category: string;
      type: TransactionType;
      amount: number;
      date: string;
      memo: string | null;
      paymentMethodId: string | null;
    }> = [];
    const foodItemTotals = new Map<
      string,
      { name: string; quantity: number; purchaseCount: number; amount: number }
    >();
    for (const row of rows) {
      const occurrenceDate = row.recurrenceRule === "MONTHLY"
        ? monthlyOccurrences(row, from, to)[0]
        : row.date >= from && row.date <= to ? row.date : undefined;
      if (!occurrenceDate) continue;
      transactions.push({
        id: row.id,
        title: row.title,
        category: row.category,
        type: row.type,
        amount: Number(row.amount),
        date: occurrenceDate,
        memo: row.memo,
        paymentMethodId: row.paymentMethodId,
      });
      totals.set(
        row.category,
        (totals.get(row.category) ?? 0) + Number(row.amount),
      );
      for (const foodItem of row.foodItems ?? []) {
        const name = foodItem.name.trim();
        if (!name) continue;
        const key = name.toLocaleLowerCase("ko-KR");
        const current = foodItemTotals.get(key) ?? {
          name,
          quantity: 0,
          purchaseCount: 0,
          amount: 0,
        };
        current.quantity += Number(foodItem.quantity);
        current.purchaseCount += 1;
        current.amount +=
          Number(foodItem.unitPrice) * Number(foodItem.quantity);
        foodItemTotals.set(key, current);
      }
    }
    const categories = [...totals.entries()]
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
    const total = categories.reduce((sum, item) => sum + item.amount, 0);
    return {
      total,
      categories: categories.map((item) => ({
        ...item,
        percentage: total ? (item.amount / total) * 100 : 0,
      })),
      transactions: transactions.sort(
        (left, right) =>
          left.date.localeCompare(right.date) ||
          left.title.localeCompare(right.title, "ko-KR"),
      ),
      foodItems: [...foodItemTotals.values()].sort(
        (a, b) => b.quantity - a.quantity || b.amount - a.amount,
      ),
    };
  }

  private dateWithClampedDay(year: number, month: number, day: number) {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
  }

  /** 기간(from~to) 안에 발생하는 수입(단건 + 매월 정기 회차)을 합산합니다. */
  private async sumIncomeInRange(rows: Transaction[], from: string, to: string) {
    let total = 0;
    for (const row of rows) {
      if (row.type !== TransactionType.INCOME) continue;
      if (row.recurrenceRule === "MONTHLY") {
        const dates = await this.incomeOccurrenceDates(row, from, to);
        total += Number(row.amount) * dates.length;
      } else if (row.date >= from && row.date <= to) {
        total += Number(row.amount);
      }
    }
    return total;
  }

  private async incomeOccurrenceDates(row: Transaction, from: string, to: string) {
    const scheduleFrom = row.rollToBusinessDay ? this.shiftMonths(from, -2) : from;
    const scheduled = monthlyOccurrences(row, scheduleFrom, to);
    const dates = row.rollToBusinessDay
      ? await Promise.all(
          scheduled.map((date) => this.businessDays.nextBusinessDay(date)),
        )
      : scheduled;
    return dates.filter((date) => date >= from && date <= to);
  }

  private shiftMonths(value: string, offset: number) {
    const [year, month] = value.split("-").map(Number);
    if (!Number.isFinite(year) || year < 2) return value;
    return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
  }

  private async nextCreditCardPaymentDate(
    cards: PaymentMethod[],
    asOf: string,
  ) {
    const [year, month] = asOf.split("-").map(Number);
    const currentIndex = year * 12 + month - 1;
    const dates: string[] = [];
    for (const card of cards) {
      if (!card.billingDay) continue;
      for (const index of [currentIndex - 1, currentIndex, currentIndex + 1]) {
        const paymentYear = Math.floor(index / 12);
        const paymentMonth = (index % 12) + 1;
        const scheduled = this.dateWithClampedDay(
          paymentYear,
          paymentMonth,
          card.billingDay,
        );
        const actual = card.rollToBusinessDay ? await this.businessDays.nextBusinessDay(scheduled) : scheduled;
        if (actual >= asOf) dates.push(actual);
      }
    }
    return dates.sort()[0] ?? null;
  }
}
