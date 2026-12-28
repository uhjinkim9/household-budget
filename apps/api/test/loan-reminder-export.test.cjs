const assert = require("node:assert/strict");
const test = require("node:test");
const {
  LoanPaymentReminderScheduler,
} = require("../dist/notifications/loan-payment-reminder.scheduler");
const {
  clampedPaymentDate,
  isLoanPaymentDueToday,
  todayInKorea,
} = require("../dist/notifications/loan-payment-reminder.util");
const {
  buildTransactionsCsv,
  csvCell,
} = require("../dist/workspaces/workspace-export.util");
const {
  WorkspaceExportService,
} = require("../dist/workspaces/workspace-export.service");
const {
  WorkspaceExportController,
} = require("../dist/workspaces/workspace-export.controller");

test("상환일은 말일을 기준으로 보정되고 UTC로 계산한다", () => {
  assert.equal(clampedPaymentDate(2026, 2, 31), "2026-02-28");
  assert.equal(clampedPaymentDate(2028, 2, 31), "2028-02-29");
  assert.equal(clampedPaymentDate(2026, 4, 31), "2026-04-30");
  assert.equal(clampedPaymentDate(2026, 12, 31), "2026-12-31");
  assert.equal(isLoanPaymentDueToday("2026-02-28", 31), true);
  assert.equal(isLoanPaymentDueToday("2026-02-27", 31), false);
  assert.equal(todayInKorea(new Date("2026-12-28T15:00:00Z")), "2026-12-29");
});

function reminderScheduler(loans, delivered = true, configured = true) {
  const sent = [];
  const db = {
    query: async (sql) => (typeof loans === "function" ? loans(sql) : loans),
  };
  const discord = {
    sendToWorkspace: async (workspaceId, content) => {
      sent.push({ workspaceId, content });
      return { delivered, configured };
    },
  };
  return {
    scheduler: new LoanPaymentReminderScheduler(db, discord),
    sent,
  };
}

test("상환일이 오늘인 대출에만 Discord 알림을 보내고 같은 날 재실행은 건너뛴다", async () => {
  const { scheduler, sent } = reminderScheduler([
    {
      id: "loan-feb",
      workspaceId: "ws-1",
      name: "전세 대출",
      bank: "카카오뱅크",
      paymentDay: 31,
      remainingBalance: 120000000,
      monthlyPayment: 500000,
    },
    {
      id: "loan-15",
      workspaceId: "ws-1",
      name: "신용 대출",
      bank: "토스뱅크",
      paymentDay: 15,
      remainingBalance: 3000000,
      monthlyPayment: null,
    },
  ]);
  const feb28 = new Date("2026-02-28T00:00:00Z");
  await scheduler.notifyToday(feb28);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].workspaceId, "ws-1");
  assert.match(sent[0].content, /🏦 \*\*오늘 전세 대출\(카카오뱅크\) 상환일입니다!\*\*/);
  assert.match(sent[0].content, /120,000,000원/);
  assert.match(sent[0].content, /500,000원/);

  await scheduler.notifyToday(feb28);
  assert.equal(sent.length, 1);

  await scheduler.notifyToday(new Date("2026-03-15T00:00:00Z"));
  assert.equal(sent.length, 2);
  assert.match(sent[1].content, /신용 대출\(토스뱅크\)/);
});

test("Discord 전송에 실패하면 같은 날 다시 시도할 수 있게 중복 방지 기록을 되돌린다", async () => {
  const loan = {
    id: "loan-fail",
    workspaceId: "ws-1",
    name: "자동차 할부",
    bank: "현대캐피탈",
    paymentDay: 5,
    remainingBalance: 1000000,
    monthlyPayment: null,
  };
  const { scheduler, sent } = reminderScheduler([loan], false, true);
  const now = new Date("2026-03-05T00:00:00Z");
  await scheduler.notifyToday(now);
  await scheduler.notifyToday(now);
  assert.equal(sent.length, 2);
});

test("CSV는 BOM·헤더·이스케이프·수식 인젝션 방어를 포함한다", () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(csvCell("+1"), '"\'+1"');
  assert.equal(csvCell("-5"), '"\'-5"');
  assert.equal(csvCell("@SUM"), '"\'@SUM"');
  assert.equal(csvCell("일반 메모"), '"일반 메모"');

  const csv = buildTransactionsCsv([
    {
      date: "2026-12-01",
      type: "FIXED",
      category: "주거",
      title: '월세 "12월"',
      amount: 780000,
      memo: "=SUM(A1:A2)",
    },
    {
      date: "2026-12-02",
      type: "VARIABLE",
      category: "식비",
      title: "점심",
      amount: 12000,
      memo: null,
    },
  ]);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const lines = csv.slice(1).trim().split("\r\n");
  assert.equal(lines[0], "날짜,유형,카테고리,내역,금액,메모");
  assert.equal(
    lines[1],
    '"2026-12-01","정기 지출","주거","월세 ""12월""","780000","\'=SUM(A1:A2)"',
  );
  assert.equal(
    lines[2],
    '"2026-12-02","일반 지출","식비","점심","12000",""',
  );
});

function exportService() {
  const queries = [];
  const db = {
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (/FROM workspaces/.test(sql)) return [{ id: "ws-1", name: "우리 가계" }];
      if (/FROM transactions/.test(sql))
        return [
          {
            id: "tx-1",
            type: "VARIABLE",
            amount: 12000,
            title: "점심",
            category: "식비",
            memo: null,
            date: "2026-12-02",
          },
        ];
      if (/FROM payment_methods/.test(sql))
        return [{ id: "pm-1", name: "현금", type: "CASH" }];
      if (/FROM savings_plans/.test(sql))
        return [{ id: "sp-1", name: "희망두배", bank: "국민은행" }];
      if (/FROM loans/.test(sql))
        return [{ id: "l-1", name: "전세 대출", bank: "카카오뱅크", payments: [] }];
      return [];
    },
  };
  const accessCalls = [];
  const access = {
    assertViewer: async (userId, workspaceId) => {
      accessCalls.push({ userId, workspaceId });
    },
  };
  return {
    service: new WorkspaceExportService(db, access),
    queries,
    accessCalls,
  };
}

test("JSON 내보내기는 가계 요약 4개 섹션을 돌려주고 조회 권한을 확인한다", async () => {
  const { service, accessCalls } = exportService();
  const payload = await service.exportJson("user-1", "ws-1");
  assert.deepEqual(accessCalls, [{ userId: "user-1", workspaceId: "ws-1" }]);
  assert.equal(payload.workspace.name, "우리 가계");
  assert.equal(payload.transactions.length, 1);
  assert.equal(payload.payment_methods[0].name, "현금");
  assert.equal(payload.savings_plans[0].name, "희망두배");
  assert.equal(payload.loans[0].name, "전세 대출");
  assert.ok(payload.exportedAt);
});

test("CSV 내보내기 컨트롤러는 첨부 헤더와 BOM CSV를 내려준다", async () => {
  const { service } = exportService();
  const controller = new WorkspaceExportController(service);
  const headers = {};
  let body;
  const res = {
    setHeader: (name, value) => {
      headers[name.toLowerCase()] = value;
    },
    send: (value) => {
      body = value;
    },
  };
  await controller.exportWorkspace({ id: "user-1" }, "ws-1", "csv", res);
  assert.match(headers["content-type"], /text\/csv/);
  assert.match(headers["content-disposition"], /attachment; filename="household-budget-\d{4}-\d{2}-\d{2}\.csv"/);
  assert.equal(body.charCodeAt(0), 0xfeff);
  assert.match(body, /점심/);

  await assert.rejects(
    controller.exportWorkspace({ id: "user-1" }, "ws-1", "xml", res),
    /json 또는 csv/,
  );
});
