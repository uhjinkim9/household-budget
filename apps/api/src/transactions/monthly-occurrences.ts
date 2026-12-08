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
    const lastDay = new Date(year, month, 0).getDate();
    const date = `${year}-${String(month).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
    if (row.recurrenceStopDate && date >= row.recurrenceStopDate) break;
    if (date >= from && date <= to && date >= row.date && !row.recurrenceExceptions?.includes(date)) dates.push(date);
  }
  return dates;
}
