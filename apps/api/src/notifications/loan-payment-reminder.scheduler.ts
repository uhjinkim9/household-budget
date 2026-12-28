import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { DataSource } from "typeorm";
import { DiscordWebhookService } from "./discord-webhook.service";
import {
  isLoanPaymentDueToday,
  todayInKorea,
} from "./loan-payment-reminder.util";

interface LoanPaymentRow {
  id: string;
  workspaceId: string;
  name: string;
  bank: string;
  paymentDay: number;
  remainingBalance: number;
  monthlyPayment: number | null;
}

@Injectable()
export class LoanPaymentReminderScheduler {
  private readonly logger = new Logger(LoanPaymentReminderScheduler.name);
  // 같은 날 크론이 다시 실행돼도 같은 대출 알림을 중복 발송하지 않는다.
  private readonly sentToday = new Map<string, string>();

  constructor(
    private readonly db: DataSource,
    private readonly discord: DiscordWebhookService,
  ) {}

  @Cron("0 0 9 * * *", {
    name: "loan-payment-reminder",
    timeZone: "Asia/Seoul",
    waitForCompletion: true,
  })
  async notifyToday(now: Date = new Date()) {
    const today = todayInKorea(now);
    for (const key of this.sentToday.keys()) {
      if (!key.endsWith(`:${today}`)) this.sentToday.delete(key);
    }
    const loans: LoanPaymentRow[] = await this.db.query(
      `SELECT id, workspace_id AS "workspaceId", name, bank,
              payment_day AS "paymentDay",
              remaining_balance::float8 AS "remainingBalance",
              monthly_payment::float8 AS "monthlyPayment"
       FROM loans
       WHERE payment_day IS NOT NULL AND remaining_balance > 0`,
    );

    for (const loan of loans) {
      if (!isLoanPaymentDueToday(today, loan.paymentDay)) continue;
      const key = `${loan.id}:${today}`;
      if (this.sentToday.has(key)) continue;
      this.sentToday.set(key, today);

      const lines = [
        `🏦 **오늘 ${loan.name}(${loan.bank}) 상환일입니다!**`,
        `남은 잔액: **${Number(loan.remainingBalance).toLocaleString("ko-KR")}원**`,
      ];
      if (loan.monthlyPayment && Number(loan.monthlyPayment) > 0) {
        lines.push(
          `월 납입액: **${Number(loan.monthlyPayment).toLocaleString("ko-KR")}원**`,
        );
      }
      lines.push("통장 잔액을 확인해주세요.");

      const result = await this.discord.sendToWorkspace(
        loan.workspaceId,
        lines.join("\n"),
      );
      if (!result.delivered) {
        this.sentToday.delete(key);
        if (result.configured)
          this.logger.warn(`${loan.name} 상환일 Discord 알림 전송에 실패했습니다.`);
      }
    }
  }
}
