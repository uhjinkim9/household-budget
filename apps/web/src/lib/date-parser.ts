/** Date를 브라우저의 로컬 시간대 기준 YYYY-MM-DD로 변환합니다. */
export function toLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function monthBounds(date = new Date()) {
  const year = date.getFullYear();
  const monthIndex = date.getMonth();
  const month = String(monthIndex + 1).padStart(2, '0');
  const lastDay = String(new Date(year, monthIndex + 1, 0).getDate()).padStart(2, '0');
  return {
    from: `${year}-${month}-01`,
    to: `${year}-${month}-${lastDay}`,
    label: `${year}년 ${monthIndex + 1}월`,
  };
}

export function parseLocalDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function dayBounds(date = new Date()) {
  const value = toLocalDateString(date);
  return {
    from: value,
    to: value,
    label: `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`,
  };
}

export function weekBounds(date = new Date()) {
  const fromDate = new Date(date);
  fromDate.setDate(date.getDate() - date.getDay());
  const toDate = new Date(fromDate);
  toDate.setDate(fromDate.getDate() + 6);
  return {
    from: toLocalDateString(fromDate),
    to: toLocalDateString(toDate),
    label: `${fromDate.getMonth() + 1}월 ${fromDate.getDate()}일 ~ ${toDate.getMonth() + 1}월 ${toDate.getDate()}일`,
  };
}

export function yearBounds(date = new Date()) {
  const year = date.getFullYear();
  return {
    from: `${year}-01-01`,
    to: `${year}-12-31`,
    label: `${year}년`,
  };
}

/**
 * 가계 캘린더가 정기 지출 회차를 펼쳐 보여 주는 표시 연도 기준 오프셋(전년·당해·다음 해).
 * 캘린더는 이 세 해에 걸쳐 반복 지출을 그리고, 사용자는 연도 경계를 넘어 달을 이동할 수 있습니다.
 */
export const CALENDAR_RECURRING_YEAR_OFFSETS = [-1, 0, 1] as const;

/**
 * 대시보드(/home)가 거래·메모를 조회해야 하는 기간.
 * 캘린더에서 이동할 수 있는 달(표시 연도의 전년~다음 해)을 모두 덮어야
 * 새해가 되어도 이전 연도의 일시 지출·메모가 캘린더에서 사라지지 않습니다.
 */
export function calendarDataRange(calendarYear: number) {
  const first = calendarYear + CALENDAR_RECURRING_YEAR_OFFSETS[0];
  const last =
    calendarYear +
    CALENDAR_RECURRING_YEAR_OFFSETS[CALENDAR_RECURRING_YEAR_OFFSETS.length - 1];
  return {
    from: `${first}-01-01`,
    to: `${last}-12-31`,
  };
}

/** YYYY-MM-DD → M월 D일 */
export function formatDate(date: string) {
  const [, month, day] = date.slice(0, 10).split('-');
  return `${Number(month)}월 ${Number(day)}일`;
}

export function formatBudgetPeriod(period: { from: string; nextResetAt: string | null }) {
  if (!period.nextResetAt) return `${formatDate(period.from)}부터`;
  const end = parseLocalDate(period.nextResetAt);
  end.setDate(end.getDate() - 1);
  return `${formatDate(period.from)} ~ ${formatDate(toLocalDateString(end))}`;
}
