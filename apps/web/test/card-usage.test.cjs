const assert = require("node:assert/strict");
const test = require("node:test");
const {
  summarizeCardUsage,
  cardUsageHref,
} = require("../.test-dist/card-usage.js");

const from = "2026-12-01";
const to = "2026-12-31";
const cards = [
  { id: "card-1", name: "신한 딥드림", type: "CREDIT_CARD", billingDay: 14, targetPerformance: 1000000 },
  { id: "card-2", name: "토스 체크카드", type: "CHECK_CARD", targetPerformance: 300000 },
];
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

test("이번 달 카드 사용액에 매월 반복되는 정기 지출을 포함한다", () => {
  const items = [
    // 작년에 등록한 정기 지출: 원래 날짜는 기간 밖이지만 이번 달 회차가 있음
    tx({
      id: "rent",
      paymentMethodId: "card-1",
      type: "FIXED",
      amount: 500000,
      date: "2025-03-05",
      recurrenceRule: "MONTHLY",
    }),
    // 이번 달에 새로 등록한 정기 지출(예정일이 아직 오지 않음)
    tx({
      id: "subscription",
      paymentMethodId: "card-1",
      type: "FIXED",
      amount: 17000,
      date: "2026-12-28",
      recurrenceRule: "MONTHLY",
    }),
    tx({ id: "coffee", paymentMethodId: "card-1", type: "VARIABLE", amount: 5000, date: "2026-12-03" }),
    // 다른 카드
    tx({ id: "bus", paymentMethodId: "card-2", type: "VARIABLE", amount: 1500, date: "2026-12-10" }),
    // 기간 밖 일반 지출
    tx({ id: "last-month", paymentMethodId: "card-1", type: "VARIABLE", amount: 99999, date: "2026-11-30" }),
    // 중지·제외된 정기 지출
    tx({
      id: "stopped",
      paymentMethodId: "card-1",
      type: "FIXED",
      amount: 7000,
      date: "2026-01-10",
      recurrenceRule: "MONTHLY",
      recurrenceStopDate: "2026-11-01",
    }),
    tx({
      id: "excepted",
      paymentMethodId: "card-1",
      type: "FIXED",
      amount: 8000,
      date: "2026-01-11",
      recurrenceRule: "MONTHLY",
      recurrenceExceptions: ["2026-12-11"],
    }),
    // 예산(선결제 포함)은 카드 사용액이 아님
    tx({ id: "budget", type: "BALANCE", amount: 1000000, date: "2026-12-01" }),
    tx({ id: "prepay", paymentMethodId: "card-1", type: "BALANCE", amount: -400000, date: "2026-12-14" }),
    // 결제 수단 미지정
    tx({ id: "unassigned", type: "VARIABLE", amount: 3000, date: "2026-12-05" }),
  ];

  const [first, second] = summarizeCardUsage(cards, items, from, to);
  assert.equal(first.used, 500000 + 17000 + 5000);
  assert.equal(first.progress, 52.2);
  assert.equal(second.used, 1500);
  assert.equal(second.progress, 0.5);
});

test("같은 거래가 원본과 펼쳐진 회차로 중복되어 들어와도 한 번만 합산한다", () => {
  const original = tx({
    id: "rent",
    paymentMethodId: "card-1",
    type: "FIXED",
    amount: 500000,
    date: "2025-03-05",
    recurrenceRule: "MONTHLY",
  });
  const expanded = {
    ...original,
    date: "2026-12-05",
    seriesDate: "2025-03-05",
  };
  const [usage] = summarizeCardUsage(cards, [original, expanded], from, to);
  assert.equal(usage.used, 500000);
});

test("수입(INCOME)은 결제 수단이 연결돼 있어도 카드 사용액·실적에 잡지 않는다", () => {
  const items = [
    tx({ id: "salary", paymentMethodId: "card-1", type: "INCOME", amount: 3000000, date: "2026-12-25" }),
    tx({
      id: "monthly-income",
      paymentMethodId: "card-2",
      type: "INCOME",
      amount: 500000,
      date: "2025-03-05",
      recurrenceRule: "MONTHLY",
    }),
    tx({ id: "coffee", paymentMethodId: "card-1", type: "VARIABLE", amount: 5000, date: "2026-12-03" }),
  ];
  const [first, second] = summarizeCardUsage(cards, items, from, to);
  assert.equal(first.used, 5000);
  assert.equal(second.used, 0);
});

test("카드 사용액 링크는 해당 카드와 이번 달로 거래 내역을 연다", () => {
  const href = cardUsageHref("card-1", "2026-12-01");
  const url = new URL(href, "https://example.test");
  assert.equal(url.pathname, "/transactions");
  assert.equal(url.searchParams.get("type"), "SPENDING");
  assert.equal(url.searchParams.get("paymentMethodId"), "card-1");
  assert.equal(url.searchParams.get("month"), "2026-12");
});
