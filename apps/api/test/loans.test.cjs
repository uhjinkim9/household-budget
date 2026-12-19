const test = require("node:test");
const assert = require("node:assert/strict");
const { ValidationPipe } = require("@nestjs/common");
const { LoanDto, PaymentDto } = require("../dist/loans/loans.controller");
const pipe = new ValidationPipe({ whitelist: true, transform: true });
const validate = (body, metatype = LoanDto) => pipe.transform(body, { type: "body", metatype });
const loan = {
  name: "전세 대출", bank: "은행", principalAmount: 100000000, remainingBalance: 90000000,
  repaymentType: "BULLET", interestRate: 3.85, rateType: "FIXED", maturityDate: "2030-01-01", paymentDay: 31,
};
test("잔액 범위, 금리 정밀도, 실제 날짜와 납입일을 검증한다", async () => {
  await validate(loan);
  await validate({ ...loan, remainingBalance: 0 });
  for (const invalid of [{ remainingBalance: 100000001 }, { remainingBalance: -1 },
    { interestRate: 3.851 }, { maturityDate: "2027-02-29" }, { paymentDay: 32 }, { bank: " " }]) {
    await assert.rejects(validate({ ...loan, ...invalid }), { status: 400 });
  }
});
test("이자만 납입할 수 있고 음수 원금은 거부한다", async () => {
  const payment = { principal: 0, interest: 10000, expense: true, version: 1 };
  await validate(payment, PaymentDto);
  await assert.rejects(validate({ ...payment, principal: -1 }, PaymentDto), { status: 400 });
});

test("만기일과 납입일을 각각 또는 함께 없앨 수 있다", async () => {
  for (const schedule of [{ maturityDate: null }, { paymentDay: null }, { maturityDate: null, paymentDay: null }]) {
    await validate({ ...loan, ...schedule });
  }
});
