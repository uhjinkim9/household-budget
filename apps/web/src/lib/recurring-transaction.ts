import type { Transaction } from "./types";

export function occurrenceInMonth(item: Transaction, month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const day = Number(item.date.slice(8, 10));
  const date = `${month.slice(0, 7)}-${String(Math.min(day, new Date(year, monthNumber, 0).getDate())).padStart(2, "0")}`;
  if (date < item.date || (item.recurrenceStopDate && date >= item.recurrenceStopDate)
      || item.recurrenceExceptions?.includes(date)) return undefined;
  return date;
}
