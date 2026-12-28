require("reflect-metadata");
const assert = require("node:assert/strict");
const test = require("node:test");
const { Module, ValidationPipe } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const { getRepositoryToken } = require("@nestjs/typeorm");
const { DataSource } = require("typeorm");
const passport = require("passport");

const { LoansController } = require("../dist/loans/loans.controller");
const { SavingsController } = require("../dist/savings/savings.controller");
const { PaymentMethodController } = require("../dist/payment-methods/payment-method.controller");
const { DiscordWebhookController } = require("../dist/notifications/discord-webhook.controller");
const { DiscordWebhookService } = require("../dist/notifications/discord-webhook.service");
const { WorkspaceController } = require("../dist/workspaces/workspace.controller");
const { WorkspaceService } = require("../dist/workspaces/workspace.service");
const { WorkspaceAccessService } = require("../dist/workspaces/workspace-access.service");
const { WorkspaceMember } = require("../dist/entities/workspace.entity");
const { Workspace } = require("../dist/entities/workspace.entity");
const { WorkspaceInvite } = require("../dist/entities/workspace.entity");
const { WorkspaceCategory } = require("../dist/entities/workspace-category.entity");
const { PaymentMethod } = require("../dist/entities/payment-method.entity");
const { KoreanBusinessDayService } = require("../dist/holidays/korean-business-day.service");

const OWNER_ID = "00000000-0000-4000-8000-000000000001";
const MEMBER_ID = "00000000-0000-4000-8000-000000000002";
const VIEWER_ID = "00000000-0000-4000-8000-000000000003";
const STRANGER_ID = "00000000-0000-4000-8000-000000000004";
const WORKSPACE_ID = "00000000-0000-4000-8000-000000000010";
const LOAN_ID = "00000000-0000-4000-8000-000000000101";
const PLAN_ID = "00000000-0000-4000-8000-000000000201";
const PAYMENT_METHOD_ID = "00000000-0000-4000-8000-000000000301";
const MEMBER_ROW_ID = "00000000-0000-4000-8000-000000000401";

const roles = new Map([
  [OWNER_ID, "OWNER"],
  [MEMBER_ID, "MEMBER"],
  [VIEWER_ID, "VIEWER"],
]);

let currentUser = { id: MEMBER_ID, email: "member@example.com" };
passport.use("jwt", {
  authenticate() {
    this.success(currentUser);
  },
});

// SQL 결과를 흉내 내는 가짜 DataSource. 어떤 쿼리가 실행됐는지 기록해 권한 체크가
// 실제로 통과한 뒤 저장까지 이어졌는지 확인한다.
const queries = [];
function respond(sql) {
  const text = sql.replace(/\s+/g, " ").trim();
  if (/INSERT INTO loans/.test(text)) return [{ id: LOAN_ID }];
  if (/UPDATE loans SET name=/.test(text)) return [{ id: LOAN_ID }];
  if (/WITH paid AS/.test(text)) return [{ name: "전세 대출", today: "2026-12-19" }];
  if (/INSERT INTO transactions/.test(text)) return [{ id: "00000000-0000-4000-8000-000000000501" }];
  if (/INSERT INTO loan_payments/.test(text)) return [{ id: "00000000-0000-4000-8000-000000000601" }];
  if (/WITH removed AS \(DELETE FROM loans/.test(text)) return [{ id: LOAN_ID }];
  if (/FROM loans l/.test(text)) return [];
  if (/INSERT INTO savings_plans/.test(text)) return [{ id: PLAN_ID }];
  if (/WITH saved AS \(UPDATE savings_plans/.test(text)) return [{ id: PLAN_ID }];
  if (/WITH removed AS \(DELETE FROM savings_plans/.test(text)) return [{ id: PLAN_ID }];
  if (/FROM savings_plans p/.test(text)) return [];
  return [];
}
const fakeDb = {
  query: async (sql) => {
    queries.push(sql);
    return respond(sql);
  },
  transaction: async (work) => work(fakeDb),
};

const memberRows = [
  { id: MEMBER_ROW_ID, userId: OWNER_ID, role: "OWNER", joinedAt: "2026-12-01T00:00:00Z", name: "관리자", email: "owner@example.com", profileImageUrl: null },
  { id: "00000000-0000-4000-8000-000000000402", userId: MEMBER_ID, role: "MEMBER", joinedAt: "2026-12-02T00:00:00Z", name: "구성원", email: "member@example.com", profileImageUrl: null },
];
const chainable = () => {
  const qb = {
    innerJoin: () => qb,
    where: () => qb,
    select: () => qb,
    orderBy: () => qb,
    getRawMany: async () => memberRows,
  };
  return qb;
};
const membersRepo = {
  findOneBy: async ({ userId, workspaceId }) =>
    roles.has(userId) ? { userId, workspaceId, role: roles.get(userId) } : null,
  createQueryBuilder: () => chainable(),
};
const workspaceRepo = {
  findOneBy: async () => ({ id: WORKSPACE_ID, name: "우리 가계", createdBy: OWNER_ID }),
  findOneByOrFail: async () => ({ id: WORKSPACE_ID, name: "우리 가계", createdBy: OWNER_ID }),
  update: async () => ({ affected: 1 }),
};
const inviteRepo = {
  save: async (value) => ({ id: "00000000-0000-4000-8000-000000000701", ...value }),
  create: (value) => value,
  find: async () => [],
  findOneBy: async () => null,
};
const categoryRepo = { find: async () => [] };
const paymentMethodRepo = {
  find: async () => [],
  findOneBy: async ({ id, workspaceId }) => ({ id, workspaceId, name: "현금", type: "CASH" }),
  create: (value) => ({ ...value }),
  remove: async () => ({}),
  manager: {
    transaction: async (work) =>
      work({
        save: async (item) => ({ id: PAYMENT_METHOD_ID, ...item }),
        query: async (sql) => {
          queries.push(sql);
          return [];
        },
      }),
  },
};
const discordWebhooks = {
  list: async () => [],
  create: async () => ({}),
  update: async () => ({}),
  remove: async () => ({}),
  test: async () => ({ delivered: true }),
};
const accessService = new WorkspaceAccessService(membersRepo);

class WorkspacePermissionsTestModule {}
Module({
  controllers: [
    LoansController,
    SavingsController,
    PaymentMethodController,
    DiscordWebhookController,
    WorkspaceController,
  ],
  providers: [
    { provide: DataSource, useValue: fakeDb },
    { provide: getRepositoryToken(WorkspaceMember), useValue: membersRepo },
    { provide: getRepositoryToken(Workspace), useValue: workspaceRepo },
    { provide: getRepositoryToken(WorkspaceInvite), useValue: inviteRepo },
    { provide: getRepositoryToken(WorkspaceCategory), useValue: categoryRepo },
    { provide: getRepositoryToken(PaymentMethod), useValue: paymentMethodRepo },
    { provide: WorkspaceAccessService, useValue: accessService },
    { provide: KoreanBusinessDayService, useValue: { nextBusinessDay: async (date) => date } },
    { provide: DiscordWebhookService, useValue: discordWebhooks },
    WorkspaceService,
  ],
})(WorkspacePermissionsTestModule);

let app;
let baseUrl;

test.before(async () => {
  app = await NestFactory.create(WorkspacePermissionsTestModule, { logger: false });
  app.setGlobalPrefix("api");
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address();
  baseUrl = `http://127.0.0.1:${address.port}/api`;
});

test.after(async () => {
  await app?.close();
});

async function call(method, path, { as, body } = {}) {
  currentUser = { id: as ?? MEMBER_ID, email: "test@example.com" };
  queries.length = 0;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => null);
  return { status: response.status, body: payload, queries: [...queries] };
}

const loanBody = {
  name: "전세 대출",
  bank: "KB국민은행",
  principalAmount: 100000000,
  remainingBalance: 90000000,
  interestRate: 3.85,
  rateType: "FIXED",
  repaymentType: "BULLET",
  maturityDate: "2030-01-01",
  paymentDay: 31,
};
const savingsBody = {
  name: "청년 적금",
  bank: "카카오뱅크",
  monthlyAmount: 300000,
  transferDay: 5,
  startDate: "2026-01-05",
  termYears: 2,
};

test("권한별 접근 서비스: OWNER·MEMBER는 편집 가능, VIEWER와 비구성원은 403", async () => {
  for (const role of ["OWNER", "MEMBER"]) {
    const userId = role === "OWNER" ? OWNER_ID : MEMBER_ID;
    assert.equal((await accessService.assertEditor(userId, WORKSPACE_ID)).role, role);
  }
  await assert.rejects(accessService.assertEditor(VIEWER_ID, WORKSPACE_ID), (error) => error.getStatus() === 403);
  await assert.rejects(accessService.assertEditor(STRANGER_ID, WORKSPACE_ID), (error) => error.getStatus() === 403);
  await assert.rejects(accessService.assertOwner(MEMBER_ID, WORKSPACE_ID), (error) => error.getStatus() === 403);
  await assert.rejects(accessService.assertOwner(VIEWER_ID, WORKSPACE_ID), (error) => error.getStatus() === 403);
  assert.equal((await accessService.assertOwner(OWNER_ID, WORKSPACE_ID)).role, "OWNER");
});

test("MEMBER는 대출을 목록 조회·추가·수정·상환·삭제할 수 있다", async () => {
  const q = `workspaceId=${WORKSPACE_ID}`;
  assert.equal((await call("GET", `/loans?${q}`, { as: MEMBER_ID })).status, 200);
  const created = await call("POST", `/loans?${q}`, { as: MEMBER_ID, body: loanBody });
  assert.equal(created.status, 201);
  assert.equal(created.body.id, LOAN_ID);
  assert.ok(created.queries.some((sql) => /INSERT INTO loans/.test(sql)));

  const updated = await call("PATCH", `/loans/${LOAN_ID}?${q}`, {
    as: MEMBER_ID,
    body: { ...loanBody, version: 1 },
  });
  assert.equal(updated.status, 200);
  assert.ok(updated.queries.some((sql) => /UPDATE loans SET name=/.test(sql)));

  const paid = await call("POST", `/loans/${LOAN_ID}/payments?${q}`, {
    as: MEMBER_ID,
    body: { principal: 1000000, interest: 30000, expense: true, version: 2 },
  });
  assert.equal(paid.status, 201);
  assert.ok(paid.queries.some((sql) => /WITH paid AS/.test(sql)));
  assert.ok(paid.queries.some((sql) => /INSERT INTO loan_payments/.test(sql)));

  const removed = await call("DELETE", `/loans/${LOAN_ID}?${q}`, { as: MEMBER_ID });
  assert.equal(removed.status, 200);
  assert.ok(removed.queries.some((sql) => /DELETE FROM loans/.test(sql)));
});

test("MEMBER는 저축을 목록 조회·추가·수정·삭제할 수 있다", async () => {
  const q = `workspaceId=${WORKSPACE_ID}`;
  assert.equal((await call("GET", `/savings?${q}`, { as: MEMBER_ID })).status, 200);
  const created = await call("POST", `/savings?${q}`, { as: MEMBER_ID, body: savingsBody });
  assert.equal(created.status, 201);
  assert.equal(created.body.id, PLAN_ID);
  assert.ok(created.queries.some((sql) => /INSERT INTO savings_plans/.test(sql)));

  const updated = await call("PATCH", `/savings/${PLAN_ID}?${q}`, {
    as: MEMBER_ID,
    body: { ...savingsBody, monthlyAmount: 350000 },
  });
  assert.equal(updated.status, 200);
  assert.ok(updated.queries.some((sql) => /UPDATE savings_plans/.test(sql)));

  const removed = await call("DELETE", `/savings/${PLAN_ID}?${q}`, { as: MEMBER_ID });
  assert.equal(removed.status, 200);
  assert.ok(removed.queries.some((sql) => /DELETE FROM savings_plans/.test(sql)));
});

test("MEMBER는 카드·현금 결제수단을 추가·수정·삭제할 수 있다", async () => {
  const body = { workspaceId: WORKSPACE_ID, name: "생활비 카드", type: "CREDIT_CARD", billingDay: 15 };
  const created = await call("POST", "/payment-methods", { as: MEMBER_ID, body });
  assert.equal(created.status, 201);
  const updated = await call("PATCH", `/payment-methods/${PAYMENT_METHOD_ID}`, { as: MEMBER_ID, body });
  assert.equal(updated.status, 200);
  const removed = await call("DELETE", `/payment-methods/${PAYMENT_METHOD_ID}?workspaceId=${WORKSPACE_ID}`, {
    as: MEMBER_ID,
  });
  assert.equal(removed.status, 200);
});

test("VIEWER는 대출·저축·결제수단 목록을 조회할 수 있고 모든 편집은 403으로 막힌다", async () => {
  const q = `workspaceId=${WORKSPACE_ID}`;
  assert.equal((await call("GET", `/payment-methods?${q}`, { as: VIEWER_ID })).status, 200);
  assert.equal((await call("GET", `/loans?${q}`, { as: VIEWER_ID })).status, 200);
  assert.equal((await call("GET", `/savings?${q}`, { as: VIEWER_ID })).status, 200);

  const attempts = [
    ["POST", `/loans?${q}`, loanBody],
    ["PATCH", `/loans/${LOAN_ID}?${q}`, { ...loanBody, version: 1 }],
    ["POST", `/loans/${LOAN_ID}/payments?${q}`, { principal: 1000000, interest: 30000, expense: false, version: 1 }],
    ["DELETE", `/loans/${LOAN_ID}?${q}`, undefined],
    ["POST", `/savings?${q}`, savingsBody],
    ["PATCH", `/savings/${PLAN_ID}?${q}`, savingsBody],
    ["DELETE", `/savings/${PLAN_ID}?${q}`, undefined],
    ["POST", "/payment-methods", { workspaceId: WORKSPACE_ID, name: "현금2", type: "CASH" }],
    ["PATCH", `/payment-methods/${PAYMENT_METHOD_ID}`, { workspaceId: WORKSPACE_ID, name: "현금2", type: "CASH" }],
    ["DELETE", `/payment-methods/${PAYMENT_METHOD_ID}?${q}`, undefined],
  ];
  for (const [method, path, body] of attempts) {
    const result = await call(method, path, { as: VIEWER_ID, body });
    assert.equal(result.status, 403, `${method} ${path} should be 403 for VIEWER`);
    assert.equal(result.queries.length, 0, `${method} ${path} must be rejected before writing`);
  }
});

test("비구성원은 모든 가계부 요청이 403이다", async () => {
  const q = `workspaceId=${WORKSPACE_ID}`;
  for (const [method, path, body] of [
    ["GET", `/loans?${q}`, undefined],
    ["POST", `/loans?${q}`, loanBody],
    ["POST", `/savings?${q}`, savingsBody],
    ["POST", "/payment-methods", { workspaceId: WORKSPACE_ID, name: "현금2", type: "CASH" }],
  ]) {
    const result = await call(method, path, { as: STRANGER_ID, body });
    assert.equal(result.status, 403, `${method} ${path} should be 403 for a non-member`);
    assert.equal(result.queries.length, 0);
  }
});

test("가계 관리자 전용 기능(구성원 초대·설정·Discord 웹훅)은 MEMBER에게 열리지 않는다", async () => {
  const invite = await call("POST", `/workspaces/${WORKSPACE_ID}/invites`, { as: MEMBER_ID });
  assert.equal(invite.status, 400);
  assert.equal(invite.queries.length, 0);
  assert.equal((await call("GET", `/workspaces/${WORKSPACE_ID}/settings`, { as: MEMBER_ID })).status, 400);
  assert.equal((await call("GET", `/discord-webhooks?workspaceId=${WORKSPACE_ID}`, { as: MEMBER_ID })).status, 403);
  assert.equal((await call("POST", "/discord-webhooks", { as: MEMBER_ID, body: { workspaceId: WORKSPACE_ID, name: "알림", webhookUrl: "https://discord.com/api/webhooks/1/a" } })).status, 403);
  assert.equal((await call("POST", `/workspaces/${WORKSPACE_ID}/invites`, { as: VIEWER_ID })).status, 400);
  assert.equal((await call("GET", `/discord-webhooks?workspaceId=${WORKSPACE_ID}`, { as: VIEWER_ID })).status, 403);

  const ownerInvite = await call("POST", `/workspaces/${WORKSPACE_ID}/invites`, { as: OWNER_ID });
  assert.equal(ownerInvite.status, 201);
  assert.ok(ownerInvite.body.inviteCode);
  assert.equal((await call("GET", `/discord-webhooks?workspaceId=${WORKSPACE_ID}`, { as: OWNER_ID })).status, 200);
});

test("가계 구성원 목록은 OWNER와 MEMBER가 볼 수 있고 VIEWER는 볼 수 없다", async () => {
  for (const user of [OWNER_ID, MEMBER_ID]) {
    const result = await call("GET", `/workspaces/${WORKSPACE_ID}/members`, { as: user });
    assert.equal(result.status, 200);
    assert.equal(result.body.length, 2);
    assert.deepEqual(result.body.map((member) => member.role), ["OWNER", "MEMBER"]);
  }
  const viewer = await call("GET", `/workspaces/${WORKSPACE_ID}/members`, { as: VIEWER_ID });
  assert.equal(viewer.status, 403);
  const stranger = await call("GET", `/workspaces/${WORKSPACE_ID}/members`, { as: STRANGER_ID });
  assert.equal(stranger.status, 403);
});
