const assert = require("node:assert/strict");
const test = require("node:test");
const {
  CALENDAR_RECURRING_YEAR_OFFSETS,
  calendarDataRange,
  monthBounds,
  yearBounds,
} = require("../.test-dist/date-parser.js");

test("새해 첫날 대시보드 조회 기간은 이전 해 12월을 포함한다", () => {
  // 2027-01-01에 /home이 2027년만 조회하면 2026년 12월의 일시 지출이 캘린더에서 사라진다.
  const range = calendarDataRange(2027);
  assert.equal(range.from, "2026-01-01");
  assert.equal(range.to, "2028-12-31");
  assert.ok(range.from <= "2026-12-01" && "2026-12-31" <= range.to);

  // 기존 yearBounds 기반 조회 기간에는 2026년 12월이 들어가지 않는다(버그 재현 조건).
  const currentYearOnly = yearBounds(new Date(2027, 0, 1));
  assert.equal(currentYearOnly.from, "2027-01-01");
  assert.ok(currentYearOnly.from > "2026-12-31");
});

test("조회 기간은 캘린더가 정기 지출 회차를 펼치는 연도 범위와 같다", () => {
  const year = 2027;
  const years = CALENDAR_RECURRING_YEAR_OFFSETS.map((offset) => year + offset);
  assert.deepEqual(years, [2026, 2027, 2028]);

  const range = calendarDataRange(year);
  assert.equal(range.from, `${years[0]}-01-01`);
  assert.equal(range.to, `${years[years.length - 1]}-12-31`);
  const months =
    (Number(range.to.slice(0, 4)) - Number(range.from.slice(0, 4)) + 1) * 12;
  assert.equal(months, years.length * 12);
});

test("연도가 바뀌어도 캘린더의 이전 달 이동이 조회 기간 안에 머문다", () => {
  // 2027년 1월 화면에서 '이전' 버튼으로 2026년 12월, 다시 11월로 이동하는 경우
  const range = calendarDataRange(2027);
  assert.equal(monthBounds(new Date(2026, 11, 1)).to, "2026-12-31");
  assert.ok(range.from <= monthBounds(new Date(2026, 10, 1)).from);
  assert.ok(monthBounds(new Date(2026, 11, 1)).to <= range.to);

  // 달력이 2026년까지 이동하면 조회 기간도 2025년~2027년으로 함께 옮겨진다.
  const moved = calendarDataRange(2026);
  assert.equal(moved.from, "2025-01-01");
  assert.equal(moved.to, "2027-12-31");
  assert.ok(moved.from <= "2025-12-01" && "2025-12-31" <= moved.to);
});
