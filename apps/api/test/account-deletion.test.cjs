require("reflect-metadata");
const assert = require("node:assert/strict");
const test = require("node:test");
const { Module } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const passport = require("passport");
const {
  deleteHouseholdBudgetAccount,
} = require("../dist/users/account-deletion.js");
const { UsersController } = require("../dist/users/users.controller.js");
const { UsersService } = require("../dist/users/users.service.js");
const { AuthCookieService } = require("../dist/auth/auth-cookie.service.js");

const USER_ID = "00000000-0000-4000-8000-000000000001";
const OWNER_ID = "00000000-0000-4000-8000-000000000002";
const MEMBER_ID = "00000000-0000-4000-8000-000000000003";
const VIEWER_ID = "00000000-0000-4000-8000-000000000004";
const SOLO_WORKSPACE = "00000000-0000-4000-8000-000000000011";
const SHARED_WORKSPACE = "00000000-0000-4000-8000-000000000012";

function createManager(config) {
  const statements = [];
  const manager = {
    query: async (sql, params = []) => {
      const text = sql.replace(/\s+/g, " ").trim();
      statements.push({ sql: text, params });
      if (text === "SELECT id, email FROM users WHERE id = $1 FOR UPDATE")
        return config.user ? [config.user] : [];
      if (text.startsWith('SELECT workspace_id AS "workspaceId"'))
        return config.memberships ?? [];
      if (text === "SELECT id FROM workspaces WHERE created_by = $1 FOR UPDATE")
        return config.created ?? [];
      if (text.startsWith('SELECT id, created_by AS "createdBy" FROM workspaces'))
        return config.workspaces ?? [];
      if (text.startsWith('SELECT id, user_id AS "userId"'))
        return config.others?.[params[0]] ?? [];
      return [];
    },
  };
  return { manager, statements };
}

const findIndex = (statements, fragment) =>
  statements.findIndex(({ sql }) => sql.includes(fragment));
const allIndexes = (statements, fragment) =>
  statements
    .map(({ sql }, index) => (sql.includes(fragment) ? index : -1))
    .filter((index) => index >= 0);

test("account deletion rejects a missing user before touching any data", async () => {
  const { manager, statements } = createManager({ user: null });
  await assert.rejects(
    deleteHouseholdBudgetAccount(manager, USER_ID),
    { status: 401 },
  );
  assert.equal(statements.length, 1);
  assert.match(statements[0].sql, /FROM users WHERE id = \$1 FOR UPDATE/);
});

test("solo workspace is deleted in FK-safe order, then the account rows", async () => {
  const { manager, statements } = createManager({
    user: { id: USER_ID, email: "me@example.com" },
    memberships: [{ workspaceId: SOLO_WORKSPACE, role: "OWNER" }],
    created: [{ id: SOLO_WORKSPACE }],
    workspaces: [{ id: SOLO_WORKSPACE, createdBy: USER_ID }],
    others: { [SOLO_WORKSPACE]: [] },
  });

  const result = await deleteHouseholdBudgetAccount(manager, USER_ID);
  assert.deepEqual(result, {
    deletedWorkspaces: 1,
    transferredWorkspaces: 0,
    leftWorkspaces: 0,
  });

  const nullSavings = findIndex(
    statements,
    "UPDATE transactions SET savings_plan_id = NULL",
  );
  assert.ok(nullSavings >= 0);
  assert.ok(nullSavings < findIndex(statements, "DELETE FROM savings_plans"));
  assert.ok(
    findIndex(statements, "DELETE FROM transaction_food_items") <
      findIndex(statements, "DELETE FROM transactions WHERE workspace_id"),
  );
  assert.ok(
    findIndex(statements, "DELETE FROM loan_payments") <
      findIndex(statements, "DELETE FROM loans WHERE workspace_id"),
  );

  for (const table of [
    "transactions",
    "savings_plans",
    "payment_methods",
    "daily_notes",
    "discord_webhooks",
    "card_payment_notification_logs",
    "fixed_expense_notification_logs",
    "food_expiration_notification_logs",
    "workspace_categories",
    "workspace_invites",
    "workspace_members",
    "loans",
  ]) {
    const indexes = allIndexes(statements, `DELETE FROM ${table} `);
    assert.ok(
      indexes.some((index) => statements[index].params[0] === SOLO_WORKSPACE),
      `${table} must be cleared for the solo workspace`,
    );
  }
  const workspaceDelete = statements.findIndex(
    ({ sql }) => sql === "DELETE FROM workspaces WHERE id = $1",
  );
  assert.ok(workspaceDelete >= 0);
  assert.deepEqual(statements[workspaceDelete].params, [SOLO_WORKSPACE]);

  // 공동 가계부용 위임·초대 비활성화는 일어나지 않는다.
  assert.equal(
    findIndex(statements, "UPDATE workspace_members SET role = 'OWNER'"),
    -1,
  );
  assert.equal(
    findIndex(statements, "UPDATE workspaces SET created_by"),
    -1,
  );
  assert.equal(
    findIndex(statements, "UPDATE workspace_invites"),
    -1,
  );

  // 계정 정리는 가계부 삭제 뒤에, users 삭제는 가장 마지막에 일어난다.
  const accountOrder = [
    "DELETE FROM refresh_sessions",
    "DELETE FROM oidc_sessions",
    "DELETE FROM user_access_logs",
    "DELETE FROM popup_notice_dismissal WHERE user_id = $1",
    "DELETE FROM mercury_usage_activity",
    "DELETE FROM user_identity_links",
    "DELETE FROM users WHERE id = $1",
  ].map((fragment) => findIndex(statements, fragment));
  assert.ok(accountOrder.every((index) => index > workspaceDelete));
  assert.deepEqual(
    [...accountOrder].sort((a, b) => a - b),
    accountOrder,
  );
  assert.equal(accountOrder.at(-1), statements.length - 1);

  // 모든 값은 파라미터로만 바인딩되고 SQL 문자열에 ID가 들어가지 않는다.
  for (const { sql, params } of statements) {
    assert.ok(!sql.includes(USER_ID));
    assert.ok(!sql.includes(SOLO_WORKSPACE));
    for (const value of params) {
      assert.ok(
        value === USER_ID ||
          value === SOLO_WORKSPACE ||
          Array.isArray(value),
        `unexpected parameter ${value}`,
      );
    }
  }
  const dismissalDelete = statements[
    findIndex(statements, "DELETE FROM popup_notice_dismissal WHERE user_id = $1")
  ];
  assert.deepEqual(dismissalDelete.params, [USER_ID]);
  const linkDelete = statements[findIndex(statements, "DELETE FROM user_identity_links")];
  assert.deepEqual(linkDelete.params, [USER_ID]);
  const userDelete = statements[accountOrder.at(-1)];
  assert.deepEqual(userDelete.params, [USER_ID]);
});

test("shared workspace keeps its data when a general member leaves", async () => {
  const { manager, statements } = createManager({
    user: { id: USER_ID, email: "member@example.com" },
    memberships: [{ workspaceId: SHARED_WORKSPACE, role: "MEMBER" }],
    created: [],
    workspaces: [{ id: SHARED_WORKSPACE, createdBy: OWNER_ID }],
    others: {
      [SHARED_WORKSPACE]: [
        { id: "member-owner", userId: OWNER_ID, role: "OWNER" },
      ],
    },
  });

  const result = await deleteHouseholdBudgetAccount(manager, USER_ID);
  assert.deepEqual(result, {
    deletedWorkspaces: 0,
    transferredWorkspaces: 0,
    leftWorkspaces: 1,
  });

  const membershipDelete = statements.find(
    ({ sql }) =>
      sql === "DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2",
  );
  assert.ok(membershipDelete);
  assert.deepEqual(membershipDelete.params, [SHARED_WORKSPACE, USER_ID]);

  const inviteRevoke = statements.find(({ sql }) =>
    sql.includes("UPDATE workspace_invites"),
  );
  assert.ok(inviteRevoke);
  assert.deepEqual(inviteRevoke.params, [SHARED_WORKSPACE, USER_ID]);

  for (const fragment of [
    "DELETE FROM transactions",
    "DELETE FROM savings_plans",
    "DELETE FROM loans",
    "DELETE FROM payment_methods",
    "DELETE FROM daily_notes",
    "DELETE FROM discord_webhooks",
    "DELETE FROM workspace_categories",
    "DELETE FROM workspace_invites ",
    "DELETE FROM workspaces",
    "UPDATE workspace_members SET role",
    "UPDATE workspaces SET created_by",
  ]) {
    assert.equal(
      findIndex(statements, fragment),
      -1,
      `${fragment} must not run for a shared workspace`,
    );
  }

  // 계정에 딸린 것들은 그대로 정리된다.
  assert.ok(findIndex(statements, "DELETE FROM refresh_sessions") > 0);
  assert.ok(findIndex(statements, "DELETE FROM popup_notice_dismissal WHERE user_id = $1") > 0);
  assert.ok(findIndex(statements, "DELETE FROM user_identity_links") > 0);
  assert.ok(findIndex(statements, "DELETE FROM users WHERE id = $1") > 0);
});

test("owner leaving a shared workspace hands ownership to an editor before the user row is deleted", async () => {
  const { manager, statements } = createManager({
    user: { id: USER_ID, email: "owner@example.com" },
    memberships: [{ workspaceId: SHARED_WORKSPACE, role: "OWNER" }],
    created: [{ id: SHARED_WORKSPACE }],
    workspaces: [{ id: SHARED_WORKSPACE, createdBy: USER_ID }],
    others: {
      [SHARED_WORKSPACE]: [
        { id: "member-viewer", userId: VIEWER_ID, role: "VIEWER" },
        { id: "member-editor", userId: MEMBER_ID, role: "MEMBER" },
      ],
    },
  });

  const result = await deleteHouseholdBudgetAccount(manager, USER_ID);
  assert.deepEqual(result, {
    deletedWorkspaces: 0,
    transferredWorkspaces: 1,
    leftWorkspaces: 1,
  });

  const promote = statements.find(({ sql }) =>
    sql.includes("UPDATE workspace_members SET role = 'OWNER'"),
  );
  assert.ok(promote);
  assert.deepEqual(promote.params, ["member-editor", SHARED_WORKSPACE]);

  const transferCreatedBy = statements.find(({ sql }) =>
    sql.includes("UPDATE workspaces SET created_by"),
  );
  assert.ok(transferCreatedBy);
  assert.deepEqual(transferCreatedBy.params, [SHARED_WORKSPACE, MEMBER_ID]);

  const membershipDelete = statements.find(({ sql }) =>
    sql.includes("DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2"),
  );
  assert.ok(membershipDelete);
  const userDelete = statements.find(
    ({ sql }) => sql === "DELETE FROM users WHERE id = $1",
  );
  assert.ok(findIndex(statements, "SET role = 'OWNER'") < statements.indexOf(membershipDelete));
  assert.ok(statements.indexOf(transferCreatedBy) < statements.indexOf(userDelete));

  for (const fragment of [
    "DELETE FROM transactions",
    "DELETE FROM savings_plans",
    "DELETE FROM loans",
    "DELETE FROM payment_methods",
    "DELETE FROM daily_notes",
    "DELETE FROM workspaces",
  ]) {
    assert.equal(findIndex(statements, fragment), -1);
  }
});

test("owner leaving a shared workspace with only a viewer transfers ownership to the viewer", async () => {
  const { manager, statements } = createManager({
    user: { id: USER_ID, email: "owner@example.com" },
    memberships: [{ workspaceId: SHARED_WORKSPACE, role: "OWNER" }],
    created: [{ id: SHARED_WORKSPACE }],
    workspaces: [{ id: SHARED_WORKSPACE, createdBy: USER_ID }],
    others: {
      [SHARED_WORKSPACE]: [
        { id: "member-viewer", userId: VIEWER_ID, role: "VIEWER" },
      ],
    },
  });

  const result = await deleteHouseholdBudgetAccount(manager, USER_ID);
  assert.deepEqual(result, {
    deletedWorkspaces: 0,
    transferredWorkspaces: 1,
    leftWorkspaces: 1,
  });
  const promote = statements.find(({ sql }) =>
    sql.includes("UPDATE workspace_members SET role = 'OWNER'"),
  );
  assert.deepEqual(promote.params, ["member-viewer", SHARED_WORKSPACE]);
  const transferCreatedBy = statements.find(({ sql }) =>
    sql.includes("UPDATE workspaces SET created_by"),
  );
  assert.deepEqual(transferCreatedBy.params, [SHARED_WORKSPACE, VIEWER_ID]);
});

test("a workspace with another owner is not transferred again, but created_by still leaves the departing user", async () => {
  const { manager, statements } = createManager({
    user: { id: USER_ID, email: "owner@example.com" },
    memberships: [{ workspaceId: SHARED_WORKSPACE, role: "OWNER" }],
    created: [{ id: SHARED_WORKSPACE }],
    workspaces: [{ id: SHARED_WORKSPACE, createdBy: USER_ID }],
    others: {
      [SHARED_WORKSPACE]: [
        { id: "member-owner", userId: OWNER_ID, role: "OWNER" },
      ],
    },
  });

  const result = await deleteHouseholdBudgetAccount(manager, USER_ID);
  assert.deepEqual(result, {
    deletedWorkspaces: 0,
    transferredWorkspaces: 0,
    leftWorkspaces: 1,
  });
  assert.equal(
    findIndex(statements, "UPDATE workspace_members SET role = 'OWNER'"),
    -1,
  );
  const transferCreatedBy = statements.find(({ sql }) =>
    sql.includes("UPDATE workspaces SET created_by"),
  );
  assert.ok(transferCreatedBy);
  assert.deepEqual(transferCreatedBy.params, [SHARED_WORKSPACE, OWNER_ID]);
});

test("a solo workspace and a shared workspace are both processed in one transaction", async () => {
  const { manager, statements } = createManager({
    user: { id: USER_ID, email: "me@example.com" },
    memberships: [
      { workspaceId: SOLO_WORKSPACE, role: "OWNER" },
      { workspaceId: SHARED_WORKSPACE, role: "MEMBER" },
    ],
    created: [{ id: SOLO_WORKSPACE }],
    workspaces: [
      { id: SOLO_WORKSPACE, createdBy: USER_ID },
      { id: SHARED_WORKSPACE, createdBy: OWNER_ID },
    ],
    others: {
      [SOLO_WORKSPACE]: [],
      [SHARED_WORKSPACE]: [
        { id: "member-owner", userId: OWNER_ID, role: "OWNER" },
      ],
    },
  });

  const result = await deleteHouseholdBudgetAccount(manager, USER_ID);
  assert.deepEqual(result, {
    deletedWorkspaces: 1,
    transferredWorkspaces: 0,
    leftWorkspaces: 1,
  });
  assert.ok(
    allIndexes(statements, "DELETE FROM workspaces WHERE id = $1").length === 1,
  );
  assert.equal(
    statements.findIndex(({ sql }) => sql === "DELETE FROM workspaces WHERE id = $1") <
      statements.findIndex(({ sql }) => sql === "DELETE FROM users WHERE id = $1"),
    true,
  );
});

test("UsersService.deleteAccount runs the deletion inside a transaction", async () => {
  const { manager } = createManager({
    user: { id: USER_ID, email: "me@example.com" },
    memberships: [],
    created: [],
    workspaces: [],
  });
  let transactionCalls = 0;
  const db = {
    transaction: async (work) => {
      transactionCalls += 1;
      return work(manager);
    },
  };
  const service = new UsersService({}, db);
  const result = await service.deleteAccount(USER_ID);
  assert.equal(transactionCalls, 1);
  assert.deepEqual(result, {
    deletedWorkspaces: 0,
    transferredWorkspaces: 0,
    leftWorkspaces: 0,
  });
});

test("DELETE /users/me requires authentication and clears app session cookies on success", async (t) => {
  const state = {
    authenticated: false,
    user: { id: USER_ID, email: "me@example.com" },
  };
  passport.use("jwt", {
    authenticate() {
      if (state.authenticated) this.success(state.user);
      else this.fail();
    },
  });

  const calls = [];
  const cookieCalls = [];
  const service = {
    deleteAccount: async (id) => {
      calls.push(id);
      return {
        deletedWorkspaces: 1,
        transferredWorkspaces: 0,
        leftWorkspaces: 1,
      };
    },
  };
  const cookies = {
    clearAll: () => cookieCalls.push("clearAll"),
    clearDormant: () => cookieCalls.push("clearDormant"),
  };

  class UsersHttpTestModule {}
  Module({
    controllers: [UsersController],
    providers: [
      { provide: UsersService, useValue: service },
      { provide: AuthCookieService, useValue: cookies },
    ],
  })(UsersHttpTestModule);

  const app = await NestFactory.create(UsersHttpTestModule, { logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const base = await app.getUrl();

  const unauthorized = await fetch(`${base}/api/users/me`, {
    method: "DELETE",
  });
  assert.equal(unauthorized.status, 401);
  assert.equal(calls.length, 0);
  assert.equal(cookieCalls.length, 0);

  state.authenticated = true;
  const deleted = await fetch(`${base}/api/users/me`, { method: "DELETE" });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.headers.get("cache-control"), "no-store");
  assert.deepEqual(await deleted.json(), {
    deleted: true,
    deletedWorkspaces: 1,
    transferredWorkspaces: 0,
    leftWorkspaces: 1,
  });
  assert.deepEqual(calls, [USER_ID]);
  assert.deepEqual(cookieCalls, ["clearAll", "clearDormant"]);
});
