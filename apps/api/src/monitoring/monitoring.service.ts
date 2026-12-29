import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";

const INACTIVE_DAYS = 30;

interface UsageRow {
  startDate: string;
  endDate: string;
  registeredUsers: number;
  activeUsers: number;
  daily: { date: string; activeUsers: number; newUsers: number }[];
}

export type AccountProfileRow = {
  id: string;
  email: string | null;
  displayName: string | null;
  createdAt: string | Date;
};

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


  /**
   * 관리자 콘솔이 계정 ID(Keycloak sub) 목록에 이메일·표시 이름·연결일을 붙일 때 사용한다.
   * 기존 Curation용 응답 형식은 바꾸지 않는다.
   */
  async profiles(ids: string[]): Promise<AccountProfileRow[]> {
    const unique = [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
    if (!unique.length) return [];
    return this.database.query<AccountProfileRow[]>(
      `SELECT l.mercury_subject AS id, u.email, u.name AS "displayName",
              COALESCE(l.linked_at, l.created_at) AS "createdAt"
         FROM user_identity_links l
         JOIN users u ON u.id = l.user_id
        WHERE l.status = 'LINKED' AND l.linked_at IS NOT NULL
          AND l.mercury_subject = ANY($1::text[])`,
      [unique],
    );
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
    const cursor = after === undefined ? null : this.inactiveAccountCursor(after);
    const rows: {
      id: string; lastAccessedAt: string;
      inactiveForDays: number; status: "ACTIVE" | "DORMANT"; dormantAt: string | null;
    }[] =
      await this.database.query(
        `SELECT l.mercury_subject AS id, u.account_status AS status,
                to_char(u.last_accessed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "lastAccessedAt",
                floor(extract(epoch FROM ($4::timestamptz - u.last_accessed_at)) / 86400)::int AS "inactiveForDays",
                to_char(u.dormant_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "dormantAt"
         FROM user_identity_links l
         JOIN users u ON u.id = l.user_id
         WHERE l.status = 'LINKED' AND l.linked_at IS NOT NULL
           AND u.last_accessed_at <= $1::timestamptz
           AND ($2::timestamptz IS NULL OR (u.last_accessed_at, l.mercury_subject) < ($2::timestamptz, $3::varchar))
         ORDER BY u.last_accessed_at DESC, l.mercury_subject DESC LIMIT $5`,
        [cutoff, cursor?.lastAccessedAt ?? null, cursor?.id ?? null, now, pageSize + 1],
      );
    const accounts = rows.slice(0, pageSize);
    const last = accounts.at(-1);
    return {
      generatedAt: now.toISOString(),
      inactiveDays,
      cutoff,
      accounts,
      nextCursor: rows.length > pageSize && last
        ? Buffer.from(JSON.stringify({ lastAccessedAt: last.lastAccessedAt, id: last.id })).toString("base64url")
        : null,
    };
  }

  private inactiveAccountCursor(value: string) {
    try {
      if (typeof value !== "string" || value.length > 2400 || !/^[A-Za-z0-9_-]+$/.test(value)) {
        throw new Error();
      }
      const { lastAccessedAt, id } = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
      if (typeof id !== "string" || !id || id.length > 255 || id.includes("\0") ||
          typeof lastAccessedAt !== "string" || lastAccessedAt.length !== 27 ||
          !/^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(lastAccessedAt) ||
          new Date(lastAccessedAt).toJSON() !== lastAccessedAt.slice(0, 23) + "Z") {
        throw new Error();
      }
      return { lastAccessedAt: lastAccessedAt as string, id: id as string };
    } catch {
      throw new BadRequestException("Invalid cursor");
    }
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
      // 조회 목록의 id는 Keycloak sub이고, 예전 Curation 수동 삭제는 로컬 연결 ID를 썼다.
      // 두 식별자를 모두 받아 기존 호환을 유지하면서 이메일 일치와 비활성 조건을 다시 검증한다.
      const [account] = await manager.query(
        `SELECT u.id, l.id AS "linkId" FROM users u
         JOIN user_identity_links l ON l.user_id = u.id
         WHERE (l.id = $1::uuid OR l.mercury_subject = $1)
           AND u.email = $2 AND l.status = 'LINKED' AND l.linked_at IS NOT NULL
         ORDER BY (l.id = $1::uuid) DESC
         LIMIT 1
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
        [account.linkId, INACTIVE_DAYS],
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
      await manager.query("DELETE FROM user_identity_links WHERE id = $1", [account.linkId]);
      await manager.query("DELETE FROM users WHERE id = $1", [account.id]);
      return { deleted: true };
    });
  }
}
