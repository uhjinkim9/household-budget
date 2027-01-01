const assert = require("node:assert/strict");
const test = require("node:test");
const { TransactionService } = require("../dist/transactions/transaction.service");

const row = (overrides) => ({
  id: "id",
  workspaceId: "ws-1",
  paymentMethodId: null,
  type: "VARIABLE",
  amount: "0",
  title: "거래",
  category: "식비",
  memo: null,
  date: "2026-12-01",
  recurrenceRule: null,
  recurrenceStopDate: null,
  recurrenceExceptions: [],
  ...overrides,
});

// TypeORM find({ where: [...] })의 OR 조건과 Between / LessThanOrEqual 연산자를 흉내 냅니다.
function matches(row, where) {
  return Object.entries(where).every(([key, condition]) => {
    if (condition && typeof condition === "object" && "type" in condition) {
      if (condition.type === "between") {
        return row[key] >= condition.value[0] && row[key] <= condition.value[1];
      }
      if (condition.type === "lessThanOrEqual") return row[key] <= condition.value;
      throw new Error(`지원하지 않는 연산자: ${condition.type}`);
    }
    return row[key] === condition;
  });
}

function createService(rows) {
  const repository = {
    find: async ({ where }) =>
      rows
        .filter((item) => where.some((clause) => matches(item, clause)))
        .sort((left, right) => left.date.localeCompare(right.date)),
  };
  return new TransactionService(repository, {}, {}, {});
}

const fixedRecurring = row({
  id: "fixed-chatgpt",
  type: "FIXED",
  amount: "29000",
  date: "2026-10-16",
  recurrenceRule: "MONTHLY",
});
const decemberOneOff = row({
  id: "variable-aws",
  amount: "112215",
  date: "2026-12-02",
});
const januaryOneOff = row({
  id: "variable-jan",
  amount: "5000",
  date: "2027-01-03",
});

test("2027년만 조회하면 정기 지출은 오지만 2026년 12월 일시 지출은 빠진다", async () => {
  const service = createService([fixedRecurring, decemberOneOff, januaryOneOff]);
  const rows = await service.list("ws-1", "2027-01-01", "2027-12-31");
  const ids = rows.map((item) => item.id).sort();
  assert.deepEqual(ids, ["fixed-chatgpt", "variable-jan"]);
});

test("캘린더가 펼치는 전년~다음 해 기간으로 조회하면 이전 해 일시 지출도 함께 온다", async () => {
  // apps/web/src/lib/date-parser.ts calendarDataRange(2027) = 2026-01-01 ~ 2028-12-31
  const service = createService([fixedRecurring, decemberOneOff, januaryOneOff]);
  const rows = await service.list("ws-1", "2026-01-01", "2028-12-31");
  const ids = rows.map((item) => item.id).sort();
  assert.deepEqual(ids, ["fixed-chatgpt", "variable-aws", "variable-jan"]);
});
