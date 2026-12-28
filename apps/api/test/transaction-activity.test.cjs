const assert = require("node:assert/strict");
const test = require("node:test");
const { TransactionService } = require("../dist/transactions/transaction.service");

function createService(item, queries) {
  const state = { removed: false, saved: false };
  const manager = {
    findOne: async () => item,
    query: async (sql, params) => {
      queries.push({ sql, params });
      return [];
    },
    remove: async () => {
      state.removed = true;
    },
    save: async () => {
      state.saved = true;
    },
  };
  const service = new TransactionService(
    {},
    {},
    { transaction: async (work) => work(manager) },
    { transactionCreated: async () => {} },
  );
  return { service, state };
}

test("거래 삭제 시 트랜잭션 안에서 사용자 활동 기록을 남긴다", async () => {
  const queries = [];
  const { service, state } = createService(
    { id: "tx-1", workspaceId: "ws-1", type: "VARIABLE", recurrenceRule: null },
    queries,
  );
  const result = await service.remove("tx-1", "ws-1", "user-1");
  assert.deepEqual(result, { id: "tx-1" });
  assert.equal(state.removed, true);
  const activity = queries.find(({ sql }) => /INSERT INTO mercury_usage_activity/.test(sql));
  assert.ok(activity, "삭제 성공 시 활동 기록 쿼리가 실행되어야 한다");
  assert.equal(activity.params[0], "user-1");
});

test("정기 지출의 특정 회차 삭제도 활동 기록을 남긴다", async () => {
  const queries = [];
  const { service, state } = createService(
    {
      id: "tx-2",
      workspaceId: "ws-1",
      type: "FIXED",
      recurrenceRule: "MONTHLY",
      date: "2026-01-05",
      recurrenceExceptions: [],
      recurrenceStopDate: null,
    },
    queries,
  );
  const result = await service.remove("tx-2", "ws-1", "user-2", "ONE", "2026-12-05");
  assert.deepEqual(result, { id: "tx-2" });
  assert.equal(state.saved, true);
  assert.equal(state.removed, false);
  const activity = queries.find(({ sql }) => /INSERT INTO mercury_usage_activity/.test(sql));
  assert.ok(activity, "회차 삭제 성공 시에도 활동 기록 쿼리가 실행되어야 한다");
  assert.equal(activity.params[0], "user-2");
});
