import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  AccountProfileRow,
  MonitoringService,
} from "../monitoring/monitoring.service";
import type { AccessLogCursor } from "./admin-query";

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
 * 기존 Curation Space가 공유 키로 읽던 monitoring 도메인 로직을 그대로 재사용하고,
 * 씀씀이표 DB에 이미 있는 이메일·표시 이름·연결일을 붙여 반환한다.
 */
@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly monitoring: MonitoringService,
    private readonly config: ConfigService,
  ) {}

  activity(days = 30) {
    return this.monitoring.usage(days);
  }

  async accounts(after?: string, date?: string) {
    const page = await this.monitoring.accounts(after, date);
    const profiles = await this.profileMap(page.ids);
    return {
      date: date ?? null,
      accounts: page.ids.map((id) => this.toAccount(id, profiles.get(id))),
      nextCursor: page.nextCursor,
    };
  }

  async accessLogs(after?: AccessLogCursor) {
    const page = await this.monitoring.accessLogs(after);
    const profiles = await this.profileMap(
      page.logs.flatMap((log) => (log.mercuryUserId ? [log.mercuryUserId] : [])),
    );
    return {
      logs: page.logs.map((log) => {
        const profile = log.mercuryUserId
          ? profiles.get(log.mercuryUserId)
          : undefined;
        return {
          ...log,
          email: profile?.email ?? null,
          displayName: profile?.displayName ?? null,
        };
      }),
      nextCursor: page.nextCursor,
    };
  }

  async inactiveAccounts(days = 30, after?: string) {
    const page = await this.monitoring.inactiveAccounts(after, days);
    const profiles = await this.profileMap(
      page.accounts.map((account) => account.id),
    );
    return {
      generatedAt: page.generatedAt,
      inactiveDays: page.inactiveDays,
      cutoff: page.cutoff,
      accounts: page.accounts.map((account) => {
        const profile = profiles.get(account.id);
        return {
          ...account,
          email: profile?.email ?? null,
          displayName: profile?.displayName ?? null,
        };
      }),
      nextCursor: page.nextCursor,
    };
  }

  deleteInactiveAccount(id: string, email: string) {
    return this.monitoring.deleteInactiveAccount(id, email);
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

  private async profileMap(ids: string[]) {
    const rows = await this.monitoring.profiles(ids);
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
