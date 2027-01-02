require("reflect-metadata");
const assert = require("node:assert/strict");
const test = require("node:test");

const {
  WorkspaceImportService,
} = require("../dist/workspaces/workspace-import.service");
const {
  parseWorkspaceExportPayload,
  transactionImportKey,
} = require("../dist/workspaces/workspace-import-payload");
const {
  WorkspaceExportService,
} = require("../dist/workspaces/workspace-export.service");
const {
  WorkspaceExportController,
} = require("../dist/workspaces/workspace-export.controller");
const {
  WorkspaceAccessService,
} = require("../dist/workspaces/workspace-access.service");
const {
  rateLimitPolicy,
  isWorkspaceImportRequest,
  WORKSPACE_IMPORT_BODY_LIMIT_BYTES,
  WORKSPACE_IMPORT_RATE_LIMIT,
  API_RATE_LIMIT,
  AUTH_RATE_LIMIT,
  ACCOUNT_DELETE_RATE_LIMIT,
} = require("../dist/common/request-guards");

const OWNER_ID = "00000000-0000-4000-8000-000000000001";
const MEMBER_ID = "00000000-0000-4000-8000-000000000002";
const VIEWER_ID = "00000000-0000-4000-8000-000000000003";
const STRANGER_ID = "00000000-0000-4000-8000-000000000004";
const WORKSPACE_ID = "00000000-0000-4000-8000-000000000010";

const roles = new Map([
  [OWNER_ID, "OWNER"],
  [MEMBER_ID, "MEMBER"],
  [VIEWER_ID, "VIEWER"],
]);

function accessService() {
  return new WorkspaceAccessService({
    findOneBy: async ({ userId }) =>
      roles.has(userId) ? { userId, workspaceId: WORKSPACE_ID, role: roles.get(userId) } : null,
  });
}

/**
 * 내보내기 SELECT와 가져오기 INSERT를 모두 흉내 내는 메모리 가짜 DB.
 * 같은 DB에 같은 파일을 두 번 가져와 중복 판정이 실제로 동작하는지 확인한다.
 */
function createFakeDb(seed = {}) {
  const state = {
    categories: seed.categories ?? [],
    paymentMethods: seed.paymentMethods ?? [],
    savingsPlans: seed.savingsPlans ?? [],
    loans: seed.loans ?? [],
    loanPayments: seed.loanPayments ?? [],
    transactions: seed.transactions ?? [],
    foodItems: seed.foodItems ?? [],
    dailyNotes: seed.dailyNotes ?? [],
    activity: [],
  };
  const queries = [];
  let seq = 0;
  const nextId = (prefix) => `${prefix}-${String(++seq).padStart(3, "0")}`;
  const txWithFood = (tx) => ({
    ...tx,
    foodItems: state.foodItems
      .filter((item) => item.transactionId === tx.id)
      .map(({ name, unitPrice, quantity, expirationDate }) => ({
        name,
        unitPrice,
        quantity,
        expirationDate,
      })),
  });
  const manager = {
    query: async (sql, params = []) => {
      const text = sql.replace(/\s+/g, " ").trim();
      queries.push({ sql: text, params });
      if (text.startsWith("SELECT name, max(sort_order)")) {
        const groups = new Map();
        for (const category of state.categories) {
          groups.set(category.name, Math.max(groups.get(category.name) ?? -1, category.sortOrder ?? 0));
        }
        return [...groups].map(([name, sortOrder]) => ({ name, sortOrder }));
      }
      if (text.startsWith("INSERT INTO workspace_categories")) {
        state.categories.push({
          name: params[1],
          color: params[2],
          sortOrder: params[3],
          isActive: params[4],
        });
        return [];
      }
      if (text.startsWith("SELECT id, name, type FROM payment_methods")) {
        return state.paymentMethods.map(({ id, name, type }) => ({ id, name, type }));
      }
      if (text.startsWith("INSERT INTO payment_methods")) {
        const id = nextId("pm");
        state.paymentMethods.push({
          id,
          name: params[1],
          type: params[2],
          billingDay: params[3],
          rollToBusinessDay: params[4],
          targetPerformance: params[5],
          cardIssuer: params[6],
          annualFee: params[7],
        });
        return [{ id }];
      }
      if (text.includes('FROM savings_plans WHERE workspace_id = $1 ORDER BY start_date')) {
        return state.savingsPlans;
      }
      if (text.startsWith("INSERT INTO savings_plans")) {
        const id = nextId("sp");
        state.savingsPlans.push({
          id,
          name: params[1],
          bank: params[2],
          monthlyAmount: params[3],
          transferDay: params[4],
          rollToBusinessDay: params[5],
          startDate: params[6],
          termYears: params[7],
        });
        return [{ id }];
      }
      if (text.startsWith("SELECT name, bank, principal_amount::float8")) {
        return state.loans.map((loan) => ({
          name: loan.name,
          bank: loan.bank,
          principalAmount: loan.principalAmount,
          startDate: loan.startDate,
          maturityDate: loan.maturityDate,
        }));
      }
      if (text.startsWith("INSERT INTO loans")) {
        const id = nextId("loan");
        state.loans.push({
          id,
          name: params[1],
          bank: params[2],
          owner: params[3],
          principalAmount: params[4],
          remainingBalance: params[5],
          interestRate: params[6],
          rateType: params[7],
          interestMethod: params[8],
          repaymentType: params[9],
          startDate: params[10],
          maturityDate: params[11],
          paymentDay: params[12],
          monthlyPayment: params[13],
          earlyRepaymentFeeRate: params[14],
          memo: params[15],
          graceEndDate: params[16],
        });
        return [{ id }];
      }
      if (text.startsWith("SELECT t.id, t.type, t.amount::float8")) {
        return state.transactions.map(txWithFood);
      }
      if (text.startsWith("INSERT INTO transactions")) {
        const id = nextId("tx");
        state.transactions.push({
          id,
          type: params[2],
          amount: params[3],
          title: params[4],
          category: params[5],
          memo: params[6],
          date: params[7],
          paymentMethodId: params[1],
          approvalStatus: params[15],
          recurrenceRule: params[8],
          rollToBusinessDay: params[9],
          recurrenceStopDate: params[10],
          savingsPlanId: params[11],
          recurrenceExceptions: params[12],
          balanceMode: params[13],
          isPerformanceExcluded: params[14],
        });
        return [{ id }];
      }
      if (text.startsWith("INSERT INTO transaction_food_items")) {
        state.foodItems.push({
          transactionId: params[0],
          name: params[1],
          unitPrice: params[2],
          quantity: params[3],
          expirationDate: params[4],
        });
        return [];
      }
      if (text.startsWith("INSERT INTO loan_payments")) {
        state.loanPayments.push({
          loanId: params[0],
          principal: params[1],
          interest: params[2],
          date: params[3],
          transactionId: params[4],
        });
        return [];
      }
      if (text.startsWith("SELECT date::text AS date FROM daily_notes")) {
        return state.dailyNotes.map(({ date }) => ({ date }));
      }
      if (text.startsWith("INSERT INTO daily_notes")) {
        state.dailyNotes.push({
          date: params[1],
          content: params[2],
          createdBy: params[3],
        });
        return [];
      }
      if (text.startsWith("INSERT INTO mercury_usage_activity")) {
        state.activity.push(params);
        return [];
      }
      // 내보내기 조회
      if (text.startsWith("SELECT id, name FROM workspaces WHERE id = $1")) {
        return [{ id: WORKSPACE_ID, name: "우리 가계" }];
      }
      if (text.startsWith("SELECT name, color, sort_order AS \"sortOrder\"")) {
        return state.categories;
      }
      if (text.startsWith("SELECT id, name, type, billing_day AS \"billingDay\"")) {
        return state.paymentMethods.map((method) => ({
          id: method.id,
          name: method.name,
          type: method.type,
          billingDay: method.billingDay ?? null,
          rollToBusinessDay: method.rollToBusinessDay ?? true,
          cardIssuer: method.cardIssuer ?? null,
          targetPerformance: method.targetPerformance ?? null,
          annualFee: method.annualFee ?? null,
        }));
      }
      if (text.startsWith("SELECT id, name, bank, monthly_amount AS \"monthlyAmount\"")) {
        return state.savingsPlans;
      }
      if (text.startsWith("SELECT l.id, l.name, l.bank, l.owner")) {
        return state.loans.map((loan) => ({
          ...loan,
          payments: state.loanPayments
            .filter((payment) => payment.loanId === loan.id)
            .map((payment) => ({
              id: payment.id ?? "payment",
              date: payment.date,
              principal: payment.principal,
              interest: payment.interest,
              transactionId: payment.transactionId ?? null,
            })),
        }));
      }
      if (text.startsWith("SELECT date::text AS date, content FROM daily_notes")) {
        return state.dailyNotes.map(({ date, content }) => ({ date, content }));
      }
      throw new Error(`예상하지 못한 SQL: ${text}`);
    },
  };
  const db = {
    query: manager.query,
    transaction: async (work) => work(manager),
  };
  return { db, state, queries, manager };
}

function samplePayload() {
  return {
    formatVersion: 1,
    exportedAt: "2026-12-30T00:00:00.000Z",
    workspace: { name: "우리 가계" },
    categories: [
      { name: "식비", color: "#112233", sortOrder: 0, isActive: true },
      { name: "저축", color: "#445566", sortOrder: 1, isActive: true },
    ],
    payment_methods: [
      {
        id: "pm-card",
        name: "현대카드",
        type: "CREDIT_CARD",
        cardIssuer: "현대카드",
        billingDay: 14,
        rollToBusinessDay: true,
        targetPerformance: 500000,
        annualFee: 10000,
      },
      {
        id: "pm-cash",
        name: "현금",
        type: "CASH",
        cardIssuer: null,
        billingDay: null,
        rollToBusinessDay: true,
        targetPerformance: null,
        annualFee: null,
      },
    ],
    savings_plans: [
      {
        id: "sp-1",
        name: "희망두배",
        bank: "국민은행",
        monthlyAmount: 100000,
        transferDay: 5,
        rollToBusinessDay: true,
        startDate: "2026-01-05",
        termYears: 3,
      },
    ],
    loans: [
      {
        id: "loan-1",
        name: "전세 대출",
        bank: "카카오뱅크",
        owner: "어진",
        principalAmount: 120000000,
        remainingBalance: 110000000,
        interestRate: 3.5,
        rateType: "VARIABLE",
        interestMethod: "SIMPLE",
        repaymentType: "EQUAL_PRINCIPAL_AND_INTEREST",
        startDate: "2026-02-01",
        maturityDate: "2028-02-01",
        paymentDay: 15,
        monthlyPayment: 500000,
        earlyRepaymentFeeRate: 0.5,
        memo: "전세",
        graceEndDate: null,
        payments: [
          {
            date: "2026-12-15",
            principal: 100000,
            interest: 20000,
            transactionId: "tx-repay",
          },
        ],
      },
    ],
    transactions: [
      {
        id: "tx-repay",
        type: "VARIABLE",
        amount: 120000,
        title: "전세 대출 상환",
        category: "대출상환",
        memo: "원금 100000원 · 이자 20000원",
        date: "2026-12-15",
        paymentMethodId: null,
        approvalStatus: "APPROVED",
        recurrenceRule: null,
        rollToBusinessDay: false,
        recurrenceStopDate: null,
        savingsPlanId: null,
        recurrenceExceptions: [],
        balanceMode: null,
        isPerformanceExcluded: false,
        foodItems: [],
      },
      {
        id: "tx-coffee",
        type: "VARIABLE",
        amount: 4500,
        title: "아메리카노",
        category: "식비",
        memo: null,
        date: "2026-12-02",
        paymentMethodId: "pm-card",
        approvalStatus: "APPROVED",
        recurrenceRule: null,
        rollToBusinessDay: false,
        recurrenceStopDate: null,
        savingsPlanId: null,
        recurrenceExceptions: [],
        balanceMode: null,
        isPerformanceExcluded: false,
        foodItems: [
          { name: "원두", unitPrice: 12000, quantity: 1, expirationDate: "2027-01-10" },
        ],
      },
      {
        id: "tx-rent",
        type: "FIXED",
        amount: 500000,
        title: "월세",
        category: "주거",
        memo: null,
        date: "2026-01-10",
        paymentMethodId: "pm-card",
        approvalStatus: "APPROVED",
        recurrenceRule: "MONTHLY",
        rollToBusinessDay: true,
        recurrenceStopDate: null,
        savingsPlanId: null,
        recurrenceExceptions: ["2026-08-10"],
        balanceMode: null,
        isPerformanceExcluded: true,
        foodItems: [],
      },
      {
        id: "tx-savings",
        type: "VARIABLE",
        amount: 100000,
        title: "희망두배 납입",
        category: "저축",
        memo: null,
        date: "2026-12-05",
        paymentMethodId: "pm-cash",
        approvalStatus: "APPROVED",
        recurrenceRule: null,
        rollToBusinessDay: false,
        recurrenceStopDate: null,
        savingsPlanId: "sp-1",
        recurrenceExceptions: [],
        balanceMode: null,
        isPerformanceExcluded: false,
        foodItems: [],
      },
    ],
    daily_notes: [{ date: "2026-12-01", content: "월급날이라 예산을 새로 잡았다" }],
  };
}

test("가져오기 본문은 형식 버전·목록·항목 값을 검증하고 잘못된 파일을 400으로 거절한다", () => {
  const valid = parseWorkspaceExportPayload(samplePayload());
  assert.equal(valid.categories.length, 2);
  assert.equal(valid.transactions.length, 4);
  assert.equal(valid.transactions[1].foodItems[0].unitPrice, 12000);
  assert.deepEqual(valid.loans[0].payments[0], {
    date: "2026-12-15",
    principal: 100000,
    interest: 20000,
    transactionId: "tx-repay",
  });

  const expect400 = (payload, pattern) =>
    assert.throws(() => parseWorkspaceExportPayload(payload), (error) => {
      assert.equal(error.getStatus(), 400);
      if (pattern) assert.match(error.message, pattern);
      return true;
    });

  expect400(null, /형식이 올바르지 않습니다/);
  expect400([], /형식이 올바르지 않습니다/);
  expect400({ transactions: [], payment_methods: [], savings_plans: [], loans: [] }, /형식 버전/);
  expect400({ ...samplePayload(), formatVersion: 2 }, /지원하지 않는.*버전/);
  expect400({ ...samplePayload(), transactions: "nope" }, /목록이 배열이 아닙니다/);
  expect400({ ...samplePayload(), payment_methods: undefined }, /결제 수단 목록이 없습니다/);

  const mutateTx = (patch) => {
    const payload = samplePayload();
    payload.transactions[1] = { ...payload.transactions[1], ...patch };
    return payload;
  };
  expect400(mutateTx({ date: "2026-02-31" }), /날짜가 달력에 없습니다/);
  expect400(mutateTx({ date: "2026/12/02" }), /YYYY-MM-DD/);
  expect400(mutateTx({ amount: -5000 }), /허용 범위/);
  expect400(mutateTx({ amount: 1000.123 }), /소수 둘째 자리/);
  expect400(mutateTx({ type: "UNKNOWN" }), /유형/);
  expect400(mutateTx({ title: "" }), /내역 값이 비어 있습니다/);
  expect400(mutateTx({ id: "" }), /id가 없습니다/);
  expect400(mutateTx({ recurrenceExceptions: ["2026-13-01"] }), /날짜/);
  expect400(mutateTx({ foodItems: [{ name: "원두", unitPrice: 1000, quantity: 0 }] }), /수량/);

  const duplicateIds = samplePayload();
  duplicateIds.transactions[2].id = duplicateIds.transactions[1].id;
  expect400(duplicateIds, /같은 id가 두 번/);

  const badLoan = samplePayload();
  badLoan.loans[0].remainingBalance = 200000000;
  expect400(badLoan, /잔액/);

  const badLoanDates = samplePayload();
  badLoanDates.loans[0].startDate = "2028-03-01";
  expect400(badLoanDates, /실행일이 만기일보다 늦습니다/);

  // 예산(BALANCE) 기록은 음수 금액을 허용한다.
  const balance = samplePayload();
  balance.transactions[1] = { ...balance.transactions[1], type: "BALANCE", amount: -300000 };
  assert.equal(parseWorkspaceExportPayload(balance).transactions[1].amount, -300000);
});

test("가져오기는 수입(INCOME) 거래를 허용하고 저축 연결은 비운다", () => {
  const payload = samplePayload();
  payload.transactions[1] = {
    ...payload.transactions[1],
    type: "INCOME",
    amount: 3000000,
    category: "급여",
    title: "12월 급여",
    savingsPlanId: "sp-1",
  };
  const parsed = parseWorkspaceExportPayload(payload);
  assert.equal(parsed.transactions[1].type, "INCOME");
  assert.equal(parsed.transactions[1].savingsPlanId, null);

  const zeroIncome = samplePayload();
  zeroIncome.transactions[1] = {
    ...zeroIncome.transactions[1],
    type: "INCOME",
    amount: 0,
  };
  assert.throws(
    () => parseWorkspaceExportPayload(zeroIncome),
    (error) => {
      assert.equal(error.getStatus(), 400);
      assert.match(error.message, /0보다 커야/);
      return true;
    },
  );
});

test("조회자와 타 가계 사용자는 가져오기 전에 403으로 막히고 DB를 건드리지 않는다", async () => {
  const { db, queries } = createFakeDb();
  const service = new WorkspaceImportService(db, accessService());
  let transactionCalls = 0;
  const trackedDb = {
    transaction: async (work) => {
      transactionCalls += 1;
      return work(db);
    },
  };
  const guarded = new WorkspaceImportService(trackedDb, accessService());

  for (const userId of [VIEWER_ID, STRANGER_ID]) {
    await assert.rejects(
      guarded.importWorkspace(userId, WORKSPACE_ID, samplePayload()),
      (error) => error.getStatus() === 403,
    );
  }
  assert.equal(transactionCalls, 0);
  assert.equal(queries.length, 0);

  await assert.rejects(
    service.importWorkspace(MEMBER_ID, WORKSPACE_ID, { formatVersion: 1 }),
    (error) => error.getStatus() === 400,
  );
  assert.equal(queries.length, 0);
});

test("처음 가져오면 모든 항목이 추가되고 연결 ID가 새 가게 안의 ID로 바뀐다", async () => {
  const { db, state } = createFakeDb();
  const service = new WorkspaceImportService(db, accessService());
  const result = await service.importWorkspace(MEMBER_ID, WORKSPACE_ID, samplePayload());

  assert.equal(result.formatVersion, 1);
  assert.ok(result.importedAt);
  assert.deepEqual(result.summary, { added: 12, skipped: 0 });
  assert.deepEqual(result.results, {
    categories: { added: 2, skipped: 0 },
    paymentMethods: { added: 2, skipped: 0 },
    savingsPlans: { added: 1, skipped: 0 },
    loans: { added: 1, skipped: 0 },
    loanPayments: { added: 1, skipped: 0 },
    transactions: { added: 4, skipped: 0 },
    dailyNotes: { added: 1, skipped: 0 },
  });

  const card = state.paymentMethods.find((method) => method.name === "현대카드");
  const cash = state.paymentMethods.find((method) => method.name === "현금");
  assert.equal(card.targetPerformance, 500000);
  assert.equal(cash.cardIssuer, null);
  const plan = state.savingsPlans[0];
  assert.equal(plan.rollToBusinessDay, true);

  const coffee = state.transactions.find((tx) => tx.title === "아메리카노");
  assert.equal(coffee.paymentMethodId, card.id);
  assert.equal(coffee.amount, 4500);
  const savingsTx = state.transactions.find((tx) => tx.title === "희망두배 납입");
  assert.equal(savingsTx.savingsPlanId, plan.id);
  assert.equal(savingsTx.paymentMethodId, cash.id);
  const rent = state.transactions.find((tx) => tx.title === "월세");
  assert.equal(rent.recurrenceRule, "MONTHLY");
  assert.equal(rent.rollToBusinessDay, true);
  assert.deepEqual(rent.recurrenceExceptions, ["2026-08-10"]);
  assert.equal(rent.isPerformanceExcluded, true);

  assert.deepEqual(state.foodItems, [
    {
      transactionId: coffee.id,
      name: "원두",
      unitPrice: 12000,
      quantity: 1,
      expirationDate: "2027-01-10",
    },
  ]);

  const repayment = state.transactions.find((tx) => tx.title === "전세 대출 상환");
  assert.equal(state.loanPayments[0].loanId, state.loans[0].id);
  assert.equal(state.loanPayments[0].transactionId, repayment.id);
  assert.equal(state.loanPayments[0].principal, 100000);

  assert.equal(state.dailyNotes[0].createdBy, MEMBER_ID);

  // 카테고리 정렬 순서는 기존 최대값 다음으로 이어진다.
  assert.deepEqual(
    state.categories.map((category) => [category.name, category.sortOrder]),
    [
      ["식비", 0],
      ["저축", 1],
    ],
  );
});

test("같은 파일을 두 번 가져와도 이미 있는 항목은 건너뛰어 중복이 생기지 않는다", async () => {
  const { db, state } = createFakeDb();
  const service = new WorkspaceImportService(db, accessService());
  await service.importWorkspace(MEMBER_ID, WORKSPACE_ID, samplePayload());
  const snapshot = {
    categories: state.categories.length,
    paymentMethods: state.paymentMethods.length,
    savingsPlans: state.savingsPlans.length,
    loans: state.loans.length,
    loanPayments: state.loanPayments.length,
    transactions: state.transactions.length,
    foodItems: state.foodItems.length,
    dailyNotes: state.dailyNotes.length,
    activity: state.activity.length,
  };

  const second = await service.importWorkspace(OWNER_ID, WORKSPACE_ID, samplePayload());
  assert.deepEqual(second.summary, { added: 0, skipped: 12 });
  assert.deepEqual(second.results, {
    categories: { added: 0, skipped: 2 },
    paymentMethods: { added: 0, skipped: 2 },
    savingsPlans: { added: 0, skipped: 1 },
    loans: { added: 0, skipped: 1 },
    loanPayments: { added: 0, skipped: 1 },
    transactions: { added: 0, skipped: 4 },
    dailyNotes: { added: 0, skipped: 1 },
  });
  assert.deepEqual(
    {
      categories: state.categories.length,
      paymentMethods: state.paymentMethods.length,
      savingsPlans: state.savingsPlans.length,
      loans: state.loans.length,
      loanPayments: state.loanPayments.length,
      transactions: state.transactions.length,
      foodItems: state.foodItems.length,
      dailyNotes: state.dailyNotes.length,
      activity: state.activity.length,
    },
    snapshot,
  );
});

test("같은 내용의 거래가 여러 건이면 기존 건수만큼만 건너뛰고 나머지는 새로 추가한다", async () => {
  const payload = samplePayload();
  payload.categories = [];
  payload.payment_methods = [];
  payload.savings_plans = [];
  payload.loans = [];
  payload.daily_notes = [];
  const coffee = payload.transactions.find((tx) => tx.title === "아메리카노");
  payload.transactions = [
    { ...coffee, id: "coffee-1" },
    { ...coffee, id: "coffee-2" },
  ];
  const { db, state } = createFakeDb({
    transactions: [
      {
        id: "existing-coffee",
        type: "VARIABLE",
        amount: 4500,
        title: "아메리카노",
        category: "식비",
        memo: null,
        date: "2026-12-02",
        paymentMethodId: null,
        approvalStatus: "APPROVED",
        recurrenceRule: null,
        rollToBusinessDay: false,
        recurrenceStopDate: null,
        savingsPlanId: null,
        recurrenceExceptions: [],
        balanceMode: null,
        isPerformanceExcluded: false,
      },
    ],
    foodItems: [
      {
        transactionId: "existing-coffee",
        name: "원두",
        unitPrice: 12000,
        quantity: 1,
        expirationDate: "2027-01-10",
      },
    ],
  });
  const service = new WorkspaceImportService(db, accessService());

  const first = await service.importWorkspace(MEMBER_ID, WORKSPACE_ID, payload);
  assert.deepEqual(first.results.transactions, { added: 1, skipped: 1 });
  assert.equal(state.transactions.length, 2);
  // 기존 커피 1건 + 새 커피 1건이 각각 식재료 품목을 하나씩 갖는다.
  assert.equal(state.foodItems.length, 2);

  const second = await service.importWorkspace(MEMBER_ID, WORKSPACE_ID, payload);
  assert.deepEqual(second.results.transactions, { added: 0, skipped: 2 });
  assert.equal(state.transactions.length, 2);
});

test("내보낸 JSON은 다시 가져오기 형식으로 그대로 읽히고 비밀값·타인 정보는 담기지 않는다", async () => {
  const { db } = createFakeDb();
  const importer = new WorkspaceImportService(db, accessService());
  await importer.importWorkspace(MEMBER_ID, WORKSPACE_ID, samplePayload());

  const exporter = new WorkspaceExportService(db, accessService());
  const exported = await exporter.exportJson(MEMBER_ID, WORKSPACE_ID);

  assert.equal(exported.formatVersion, 1);
  assert.deepEqual(exported.workspace, { name: "우리 가계" });
  assert.equal(exported.transactions.length, 4);
  assert.equal(exported.payment_methods.length, 2);
  assert.equal(exported.savings_plans.length, 1);
  assert.equal(exported.loans.length, 1);
  assert.equal(exported.loans[0].payments.length, 1);
  assert.equal(exported.categories.length, 2);
  assert.equal(exported.daily_notes.length, 1);

  const serialized = JSON.stringify(exported);
  for (const forbidden of [
    "externalTransactionId",
    "external_account_id",
    "rawData",
    "webhook",
    "createdBy",
    "workspaceId",
    "password",
  ]) {
    assert.ok(!serialized.includes(forbidden), `${forbidden}가 내보내기에 포함되었습니다`);
  }

  // 내보낸 파일을 그대로 다시 파싱하면 항목 수가 일치한다.
  const reparsed = parseWorkspaceExportPayload(JSON.parse(serialized));
  assert.equal(reparsed.transactions.length, 4);
  assert.equal(reparsed.loans[0].payments[0].transactionId, exported.transactions.find((tx) => tx.title === "전세 대출 상환").id);
  assert.equal(
    reparsed.transactions.find((tx) => tx.title === "아메리카노").foodItems[0].name,
    "원두",
  );
});

test("내보내기 JSON은 거래의 반복 제외일과 식재료 품목, 대출 상환의 거래 연결을 포함한다", async () => {
  const queries = [];
  const rows = {
    transactions: [
      {
        id: "tx-1",
        type: "FIXED",
        amount: 500000,
        title: "월세",
        category: "주거",
        memo: null,
        date: "2026-01-10",
        paymentMethodId: "pm-1",
        approvalStatus: "APPROVED",
        recurrenceRule: "MONTHLY",
        rollToBusinessDay: true,
        recurrenceStopDate: null,
        savingsPlanId: null,
        balanceMode: null,
        isPerformanceExcluded: false,
        recurrenceExceptions: ["2026-08-10"],
        foodItems: [],
      },
    ],
  };
  const db = {
    query: async (sql) => {
      queries.push(sql);
      if (/FROM workspaces/.test(sql)) return [{ id: "ws-1", name: "우리 가계" }];
      if (/FROM transactions/.test(sql)) return rows.transactions;
      if (/FROM workspace_categories/.test(sql))
        return [{ name: "주거", color: "#112233", sortOrder: 0, isActive: true }];
      if (/FROM payment_methods/.test(sql)) return [{ id: "pm-1", name: "현금", type: "CASH" }];
      if (/FROM savings_plans/.test(sql)) return [];
      if (/FROM loans/.test(sql))
        return [
          {
            id: "l-1",
            name: "전세 대출",
            bank: "카카오뱅크",
            payments: [{ id: "p-1", date: "2026-12-15", principal: 100, interest: 20, transactionId: "tx-1" }],
          },
        ];
      if (/FROM daily_notes/.test(sql)) return [{ date: "2026-12-01", content: "메모" }];
      return [];
    },
  };
  const service = new WorkspaceExportService(db, accessService());
  const payload = await service.exportJson(MEMBER_ID, WORKSPACE_ID);

  assert.equal(payload.formatVersion, 1);
  assert.deepEqual(payload.transactions[0].recurrenceExceptions, ["2026-08-10"]);
  assert.deepEqual(payload.transactions[0].foodItems, []);
  assert.equal(payload.loans[0].payments[0].transactionId, "tx-1");
  assert.deepEqual(payload.daily_notes, [{ date: "2026-12-01", content: "메모" }]);
  assert.deepEqual(payload.categories, [
    { name: "주거", color: "#112233", sortOrder: 0, isActive: true },
  ]);
  // 외부 금융 연동 식별자와 원본 데이터는 조회하지 않는다.
  assert.ok(!queries.some((sql) => /external_|raw_data/.test(sql)));
  assert.ok(!queries.some((sql) => /created_by|workspace_members|discord/.test(sql)));
});

test("가져오기 컨트롤러는 로그인 사용자·가계·본문을 서비스로 넘긴다", async () => {
  const { db } = createFakeDb();
  const imports = new WorkspaceImportService(db, accessService());
  const exporter = new WorkspaceExportService(db, accessService());
  const controller = new WorkspaceExportController(exporter, imports);
  const result = await controller.importWorkspace(
    { id: MEMBER_ID },
    WORKSPACE_ID,
    samplePayload(),
  );
  assert.deepEqual(result.summary, { added: 12, skipped: 0 });
});

test("가져오기는 IP당 분당 5회·12MB 본문 한도를 쓰고 나머지 경로의 한도는 그대로다", () => {
  const importUrl = `/api/workspaces/${WORKSPACE_ID}/import?x=1`;
  assert.equal(isWorkspaceImportRequest("POST", importUrl), true);
  assert.equal(isWorkspaceImportRequest("post", `/api/workspaces/${WORKSPACE_ID}/import/`), true);
  assert.equal(isWorkspaceImportRequest("GET", importUrl), false);
  assert.equal(isWorkspaceImportRequest("POST", "/api/workspaces/join"), false);

  assert.deepEqual(rateLimitPolicy("POST", importUrl), {
    bucket: "workspace-import",
    limit: WORKSPACE_IMPORT_RATE_LIMIT,
  });
  assert.equal(WORKSPACE_IMPORT_RATE_LIMIT, 5);
  assert.equal(WORKSPACE_IMPORT_BODY_LIMIT_BYTES, 12 * 1024 * 1024);

  assert.deepEqual(rateLimitPolicy("GET", `/api/workspaces/${WORKSPACE_ID}/export?format=json`), {
    bucket: "api",
    limit: API_RATE_LIMIT,
  });
  assert.deepEqual(rateLimitPolicy("POST", "/api/auth/login"), {
    bucket: "auth",
    limit: AUTH_RATE_LIMIT,
  });
  assert.deepEqual(rateLimitPolicy("DELETE", "/api/users/me"), {
    bucket: "account-delete",
    limit: ACCOUNT_DELETE_RATE_LIMIT,
  });
  assert.equal(rateLimitPolicy("GET", "/api/health"), null);
  assert.equal(rateLimitPolicy("GET", "/api/metrics"), null);
  assert.equal(rateLimitPolicy("GET", "/not-api"), null);
});

test("거래 중복 판정 키는 금액 표기·제외일 순서·식재료 품목에 흔들리지 않는다", () => {
  const base = {
    type: "VARIABLE",
    amount: 4500,
    title: " 아메리카노 ",
    category: "식비",
    memo: null,
    date: "2026-12-02",
    paymentMethodId: "pm-1",
    approvalStatus: "APPROVED",
    recurrenceRule: null,
    rollToBusinessDay: false,
    recurrenceStopDate: null,
    savingsPlanId: null,
    recurrenceExceptions: [],
    balanceMode: null,
    isPerformanceExcluded: false,
    foodItems: [{ name: "원두", unitPrice: "12000.00", quantity: 1, expirationDate: null }],
  };
  assert.equal(transactionImportKey(base), transactionImportKey({ ...base, amount: "4500.00" }));
  assert.notEqual(
    transactionImportKey(base),
    transactionImportKey({ ...base, foodItems: [] }),
  );
  assert.notEqual(
    transactionImportKey(base),
    transactionImportKey({ ...base, paymentMethodId: "pm-2" }),
  );
  assert.equal(
    transactionImportKey({ ...base, recurrenceExceptions: ["2026-01-01", "2026-02-01"] }),
    transactionImportKey({ ...base, recurrenceExceptions: ["2026-02-01", "2026-01-01"] }),
  );
});
