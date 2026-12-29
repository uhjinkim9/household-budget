export const ADMIN_TIME_ZONE = "Asia/Seoul";

const dateTimeFormatter = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: ADMIN_TIME_ZONE,
});

const dateFormatter = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium",
  timeZone: ADMIN_TIME_ZONE,
});

/** 접속 시각·기준 시각을 한국 시간(KST)으로 표시한다. */
export function formatAdminDateTime(
  value: string | null | undefined,
  fallback = "기록 없음",
): string {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : dateTimeFormatter.format(date);
}

/** 가입일·날짜를 한국 시간(KST) 기준으로 표시한다. */
export function formatAdminDate(
  value: string | null | undefined,
  fallback = "미확인",
): string {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : dateFormatter.format(date);
}

export type AccountStatus = "ACTIVE" | "DORMANT" | string;

export function accountStatusLabel(status: AccountStatus | null | undefined): string {
  if (status === "DORMANT") return "휴면";
  if (status === "ACTIVE") return "활성";
  return "미확인";
}

export function accessEventLabel(eventType: string): string {
  return eventType.toLowerCase() === "login" ? "로그인" : "앱 접속";
}

const SERVICE_LABELS: Record<string, string> = {
  "household-budget": "씀씀이표",
  "poo-diary": "푸 다이어리",
  curation: "큐레이션",
};

export function serviceLabel(serviceCode: string): string {
  return SERVICE_LABELS[serviceCode] ?? serviceCode;
}
