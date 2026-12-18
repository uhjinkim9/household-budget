const assert = require("node:assert/strict");
const test = require("node:test");
const {
  createDemoData,
  DEMO_BUDGET,
  DEMO_CATEGORIES,
  DEMO_PAYMENT_METHODS,
} = require("../.test-dist/demo.js");

const sumByCategory = (items, category) =>
  items
    .filter((item) => item.type !== "BALANCE" && item.category === category)
    .reduce((sum, item) => sum + item.amount, 0);

test("데모 데이터는 이번 달과 지난달 같은 기간 거래를 만든다", () => {
  const demo = createDemoData("2026-12-18");

  assert.equal(demo.month, "2026-12");
  assert.equal(demo.previousMonth, "2026-11");
  assert.equal(demo.budget, DEMO_BUDGET);
  assert.ok(demo.currentItems.every((item) => item.date.startsWith("2026-12-")));
  assert.ok(demo.previousItems.every((item) => item.date.startsWith("2026-11-")));
  // 미래 날짜가 생기지 않는다
  assert.ok(demo.currentItems.every((item) => item.date <= "2026-12-18"));
  assert.ok(demo.previousItems.every((item) => item.date <= "2026-11-18"));
  // 지난달 데이터에는 반복 규칙을 넣지 않아 캘린더에 중복 표시되지 않는다
  assert.ok(demo.previousItems.every((item) => !item.recurrenceRule));
});

test("데모 카테고리 흐름: 식비는 빠르고, 교통은 느리고, 의료는 새로 생김", () => {
  const demo = createDemoData("2026-12-18");

  assert.equal(sumByCategory(demo.currentItems, "식비"), 274000);
  assert.equal(sumByCategory(demo.previousItems, "식비"), 180200);
  assert.equal(sumByCategory(demo.currentItems, "교통"), 52000);
  assert.equal(sumByCategory(demo.previousItems, "교통"), 78000);
  assert.equal(sumByCategory(demo.currentItems, "의료"), 12000);
  assert.equal(sumByCategory(demo.previousItems, "의료"), 0);
  assert.equal(sumByCategory(demo.currentItems, "주거"), 780000);
  assert.equal(sumByCategory(demo.previousItems, "주거"), 780000);
});

test("데모 데이터의 모든 결제 수단과 카테고리는 실제 목록에 존재한다", () => {
  const demo = createDemoData("2026-12-18");
  const categoryNames = new Set(DEMO_CATEGORIES.map((category) => category.name));
  const methodIds = new Set(DEMO_PAYMENT_METHODS.map((method) => method.id));
  const items = [...demo.currentItems, ...demo.previousItems];

  for (const item of items) {
    if (item.type === "BALANCE") continue;
    assert.ok(categoryNames.has(item.category), `알 수 없는 카테고리: ${item.category}`);
    if (item.paymentMethodId) {
      assert.ok(methodIds.has(item.paymentMethodId), `알 수 없는 결제 수단: ${item.paymentMethodId}`);
    }
  }
  // 데모에는 저축 카테고리를 넣지 않아 서버 조회가 발생하지 않는다
  assert.ok(!categoryNames.has("저축"));
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
});

test("달 초나 월말에도 날짜를 현재 월·전월 마지막 날로 잘라 맞춘다", () => {
  const early = createDemoData("2026-12-02");
  assert.ok(early.currentItems.every((item) => item.date <= "2026-12-02"));
  assert.ok(early.previousItems.every((item) => item.date <= "2026-11-02"));

  const monthEnd = createDemoData("2026-03-31");
  assert.equal(monthEnd.previousMonth, "2026-02");
  assert.ok(monthEnd.previousItems.every((item) => item.date <= "2026-02-28"));
});
