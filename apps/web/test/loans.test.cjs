const test = require("node:test");
const assert = require("node:assert/strict");
const { estimate, summarize } = require("../.test-dist/loan-math.js");
const today = "2026-01-31";
const loan = { principalAmount: 2000000, remainingBalance: 1200000,
  interestRate: 3.85, paymentDay: 31, maturityDate: "2026-12-31", repaymentType: "EQUAL_PRINCIPAL" };
test("원금균등과 월 예상 이자", () => {
  const info = estimate(loan,today);
  assert.equal(info.interest,3850);
  assert.equal(info.payment,103850);
  assert.equal(info.progress,40);
  assert.equal(estimate({...loan, monthlyPayment:120000},today).payment,120000);
});
test("한도 사용률과 상환율 분리",()=>{
  const line = {...loan,repaymentType:"CREDIT_LINE"};
  assert.equal(estimate(line,today).progress,60);
  assert.deepEqual(summarize([loan,line],today), {balance:2400000,original:2000000,paid:800000,payment:107700,progress:40});
});
test("거치, 만기, 완납",()=>{
  const grace = estimate({...loan,graceEndDate:today},today);
  assert.equal(grace.status,"거치중");
  assert.equal(grace.payment,3850);
  assert.equal(estimate({...loan,remainingBalance:0},today).status,"완납");
  const bullet = {...loan,repaymentType:"BULLET"};
  assert.equal(estimate(bullet,today).payment,3850);
  assert.equal(estimate(bullet,loan.maturityDate).payment,1203850);
  assert.equal(estimate(bullet,loan.maturityDate).days,0);
});
test("무이자 원리금균등과 2월 말일",()=>{
  assert.equal(estimate({...loan,repaymentType:"EQUAL_PRINCIPAL_AND_INTEREST",interestRate:0},"2026-02-28").payment,109091);
});
