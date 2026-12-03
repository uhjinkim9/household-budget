import {
  publicPost,
  removeStoredSession,
  storeSession,
  USER_KEY,
  type AuthResponse,
  type SessionUser,
} from "./http";

export type { AuthResponse, SessionUser };

export function saveSession(data: AuthResponse) {
  storeSession(data);
}

export function hasSession() {
  return (
    typeof window !== "undefined" && Boolean(localStorage.getItem(USER_KEY))
  );
}

export function clearSession() {
  removeStoredSession();
}

export function authenticate(path: "login", body: Record<string, string>) {
  return publicPost<AuthResponse>(`/auth/${path}`, body);
}

export async function logoutSession() {
  let logoutUrl: string | undefined;
  try {
    logoutUrl = (
      await publicPost<{ success: boolean; logoutUrl?: string }>("/auth/logout")
    ).logoutUrl;
  } catch {
    // 서버 연결 여부와 관계없이 현재 브라우저의 로그인 정보는 제거합니다.
  } finally {
    removeStoredSession();
  }
  return logoutUrl;
}
