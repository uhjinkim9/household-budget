/**
 * 씀씀이표 관리자 콘솔 API 클라이언트.
 * 모든 요청은 HttpOnly 앱 세션 쿠키를 사용하며, 서버가 Keycloak realm 역할
 * mercury-admin을 확인한 뒤에만 데이터를 돌려준다.
 */
import { API_BASE } from "./http";
import type { NoticeDraftInput } from "@/lib/noticeFormat";

export type AdminMe = {
  admin: true;
  /** /admin 전용 관리자 세션(로컬 가계부 계정과 미연결)이면 null */
  userId: string | null;
  mercurySubject: string | null;
  email: string | null;
  name: string | null;
};

export type AdminActivity = {
  generatedAt: string;
  timezone: string;
  range: { startDate: string; endDate: string; days: number };
  totals: { registeredUsers: number; activeUsers: number };
  daily: { date: string; newUsers: number; activeUsers: number }[];
};

export type AdminAccount = {
  id: string;
  email: string | null;
  displayName: string | null;
  createdAt: string | null;
};

export type AdminAccounts = {
  date: string | null;
  accounts: AdminAccount[];
  nextCursor: string | null;
};

export type AdminAccessLog = {
  id: string;
  mercuryUserId: string | null;
  eventType: string;
  createdAt: string;
  email: string | null;
  displayName: string | null;
};

export type AdminAccessLogs = {
  logs: AdminAccessLog[];
  nextCursor: string | null;
};

export type AdminInactiveAccount = {
  id: string;
  email: string | null;
  displayName: string | null;
  lastAccessedAt: string;
  inactiveForDays: number;
  status: "ACTIVE" | "DORMANT";
  dormantAt: string | null;
};

export type AdminInactive = {
  generatedAt: string;
  inactiveDays: number;
  cutoff: string;
  accounts: AdminInactiveAccount[];
  nextCursor: string | null;
};

export type AdminPresence =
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

export type AdminNotice = {
  id: string;
  title: string;
  body: string;
  thumbnailUrl: string | null;
  startsAt: string;
  endsAt: string;
  allowHideDay: boolean;
  allowHideWeek: boolean;
  isActive: boolean;
  priority: number;
  ctaLabel: string | null;
  ctaUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminNotices = { notices: AdminNotice[] };

export class AdminRequestError extends Error {
  constructor(
    readonly status: number,
    message = "관리자 요청을 처리하지 못했어요.",
    readonly email: string | null = null,
  ) {
    super(message);
    this.name = "AdminRequestError";
  }
}

function apiBase() {
  return API_BASE || "/api";
}

/** 관리자 콘솔은 기존 Keycloak OIDC 로그인으로 보내고 로그인 후 /admin으로 돌아온다. */
export function adminLoginUrl(forceLogin = false): string {
  const params = new URLSearchParams({ returnTo: "/admin" });
  // 일반 계정으로 로그인된 브라우저에서 Keycloak 로그인 화면을 다시 띄운다.
  if (forceLogin) params.set("prompt", "login");
  return `${apiBase()}/auth/oidc/login?${params.toString()}`;
}

let refreshPromise: Promise<boolean> | null = null;

/** 앱 Access Token(15분)이 만료되면 기존 refresh 쿠키로 한 번 갱신한다. */
function refreshAppSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch(`${apiBase()}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    })
      .then((response) => response.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

type AdminRequestOptions = {
  params?: Record<string, string | undefined>;
  signal?: AbortSignal;
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: unknown;
};

async function adminRequest<T>(
  path: string,
  { params, signal, method = "GET", headers, body }: AdminRequestOptions = {},
): Promise<T> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== "") query.set(key, value);
  }
  const search = query.toString();
  const suffix = search ? `?${search}` : "";
  const url = `${apiBase()}/admin${path}${suffix}`;
  const init: RequestInit = {
    method,
    credentials: "include",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal,
  };
  let response = await fetch(url, init);
  if (response.status === 401) {
    const refreshed = await refreshAppSession();
    if (refreshed) response = await fetch(url, init);
  }
  if (!response.ok) {
    // 서버 검증 오류(Nest의 message)와 403 안내에 있는 이메일을 함께 꺼낸다.
    const data = (await response.json().catch(() => null)) as
      | { message?: unknown; email?: unknown }
      | null;
    let email: string | null = null;
    if (response.status === 403 && typeof data?.email === "string")
      email = data.email;
    let message: string | undefined;
    if (typeof data?.message === "string" && data.message)
      message = data.message;
    else if (
      Array.isArray(data?.message) &&
      typeof data.message[0] === "string"
    )
      message = data.message[0];
    throw new AdminRequestError(response.status, message, email);
  }
  // 204 No Content(공지 삭제)는 본문이 없다.
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const adminApi = {
  me(signal?: AbortSignal) {
    return adminRequest<AdminMe>("/me", { signal });
  },
  activity(days = 30, signal?: AbortSignal) {
    return adminRequest<AdminActivity>("/metrics/activity", {
      params: { days: String(days) },
      signal,
    });
  },
  accounts(
    { after, date }: { after?: string | null; date?: string | null },
    signal?: AbortSignal,
  ) {
    return adminRequest<AdminAccounts>("/metrics/accounts", {
      params: { after: after ?? undefined, date: date ?? undefined },
      signal,
    });
  },
  accessLogs(after: string | null | undefined, signal?: AbortSignal) {
    return adminRequest<AdminAccessLogs>("/metrics/access", {
      params: { after: after ?? undefined },
      signal,
    });
  },
  inactive(
    { days = 30, after }: { days?: number; after?: string | null },
    signal?: AbortSignal,
  ) {
    return adminRequest<AdminInactive>("/metrics/inactive", {
      params: { days: String(days), after: after ?? undefined },
      signal,
    });
  },
  deleteInactiveAccount(
    {
      id,
      email,
      confirmationEmail,
    }: { id: string; email: string; confirmationEmail: string },
    signal?: AbortSignal,
  ) {
    return adminRequest<{ deleted: true }>("/metrics/inactive/delete", {
      method: "POST",
      headers: { "X-Mercury-Admin-Action": "delete-inactive-account" },
      body: { id, email, confirmationEmail },
      signal,
    });
  },
  presence(signal?: AbortSignal) {
    return adminRequest<AdminPresence>("/presence/summary", { signal });
  },
  /** 팝업 공지: 관리자만 조회·생성·수정·삭제할 수 있다. */
  notices(signal?: AbortSignal) {
    return adminRequest<AdminNotices>("/notices", { signal });
  },
  createNotice(input: NoticeDraftInput, signal?: AbortSignal) {
    return adminRequest<AdminNotice>("/notices", {
      method: "POST",
      body: input,
      signal,
    });
  },
  updateNotice(
    id: string,
    input: Partial<NoticeDraftInput>,
    signal?: AbortSignal,
  ) {
    return adminRequest<AdminNotice>(`/notices/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: input,
      signal,
    });
  },
  deleteNotice(id: string, signal?: AbortSignal) {
    return adminRequest<void>(`/notices/${encodeURIComponent(id)}`, {
      method: "DELETE",
      signal,
    });
  },
};
