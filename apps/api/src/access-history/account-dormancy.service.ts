import { Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";

const BATCH_SIZE = 100;
const DORMANCY_AGE_MS = 365 * 24 * 60 * 60 * 1000;

@Injectable()
export class AccountDormancyService {
  constructor(private readonly db: DataSource) {}

  async transitionInactiveAccounts(now: Date) {
    const cutoff = new Date(now.getTime() - DORMANCY_AGE_MS);
    let total = 0;
    for (;;) {
      const count = await this.db.transaction("READ COMMITTED", async (manager) => {
        // PostgreSQL rechecks the predicate after waiting for a concurrent access.
        const accounts: { id: string }[] = await manager.query(
          `SELECT id FROM users
           WHERE account_status = 'ACTIVE' AND dormant_at IS NULL AND last_accessed_at <= $1::timestamptz
             AND EXISTS (
               SELECT 1 FROM user_identity_links l
               WHERE l.user_id = users.id AND l.status = 'LINKED' AND l.linked_at IS NOT NULL
             )
           ORDER BY id LIMIT $2 FOR UPDATE`,
          [cutoff, BATCH_SIZE],
        );
        if (!accounts.length) return 0;
        const ids = accounts.map(({ id }) => id);
        await manager.query(
          "UPDATE users SET account_status = 'DORMANT', dormant_at = $2, session_version = session_version + 1 WHERE id = ANY($1::uuid[])",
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
