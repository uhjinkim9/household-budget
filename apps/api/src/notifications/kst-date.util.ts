/**
 * 서버 타임존과 무관하게 Asia/Seoul 기준 오늘 날짜를 YYYY-MM-DD 문자열로 돌려준다.
 */
export function todayInKorea(now: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(now)
    .reduce<Record<string, string>>((result, part) => {
      result[part.type] = part.value;
      return result;
    }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}
