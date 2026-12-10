import { Injectable } from "@nestjs/common";
import { DataSource, type EntityManager } from "typeorm";
import { inactiveAccountError } from "../auth/require-active-user";

export type AccessEventType = "LOGIN" | "APP_OPEN";

@Injectable()
export class AccessHistoryService {
  constructor(private readonly db: DataSource) {}

  async record(userId: string, type: AccessEventType, manager: EntityManager = this.db.manager) {
    // The insert trigger updates the same user row that the dormancy batch locks.
    const rows = await manager.query(
      "INSERT INTO user_access_logs (user_id, event_type) VALUES ($1, $2) RETURNING id",
      [userId, type],
    );
    if (!rows.length) throw inactiveAccountError();
  }

  async list(userId: string, limit: number, type?: AccessEventType) {
    const rows: { type: AccessEventType; occurredAt: Date }[] = await this.db.query(
      `SELECT event_type AS type, occurred_at AS "occurredAt"
       FROM user_access_logs
       WHERE user_id = $1 AND ($3::varchar IS NULL OR event_type = $3)
       ORDER BY occurred_at DESC, id DESC
       LIMIT $2`,
      [userId, limit, type ?? null],
    );
    return {
      items: rows.map(({ type, occurredAt }) => ({ type, occurredAt: occurredAt.toISOString() })),
    };
  }
}
