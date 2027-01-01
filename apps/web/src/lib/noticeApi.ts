/**
 * 홈(/home) 팝업 공지 API 클라이언트.
 * 로그인하지 않았거나(401) 실패하면 공지를 띄우지 않는다 — 홈 진입을 막지 않는다.
 */
import { API_BASE } from "./http";

export type PopupNotice = {
  id: string;
  title: string;
  body: string;
  thumbnailUrl: string | null;
  startsAt: string;
  endsAt: string;
  allowHideDay: boolean;
  allowHideWeek: boolean;
  priority: number;
  ctaLabel: string | null;
  ctaUrl: string | null;
};

export type NoticeDismissMode = "once" | "day" | "week";

function apiBase() {
  return API_BASE || "/api";
}

/** 지금 이 사용자에게 보여줄 수 있는 공지를 우선순위 순으로 받아온다. */
export async function fetchActiveNotices(
  signal?: AbortSignal,
): Promise<PopupNotice[]> {
  try {
    const response = await fetch(`${apiBase()}/notices/active`, {
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!response.ok) return [];
    const data = (await response.json()) as { notices?: unknown };
    return Array.isArray(data.notices) ? (data.notices as PopupNotice[]) : [];
  } catch {
    return [];
  }
}

/** 공지 닫기. 성공 여부를 돌려주며, 실패해도 홈 화면은 계속 쓸 수 있다. */
export async function dismissNotice(
  id: string,
  mode: NoticeDismissMode,
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    const response = await fetch(
      `${apiBase()}/notices/${encodeURIComponent(id)}/dismiss`,
      {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ mode }),
        signal,
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}
