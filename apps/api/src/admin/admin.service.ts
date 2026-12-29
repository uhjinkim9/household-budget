import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DataSource } from "typeorm";
import type { AccessLogCursor } from "./admin-query";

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

export type AdminAccount = {
  id: string;
  email: string | null;
  displayName: string | null;
  createdAt: string | null;
};

export type AdminPresenceSummary =
  | {
      status: "ready";
      refreshedAt: string;
      observedAt: string;
      activeWithinMinutes: number;
      activeUsers: number;
      activeAppSessions: number;
      byService: {
        serviceCode: string;
        activeUsers: number;
        timeZones: Record<string, number>;
      }[];
    }
  | { status: "forbidden" | "unauthorized" | "unavailable" };

const toIso = (value: string | Date | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/**
 * 씀씀이표 관리자 콘솔의 조회 기능.
 * Keycloak 관리자(mercury-admin) 전용 `/api/admin/*`에서만 사용하며,
 * 씀씀이표 DB의 사용 기록에 이메일·표시 이름·연결일을 붙여 반환한다.
 */
@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly database: DataSource,
    private readonly config: ConfigService,
  ) {}

  async activity(days = 30) {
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
      [days, null, generatedAt],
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
    const profiles = await this.profileMap(ids);
    return {
      date: date ?? null,
      accounts: ids.map((id) => this.toAccount(id, profiles.get(id))),
      nextCursor: rows.length > 50 ? ids[49] : null,
    };
  }

  async accessLogs(after?: AccessLogCursor) {
    const rows: {
      id: string;
      mercuryUserId: string | null;
      eventType: string;
      createdAt: string;
    }[] = await this.database.query(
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
    const profiles = await this.profileMap(
      logs.flatMap((log) => (log.mercuryUserId ? [log.mercuryUserId] : [])),
    );
    return {
      logs: logs.map((log) => {
        const profile = log.mercuryUserId
          ? profiles.get(log.mercuryUserId)
          : undefined;
        return {
          ...log,
          email: profile?.email ?? null,
          displayName: profile?.displayName ?? null,
        };
      }),
      nextCursor: rows.length > 50 ? `${last.createdAt}_${last.id}` : null,
    };
  }

  async inactiveAccounts(days = INACTIVE_DAYS, after?: string) {
    const pageSize = 50;
    const now = new Date();
    const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
    const cursor = after === undefined ? null : this.inactiveAccountCursor(after);
    const rows: {
      id: string;
      lastAccessedAt: string;
      inactiveForDays: number;
      status: "ACTIVE" | "DORMANT";
      dormantAt: string | null;
    }[] = await this.database.query(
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
    const profiles = await this.profileMap(
      accounts.map((account) => account.id),
    );
    return {
      generatedAt: now.toISOString(),
      inactiveDays: days,
      cutoff,
      accounts: accounts.map((account) => {
        const profile = profiles.get(account.id);
        return {
          ...account,
          email: profile?.email ?? null,
          displayName: profile?.displayName ?? null,
        };
      }),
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

  deleteInactiveAccount(id: string, email: string) {
    return this.database.transaction(async (manager) => {
      // 조회 목록의 id는 Keycloak sub이고, 로컬 연결 ID를 넘기는 호출도 함께 받는다.
      // 두 식별자를 모두 받으면서 이메일 일치와 비활성 조건을 다시 검증한다.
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

  /**
   * Mercury Identity의 최근 활동 집계를 관리자 본인의 Access Token으로 조회한다.
   * Identity는 realm 역할 mercury-admin을 요구하므로 별도 연결 절차가 필요 없다.
   */
  async presenceSummary(
    accessToken: string,
    activeWithinMinutes = 5,
  ): Promise<AdminPresenceSummary> {
    const baseUrl = this.config
      .get<string>("MERCURY_IDENTITY_API_URL", "")
      .trim()
      .replace(/\/$/, "");
    if (!baseUrl) return { status: "unavailable" };
    try {
      const url = new URL("/v1/admin/presence/summary", baseUrl);
      url.searchParams.set("activeWithinMinutes", String(activeWithinMinutes));
      const response = await fetch(url, {
        headers: { authorization: `Bearer ${accessToken}` },
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      });
      if (response.status === 401) return { status: "unauthorized" };
      if (response.status === 403) return { status: "forbidden" };
      if (!response.ok) return { status: "unavailable" };
      const data = (await response.json()) as {
        observedAt?: unknown;
        activeWithinMinutes?: unknown;
        activeUsers?: unknown;
        activeAppSessions?: unknown;
        byService?: unknown;
      };
      if (
        typeof data?.activeUsers !== "number" ||
        typeof data?.activeAppSessions !== "number" ||
        !Array.isArray(data.byService)
      ) {
        return { status: "unavailable" };
      }
      return {
        status: "ready",
        refreshedAt: new Date().toISOString(),
        observedAt:
          typeof data.observedAt === "string"
            ? data.observedAt
            : new Date().toISOString(),
        activeWithinMinutes:
          typeof data.activeWithinMinutes === "number"
            ? data.activeWithinMinutes
            : activeWithinMinutes,
        activeUsers: data.activeUsers,
        activeAppSessions: data.activeAppSessions,
        byService: data.byService.flatMap((entry) => {
          const row = entry as {
            serviceCode?: unknown;
            activeUsers?: unknown;
            timeZones?: unknown;
          };
          if (
            typeof row?.serviceCode !== "string" ||
            typeof row?.activeUsers !== "number"
          ) {
            return [];
          }
          const timeZones: Record<string, number> = {};
          if (row.timeZones && typeof row.timeZones === "object") {
            for (const [zone, count] of Object.entries(
              row.timeZones as Record<string, unknown>,
            )) {
              if (typeof count === "number") timeZones[zone] = count;
            }
          }
          return [
            {
              serviceCode: row.serviceCode,
              activeUsers: row.activeUsers,
              timeZones,
            },
          ];
        }),
      };
    } catch (error) {
      this.logger.warn(
        `Mercury Identity presence summary failed: ${
          error instanceof Error ? error.message : "unknown"
        }`,
      );
      return { status: "unavailable" };
    }
  }

  /** 계정 ID(Keycloak sub) 목록에 이메일·표시 이름·연결일을 붙일 때 사용한다. */
  private async profiles(ids: string[]): Promise<AccountProfileRow[]> {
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

  private async profileMap(ids: string[]) {
    const rows = await this.profiles(ids);
    return new Map(rows.map((row) => [row.id, row]));
  }

  private toAccount(id: string, profile?: AccountProfileRow): AdminAccount {
    return {
      id,
      email: profile?.email ?? null,
      displayName: profile?.displayName ?? null,
      createdAt: toIso(profile?.createdAt),
    };
  }
}
