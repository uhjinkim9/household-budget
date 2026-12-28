import { monthlyOccurrences } from "../transactions/monthly-occurrences";
import { KoreanBusinessDayService } from "../holidays/korean-business-day.service";
import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { FixedExpenseNotification } from "../entities/fixed-expense-notification.entity";
import { Transaction, TransactionType } from "../entities/transaction.entity";
import { DiscordWebhookService } from "./discord-webhook.service";
import { todayInKorea } from "./kst-date.util";

@Injectable()
export class FixedExpenseReminderScheduler {
  private readonly logger = new Logger(FixedExpenseReminderScheduler.name);

  constructor(
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    @InjectRepository(FixedExpenseNotification)
    private readonly logs: Repository<FixedExpenseNotification>,
    private readonly discord: DiscordWebhookService,
    private readonly businessDays: KoreanBusinessDayService,
  ) {}

  @Cron("0 0 9 * * *", {
    name: "fixed-expense-reminder",
    timeZone: "Asia/Seoul",
    waitForCompletion: true,
  })
  async notifyUpcoming() {
    const today = todayInKorea();
    const items = await this.transactions.findBy({
      type: TransactionType.FIXED,
      recurrenceRule: "MONTHLY",
    });

    for (const item of items) {
      const scheduledDates = monthlyOccurrences(item,
        item.rollToBusinessDay ? this.shiftDate(today, -31) : today,
        this.shiftDate(today, 3),
      );
      for (const scheduled of scheduledDates) {
        const occurrenceDate = item.rollToBusinessDay
          ? await this.businessDays.nextBusinessDay(scheduled)
          : scheduled;
        await this.notifyOccurrence(item, scheduled, occurrenceDate, today);
      }
    }
  }

  private async notifyOccurrence(item: Transaction, scheduled: string, occurrenceDate: string, today: string) {
      const daysLeft = this.daysBetween(today, occurrenceDate);
      if (daysLeft < 1 || daysLeft > 3) return;
      if (!(await this.claim(item, scheduled))) return;

      const result = await this.discord.sendToWorkspace(
        item.workspaceId,
        `⏰ **정기 지출 예정 알림 (D-${daysLeft})**\n` +
          `**${item.title}** 결제가 ${daysLeft}일 후 예정되어 있어요.\n` +
          `예정 금액: **${Number(item.amount).toLocaleString("ko-KR")}원**\n` +
          `결제 예정일: ${occurrenceDate}${item.memo ? `\n> 메모: ${item.memo}` : ""}`,
      );
      if (!result.delivered) {
        await this.logs.delete({ transactionId: item.id, occurrenceDate: scheduled });
        if (result.configured)
          this.logger.warn(
            `${item.title} 정기 지출 Discord 알림 전송에 실패했습니다.`,
          );
      }
  }

  private shiftDate(date: string, days: number) {
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  }

  private async claim(item: Transaction, occurrenceDate: string) {
    try {
      await this.logs.insert({
        workspaceId: item.workspaceId,
        transactionId: item.id,
        occurrenceDate,
      });
      return true;
    } catch (error) {
      const code = (error as { driverError?: { code?: string } }).driverError
        ?.code;
      if (code === "23505") return false;
      throw error;
    }
  }

  private daysBetween(from: string, to: string) {
    const parse = (value: string) => {
      const [year, month, day] = value.split("-").map(Number);
      return Date.UTC(year, month - 1, day);
    };
    return Math.round((parse(to) - parse(from)) / 86_400_000);
  }

}
