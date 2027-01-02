const assert = require("node:assert/strict");
const test = require("node:test");
const {
  CATEGORY_PACE_EXPANDED_KEY,
  PACE_NOISE_FLOOR,
  PACE_SIMILAR_RATE,
  parsePaceExpanded,
  paceWindow,
  paceStatus,
  categoryAmounts,
  summarizeCategoryPace,
  formatSignedWon,
  formatRate,
} = require("../.test-dist/category-pace.js");

const tx = (overrides) => ({
  type: "VARIABLE",
  amount: 0,
  category: "식비",
  date: "2026-12-01",
  ...overrides,
});

test("진행 중인 달은 1일~오늘까지를 지난달 같은 일자까지와 비교한다", () => {
  const pace = paceWindow("2026-12", "2026-12-16");

  assert.equal(pace.inProgress, true);
  assert.equal(pace.future, false);
  assert.equal(pace.current.from, "2026-12-01");
  assert.equal(pace.current.to, "2026-12-16");
  assert.equal(pace.current.days, 16);
  assert.equal(pace.current.label, "12월 1일~16일");

  assert.equal(pace.previousMonth, "2026-11");
  assert.equal(pace.previous.from, "2026-11-01");
  assert.equal(pace.previous.to, "2026-11-16");
  assert.equal(pace.previous.days, 16);
  assert.equal(pace.previous.label, "11월 1일~16일");

  assert.equal(pace.caption, "12월 1일~16일 vs 11월 1일~16일");
});

test("지난 달을 고르면 그 달 전체를 전월 전체와 비교한다", () => {
  const pace = paceWindow("2026-11", "2026-12-16");

  assert.equal(pace.inProgress, false);
  assert.equal(pace.future, false);
  assert.equal(pace.current.from, "2026-11-01");
  assert.equal(pace.current.to, "2026-11-30");
  assert.equal(pace.current.days, 30);
  assert.equal(pace.current.label, "11월 전체");
  assert.equal(pace.previous.from, "2026-10-01");
  assert.equal(pace.previous.to, "2026-10-31");
  assert.equal(pace.previous.label, "10월 전체");
  assert.equal(pace.caption, "11월 전체 vs 10월 전체");
});

test("전월에 없는 일자는 전월 마지막 날로 맞춘다 (3월 31일 → 2월 28일)", () => {
  const pace = paceWindow("2026-03", "2026-03-31");

  assert.equal(pace.current.to, "2026-03-31");
  assert.equal(pace.previous.to, "2026-02-28");
  assert.equal(pace.previous.days, 28);
  assert.equal(pace.previous.label, "2월 1일~28일");
});

test("해가 바뀌어도 전월 기간을 맞게 계산한다 (1월 10일 → 작년 12월 1~10일)", () => {
  const pace = paceWindow("2026-01", "2026-01-10");

  assert.equal(pace.inProgress, true);
  assert.equal(pace.previousMonth, "2025-12");
  assert.equal(pace.previous.from, "2025-12-01");
  assert.equal(pace.previous.to, "2025-12-10");
  assert.equal(pace.previous.label, "12월 1일~10일");
});

test("아직 오지 않은 달은 future로 표시한다", () => {
  const pace = paceWindow("2027-01", "2026-12-16");

  assert.equal(pace.future, true);
  assert.equal(pace.inProgress, false);
  assert.equal(pace.previous.from, "2026-12-01");
  assert.equal(pace.previous.to, "2026-12-31");
});

test("페이스 상태는 증감률 ±10%와 5천원 미만 차이를 기준으로 나눈다", () => {
  assert.equal(paceStatus(130000, 100000), "FAST");
  assert.equal(paceStatus(110000, 100000), "SIMILAR"); // 정확히 +10%는 비슷
  assert.equal(paceStatus(111000, 100000), "FAST");
  assert.equal(paceStatus(80000, 100000), "SLOW");
  assert.equal(paceStatus(90000, 100000), "SIMILAR"); // 정확히 -10%는 비슷
  assert.equal(paceStatus(88000, 100000), "SLOW");

  // 새로 생긴 카테고리 / 이번 달에 사라진 카테고리
  assert.equal(paceStatus(12000, 0), "NEW");
  assert.equal(paceStatus(0, 35000), "ENDED");
  assert.equal(paceStatus(0, 0), "SIMILAR");

  // 소액 카테고리는 비율이 커도 비슷으로 본다
  assert.ok(3000 < PACE_NOISE_FLOOR);
  assert.equal(paceStatus(3000, 1000), "SIMILAR");
  assert.equal(paceStatus(9000, 2000), "FAST");
  assert.equal(PACE_SIMILAR_RATE, 10);
});

test("카테고리 합산은 예산(BALANCE)·수입(INCOME) 거래와 기준일 이후 거래를 뺀다", () => {
  const items = [
    tx({ category: "식비", amount: 12000, date: "2026-12-03" }),
    tx({ category: "식비", amount: 8000, date: "2026-12-16" }),
    tx({ category: "식비", amount: 50000, date: "2026-12-25" }), // 오늘 이후
    tx({ category: "교통", type: "FIXED", amount: 55000, date: "2026-12-05" }),
    tx({ category: "저축", type: "BALANCE", amount: 300000, date: "2026-12-01" }),
    tx({ category: "급여", type: "INCOME", amount: 3000000, date: "2026-12-25" }),
    tx({ category: "부수입", type: "INCOME", amount: 200000, date: "2026-12-10" }),
    tx({ category: "기타", amount: 0, date: "2026-12-06" }),
  ];

  const totals = categoryAmounts(items, "2026-12-16");
  assert.equal(totals.get("식비"), 20000);
  assert.equal(totals.get("교통"), 55000);
  assert.equal(totals.has("저축"), false);
  assert.equal(totals.has("급여"), false);
  assert.equal(totals.has("부수입"), false);
  assert.equal(totals.has("기타"), false);
});

test("카테고리별 페이스: 증감액·증감률·상태·합계를 함께 만든다", () => {
  const current = [
    tx({ category: "식비", amount: 240000, date: "2026-12-02" }),
    tx({ category: "식비", amount: 60000, date: "2026-12-14" }),
    tx({ category: "교통", amount: 50000, date: "2026-12-08" }),
    tx({ category: "취미", amount: 40000, date: "2026-12-11" }), // 새로 생김
    tx({ category: "식비", amount: 90000, date: "2026-12-28" }), // 기준일 이후
  ];
  const previous = [
    tx({ category: "식비", amount: 250000, date: "2026-11-04" }),
    tx({ category: "교통", amount: 70000, date: "2026-11-10" }),
    tx({ category: "생활", amount: 35000, date: "2026-11-12" }), // 이번 달 없음
    tx({ category: "식비", amount: 400000, date: "2026-11-20" }), // 기간 밖(16일 이후)
  ];

  const report = summarizeCategoryPace(current, previous, {
    currentTo: "2026-12-16",
    previousTo: "2026-11-16",
  });

  assert.deepEqual(
    report.rows.map((row) => row.category),
    ["식비", "교통", "취미", "생활"],
  );

  const [food, transport, hobby, living] = report.rows;
  assert.equal(food.current, 300000);
  assert.equal(food.previous, 250000);
  assert.equal(food.delta, 50000);
  assert.equal(food.rate, 20);
  assert.equal(food.status, "FAST");

  assert.equal(transport.current, 50000);
  assert.equal(transport.previous, 70000);
  assert.equal(transport.delta, -20000);
  assert.equal(transport.rate, -28.6);
  assert.equal(transport.status, "SLOW");

  assert.equal(hobby.previous, 0);
  assert.equal(hobby.rate, null);
  assert.equal(hobby.status, "NEW");

  assert.equal(living.current, 0);
  assert.equal(living.rate, -100);
  assert.equal(living.status, "ENDED");

  assert.equal(report.total.current, 390000);
  assert.equal(report.total.previous, 355000);
  assert.equal(report.total.delta, 35000);
  assert.equal(report.scale, 300000);
  assert.equal(report.hasData, true);
  assert.deepEqual(report.statusCounts, {
    FAST: 1,
    SIMILAR: 0,
    SLOW: 1,
    NEW: 1,
    ENDED: 1,
  });
});

test("카테고리별 페이스: 비교할 지출이 없으면 빈 결과를 돌려준다", () => {
  const report = summarizeCategoryPace([], [], {});
  assert.equal(report.hasData, false);
  assert.deepEqual(report.rows, []);
  assert.equal(report.total.current, 0);
  assert.equal(report.total.status, "SIMILAR");
});

test("카테고리별 페이스 펼침 상태는 저장된 값이 있을 때만 펼침으로 본다", () => {
  assert.equal(CATEGORY_PACE_EXPANDED_KEY, "budget-category-pace-expanded");
  assert.equal(parsePaceExpanded(null), false);
  assert.equal(parsePaceExpanded(undefined), false);
  assert.equal(parsePaceExpanded(""), false);
  assert.equal(parsePaceExpanded("0"), false);
  assert.equal(parsePaceExpanded("1"), true);
});

test("증감액·증감률 표기", () => {
  assert.equal(formatSignedWon(60000), "+60,000원");
  assert.equal(formatSignedWon(-4500), "-4,500원");
  assert.equal(formatSignedWon(0), "0원");
  assert.equal(formatRate(23), "+23%");
  assert.equal(formatRate(-4.25), "-4.2%");
  assert.equal(formatRate(0), "0%");
  assert.equal(formatRate(null), "신규");
});
