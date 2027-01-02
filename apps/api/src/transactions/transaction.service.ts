import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Between, DataSource, type EntityManager, LessThanOrEqual, Not, Repository } from "typeorm";
import { Transaction, TransactionType } from "../entities/transaction.entity";
import { TransactionFoodItem } from "../entities/transaction-food-item.entity";
import { NotificationPublisher } from "../notifications/notification-publisher";
import { PaymentMethod, PaymentMethodType } from "../entities/payment-method.entity";
import { recordActivity } from "../admin/record-activity";
import { monthlyOccurrences } from "./monthly-occurrences";

@Injectable()
export class TransactionService {
  constructor(
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    @InjectRepository(PaymentMethod)
    private readonly paymentMethods: Repository<PaymentMethod>,
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationPublisher,
  ) {}

  async list(
    workspaceId: string,
    from: string,
    to: string,
    viewerOnly = false,
    expandRecurring = false,
    type?: TransactionType,
  ) {
    if (viewerOnly && type === TransactionType.BALANCE) return [];
    const visibility = type
      ? { type }
      : viewerOnly
        ? { type: Not(TransactionType.BALANCE) }
        : {};
    const rows = await this.transactions.find({
      where: [
        {
          workspaceId,
          date: Between(from, to),
          ...visibility,
        },
        {
          workspaceId,
          date: LessThanOrEqual(to),
          recurrenceRule: "MONTHLY",
          ...visibility,
        },
      ],
      relations: { foodItems: true },
      order: { date: "ASC", createdAt: "ASC" },
    });
    const visibleRows = [
      ...rows
        .filter(
          (row) =>
            row.recurrenceRule === "MONTHLY" ||
            (row.date >= from && row.date <= to),
        )
        .reduce((byId, row) => {
          const existing = byId.get(row.id);
          if (!existing || row.date < existing.date) byId.set(row.id, row);
          return byId;
        }, new Map<string, Transaction>())
        .values(),
    ];
    if (!expandRecurring) return visibleRows;
    return visibleRows
      .flatMap((row) =>
        row.recurrenceRule === "MONTHLY"
          ? monthlyOccurrences(row, from, to).map((date) => ({ ...row, date, seriesDate: row.date }))
          : row.date >= from && row.date <= to
            ? [row]
            : [],
      )
      .sort(
        (left, right) =>
          left.date.localeCompare(right.date) ||
          left.createdAt.getTime() - right.createdAt.getTime(),
      );
  }

  async create(data: TransactionWriteData, userId: string) {
    await this.validateBalanceAdjustment(data);
    const { foodItems = [], ...transactionData } = data;
    const transaction = await this.dataSource.transaction(async (manager) => {
      await this.validateSavingsPlan(manager, data);
      const saved = await manager.save(
        Transaction,
        manager.create(Transaction, transactionData),
      );
      if (foodItems.length) {
        await manager.save(
          TransactionFoodItem,
          foodItems.map((item) =>
            manager.create(TransactionFoodItem, {
              ...item,
              unitPrice: String(item.unitPrice),
              quantity: Number(item.quantity),
              transactionId: saved.id,
            }),
          ),
        );
      }
      await recordActivity(manager, userId, saved.createdAt);
      return manager.findOneOrFail(Transaction, {
        where: { id: saved.id },
        relations: { foodItems: true },
      });
    });
    void this.notifications.transactionCreated(transaction);
    return transaction;
  }

  async update(id: string, workspaceId: string, data: TransactionWriteData, userId: string) {
    await this.validateBalanceAdjustment(data);
    const { foodItems = [], ...transactionData } = data;
    return this.dataSource.transaction(async (manager) => {
      await this.validateSavingsPlan(manager, data);
      const item = await manager.findOne(Transaction, {
        where: { id, workspaceId },
        lock: { mode: "pessimistic_write" },
      });
      if (!item) throw new NotFoundException();
      const previousUpdate = item.updatedAt.getTime();
      Object.assign(item, transactionData, { id, workspaceId });
      await manager.save(Transaction, item);
      await manager.delete(TransactionFoodItem, { transactionId: id });
      if (foodItems.length) {
        await manager.save(
          TransactionFoodItem,
          foodItems.map((foodItem) =>
            manager.create(TransactionFoodItem, {
              ...foodItem,
              unitPrice: String(foodItem.unitPrice),
              quantity: Number(foodItem.quantity),
              transactionId: id,
            }),
          ),
        );
      }
      await recordActivity(
        manager,
        userId,
        item.updatedAt.getTime() === previousUpdate ? undefined : item.updatedAt,
      );
      return manager.findOneOrFail(Transaction, {
        where: { id, workspaceId },
        relations: { foodItems: true },
      });
    });
  }

  async remove(id: string, workspaceId: string, userId: string, scope?: string, date?: string) {
    return this.dataSource.transaction(async (manager) => {
      const item = await manager.findOne(Transaction, {
        where: { id, workspaceId },
        lock: { mode: "pessimistic_write" },
      });
      if (!item) throw new NotFoundException();
      const recurring =
        (item.type === TransactionType.FIXED || item.type === TransactionType.INCOME) &&
        item.recurrenceRule === "MONTHLY";
      if (scope === "ALL" || (!recurring && !scope)) {
        await this.restoreLoanPayments(manager, id);
        await manager.remove(item);
      } else {
        if (!recurring || !date || !["ONE", "FUTURE"].includes(scope ?? "")) {
          throw new BadRequestException("정기 거래의 삭제 범위와 날짜를 선택해주세요.");
        }
        if (!monthlyOccurrences(item, date, date).length) {
          throw new BadRequestException("선택한 날짜에 삭제할 정기 거래가 없어요.");
        }
        if (scope === "ONE") item.recurrenceExceptions = [...item.recurrenceExceptions, date];
        else item.recurrenceStopDate = date;
        await manager.save(item);
      }
      await recordActivity(manager, userId);
      return { id };
    });
  }

  private async restoreLoanPayments(manager: EntityManager, transactionId: string) {
    const payments: Array<{loanId: string; principal: string | number}> =
      await manager.query(
        'SELECT loan_id AS "loanId", principal FROM loan_payments WHERE transaction_id = $1',
        [transactionId],
      );
    if (!payments?.length) return;
    for (const payment of payments) {
      await manager.query(
        "UPDATE loans SET remaining_balance = LEAST(principal_amount, remaining_balance + $2), version = version + 1 WHERE id = $1",
        [payment.loanId, payment.principal],
      );
    }
    await manager.query(
      "DELETE FROM loan_payments WHERE transaction_id = $1",
      [transactionId],
    );
  }

  private async validateBalanceAdjustment(data: TransactionWriteData) {
    const amount = Number(data.amount);
    if (data.type === TransactionType.INCOME) {
      if (!(amount > 0)) {
        throw new BadRequestException("수입 금액은 0보다 커야 합니다.");
      }
      return;
    }
    if (data.type !== TransactionType.BALANCE && amount < 0) {
      throw new BadRequestException("지출 금액에는 음수를 입력할 수 없습니다.");
    }
    if (
      data.type !== TransactionType.BALANCE ||
      amount >= 0 ||
      !data.paymentMethodId
    ) {
      return;
    }
    const card = await this.paymentMethods.findOneBy({
      id: data.paymentMethodId,
      workspaceId: data.workspaceId,
    });
    if (!card || card.type !== PaymentMethodType.CREDIT_CARD) {
      throw new BadRequestException("선결제할 신용카드를 확인해주세요.");
    }
  }

  private async validateSavingsPlan(manager: EntityManager, data: TransactionWriteData) {
    if (!data.savingsPlanId) return;
    if (
      data.type === TransactionType.BALANCE ||
      data.type === TransactionType.INCOME ||
      data.category !== "저축"
    ) {
      throw new BadRequestException("저축 카테고리의 지출만 저축에 연결할 수 있어요.");
    }
    const plans = await manager.query(
      "SELECT 1 FROM savings_plans WHERE workspace_id = $1 AND id = $2 FOR KEY SHARE",
      [data.workspaceId, data.savingsPlanId],
    );
    if (!plans.length) throw new BadRequestException("이 가계에 등록된 저축을 선택해주세요.");
  }

}

type TransactionWriteData = Omit<Partial<Transaction>, "foodItems"> & {
  foodItems?: Array<
    Omit<Partial<TransactionFoodItem>, "unitPrice"> & {
      unitPrice?: string | number;
    }
  >;
};
