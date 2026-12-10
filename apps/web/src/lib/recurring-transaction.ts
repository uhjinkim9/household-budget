import type { Transaction } from "./types";

export function occurrenceInMonth(item: Transaction, month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const day = Number(item.date.slice(8, 10));
  const date = `${month.slice(0, 7)}-${String(Math.min(day, new Date(year, monthNumber, 0).getDate())).padStart(2, "0")}`;
  if (date < item.date || (item.recurrenceStopDate && date >= item.recurrenceStopDate)
      || item.recurrenceExceptions?.includes(date)) return undefined;
  return date;
}

export function businessDayOccurrence(scheduledDate: string, holidays: ReadonlySet<string>) {
  const cursor = new Date(`${scheduledDate}T00:00:00Z`);
  let date = scheduledDate;
  while (cursor.getUTCDay() === 0 || cursor.getUTCDay() === 6 || holidays.has(date)) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    date = cursor.toISOString().slice(0, 10);
  }
  return date;
}
