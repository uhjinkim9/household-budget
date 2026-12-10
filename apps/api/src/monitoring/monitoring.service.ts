import { ConflictException, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";

const INACTIVE_DAYS = 30;

interface UsageRow {
  startDate: string;
  endDate: string;
  registeredUsers: number;
  activeUsers: number;
  daily: { date: string; activeUsers: number; newUsers: number }[];
}

@Injectable()
export class MonitoringService {
  constructor(private readonly database: DataSource) {}

  async usage(days: number, to?: string) {
    const generatedAt = new Date().toISOString();
    const [row]: UsageRow[] = await this.database.query(
      `WITH bounds AS (
         SELECT COALESCE($2::date, ($3::timestamptz AT TIME ZONE 'Asia/Seoul')::date) AS end_date
       ), dates AS (
         SELECT end_date - ($1::int - 1) AS start_date, end_date FROM bounds
       ), activity AS (
         SELECT a.activity_date, a.mercury_subject
         FROM mercury_usage_activity a
         CROSS JOIN dates d
         WHERE a.activity_date BETWEEN d.start_date AND d.end_date
       ), daily_activity AS (
         SELECT activity_date, count(*)::int AS total
         FROM activity GROUP BY activity_date
       ), new_users AS (
         SELECT (l.created_at::timestamptz AT TIME ZONE 'Asia/Seoul')::date AS date,
                count(*)::int AS total
         FROM user_identity_links l
         JOIN users u ON u.id = l.user_id
         CROSS JOIN dates d
         WHERE l.status = 'LINKED'
           AND l.linked_at IS NOT NULL
           AND l.created_at >= (d.start_date::timestamp AT TIME ZONE 'Asia/Seoul')
           AND l.created_at < ((d.end_date + 1)::timestamp AT TIME ZONE 'Asia/Seoul')
         GROUP BY 1
       )
       SELECT to_char(d.start_date, 'YYYY-MM-DD') AS "startDate",
              to_char(d.end_date, 'YYYY-MM-DD') AS "endDate",
              (SELECT count(*)::int FROM user_identity_links l JOIN users u ON u.id = l.user_id
               WHERE l.status = 'LINKED' AND l.linked_at IS NOT NULL) AS "registeredUsers",
              (SELECT count(DISTINCT mercury_subject)::int FROM activity) AS "activeUsers",
              (SELECT jsonb_agg(jsonb_build_object(
                 'date', to_char(d.start_date + offset_day, 'YYYY-MM-DD'),
                 'activeUsers', COALESCE(a.total, 0),
                 'newUsers', COALESCE(n.total, 0)
               ) ORDER BY offset_day)
               FROM generate_series(0, $1::int - 1) AS days(offset_day)
               LEFT JOIN daily_activity a ON a.activity_date = d.start_date + offset_day
               LEFT JOIN new_users n ON n.date = d.start_date + offset_day) AS daily
       FROM dates d`,
      [days, to ?? null, generatedAt],
    );
    return {
      generatedAt,
      timezone: "Asia/Seoul",
      range: { startDate: row.startDate, endDate: row.endDate, days },
      totals: { registeredUsers: row.registeredUsers, activeUsers: row.activeUsers },
      daily: row.daily,
    };
  }


  async accounts(after?: string, date?: string) {
    const rows: { id: string }[] = date
      ? await this.database.query(
          `SELECT mercury_subject AS id
           FROM mercury_usage_activity
           WHERE activity_date = $2::date
             AND ($1::varchar IS NULL OR mercury_subject > $1)
           ORDER BY mercury_subject LIMIT 51`,
          [after ?? null, date],
        )
      : await this.database.query(
      `SELECT l.mercury_subject AS id FROM user_identity_links l
       JOIN users u ON u.id = l.user_id
       WHERE l.status = 'LINKED' AND l.linked_at IS NOT NULL
         AND ($1::varchar IS NULL OR l.mercury_subject > $1)
       ORDER BY l.mercury_subject LIMIT 51`,
      [after ?? null],
    );
    const ids = rows.slice(0, 50).map(({ id }) => id);
    return { ids, nextCursor: rows.length > 50 ? ids[49] : null, date: date ?? null };
  }

  async inactiveAccounts(after?: string, inactiveDays = INACTIVE_DAYS) {
    const pageSize = 50;
    const now = new Date();
    const cutoff = new Date(now.getTime() - inactiveDays * 86_400_000).toISOString();
    const rows: {
      cursor: string; email: string; inactiveSince: Date;
      lastAccessedAt: Date | null; dormantAt: Date | null;
    }[] =
      await this.database.query(
        `SELECT l.id AS cursor, u.email, u.last_accessed_at AS "lastAccessedAt", u.dormant_at AS "dormantAt",
                activity.inactive_since AS "inactiveSince"
         FROM user_identity_links l
         JOIN users u ON u.id = l.user_id
         CROSS JOIN LATERAL (
           SELECT CASE WHEN $4::int = 30 THEN GREATEST(u.last_accessed_at, l.linked_at)
                       ELSE COALESCE(u.last_accessed_at, l.linked_at) END AS inactive_since
         ) activity
         WHERE l.status = 'LINKED' AND l.linked_at IS NOT NULL
           AND activity.inactive_since <= $1::timestamptz
           AND ($2::uuid IS NULL OR l.id > $2::uuid)
         ORDER BY l.id LIMIT $3`,
        [cutoff, after ?? null, pageSize + 1, inactiveDays],
      );
    return {
      generatedAt: now.toISOString(),
      inactiveDays,
      cutoff,
      accounts: rows.slice(0, pageSize).map(({ cursor, email, inactiveSince, lastAccessedAt, dormantAt }) => ({
        id: cursor,
        inactiveForDays: Math.floor((now.getTime() - inactiveSince.getTime()) / 86_400_000),
        email,
        lastAccessedAt: lastAccessedAt?.toISOString() ?? null,
        status: dormantAt ? "DORMANT" : "ACTIVE",
        dormantAt: dormantAt?.toISOString() ?? null,
      })),
      nextCursor: rows.length > pageSize ? rows[pageSize - 1].cursor : null,
    };
  }

  async accessLogs(after?: { timestamp: string; id: string }) {
    const rows: { id: string; mercuryUserId: string | null; eventType: string; createdAt: string }[] =
      await this.database.query(
        `SELECT a.id, l.mercury_subject AS "mercuryUserId", a.event_type AS "eventType",
                to_char(a.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt"
         FROM user_access_logs a
         LEFT JOIN user_identity_links l ON l.user_id = a.user_id
           AND l.status = 'LINKED' AND l.linked_at IS NOT NULL
         ${after ? "WHERE (a.occurred_at, a.id) < ($1::timestamptz, $2::uuid)" : ""}
         ORDER BY a.occurred_at DESC, a.id DESC LIMIT 51`,
        after ? [after.timestamp, after.id] : [],
      );
    const logs = rows.slice(0, 50);
    const last = logs[49];
    return { logs, nextCursor: rows.length > 50 ? `${last.createdAt}_${last.id}` : null };
  }

  async deleteInactiveAccount(id: string, email: string) {
    return this.database.transaction(async (manager) => {
      const [account] = await manager.query(
        `SELECT u.id FROM users u
         JOIN user_identity_links l ON l.user_id = u.id
         WHERE l.id = $1 AND u.email = $2 AND l.status = 'LINKED' AND l.linked_at IS NOT NULL
         FOR UPDATE OF u, l`,
        [id, email],
      );
      if (!account) throw new ConflictException("Account changed or no longer exists");

      const [eligibility] = await manager.query(
        `SELECT GREATEST(l.linked_at, u.last_accessed_at)
                  <= statement_timestamp() - ($2 * interval '24 hours') AS eligible
         FROM user_identity_links l
         JOIN users u ON u.id = l.user_id
         WHERE l.id = $1`,
        [id, INACTIVE_DAYS],
      );
      if (!eligibility?.eligible) throw new ConflictException("Account is no longer inactive");

      const [ownership] = await manager.query(
        `SELECT EXISTS (SELECT 1 FROM workspaces WHERE created_by = $1)
          OR EXISTS (SELECT 1 FROM workspace_members WHERE user_id = $1 AND upper(role::text) = 'OWNER') AS blocked`,
        [account.id],
      );
      if (ownership?.blocked) throw new ConflictException("Account has an owned workspace");

      await manager.query("DELETE FROM refresh_sessions WHERE user_id = $1", [account.id]);
      await manager.query("DELETE FROM oidc_sessions WHERE user_id = $1", [account.id]);
      await manager.query("DELETE FROM workspace_members WHERE user_id = $1", [account.id]);
      await manager.query("DELETE FROM user_identity_links WHERE id = $1", [id]);
      await manager.query("DELETE FROM users WHERE id = $1", [account.id]);
      return { deleted: true };
    });
  }
}
