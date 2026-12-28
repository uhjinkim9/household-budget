export function monthlyOccurrences(
  row: { date: string; recurrenceStopDate?: string | null; recurrenceExceptions?: string[] },
  from: string,
  to: string,
) {
  const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
  const day = Number(row.date.slice(8, 10));
  const dates: string[] = [];
  for (let index = monthIndex(from > row.date ? from : row.date); index <= monthIndex(to); index++) {
    const year = Math.floor(index / 12);
    const month = index % 12 + 1;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const date = `${year}-${String(month).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
    if (row.recurrenceStopDate && date >= row.recurrenceStopDate) break;
    if (date >= from && date <= to && date >= row.date && !row.recurrenceExceptions?.includes(date)) dates.push(date);
  }
  return dates;
}

/**
 * 조회 기간에 발생하는 거래 목록으로 펼칩니다.
 * 매월 반복되는 정기 거래는 원래 등록일이 기간보다 이전이어도
 * 기간 안의 회차를 모두 포함하고, 반복 거래가 아닌 항목은 기간 안에 있을 때만 남깁니다.
 */
export function expandMonthlyOccurrences<
  T extends {
    date: string;
    recurrenceRule?: string | null;
    recurrenceStopDate?: string | null;
    recurrenceExceptions?: string[];
  },
>(rows: T[], from: string, to: string): T[] {
  return rows.flatMap((row) =>
    row.recurrenceRule === "MONTHLY"
      ? monthlyOccurrences(row, from, to).map((date) => ({ ...row, date }))
      : row.date >= from && row.date <= to
        ? [row]
        : [],
  );
}
