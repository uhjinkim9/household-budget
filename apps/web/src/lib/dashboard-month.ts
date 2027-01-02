import { monthBounds, parseLocalDate, toLocalDateString } from "./date-parser";
import { occurrenceInMonth } from "./recurring-transaction";
import type { Transaction } from "./types";

/** 오늘 날짜가 속한 달을 "YYYY-MM"으로 반환합니다(브라우저 로컬 시간대). */
export function currentMonthKey(date = new Date()) {
  return toLocalDateString(date).slice(0, 7);
}

/** "YYYY-MM" 문자열을 그 달의 조회 기간(from/to/label)으로 바꿉니다. */
export function monthBoundsFromKey(month: string) {
  return monthBounds(parseLocalDate(`${month}-01`));
}

export interface MonthSpendingSummary {
  spent: number;
  fixed: number;
  variable: number;
  income: number;
}

/**
 * 선택한 달(YYYY-MM)에 발생하는 지출을 정기·일반으로 나눠 합산하고,
 * 수입(INCOME)은 별도로 합산합니다.
 * - 매월 반복되는 정기 지출·정기 수입은 등록일이 달 이전이어도 그 달에 발생하는 회차 1회만 포함합니다.
 * - 중지일 이후이거나 제외된 회차는 occurrenceInMonth가 걸러냅니다.
 * - 예산(BALANCE) 기록은 지출이 아니므로 제외합니다.
 */
export function summarizeMonthSpending(
  items: readonly Transaction[],
  month: string,
): MonthSpendingSummary {
  const { from, to } = monthBoundsFromKey(month);
  let fixed = 0;
  let variable = 0;
  let income = 0;
  for (const item of items) {
    const occursInMonth =
      item.recurrenceRule === "MONTHLY"
        ? Boolean(occurrenceInMonth(item, from))
        : item.date >= from && item.date <= to;
    if (!occursInMonth) continue;
    if (item.type === "INCOME") income += Number(item.amount);
    else if (item.type === "FIXED") fixed += Number(item.amount);
    else if (item.type === "VARIABLE") variable += Number(item.amount);
  }
  return { spent: fixed + variable, fixed, variable, income };
}

/**
 * 요약 카드에 표시할 달 이름.
 * 오늘이 속한 달이면 "이번 달", 다른 달이면 "2026년 12월"처럼 연·월을 드러냅니다.
 */
export function monthDisplayName(month: string, todayMonth: string) {
  if (month === todayMonth) return "이번 달";
  const [year, monthNumber] = month.split("-").map(Number);
  return `${year}년 ${monthNumber}월`;
}

/** 요약 카드의 "목록 보기" 링크. 선택한 달의 거래 내역을 해당 유형으로 엽니다. */
export function summaryTransactionsHref(
  type: "SPENDING" | "FIXED" | "VARIABLE" | "INCOME",
  month: string,
) {
  const query = new URLSearchParams({ type, month });
  return `/transactions?${query.toString()}`;
}

/**
 * 가계 캘린더 툴바 제목에서 화면에 표시 중인 달(YYYY-MM)을 읽습니다.
 * - 월 보기 "2027년 1월" → "2027-01"
 * - 일 보기 "2027년 1월 5일 (화)" → "2027-01"
 * - 연 보기("2027년")·주 보기("12/28 – 1/3")처럼 달을 특정할 수 없으면 null
 */
export function monthKeyFromCalendarTitle(title: string): string | null {
  const match = title.trim().match(/^(\d{4})년\s*(\d{1,2})월/);
  if (!match) return null;
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;
  return `${match[1]}-${String(monthNumber).padStart(2, "0")}`;
}
