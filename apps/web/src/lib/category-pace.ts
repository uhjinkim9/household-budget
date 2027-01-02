/**
 * 지출 리포트의 "카테고리별 페이스" 계산.
 *
 * - 이번 달(진행 중인 달)은 1일~오늘까지 누적한 금액을
 *   지난달 1일~같은 일자까지의 금액과 비교합니다.
 * - 이미 지난 달을 고른 경우에는 그 달 전체를 전월 전체와 비교합니다.
 * - 금액은 지출 리포트와 같은 기준(예산/BALANCE·수입/INCOME 제외, 정기 지출 회차 포함)으로
 *   서버가 내려준 거래 내역을 그대로 사용합니다.
 */

/** 카테고리별 페이스 섹션의 펼침 상태를 기억하는 localStorage 키. */
export const CATEGORY_PACE_EXPANDED_KEY = "budget-category-pace-expanded";

/**
 * 저장된 펼침 상태 값을 해석합니다.
 * 저장된 값이 없거나 예상 밖의 값이면 기본값(접힘)으로 봅니다.
 */
export function parsePaceExpanded(value: string | null | undefined): boolean {
  return value === "1";
}

/** 전월 같은 기간 대비 ±10% 안쪽이면 "비슷"으로 봅니다. */
export const PACE_SIMILAR_RATE = 10;
/** 금액 차이가 이보다 작으면 비율이 커도 "비슷"으로 봅니다(소액 카테고리 흔들림 방지). */
export const PACE_NOISE_FLOOR = 5000;

export type PaceStatus = "FAST" | "SIMILAR" | "SLOW" | "NEW" | "ENDED";

export const PACE_STATUS_LABEL: Record<PaceStatus, string> = {
  FAST: "빠름",
  SIMILAR: "비슷",
  SLOW: "느림",
  NEW: "새로 생김",
  ENDED: "지출 없음",
};

/** 페이스 비교에 필요한 만큼의 거래 정보(지출 리포트 응답과 같은 모양). */
export interface PaceTransaction {
  type: string;
  amount: number;
  category: string;
  date: string;
}

export interface PaceRange {
  from: string;
  to: string;
  /** 해당 기간의 일수(1일~16일이면 16) */
  days: number;
  /** "12월 1일~16일" 또는 "11월 전체" */
  label: string;
}

export interface PaceWindow {
  /** 조회 월 "YYYY-MM" */
  month: string;
  /** 비교 대상인 전월 "YYYY-MM" */
  previousMonth: string;
  /** 이번 달 누적 기간 */
  current: PaceRange;
  /** 전월 같은 기간 */
  previous: PaceRange;
  /** 조회 월이 오늘이 속한 달(진행 중)인지 */
  inProgress: boolean;
  /** 조회 월이 아직 오지 않은 달인지 */
  future: boolean;
  /** "12월 1일~16일 vs 11월 1일~16일" */
  caption: string;
}

export interface CategoryPaceRow {
  category: string;
  current: number;
  previous: number;
  /** current - previous (원) */
  delta: number;
  /** 증감률(%), 전월 0원이면 null */
  rate: number | null;
  status: PaceStatus;
}

export interface CategoryPaceReport {
  total: CategoryPaceRow;
  rows: CategoryPaceRow[];
  /** 막대 길이를 맞출 기준값(행 중 가장 큰 금액) */
  scale: number;
  statusCounts: Record<PaceStatus, number>;
  hasData: boolean;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function splitDate(value: string): [number, number, number] {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return [year, month, day];
}

function lastDayOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, monthNumber - 1 + offset, 1));
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}`;
}

function daysBetween(from: string, to: string) {
  const [fromYear, fromMonth, fromDay] = splitDate(from);
  const [toYear, toMonth, toDay] = splitDate(to);
  const start = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const end = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.max(0, Math.round((end - start) / 86400000)) + 1;
}

/**
 * 조회 월을 기준으로 "이번 달 누적 기간"과 "전월 같은 기간"을 계산합니다.
 * 진행 중인 달이면 오늘까지, 지난 달·앞으로 올 달은 그 달 전체를 씁니다.
 */
export function paceWindow(month: string, today: string): PaceWindow {
  const [year, monthNumber] = month.split("-").map(Number);
  const [todayYear, todayMonth, todayDay] = splitDate(today);
  const todayMonthKey = `${todayYear}-${pad(todayMonth)}`;
  const future = month > todayMonthKey;
  const inProgress = month === todayMonthKey;
  const monthLastDay = lastDayOfMonth(year, monthNumber);

  const previousMonth = shiftMonth(month, -1);
  const [previousYear, previousNumber] = previousMonth.split("-").map(Number);
  const previousLastDay = lastDayOfMonth(previousYear, previousNumber);
  // 3월 31일처럼 전월에 없는 일자는 전월 마지막 날로 맞춥니다.
  const previousDay = inProgress
    ? Math.min(todayDay, previousLastDay)
    : previousLastDay;

  const currentFrom = `${month}-01`;
  const currentTo = inProgress ? `${month}-${pad(todayDay)}` : `${month}-${pad(monthLastDay)}`;
  const previousFrom = `${previousMonth}-01`;
  const previousTo = `${previousMonth}-${pad(previousDay)}`;

  const current: PaceRange = {
    from: currentFrom,
    to: currentTo,
    days: inProgress ? todayDay : monthLastDay,
    label: inProgress ? `${monthNumber}월 1일~${todayDay}일` : `${monthNumber}월 전체`,
  };
  const previous: PaceRange = {
    from: previousFrom,
    to: previousTo,
    days: previousDay,
    label: inProgress ? `${previousNumber}월 1일~${previousDay}일` : `${previousNumber}월 전체`,
  };

  return {
    month,
    previousMonth,
    current,
    previous,
    inProgress,
    future,
    caption: `${current.label} vs ${previous.label}`,
  };
}

/** 금액을 카테고리별로 합산합니다. `to`를 주면 그 날짜까지만 더합니다. */
export function categoryAmounts(
  items: readonly PaceTransaction[],
  to?: string,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const item of items) {
    if (item.type === "BALANCE" || item.type === "INCOME") continue;
    if (to && item.date.slice(0, 10) > to) continue;
    const amount = Number(item.amount);
    if (!amount) continue;
    totals.set(item.category, (totals.get(item.category) ?? 0) + amount);
  }
  return totals;
}

/** 이번 달과 전월 같은 기간의 금액으로 페이스 상태를 정합니다. */
export function paceStatus(current: number, previous: number): PaceStatus {
  if (previous <= 0) return current > 0 ? "NEW" : "SIMILAR";
  if (current <= 0) return "ENDED";
  if (Math.abs(current - previous) < PACE_NOISE_FLOOR) return "SIMILAR";
  const rate = ((current - previous) / previous) * 100;
  if (rate > PACE_SIMILAR_RATE) return "FAST";
  if (rate < -PACE_SIMILAR_RATE) return "SLOW";
  return "SIMILAR";
}

function roundRate(value: number) {
  return Math.round(value * 10) / 10;
}

function makeRow(category: string, current: number, previous: number): CategoryPaceRow {
  const delta = current - previous;
  return {
    category,
    current,
    previous,
    delta,
    rate: previous > 0 ? roundRate((delta / previous) * 100) : null,
    status: paceStatus(current, previous),
  };
}

/**
 * 카테고리별 페이스 비교 결과를 만듭니다.
 * 이번 달에 새로 생긴 카테고리(전월 0원)와 이번 달에만 0원인 카테고리도 함께 담습니다.
 */
export function summarizeCategoryPace(
  currentItems: readonly PaceTransaction[],
  previousItems: readonly PaceTransaction[],
  options: { currentTo?: string; previousTo?: string } = {},
): CategoryPaceReport {
  const current = categoryAmounts(currentItems, options.currentTo);
  const previous = categoryAmounts(previousItems, options.previousTo);
  const names = new Set([...current.keys(), ...previous.keys()]);

  const rows = [...names]
    .map((category) =>
      makeRow(category, current.get(category) ?? 0, previous.get(category) ?? 0),
    )
    .sort(
      (left, right) =>
        right.current - left.current ||
        right.previous - left.previous ||
        left.category.localeCompare(right.category, "ko-KR"),
    );

  const totalCurrent = rows.reduce((sum, row) => sum + row.current, 0);
  const totalPrevious = rows.reduce((sum, row) => sum + row.previous, 0);
  const statusCounts: Record<PaceStatus, number> = {
    FAST: 0,
    SIMILAR: 0,
    SLOW: 0,
    NEW: 0,
    ENDED: 0,
  };
  for (const row of rows) statusCounts[row.status] += 1;

  return {
    total: makeRow("총지출", totalCurrent, totalPrevious),
    rows,
    scale: rows.reduce((max, row) => Math.max(max, row.current, row.previous), 0),
    statusCounts,
    hasData: rows.length > 0,
  };
}

/** 증감액 표시: "+12,000원" / "-4,500원" / "0원" */
export function formatSignedWon(value: number) {
  const rounded = Math.round(value);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  return `${sign}${Math.abs(rounded).toLocaleString("ko-KR")}원`;
}

/** 증감률 표시: "+23%" / "-4.5%" / "신규"(전월 0원) */
export function formatRate(rate: number | null) {
  if (rate === null) return "신규";
  const rounded = Math.round(rate * 10) / 10;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  const absolute = Math.abs(rounded);
  return `${sign}${Number.isInteger(absolute) ? absolute.toFixed(0) : absolute.toFixed(1)}%`;
}
