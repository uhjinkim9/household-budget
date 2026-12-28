const assert = require("node:assert/strict");
const test = require("node:test");
const {
  DashboardController,
} = require("../dist/dashboard/dashboard.controller");
const {
  expandMonthlyOccurrences,
  monthlyOccurrences,
} = require("../dist/transactions/monthly-occurrences");

const row = (overrides) => ({
  id: "id",
  workspaceId: "ws",
  paymentMethodId: null,
  type: "VARIABLE",
  amount: "0",
  date: "2026-12-01",
  recurrenceRule: null,
  recurrenceStopDate: null,
  recurrenceExceptions: [],
  isPerformanceExcluded: false,
  approvalStatus: "APPROVED",
  ...overrides,
});

test("expandMonthlyOccurrences includes the month's occurrence of a recurring expense registered earlier", () => {
  const recurring = row({
    id: "rent",
    type: "FIXED",
    amount: "500000",
    date: "2025-03-05",
    recurrenceRule: "MONTHLY",
  });
  const expanded = expandMonthlyOccurrences([recurring], "2026-12-01", "2026-12-31");
  assert.equal(expanded.length, 1);
  assert.equal(expanded[0].date, "2026-12-05");
  assert.equal(expanded[0].amount, "500000");
});

test("expandMonthlyOccurrences skips stopped and excepted occurrences and one-offs outside the range", () => {
  const stopped = row({
    id: "stopped",
    type: "FIXED",
    date: "2026-01-10",
    recurrenceRule: "MONTHLY",
    recurrenceStopDate: "2026-11-01",
  });
  const excepted = row({
    id: "excepted",
    type: "FIXED",
    date: "2026-01-11",
    recurrenceRule: "MONTHLY",
    recurrenceExceptions: ["2026-12-11"],
  });
  const outside = row({ id: "outside", date: "2026-11-30" });
  const inside = row({ id: "inside", date: "2026-12-03" });
  const expanded = expandMonthlyOccurrences(
    [stopped, excepted, outside, inside],
    "2026-12-01",
    "2026-12-31",
  );
  assert.deepEqual(
    expanded.map((item) => item.id),
    ["inside"],
  );
  assert.equal(monthlyOccurrences(stopped, "2026-12-01", "2026-12-31").length, 0);
});

test("dashboard summary counts recurring fixed expenses once and excludes budget rows", async () => {
  const rows = [
    row({
      id: "rent",
      paymentMethodId: "card-1",
      type: "FIXED",
      amount: "500000",
      date: "2025-03-05",
      recurrenceRule: "MONTHLY",
    }),
    row({
      id: "coffee",
      paymentMethodId: "card-1",
      type: "VARIABLE",
      amount: "5000",
      date: "2026-12-03",
    }),
    row({
      id: "stopped",
      paymentMethodId: "card-1",
      type: "FIXED",
      amount: "7000",
      date: "2026-01-10",
      recurrenceRule: "MONTHLY",
      recurrenceStopDate: "2026-11-01",
    }),
    row({
      id: "excluded",
      paymentMethodId: "card-1",
      type: "VARIABLE",
      amount: "30000",
      date: "2026-12-04",
      isPerformanceExcluded: true,
    }),
    row({
      id: "prepayment",
      paymentMethodId: "card-1",
      type: "BALANCE",
      amount: "-1000000",
      date: "2026-12-14",
    }),
    row({
      id: "check",
      paymentMethodId: "card-2",
      type: "VARIABLE",
      amount: "17000",
      date: "2026-12-12",
    }),
  ];
  const cards = [
    { id: "card-1", name: "신한 딥드림", type: "CREDIT_CARD", billingDay: 14, targetPerformance: "1000000" },
    { id: "card-2", name: "토스 체크카드", type: "CHECK_CARD", billingDay: null, targetPerformance: "300000" },
  ];
  let findOptions;
  const controller = new DashboardController(
    {
      find: async (options) => {
        findOptions = options;
        return rows;
      },
    },
    { findBy: async () => cards },
    { assertViewer: async () => ({}), assertEditor: async () => ({}) },
    {},
  );
  // balance 조회는 이 테스트의 관심사가 아니므로 고정값으로 대체합니다.
  controller.balance = async () => ({ balance: 0 });

  const summary = await controller.summary(
    { id: "user-1" },
    { workspaceId: "ws", from: "2026-12-01", to: "2026-12-31" },
  );

  assert.ok(Array.isArray(findOptions.where));
  assert.equal(findOptions.where[1].recurrenceRule, "MONTHLY");
  assert.equal(findOptions.where[1].date._type, "lessThanOrEqual");

  assert.equal(summary.fixed, 500000);
  assert.equal(summary.variable, 5000 + 30000 + 17000);
  assert.equal(summary.spent, 500000 + 5000 + 30000 + 17000);
  assert.equal(summary.cards[0].used, 500000 + 5000);
  assert.equal(summary.cards[1].used, 17000);
  assert.equal(summary.cards[0].progress, 50.5);
});
