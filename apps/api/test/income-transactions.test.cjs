const assert = require("node:assert/strict");
const test = require("node:test");
const { TransactionService } = require("../dist/transactions/transaction.service");
const { DashboardController } = require("../dist/dashboard/dashboard.controller");
const {
  DirectNotificationPublisher,
} = require("../dist/notifications/direct-notification.publisher");
const {
  TRANSACTION_TYPE_LABELS,
} = require("../dist/workspaces/workspace-export.util");

const row = (overrides) => ({
  id: "id",
  workspaceId: "ws",
  paymentMethodId: null,
  type: "VARIABLE",
  amount: "0",
  title: "거래",
  category: "식비",
  memo: null,
  date: "2026-12-01",
  recurrenceRule: null,
  rollToBusinessDay: false,
  recurrenceStopDate: null,
  recurrenceExceptions: [],
  isPerformanceExcluded: false,
  approvalStatus: "APPROVED",
  ...overrides,
});

const cards = [
  {
    id: "card-1",
    name: "신한 딥드림",
    type: "CREDIT_CARD",
    billingDay: 14,
    targetPerformance: "1000000",
  },
];

function createController(rows, businessDayMap = {}) {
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
    {
      nextBusinessDay: async (date) => businessDayMap[date] ?? date,
    },
  );
  return { controller, getFindOptions: () => findOptions };
}

// ---------- TransactionService ----------

function createListService(rows) {
  const matches = (item, where) =>
    Object.entries(where).every(([key, condition]) => {
      if (condition && typeof condition === "object" && "type" in condition) {
        if (condition.type === "between") {
          return item[key] >= condition.value[0] && item[key] <= condition.value[1];
        }
        if (condition.type === "lessThanOrEqual") return item[key] <= condition.value;
        if (condition.type === "not") return item[key] !== condition.value;
        throw new Error(`지원하지 않는 연산자: ${condition.type}`);
      }
      return item[key] === condition;
    });
  const repository = {
    find: async ({ where }) =>
      rows
        .filter((item) => where.some((clause) => matches(item, clause)))
        .sort((left, right) => left.date.localeCompare(right.date)),
  };
  return new TransactionService(repository, {}, {}, {});
}

test("거래 목록은 type=INCOME 필터로 수입만 돌려준다", async () => {
  const service = createListService([
    row({ id: "salary", type: "INCOME", amount: "3000000", date: "2026-12-25", category: "급여" }),
    row({ id: "coffee", type: "VARIABLE", amount: "5000", date: "2026-12-03" }),
    row({ id: "bonus", type: "INCOME", amount: "200000", date: "2026-12-10", category: "부수입" }),
  ]);
  const incomes = await service.list("ws", "2026-12-01", "2026-12-31", false, false, "INCOME");
  assert.deepEqual(incomes.map((item) => item.id), ["bonus", "salary"]);

  const all = await service.list("ws", "2026-12-01", "2026-12-31");
  assert.equal(all.length, 3);
});

test("수입 금액은 0보다 커야 하고 음수·0은 400으로 거절한다", async () => {
  const service = new TransactionService({}, {}, { transaction: async () => { throw new Error("호출되면 안 됨"); } }, {});
  for (const amount of ["0", "-1000", "0.00"]) {
    await assert.rejects(
      () =>
        service.create(
          {
            workspaceId: "ws",
            type: "INCOME",
            amount,
            title: "급여",
            category: "급여",
            date: "2026-12-25",
          },
          "user-1",
        ),
      (error) => {
        assert.equal(error.getStatus(), 400);
        assert.match(error.message, /0보다 커야/);
        return true;
      },
    );
  }
});

test("수입에는 저축 연결(savingsPlanId)을 할 수 없다", async () => {
  const manager = {
    query: async () => {
      throw new Error("저축 조회까지 가면 안 됨");
    },
  };
  const service = new TransactionService(
    {},
    {},
    { transaction: async (work) => work(manager) },
    {},
  );
  await assert.rejects(
    () =>
      service.create(
        {
          workspaceId: "ws",
          type: "INCOME",
          amount: "3000000",
          title: "급여",
          category: "급여",
          date: "2026-12-25",
          savingsPlanId: "sp-1",
        },
        "user-1",
      ),
    (error) => {
      assert.equal(error.getStatus(), 400);
      assert.match(error.message, /저축/);
      return true;
    },
  );
});

test("정기 수입도 회차·이후 삭제 범위를 지원한다", async () => {
  const queries = [];
  const state = { saved: null, removed: false };
  const item = {
    id: "income-1",
    workspaceId: "ws-1",
    type: "INCOME",
    recurrenceRule: "MONTHLY",
    date: "2026-01-25",
    recurrenceExceptions: [],
    recurrenceStopDate: null,
  };
  const manager = {
    findOne: async () => item,
    query: async (sql, params) => {
      queries.push({ sql, params });
      return [];
    },
    remove: async () => {
      state.removed = true;
    },
    save: async (entity) => {
      state.saved = entity;
    },
  };
  const service = new TransactionService(
    {},
    {},
    { transaction: async (work) => work(manager) },
    { transactionCreated: async () => {} },
  );

  await service.remove("income-1", "ws-1", "user-1", "ONE", "2026-12-25");
  assert.deepEqual(state.saved.recurrenceExceptions, ["2026-12-25"]);
  assert.equal(state.removed, false);

  await service.remove("income-1", "ws-1", "user-1", "FUTURE", "2027-01-25");
  assert.equal(state.saved.recurrenceStopDate, "2027-01-25");
});

// ---------- DashboardController ----------

test("balance는 수입을 지출·예산에서 분리해 incomeTotal로 더한다 (누적 예산)", async () => {
  const rows = [
    row({ id: "budget", type: "BALANCE", amount: "1000000", date: "2026-12-01", category: "예산" }),
    row({ id: "lunch", type: "VARIABLE", amount: "100000", date: "2026-12-06" }),
    row({ id: "salary", type: "INCOME", amount: "3000000", date: "2026-12-05", category: "급여" }),
    row({
      id: "side",
      type: "INCOME",
      amount: "200000",
      date: "2026-10-10",
      category: "부수입",
      recurrenceRule: "MONTHLY",
    }),
    row({
      id: "pension",
      type: "INCOME",
      amount: "50000",
      date: "2026-10-31",
      category: "급여",
      recurrenceRule: "MONTHLY",
      rollToBusinessDay: true,
    }),
  ];
  const { controller } = createController(rows, { "2026-10-31": "2026-11-02" });
  const result = await controller.balance(
    { id: "user-1" },
    { workspaceId: "ws", asOf: "2026-12-31" },
  );

  // 10월·11월·12월 3회씩 발생
  const incomeTotal = 3000000 + 200000 * 3 + 50000 * 3;
  assert.equal(result.breakdown.incomeTotal, incomeTotal);
  assert.equal(result.breakdown.budgetInput, 1000000);
  assert.equal(result.breakdown.spendingByPaymentMethod.reduce((sum, item) => sum + item.amount, 0), 100000);
  assert.equal(result.balance, 1000000 + incomeTotal - 100000);
});

test("balance는 월초 초기화 예산에서도 기간 내 수입(정기·영업일 이월 포함)만 더한다", async () => {
  const rows = [
    row({
      id: "reset",
      type: "BALANCE",
      amount: "500000",
      date: "2026-12-01",
      recurrenceRule: "MONTHLY",
      balanceMode: "MONTHLY_RESET",
    }),
    row({ id: "nov-spend", type: "VARIABLE", amount: "999999", date: "2026-11-20" }),
    row({ id: "dec-spend", type: "VARIABLE", amount: "100000", date: "2026-12-06" }),
    row({ id: "salary", type: "INCOME", amount: "3000000", date: "2026-12-05", category: "급여" }),
    row({
      id: "side",
      type: "INCOME",
      amount: "200000",
      date: "2026-10-10",
      category: "부수입",
      recurrenceRule: "MONTHLY",
    }),
    row({
      id: "pension",
      type: "INCOME",
      amount: "50000",
      date: "2026-10-31",
      category: "급여",
      recurrenceRule: "MONTHLY",
      rollToBusinessDay: true,
    }),
  ];
  const { controller } = createController(rows, { "2026-10-31": "2026-11-02" });
  const result = await controller.balance(
    { id: "user-1" },
    { workspaceId: "ws", asOf: "2026-12-31" },
  );

  // 기간(2026-12-01~12-31): 단건 3,000,000 + 부수입 12월 1회 200,000 + 연금 12월 31일 1회 50,000
  assert.equal(result.breakdown.incomeTotal, 3250000);
  assert.equal(result.breakdown.resetBase, 500000);
  assert.equal(result.balance, 500000 + 3250000 - 100000);
});

test("summary는 수입을 지출·정기 지출·카드 실적에서 빼고 incomeTotal·netCashFlow를 계산한다", async () => {
  const rows = [
    row({
      id: "rent",
      paymentMethodId: "card-1",
      type: "FIXED",
      amount: "500000",
      date: "2025-03-05",
      recurrenceRule: "MONTHLY",
    }),
    row({ id: "coffee", paymentMethodId: "card-1", type: "VARIABLE", amount: "5000", date: "2026-12-03" }),
    row({ id: "budget", type: "BALANCE", amount: "3000000", date: "2026-12-01", category: "예산" }),
    row({ id: "salary", type: "INCOME", amount: "3000000", date: "2026-12-05", category: "급여" }),
    row({
      id: "side",
      type: "INCOME",
      amount: "100000",
      date: "2026-11-15",
      category: "부수입",
      recurrenceRule: "MONTHLY",
    }),
    row({
      id: "pension",
      paymentMethodId: "card-1",
      type: "INCOME",
      amount: "10000",
      date: "2026-06-27",
      category: "급여",
      recurrenceRule: "MONTHLY",
      rollToBusinessDay: true,
    }),
    row({ id: "income-with-card", paymentMethodId: "card-1", type: "INCOME", amount: "50000", date: "2026-12-10", category: "부수입" }),
  ];
  const { controller } = createController(rows, { "2026-12-27": "2026-12-28" });
  controller.balance = async () => ({ balance: 123 });

  const summary = await controller.summary(
    { id: "user-1" },
    { workspaceId: "ws", from: "2026-12-01", to: "2026-12-31" },
  );

  assert.equal(summary.spent, 500000 + 5000);
  assert.equal(summary.fixed, 500000);
  assert.equal(summary.variable, 5000);
  // 단건 3,000,000 + 정기 100,000(12/15) + 영업일 이월 10,000(12/27→12/28) + 카드 수입 50,000
  assert.equal(summary.incomeTotal, 3000000 + 100000 + 10000 + 50000);
  assert.equal(summary.netCashFlow, summary.incomeTotal - summary.spent);
  assert.equal(summary.cards[0].used, 500000 + 5000);
  assert.equal(summary.balance, 123);
});

test("category-report 조회는 예산과 수입을 모두 제외한다", async () => {
  const { controller, getFindOptions } = createController([]);
  await controller.categoryReport(
    { id: "user-1" },
    { workspaceId: "ws", from: "2026-12-01", to: "2026-12-31" },
  );
  const where = getFindOptions().where;
  assert.equal(where.type._type, "in");
  assert.deepEqual(where.type.value, ["FIXED", "VARIABLE"]);
});

// ---------- Notifications / export ----------

test("수입 등록 알림은 지출 문구가 아니라 수입·+금액으로 표시한다", async () => {
  let sent = "";
  const publisher = new DirectNotificationPublisher({
    sendToWorkspace: async (_workspaceId, message) => {
      sent = message;
      return { delivered: true, configured: true };
    },
  });
  await publisher.transactionCreated({
    workspaceId: "ws",
    type: "INCOME",
    title: "1월 급여",
    amount: "3000000",
    date: "2026-12-25",
    category: "급여",
    memo: null,
  });
  assert.match(sent, /수입이 등록됐어요/);
  assert.match(sent, /\+3,000,000원/);
  assert.doesNotMatch(sent, /지출/);
});

test("내보내기 유형 라벨에 수입이 포함된다", () => {
  assert.equal(TRANSACTION_TYPE_LABELS.INCOME, "수입");
});
