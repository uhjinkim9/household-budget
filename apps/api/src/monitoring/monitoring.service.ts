import { Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";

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
}
