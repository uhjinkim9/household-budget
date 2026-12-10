import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron, CronExpression } from "@nestjs/schedule";
import { DataSource } from "typeorm";

const BATCH_SIZE = 100;
const DORMANCY_AGE_MS = 365 * 24 * 60 * 60 * 1000;

@Injectable()
export class AccountDormancyScheduler implements OnModuleInit {
  private readonly logger = new Logger(AccountDormancyScheduler.name);
  private runAtUtc?: string;

  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    if (this.config.get("ACCOUNT_DORMANCY_ENABLED") !== "true") return;
    const runAt = this.config.get<string>("ACCOUNT_DORMANCY_RUN_AT_UTC", "18:00");
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(runAt)) {
      throw new Error("ACCOUNT_DORMANCY_RUN_AT_UTC must be HH:mm in UTC");
    }
    this.runAtUtc = runAt;
  }

  @Cron(CronExpression.EVERY_MINUTE, {
    name: "account-dormancy",
    timeZone: "UTC",
    waitForCompletion: true,
  })
  async checkSchedule(now = new Date()) {
    if (now.toISOString().slice(11, 16) !== this.runAtUtc) return;
    const count = await this.transitionInactiveAccounts(now);
    this.logger.log(`Local accounts transitioned to dormant: ${count}`);
  }

  async transitionInactiveAccounts(now: Date) {
    const cutoff = new Date(now.getTime() - DORMANCY_AGE_MS);
    let total = 0;
    for (;;) {
      const count = await this.db.transaction("READ COMMITTED", async (manager) => {
        // PostgreSQL rechecks the predicate after waiting for a concurrent access.
        const accounts: { id: string }[] = await manager.query(
          `SELECT id FROM users
           WHERE dormant_at IS NULL AND last_accessed_at <= $1::timestamptz
           ORDER BY id LIMIT $2 FOR UPDATE`,
          [cutoff, BATCH_SIZE],
        );
        if (!accounts.length) return 0;
        const ids = accounts.map(({ id }) => id);
        await manager.query(
          "UPDATE users SET dormant_at = $2 WHERE id = ANY($1::uuid[])",
          [ids, now],
        );
        await manager.query("DELETE FROM refresh_sessions WHERE user_id = ANY($1::uuid[])", [ids]);
        await manager.query(
          `DELETE FROM oidc_sessions
           WHERE user_id = ANY($1::uuid[])
              OR (user_id IS NULL AND mercury_subject IN (
                SELECT mercury_subject FROM user_identity_links WHERE user_id = ANY($1::uuid[])
              ))`,
          [ids],
        );
        return accounts.length;
      });
      total += count;
      if (count < BATCH_SIZE) return total;
    }
  }
}
