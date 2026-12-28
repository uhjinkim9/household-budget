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

/**
 * 지정한 연·월의 상환일을 말일 기준으로 보정한 YYYY-MM-DD 문자열로 돌려준다.
 * 서버 타임존에 따라 결과가 달라지지 않도록 UTC 기준으로 계산한다.
 */
export function clampedPaymentDate(
  year: number,
  month: number,
  paymentDay: number,
) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(paymentDay, lastDay)).padStart(2, "0")}`;
}

export function isLoanPaymentDueToday(today: string, paymentDay: number) {
  const [year, month] = today.split("-").map(Number);
  return clampedPaymentDate(year, month, paymentDay) === today;
}
