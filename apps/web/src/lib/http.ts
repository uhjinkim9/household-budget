export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthResponse {
  user: SessionUser;
}

export const USER_KEY = "budget-user";
export const ACTIVE_WORKSPACE_KEY = "budget-active-workspace";
const DEVELOPMENT_API_BASE = "http://localhost:4000/api";
// next build의 정적 프리렌더 단계에서는 NEXT_PUBLIC_API_URL이 비어 있을 수 있으므로
// 모듈 로드 시점에는 예외를 던지지 않고, 실제 API 호출 시점에 프로덕션 누락을 검증한다.
export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.trim() ||
  (process.env.NODE_ENV === "production" ? "" : DEVELOPMENT_API_BASE);

export function requireApiBase(): string {
  if (!API_BASE) {
    throw new Error(
      "프로덕션 환경에서는 NEXT_PUBLIC_API_URL 환경변수가 반드시 설정되어야 합니다.",
    );
  }
  return API_BASE;
}
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const REQUEST_TIMEOUT_MESSAGE =
  "요청 시간이 초과되었습니다. 잠시 후 다시 시도해주세요.";

let refreshPromise: Promise<boolean> | null = null;

export async function request<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<T> {
  let response = await fetchWithAccessToken(path, init, timeoutMs);
  if (response.status === 401) {
    await rejectDormant(response);
    const refreshed = await refreshAccessToken();
    if (!refreshed) {
      expireSession();
      throw new Error("로그인 세션이 만료되었습니다. 다시 로그인해주세요.");
    }
    response = await fetchWithAccessToken(path, init, timeoutMs);
    if (response.status === 401) {
      await rejectDormant(response);
      expireSession();
      throw new Error("로그인 세션이 만료되었습니다. 다시 로그인해주세요.");
    }
  }
  return parseResponse<T>(response);
}

export async function requestBlob(
  path: string,
  init?: RequestInit,
): Promise<Blob> {
  let response = await fetchWithAccessToken(path, init);
  if (response.status === 401) {
    await rejectDormant(response);
    const refreshed = await refreshAccessToken();
    if (!refreshed) {
      expireSession();
      throw new Error("로그인 세션이 만료되었습니다. 다시 로그인해주세요.");
    }
    response = await fetchWithAccessToken(path, init);
    if (response.status === 401) {
      await rejectDormant(response);
      expireSession();
      throw new Error("로그인 세션이 만료되었습니다. 다시 로그인해주세요.");
    }
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const message = Array.isArray(body.message)
      ? body.message[0]
      : body.message;
    throw new Error(message ?? "파일을 내려받지 못했습니다.");
  }
  return response.blob();
}

export async function publicPost<T>(
  path: string,
  body?: Record<string, unknown>,
) {
  const response = await fetchWithTimeout(`${requireApiBase()}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return parseResponse<T>(response);
}

export function storeSession(data: AuthResponse) {
  localStorage.setItem(USER_KEY, JSON.stringify(data.user));
  window.dispatchEvent(new Event("budget:session-change"));
}

export function removeStoredSession() {
  localStorage.removeItem("budget-token");
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
  window.dispatchEvent(new Event("budget:session-change"));
}

async function fetchWithAccessToken(
  path: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
) {
  return fetchWithTimeout(
    `${requireApiBase()}${path}`,
    {
      ...init,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...init?.headers,
      },
    },
    timeoutMs,
  );
}

async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw new Error(REQUEST_TIMEOUT_MESSAGE);
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = publicPost<AuthResponse>("/auth/refresh")
      .then((session) => {
        storeSession(session);
        return true;
      })
      .catch((error) => {
        if (error instanceof DormantSessionError) throw error;
        return false;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function expireSession() {
  if (typeof window === "undefined") return;
  removeStoredSession();
  window.dispatchEvent(new Event("budget:session-expired"));
  if (window.location.pathname !== "/login") {
    const returnUrl = `${window.location.pathname}${window.location.search}`;
    window.location.replace(
      `/login?returnUrl=${encodeURIComponent(returnUrl)}`,
    );
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  await rejectDormant(response);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(body.message)
      ? body.message[0]
      : body.message;
    throw new Error(message ?? "요청에 실패했습니다.");
  }
  return body as T;
}

async function rejectDormant(response: Response) {
  if (response.status !== 401) return;
  const body = await response
    .clone()
    .json()
    .catch(() => null);
  if (body?.code !== "ACCOUNT_DORMANT") return;
  if (typeof window !== "undefined") {
    removeStoredSession();
    if (window.location.pathname !== "/profile")
      window.location.replace("/profile?dormant=1");
  }
  throw new DormantSessionError(body.message);
}

export class DormantSessionError extends Error {}
