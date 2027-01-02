const assert = require("node:assert/strict");
const test = require("node:test");
const {
  currentMonthKey,
  monthBoundsFromKey,
  summarizeMonthSpending,
  monthDisplayName,
  summaryTransactionsHref,
  monthKeyFromCalendarTitle,
} = require("../.test-dist/dashboard-month.js");

const tx = (overrides) => ({
  id: "tx",
  workspaceId: "ws",
  type: "VARIABLE",
  amount: 0,
  title: "지출",
  category: "식비",
  date: "2026-12-01",
  ...overrides,
});

test("선택한 달의 정기·일반 지출을 합산하고 예산 기록은 제외한다", () => {
  const items = [
    // 작년에 등록한 정기 지출: 원래 날짜는 달 밖이지만 그 달 회차가 있음
    tx({
      id: "rent",
      type: "FIXED",
      amount: 500000,
      date: "2025-03-05",
      recurrenceRule: "MONTHLY",
    }),
    tx({ id: "coffee", type: "VARIABLE", amount: 5000, date: "2026-12-03" }),
    // 다른 달 지출
    tx({ id: "november", type: "VARIABLE", amount: 99999, date: "2026-11-30" }),
    tx({ id: "january", type: "VARIABLE", amount: 12345, date: "2027-01-02" }),
    // 예산 기록은 소비가 아님
    tx({ id: "balance", type: "BALANCE", amount: -300000, date: "2026-12-01" }),
    tx({
      id: "reset",
      type: "BALANCE",
      amount: 1500000,
      date: "2026-11-01",
      recurrenceRule: "MONTHLY",
    }),
    // 중지·제외된 정기 지출 회차
    tx({
      id: "stopped",
      type: "FIXED",
      amount: 7000,
      date: "2026-01-10",
      recurrenceRule: "MONTHLY",
      recurrenceStopDate: "2026-12-01",
    }),
    tx({
      id: "excepted",
      type: "FIXED",
      amount: 8000,
      date: "2026-01-11",
      recurrenceRule: "MONTHLY",
      recurrenceExceptions: ["2026-12-11"],
    }),
  ];

  const december = summarizeMonthSpending(items, "2026-12");
  assert.equal(december.fixed, 500000);
  assert.equal(december.variable, 5000);
  assert.equal(december.spent, 505000);

  // 다음 달에는 중지된 정기 지출은 빠지고, 12월 회차만 제외했던 정기 지출은 다시 포함된다.
  const january = summarizeMonthSpending(items, "2027-01");
  assert.equal(january.fixed, 500000 + 8000);
  assert.equal(january.variable, 12345);
  assert.equal(january.spent, 520345);
});

test("정기 지출은 등록 전 달에는 없고, 짧은 달은 말일 회차로 계산한다", () => {
  const items = [
    tx({
      id: "rent",
      type: "FIXED",
      amount: 500000,
      date: "2025-03-05",
      recurrenceRule: "MONTHLY",
    }),
  ];
  assert.equal(summarizeMonthSpending(items, "2026-02").fixed, 500000);
  assert.equal(summarizeMonthSpending(items, "2025-02").fixed, 0);
  assert.deepEqual(summarizeMonthSpending([], "2027-01"), {
    spent: 0,
    fixed: 0,
    variable: 0,
    income: 0,
  });
});

test("선택한 달의 수입(단건·정기 수입 회차)을 지출과 분리해 합산한다", () => {
  const items = [
    tx({ id: "salary", type: "INCOME", amount: 3000000, date: "2026-12-25", category: "급여" }),
    tx({
      id: "side",
      type: "INCOME",
      amount: 150000,
      date: "2025-05-10",
      category: "부수입",
      recurrenceRule: "MONTHLY",
    }),
    tx({
      id: "stopped-income",
      type: "INCOME",
      amount: 50000,
      date: "2025-01-01",
      category: "용돈",
      recurrenceRule: "MONTHLY",
      recurrenceStopDate: "2026-11-01",
    }),
    tx({ id: "rent", type: "FIXED", amount: 500000, date: "2026-12-05", recurrenceRule: "MONTHLY" }),
    tx({ id: "budget", type: "BALANCE", amount: 3000000, date: "2026-12-01" }),
  ];
  const december = summarizeMonthSpending(items, "2026-12");
  assert.equal(december.income, 3000000 + 150000);
  assert.equal(december.spent, 500000);
  assert.equal(december.fixed, 500000);
  assert.equal(december.variable, 0);
});

test("선택한 달의 조회 기간을 계산한다", () => {
  const december = monthBoundsFromKey("2026-12");
  assert.equal(december.from, "2026-12-01");
  assert.equal(december.to, "2026-12-31");
  assert.equal(december.label, "2026년 12월");

  const leapFebruary = monthBoundsFromKey("2028-02");
  assert.equal(leapFebruary.to, "2028-02-29");
});

test("요약 카드 달 이름은 이번 달이면 이번 달, 아니면 연·월을 드러낸다", () => {
  assert.equal(monthDisplayName("2027-01", "2027-01"), "이번 달");
  assert.equal(monthDisplayName("2026-12", "2027-01"), "2026년 12월");
});

test("목록 보기 링크는 선택한 달을 month 파라미터로 넘긴다", () => {
  const spent = new URL(summaryTransactionsHref("SPENDING", "2026-12"), "https://example.test");
  assert.equal(spent.pathname, "/transactions");
  assert.equal(spent.searchParams.get("type"), "SPENDING");
  assert.equal(spent.searchParams.get("month"), "2026-12");

  const fixed = new URL(summaryTransactionsHref("FIXED", "2027-01"), "https://example.test");
  assert.equal(fixed.searchParams.get("type"), "FIXED");
  assert.equal(fixed.searchParams.get("month"), "2027-01");

  const variable = new URL(summaryTransactionsHref("VARIABLE", "2026-12"), "https://example.test");
  assert.equal(variable.searchParams.get("type"), "VARIABLE");
  assert.equal(variable.searchParams.get("month"), "2026-12");

  const income = new URL(summaryTransactionsHref("INCOME", "2027-01"), "https://example.test");
  assert.equal(income.pathname, "/transactions");
  assert.equal(income.searchParams.get("type"), "INCOME");
  assert.equal(income.searchParams.get("month"), "2027-01");
});

test("캘린더 툴바 제목에서 표시 중인 달을 읽는다", () => {
  assert.equal(monthKeyFromCalendarTitle("2026년 12월"), "2026-12");
  assert.equal(monthKeyFromCalendarTitle("2027년 1월"), "2027-01");
  assert.equal(monthKeyFromCalendarTitle("2027년 1월 5일 (화)"), "2027-01");
  assert.equal(monthKeyFromCalendarTitle("2027년"), null);
  assert.equal(monthKeyFromCalendarTitle("12/28 – 1/3"), null);
});

test("currentMonthKey는 로컬 날짜의 연·월을 돌려준다", () => {
  assert.equal(currentMonthKey(new Date(2026, 11, 31, 23, 30)), "2026-12");
  assert.equal(currentMonthKey(new Date(2027, 0, 1, 0, 5)), "2027-01");
});
