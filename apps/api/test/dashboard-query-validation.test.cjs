require("reflect-metadata");
const assert = require("node:assert/strict");
const test = require("node:test");
const { Module, ValidationPipe } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const { getRepositoryToken } = require("@nestjs/typeorm");
const passport = require("passport");
const { DashboardController } = require("../dist/dashboard/dashboard.controller");
const { Transaction } = require("../dist/entities/transaction.entity");
const { PaymentMethod } = require("../dist/entities/payment-method.entity");
const { WorkspaceAccessService } = require("../dist/workspaces/workspace-access.service");
const { KoreanBusinessDayService } = require("../dist/holidays/korean-business-day.service");

const USER_ID = "00000000-0000-4000-8000-000000000001";
const WORKSPACE_ID = "00000000-0000-4000-8000-000000000002";

// JWT 가드가 실제 인증 대신 고정 사용자를 돌려주도록 가짜 passport 전략을 등록합니다.
passport.use("jwt", {
  authenticate() {
    this.success({ id: USER_ID, email: "test@example.com" });
  },
});

class DashboardValidationTestModule {}

const accessCalls = [];
Module({
  controllers: [DashboardController],
  providers: [
    {
      provide: getRepositoryToken(Transaction),
      useValue: { find: async () => [] },
    },
    {
      provide: getRepositoryToken(PaymentMethod),
      useValue: { findBy: async () => [] },
    },
    {
      provide: WorkspaceAccessService,
      useValue: {
        assertViewer: async (userId, workspaceId) => {
          accessCalls.push({ userId, workspaceId });
          return { role: "OWNER" };
        },
        assertEditor: async (userId, workspaceId) => {
          accessCalls.push({ userId, workspaceId });
          return { role: "OWNER" };
        },
      },
    },
    {
      provide: KoreanBusinessDayService,
      useValue: { nextBusinessDay: async (date) => date },
    },
  ],
})(DashboardValidationTestModule);

let app;
let baseUrl;

test.before(async () => {
  app = await NestFactory.create(DashboardValidationTestModule, { logger: false });
  app.setGlobalPrefix("api");
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address();
  baseUrl = `http://127.0.0.1:${address.port}/api`;
});

test.after(async () => {
  await app?.close();
});

const get = async (path) => {
  const response = await fetch(`${baseUrl}${path}`);
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
};

test("dashboard endpoints keep working for a valid workspaceId and date query", async () => {
  accessCalls.length = 0;
  const balance = await get(
    `/dashboard/balance?workspaceId=${WORKSPACE_ID}&asOf=2026-12-19`,
  );
  assert.equal(balance.status, 200);
  assert.equal(balance.body.balance, 0);
  assert.equal(balance.body.mode, "CUMULATIVE");

  const nextPayment = await get(
    `/dashboard/next-card-payment-balance?workspaceId=${WORKSPACE_ID}&asOf=2026-12-19`,
  );
  assert.equal(nextPayment.status, 200);

  const summary = await get(
    `/dashboard/summary?workspaceId=${WORKSPACE_ID}&from=2026-12-01&to=2026-12-31`,
  );
  assert.equal(summary.status, 200);
  assert.equal(summary.body.spent, 0);

  const report = await get(
    `/dashboard/category-report?workspaceId=${WORKSPACE_ID}&from=2026-12-01&to=2026-12-31`,
  );
  assert.equal(report.status, 200);
  assert.equal(report.body.total, 0);

  assert.ok(accessCalls.length > 0);
  for (const call of accessCalls) assert.equal(call.workspaceId, WORKSPACE_ID);

  // 내부 호출은 DTO 검증을 다시 거치지 않고도 정상 동작해야 합니다.
  const controller = app.get(DashboardController);
  const summaryResult = await controller.summary(
    { id: USER_ID },
    { workspaceId: WORKSPACE_ID, from: "2026-12-01", to: "2026-12-31" },
  );
  assert.equal(summaryResult.balance, 0);
});

test("dashboard/balance returns 400 for missing or invalid query parameters", async () => {
  const cases = [
    "/dashboard/balance",
    `/dashboard/balance?workspaceId=${WORKSPACE_ID}`,
    "/dashboard/balance?asOf=2026-12-19",
    `/dashboard/balance?workspaceId=not-a-uuid&asOf=2026-12-19`,
    `/dashboard/balance?workspaceId=&asOf=2026-12-19`,
    `/dashboard/balance?workspaceId=${WORKSPACE_ID}&asOf=`,
    `/dashboard/balance?workspaceId=${WORKSPACE_ID}&asOf=not-a-date`,
    `/dashboard/balance?workspaceId=${WORKSPACE_ID}&asOf=2026-13-40`,
    `/dashboard/balance?workspaceId=${WORKSPACE_ID}&asOf=2026-02-31`,
    `/dashboard/balance?workspaceId=${WORKSPACE_ID}&asOf=2026-12-19T00:00:00Z`,
  ];
  for (const path of cases) {
    accessCalls.length = 0;
    const response = await get(path);
    assert.equal(response.status, 400, `${path} should return 400`);
    assert.equal(accessCalls.length, 0, `${path} should be rejected before access check`);
  }
});

test("other dashboard endpoints return 400 for missing or invalid query parameters", async () => {
  const cases = [
    "/dashboard/next-card-payment-balance",
    `/dashboard/next-card-payment-balance?workspaceId=${WORKSPACE_ID}`,
    `/dashboard/next-card-payment-balance?workspaceId=bad&asOf=2026-12-19`,
    `/dashboard/next-card-payment-balance?workspaceId=${WORKSPACE_ID}&asOf=2026-12`,
    "/dashboard/summary",
    `/dashboard/summary?workspaceId=${WORKSPACE_ID}&from=2026-12-01`,
    `/dashboard/summary?workspaceId=${WORKSPACE_ID}&from=bad&to=2026-12-31`,
    `/dashboard/summary?from=2026-12-01&to=2026-12-31`,
    "/dashboard/category-report",
    `/dashboard/category-report?workspaceId=${WORKSPACE_ID}&to=2026-12-31`,
    `/dashboard/category-report?workspaceId=${WORKSPACE_ID}&from=2026-12-01&to=2026-12-31T00:00:00Z`,
  ];
  for (const path of cases) {
    accessCalls.length = 0;
    const response = await get(path);
    assert.equal(response.status, 400, `${path} should return 400`);
    assert.equal(accessCalls.length, 0, `${path} should be rejected before access check`);
  }
});
