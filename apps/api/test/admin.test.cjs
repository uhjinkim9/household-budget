require("reflect-metadata");
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { hasMercuryAdminRole, MERCURY_ADMIN_ROLE } = require("../dist/auth/admin-role.js");
const {
  parseAccessCursor,
  parseActiveMinutes,
  parseActivityDate,
  parseAdminDays,
  parseAfterCursor,
  parseInactiveAccountDelete,
} = require("../dist/admin/admin-query.js");
const { AdminService } = require("../dist/admin/admin.service.js");
const { AdminAuthService } = require("../dist/admin/admin-auth.service.js");
const { AdminGuard } = require("../dist/admin/admin.guard.js");
const { AdminController } = require("../dist/admin/admin.controller.js");
const { OidcService } = require("../dist/auth/oidc.service.js");
const { AdminSessionService } = require("../dist/auth/admin-session.service.js");
const { AuthCookieService } = require("../dist/auth/auth-cookie.service.js");
const { OidcController } = require("../dist/auth/oidc.controller.js");
const { AuthController } = require("../dist/auth/auth.controller.js");
const { JwtStrategy } = require("../dist/auth/jwt.strategy.js");
const { HEADERS_METADATA } = require("@nestjs/common/constants");
const { Controller, Get, Module, UseGuards } = require("@nestjs/common");
const { ConfigService } = require("@nestjs/config");
const { JwtService } = require("@nestjs/jwt");
const { PassportModule, AuthGuard } = require("@nestjs/passport");
const { NestFactory } = require("@nestjs/core");
const { DataSource } = require("typeorm");

const config = (baseUrl) => ({
  get: (key, fallback) => (key === "MERCURY_IDENTITY_API_URL" ? baseUrl : fallback),
});

test("only the Keycloak realm role mercury-admin opens the admin console", () => {
  assert.equal(MERCURY_ADMIN_ROLE, "mercury-admin");
  assert.equal(
    hasMercuryAdminRole({ realm_access: { roles: ["mercury-user", "mercury-admin"] } }),
    true,
  );
  assert.equal(hasMercuryAdminRole({ realm_access: { roles: ["mercury-admin"] } }), true);
  assert.equal(hasMercuryAdminRole({ realm_access: { roles: ["mercury-user"] } }), false);
  // 클라이언트 역할이나 DB의 과거 역할 기록은 관리자 판정에 쓰지 않는다.
  assert.equal(
    hasMercuryAdminRole({
      realm_access: { roles: ["mercury-user"] },
      resource_access: { "household-budget-web": { roles: ["mercury-admin"] } },
    }),
    false,
  );
  assert.equal(hasMercuryAdminRole({}), false);
  assert.equal(hasMercuryAdminRole(null), false);
});

test("admin query parameters keep the query limits", () => {
  assert.equal(parseAdminDays(undefined), 30);
  assert.equal(parseAdminDays("30"), 30);
  assert.equal(parseAdminDays("365", { max: 365 }), 365);
  assert.throws(() => parseAdminDays("0"));
  assert.throws(() => parseAdminDays("91"));
  assert.throws(() => parseAdminDays("abc"));
  assert.throws(() => parseAdminDays("366", { max: 365 }));

  assert.equal(parseActivityDate(undefined), undefined);
  assert.equal(parseActivityDate("2026-12-29"), "2026-12-29");
  assert.throws(() => parseActivityDate("2026-02-30"));
  assert.throws(() => parseActivityDate("2026-12-29T00:00:00Z"));

  assert.equal(parseAfterCursor(undefined), undefined);
  assert.equal(parseAfterCursor("abc"), "abc");
  assert.throws(() => parseAfterCursor(""));
  assert.throws(() => parseAfterCursor("x".repeat(256)));

  const cursor =
    "2026-12-29T01:02:03.123456Z_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  assert.deepEqual(parseAccessCursor(cursor), {
    timestamp: "2026-12-29T01:02:03.123456Z",
    id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  });
  assert.throws(() => parseAccessCursor("2026-12-29T01:02:03Z_short"));

  assert.equal(parseActiveMinutes(undefined), 5);
  assert.equal(parseActiveMinutes("15"), 15);
  assert.throws(() => parseActiveMinutes("0"));
  assert.throws(() => parseActiveMinutes("61"));
});

test("inactive account deletion requires the admin action header and matching email", () => {
  const id = randomUUID();
  const body = { id, email: "someone@example.com", confirmationEmail: "someone@example.com" };
  assert.deepEqual(parseInactiveAccountDelete("delete-inactive-account", body), {
    id,
    email: "someone@example.com",
  });
  assert.throws(() => parseInactiveAccountDelete(undefined, body), { status: 400 });
  assert.throws(() => parseInactiveAccountDelete("issue-api-key", body), { status: 400 });
  assert.throws(
    () => parseInactiveAccountDelete("delete-inactive-account", { ...body, confirmationEmail: "other@example.com" }),
    { status: 400 },
  );
  assert.throws(
    () => parseInactiveAccountDelete("delete-inactive-account", { ...body, id: "not-a-uuid" }),
    { status: 400 },
  );
  assert.throws(
    () => parseInactiveAccountDelete("delete-inactive-account", { ...body, email: "", confirmationEmail: "" }),
    { status: 400 },
  );
});

test("admin account list joins household-budget emails and keeps pagination", async () => {
  const calls = [];
  const db = {
    query: async (sql, params) => {
      if (sql.includes('u.name AS "displayName"')) {
        calls.push({ profiles: params });
        return [
          {
            id: "subject-1",
            email: "admin@example.com",
            displayName: "관리자",
            createdAt: "2026-01-02T03:04:05.000Z",
          },
        ];
      }
      calls.push({ after: params[0], date: params[1] });
      return Array.from({ length: 51 }, (_, index) => ({ id: `subject-${index}` }));
    },
  };
  const service = new AdminService(db, config(""));
  const result = await service.accounts("subject-0", "2026-12-29");
  assert.deepEqual(calls[0], { after: "subject-0", date: "2026-12-29" });
  assert.deepEqual(calls[1], { profiles: [Array.from({ length: 50 }, (_, index) => `subject-${index}`)] });
  assert.equal(result.date, "2026-12-29");
  assert.equal(result.nextCursor, "subject-49");
  assert.equal(result.accounts.length, 50);
  assert.deepEqual(result.accounts[0], { id: "subject-0", email: null, displayName: null, createdAt: null });
  assert.deepEqual(result.accounts[1], {
    id: "subject-1",
    email: "admin@example.com",
    displayName: "관리자",
    createdAt: "2026-01-02T03:04:05.000Z",
  });
});

test("admin accounts without activity date list linked accounts and skip empty profiles", async () => {
  const calls = [];
  const db = {
    query: async (sql, params) => {
      calls.push(params);
      return [];
    },
  };
  const service = new AdminService(db, config(""));
  const result = await service.accounts();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], [null]);
  assert.deepEqual(result, { date: null, accounts: [], nextCursor: null });
});

test("admin access log and inactive lists carry the account email", async () => {
  const profileRow = {
    id: "subject-1",
    email: "someone@example.com",
    displayName: "누군가",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
  const db = {
    query: async (sql, params) => {
      if (sql.includes('u.name AS "displayName"')) return [profileRow];
      if (sql.includes("FROM user_access_logs a")) {
        assert.deepEqual(params, ["2026-12-29T01:02:03.123456Z", "id"]);
        return [
          {
            id: "1",
            mercuryUserId: "subject-1",
            eventType: "APP_OPEN",
            createdAt: "2026-12-29T01:02:03.123456Z",
          },
          {
            id: "2",
            mercuryUserId: null,
            eventType: "LOGIN",
            createdAt: "2026-12-29T01:00:00.000000Z",
          },
        ];
      }
      if (sql.includes("u.account_status AS status")) {
        assert.equal(params[4], 51);
        return [
          {
            id: "subject-1",
            lastAccessedAt: "2026-10-01T00:00:00.000000Z",
            status: "DORMANT",
            dormantAt: "2026-09-30T00:00:00.000Z",
            inactiveForDays: 89,
          },
        ];
      }
      throw new Error("unexpected query: " + sql.slice(0, 60));
    },
  };
  const service = new AdminService(db, config(""));

  const access = await service.accessLogs({
    timestamp: "2026-12-29T01:02:03.123456Z",
    id: "id",
  });
  assert.equal(access.logs[0].email, "someone@example.com");
  assert.equal(access.logs[0].displayName, "누군가");
  assert.equal(access.logs[0].eventType, "APP_OPEN");
  assert.equal(access.logs[1].email, null);
  assert.equal(access.logs[1].displayName, null);
  assert.equal(access.nextCursor, null);

  const inactive = await service.inactiveAccounts(30);
  assert.equal(inactive.inactiveDays, 30);
  assert.equal(inactive.nextCursor, null);
  assert.equal(inactive.accounts[0].email, "someone@example.com");
  assert.equal(inactive.accounts[0].displayName, "누군가");
  assert.equal(inactive.accounts[0].status, "DORMANT");
  assert.equal(inactive.accounts[0].inactiveForDays, 89);
});

test("admin inactive list paginates with an opaque cursor", async () => {
  const rows = Array.from({ length: 51 }, (_, index) => ({
    id: `subject-${index}`,
    lastAccessedAt: "2026-10-01T00:00:00.000000Z",
    status: "DORMANT",
    dormantAt: "2026-09-30T00:00:00.000Z",
    inactiveForDays: 89,
  }));
  const calls = [];
  const db = {
    query: async (sql, params) => {
      calls.push(params);
      if (sql.includes('u.name AS "displayName"')) return [];
      return rows;
    },
  };
  const service = new AdminService(db, config(""));
  const page = await service.inactiveAccounts(365);
  assert.equal(page.accounts.length, 50);
  assert.equal(page.inactiveDays, 365);
  assert.ok(page.nextCursor);
  const cursor = JSON.parse(Buffer.from(page.nextCursor, "base64url").toString("utf8"));
  assert.deepEqual(cursor, {
    lastAccessedAt: "2026-10-01T00:00:00.000000Z",
    id: "subject-49",
  });

  const next = await service.inactiveAccounts(365, page.nextCursor);
  assert.equal(next.accounts.length, 50);
  assert.equal(calls.at(-2)[1], "2026-10-01T00:00:00.000000Z");
  assert.equal(calls.at(-2)[2], "subject-49");

  await assert.rejects(service.inactiveAccounts(365, "not a cursor"), { status: 400 });
});

test("admin inactive delete runs in a transaction and rejects ineligible accounts", async () => {
  const run = async (account, eligibility, blocked) => {
    const manager = {
      query: async (sql) => {
        if (sql.includes('AS "linkId"')) return account ? [account] : [];
        if (sql.includes("AS eligible")) return [eligibility];
        if (sql.includes("AS blocked")) return [blocked];
        return [];
      },
    };
    const db = { transaction: async (work) => work(manager) };
    const service = new AdminService(db, config(""));
    return service.deleteInactiveAccount(randomUUID(), "old@example.com");
  };
  await assert.rejects(run(null, null, null), { status: 409 });
  await assert.rejects(run({ id: "user-1", linkId: "link-1" }, { eligible: false }, { blocked: false }), { status: 409 });
  await assert.rejects(run({ id: "user-1", linkId: "link-1" }, { eligible: true }, { blocked: true }), { status: 409 });
});

test("inactive account delete accepts the Keycloak sub returned by the list and deletes the link by its own id", async () => {
  const subject = randomUUID();
  const linkId = randomUUID();
  const userId = randomUUID();
  const statements = [];
  const manager = {
    query: async (sql, params) => {
      statements.push({ sql, params });
      if (sql.includes('AS "linkId"')) return [{ id: userId, linkId }];
      if (sql.includes("AS eligible")) return [{ eligible: true }];
      if (sql.includes("AS blocked")) return [{ blocked: false }];
      return [];
    },
  };
  const db = { transaction: async (work) => work(manager) };
  const service = new AdminService(db, config(""));
  assert.deepEqual(await service.deleteInactiveAccount(subject, "old@example.com"), {
    deleted: true,
  });
  assert.equal(statements[0].params[0], subject);
  assert.equal(statements[0].params[1], "old@example.com");
  assert.ok(statements[0].sql.includes("l.mercury_subject = $1"));
  assert.equal(statements[1].params[0], linkId);
  assert.equal(statements[2].params[0], userId);
  const linkDelete = statements.find(({ sql }) => sql.includes("DELETE FROM user_identity_links"));
  assert.deepEqual(linkDelete.params, [linkId]);
  const userDelete = statements.find(({ sql }) => sql.includes("DELETE FROM users"));
  assert.deepEqual(userDelete.params, [userId]);
});

test("admin profile lookup deduplicates account ids", async () => {
  const calls = [];
  const db = {
    query: async (sql, params) => {
      calls.push(params);
      if (sql.includes('u.name AS "displayName"')) {
        return [{ id: "subject-1", email: "a@example.com", displayName: "A", createdAt: "2026-01-01T00:00:00.000Z" }];
      }
      return [{ id: "subject-1" }, { id: "subject-1" }, { id: "subject-2" }];
    },
  };
  const service = new AdminService(db, config(""));
  const result = await service.accounts();
  assert.equal(result.accounts.length, 3);
  assert.deepEqual(calls[1], [["subject-1", "subject-2"]]);
});

test("presence summary uses the admin access token against Mercury Identity", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    return new Response(
      JSON.stringify({
        observedAt: "2026-12-29T04:00:00.000Z",
        activeWithinMinutes: 5,
        activeUsers: 2,
        activeAppSessions: 3,
        byService: [
          {
            serviceCode: "household-budget",
            activeUsers: 2,
            timeZones: { Asia_Seoul: 2 },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    const service = new AdminService(
      {},
      config("http://mercury-lab-identity-api:3001/"),
    );
    const result = await service.presenceSummary("admin-access-token", 10);
    assert.equal(requests.length, 1);
    assert.equal(
      requests[0].url,
      "http://mercury-lab-identity-api:3001/v1/admin/presence/summary?activeWithinMinutes=10",
    );
    assert.equal(requests[0].init.headers.authorization, "Bearer admin-access-token");
    assert.equal(result.status, "ready");
    assert.equal(result.activeUsers, 2);
    assert.equal(result.activeAppSessions, 3);
    assert.deepEqual(result.byService, [
      { serviceCode: "household-budget", activeUsers: 2, timeZones: { Asia_Seoul: 2 } },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("presence summary reports forbidden and unavailable states", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("{}", { status: 403 });
    const forbidden = await new AdminService({}, config("http://identity")).presenceSummary("token");
    assert.deepEqual(forbidden, { status: "forbidden" });

    globalThis.fetch = async () => new Response("{}", { status: 401 });
    const unauthorized = await new AdminService({}, config("http://identity")).presenceSummary("token");
    assert.deepEqual(unauthorized, { status: "unauthorized" });

    globalThis.fetch = async () => new Response("{}", { status: 503 });
    const unavailable = await new AdminService({}, config("http://identity")).presenceSummary("token");
    assert.deepEqual(unavailable, { status: "unavailable" });

    let called = false;
    globalThis.fetch = async () => {
      called = true;
      throw new Error("network down");
    };
    const failed = await new AdminService({}, config("")).presenceSummary("token");
    assert.deepEqual(failed, { status: "unavailable" });
    assert.equal(called, false, "no request when Identity URL is not configured");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("AdminAuthService resolves the app session and checks the verified Keycloak realm role", async () => {
  const userId = randomUUID();
  const user = { id: userId, email: "admin@example.com", name: "관리자", accountStatus: "ACTIVE", sessionVersion: 0 };
  const make = (overrides = {}) => {
    const state = {
      cookie: "app-token",
      jwtPayload: { sub: userId, sessionVersion: 0 },
      jwtError: null,
      userRow: user,
      adminAccess: {
        mercurySubject: "kc-sub",
        accessToken: "kc-token",
        claims: { realm_access: { roles: ["mercury-admin"] } },
      },
      ...overrides,
    };
    const auth = new AdminAuthService(
      {
        verifyAsync: async () => {
          if (state.jwtError) throw state.jwtError;
          return state.jwtPayload;
        },
      },
      config(""),
      { query: async () => (state.userRow ? [state.userRow] : []) },
      { read: () => state.cookie },
      { adminAccess: async () => state.adminAccess },
    );
    return { auth, state };
  };

  const loggedOut = make({ cookie: "" });
  assert.deepEqual(await loggedOut.auth.resolve({ headers: {} }), { authenticated: false, admin: false });

  const expired = make({ jwtError: new Error("expired") });
  assert.deepEqual(await expired.auth.resolve({ headers: {} }), { authenticated: false, admin: false });

  const dormant = make({ userRow: { ...user, accountStatus: "DORMANT" } });
  assert.deepEqual(await dormant.auth.resolve({ headers: {} }), { authenticated: false, admin: false });

  const regular = make({ adminAccess: { mercurySubject: "kc-sub", accessToken: "kc-token", claims: { realm_access: { roles: ["mercury-user"] } } } });
  const regularResult = await regular.auth.resolve({ headers: {} });
  assert.equal(regularResult.authenticated, true);
  assert.equal(regularResult.admin, false);
  assert.equal(regularResult.principal.email, "admin@example.com");

  const noOidc = make({ adminAccess: null });
  const noOidcResult = await noOidc.auth.resolve({ headers: {} });
  assert.equal(noOidcResult.authenticated, true);
  assert.equal(noOidcResult.admin, false);

  const admin = make();
  const adminResult = await admin.auth.resolve({ headers: {} });
  assert.equal(adminResult.authenticated, true);
  assert.equal(adminResult.admin, true);
  assert.equal(adminResult.accessToken, "kc-token");
  assert.deepEqual(adminResult.principal, {
    userId,
    mercurySubject: "kc-sub",
    email: "admin@example.com",
    name: "관리자",
  });
});

test("AdminGuard answers 401 when logged out and 403 with the email for non-admins", async () => {
  const context = (request) => ({
    switchToHttp: () => ({ getRequest: () => request }),
  });
  const guard = (access) => new AdminGuard({ resolve: async () => access });

  const request = {};
  await assert.rejects(() => guard({ authenticated: false, admin: false }).canActivate(context(request)), { status: 401 });

  const forbiddenRequest = {};
  await assert.rejects(
    () =>
      guard({
        authenticated: true,
        admin: false,
        principal: { userId: "u1", mercurySubject: null, email: "user@example.com", name: null },
      }).canActivate(context(forbiddenRequest)),
    (error) => {
      assert.equal(error.getStatus(), 403);
      assert.equal(error.getResponse().email, "user@example.com");
      return true;
    },
  );

  const adminRequest = {};
  assert.equal(
    await guard({
      authenticated: true,
      admin: true,
      principal: { userId: "u1", mercurySubject: "sub", email: "admin@example.com", name: "관리자" },
      accessToken: "kc-token",
    }).canActivate(context(adminRequest)),
    true,
  );
  assert.equal(adminRequest.adminPrincipal.email, "admin@example.com");
  assert.equal(adminRequest.adminAccessToken, "kc-token");
});

test("admin controller validates parameters and marks every response no-store", async () => {
  const calls = [];
  const service = {
    activity: async (days) => {
      calls.push(["activity", days]);
      return { totals: { registeredUsers: 3, activeUsers: 1 }, daily: [] };
    },
    accounts: async (after, date) => {
      calls.push(["accounts", after, date]);
      return { date: date ?? null, accounts: [], nextCursor: null };
    },
    accessLogs: async (after) => {
      calls.push(["accessLogs", after]);
      return { logs: [], nextCursor: null };
    },
    inactiveAccounts: async (days, after) => {
      calls.push(["inactive", days, after]);
      return { generatedAt: "", inactiveDays: days, cutoff: "", accounts: [], nextCursor: null };
    },
    deleteInactiveAccount: async (id, email) => {
      calls.push(["delete", id, email]);
      return { deleted: true };
    },
    presenceSummary: async (token, minutes) => {
      calls.push(["presence", token, minutes]);
      return { status: "ready" };
    },
  };
  const controller = new AdminController(service);
  const id = randomUUID();

  assert.deepEqual(controller.me({ adminPrincipal: { userId: "u1", mercurySubject: "sub", email: "admin@example.com", name: "관리자" } }), {
    admin: true,
    userId: "u1",
    mercurySubject: "sub",
    email: "admin@example.com",
    name: "관리자",
  });
  await controller.activity("7");
  await controller.accounts("cursor-1", "2026-12-29");
  await controller.accessLogs("2026-12-29T01:02:03.123456Z_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  await controller.inactive("365", "opaque-cursor");
  await controller.deleteInactiveAccount("delete-inactive-account", {
    id,
    email: "go@example.com",
    confirmationEmail: "go@example.com",
  });
  await controller.presence({ adminAccessToken: "admin-access-token" }, "10");

  assert.deepEqual(calls, [
    ["activity", 7],
    ["accounts", "cursor-1", "2026-12-29"],
    ["accessLogs", { timestamp: "2026-12-29T01:02:03.123456Z", id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" }],
    ["inactive", 365, "opaque-cursor"],
    ["delete", id, "go@example.com"],
    ["presence", "admin-access-token", 10],
  ]);

  assert.throws(() => controller.activity("91"), { status: 400 });
  assert.throws(() => controller.accounts(undefined, "2026-02-30"), { status: 400 });
  assert.throws(() => controller.accessLogs("not-a-cursor"), { status: 400 });
  assert.throws(() => controller.inactive("0"), { status: 400 });
  assert.throws(
    () => controller.deleteInactiveAccount(undefined, { id, email: "go@example.com", confirmationEmail: "go@example.com" }),
    { status: 400 },
  );
  assert.throws(() => controller.presence({ adminAccessToken: "token" }, "61"), { status: 400 });

  for (const method of [
    "me",
    "activity",
    "accounts",
    "accessLogs",
    "inactive",
    "deleteInactiveAccount",
    "presence",
  ]) {
    const headers = Reflect.getMetadata(HEADERS_METADATA, AdminController.prototype[method]) ?? [];
    assert.ok(
      headers.some((entry) => entry.name === "Cache-Control" && entry.value === "no-store"),
      `${method} must be no-store`,
    );
  }
});

test("admin routes enforce the guard over HTTP and send no-store", async (t) => {
  const calls = [];
  let access = {
    authenticated: true,
    admin: true,
    principal: { userId: "u1", mercurySubject: "sub-1", email: "admin@example.com", name: "관리자" },
    accessToken: "kc-token",
  };
  const service = {
    activity: async (days) => (calls.push(["activity", days]), { totals: { registeredUsers: 1, activeUsers: 1 }, daily: [] }),
    accounts: async () => ({ date: null, accounts: [], nextCursor: null }),
    accessLogs: async () => ({ logs: [], nextCursor: null }),
    inactiveAccounts: async (days) => ({ generatedAt: "", inactiveDays: days, cutoff: "", accounts: [], nextCursor: null }),
    deleteInactiveAccount: async (id, email) => (calls.push(["delete", id, email]), { deleted: true }),
    presenceSummary: async (token, minutes) => (calls.push(["presence", token, minutes]), { status: "ready" }),
  };
  class AdminHttpTestModule {}
  Module({
    controllers: [AdminController],
    providers: [
      { provide: AdminAuthService, useValue: { resolve: async () => access } },
      AdminGuard,
      { provide: AdminService, useValue: service },
    ],
  })(AdminHttpTestModule);
  const TestModule = AdminHttpTestModule;
  const app = await NestFactory.create(TestModule, { logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const base = await app.getUrl();

  const me = await fetch(`${base}/api/admin/me`);
  assert.equal(me.status, 200);
  assert.equal(me.headers.get("cache-control"), "no-store");
  assert.deepEqual(await me.json(), {
    admin: true,
    userId: "u1",
    mercurySubject: "sub-1",
    email: "admin@example.com",
    name: "관리자",
  });

  const presence = await fetch(`${base}/api/admin/presence/summary?activeWithinMinutes=10`);
  assert.equal(presence.status, 200);
  assert.equal(presence.headers.get("cache-control"), "no-store");
  assert.deepEqual(calls.at(-1), ["presence", "kc-token", 10]);

  const id = randomUUID();
  const missingHeader = await fetch(`${base}/api/admin/metrics/inactive/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, email: "go@example.com", confirmationEmail: "go@example.com" }),
  });
  assert.equal(missingHeader.status, 400);

  const deleted = await fetch(`${base}/api/admin/metrics/inactive/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Mercury-Admin-Action": "delete-inactive-account" },
    body: JSON.stringify({ id, email: "go@example.com", confirmationEmail: "go@example.com" }),
  });
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { deleted: true });
  assert.deepEqual(calls.at(-1), ["delete", id, "go@example.com"]);

  const invalid = await fetch(`${base}/api/admin/metrics/activity?days=91`);
  assert.equal(invalid.status, 400);

  access = {
    authenticated: true,
    admin: false,
    principal: { userId: "u2", mercurySubject: null, email: "user@example.com", name: null },
  };
  const forbidden = await fetch(`${base}/api/admin/metrics/activity`);
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).email, "user@example.com");

  access = { authenticated: false, admin: false };
  const unauthorized = await fetch(`${base}/api/admin/me`);
  assert.equal(unauthorized.status, 401);
});

test("OIDC login supports returnTo=/admin and prompt=login for admin re-login", async () => {
  const created = [];
  const oidc = Object.create(OidcService.prototype);
  Object.assign(oidc, {
    issuer: "https://accounts.example.test/realms/mercury",
    clientId: "household-budget-web",
    redirectUri: "https://household-budget.mercury-lab.uk/api/auth/callback/keycloak",
    attempts: {
      delete: async () => {},
      create: (value) => value,
      save: async (value) => {
        created.push(value);
        return { ...value, id: "attempt-id" };
      },
    },
    discovery: async () => ({
      authorization_endpoint: "https://accounts.example.test/realms/mercury/protocol/openid-connect/auth",
    }),
  });

  const forced = await oidc.begin("/admin", "login", "login", true);
  const forcedUrl = new URL(forced.url);
  assert.equal(forcedUrl.searchParams.get("prompt"), "login");
  assert.equal(created.at(-1).returnUrl, "/admin");

  const normal = await oidc.begin("/admin");
  assert.equal(new URL(normal.url).searchParams.get("prompt"), null);
  assert.equal(created.at(-1).returnUrl, "/admin");
});

test("OidcService.adminAccess verifies the stored Keycloak token with mercury-api audience and refreshes when expiring", async () => {
  const userId = randomUUID();
  const baseSession = {
    id: "session-1",
    userId,
    mercurySubject: "kc-sub",
    accessTokenEncrypted: "encrypted-access",
    refreshTokenEncrypted: "encrypted-refresh",
    expiresAt: new Date(Date.now() + 5 * 60_000),
  };
  const make = ({ session = baseSession, verify = async (token, audience) => ({ sub: "kc-sub", aud: audience, realm_access: { roles: ["mercury-admin"] } }), refreshed = null } = {}) => {
    const verified = [];
    const oidc = Object.create(OidcService.prototype);
    Object.assign(oidc, {
      sessions: { findOne: async (query) => (query.where.userId === userId ? { ...session } : null) },
      crypto: { decrypt: (value) => value.replace("encrypted-", "") },
      verifyJwt: async (token, audience) => {
        verified.push({ token, audience });
        return verify(token, audience);
      },
      refreshSession: async (current) => {
        assert.equal(current.id, "session-1");
        if (refreshed) return refreshed;
        return { ...session, accessTokenEncrypted: "encrypted-access-2", expiresAt: new Date(Date.now() + 5 * 60_000) };
      },
    });
    return { oidc, verified };
  };

  const normal = make();
  const result = await normal.oidc.adminAccess(userId);
  assert.deepEqual(normal.verified, [{ token: "access", audience: "mercury-api" }]);
  assert.equal(result.mercurySubject, "kc-sub");
  assert.equal(result.accessToken, "access");
  assert.deepEqual(result.claims.realm_access.roles, ["mercury-admin"]);

  const expiring = make({
    session: { ...baseSession, expiresAt: new Date(Date.now() - 1000) },
    refreshed: { ...baseSession, accessTokenEncrypted: "encrypted-access-2", expiresAt: new Date(Date.now() + 5 * 60_000) },
  });
  const refreshedResult = await expiring.oidc.adminAccess(userId);
  assert.deepEqual(expiring.verified, [{ token: "access-2", audience: "mercury-api" }]);
  assert.equal(refreshedResult.accessToken, "access-2");

  const invalid = make({
    verify: async () => {
      throw new Error("invalid signature");
    },
    refreshed: null,
  });
  assert.equal(await invalid.oidc.adminAccess(userId), null);

  const missing = Object.create(OidcService.prototype);
  Object.assign(missing, { sessions: { findOne: async () => null } });
  assert.equal(await missing.adminAccess(randomUUID()), null);
});

function adminTestConfig(overrides = {}) {
  const values = {
    JWT_SECRET: "test-secret",
    JWT_REFRESH_DAYS: "30",
    NODE_ENV: "production",
    OIDC_REDIRECT_URI: "https://household-budget.example.test/api/auth/oidc/callback",
    ...overrides,
  };
  return {
    get: (key, fallback) => (key in values ? values[key] : fallback),
  };
}

function cookieRecorder() {
  const calls = { set: [], cleared: [], redirects: [] };
  return {
    calls,
    response: {
      cookie: (name, value, options) => calls.set.push({ name, value, options }),
      clearCookie: (name, options) => calls.cleared.push({ name, options }),
      redirect: (url) => calls.redirects.push(url),
    },
  };
}

test("AdminSessionService signs a dedicated admin session token and rejects other token types", async () => {
  const jwt = new JwtService({});
  const configStub = adminTestConfig();
  const service = new AdminSessionService(jwt, configStub);

  const token = await service.sign({ oidcSessionId: "sid-1", mercurySubject: "sub-1" });
  assert.deepEqual(await service.verify(token), {
    oidcSessionId: "sid-1",
    mercurySubject: "sub-1",
  });
  assert.equal(service.maxAgeMs, 30 * 24 * 60 * 60 * 1000);

  // 일반 앱 JWT(typ 없음)는 관리자 세션 쿠키로 쓸 수 없다.
  const appToken = await jwt.signAsync(
    { sub: randomUUID(), email: "user@example.com", sessionVersion: 0 },
    { secret: "test-secret", expiresIn: "15m" },
  );
  assert.equal(await service.verify(appToken), null);

  const forged = await jwt.signAsync(
    { typ: "admin-session", oidcSessionId: "sid-1", mercurySubject: "sub-1" },
    { secret: "another-secret" },
  );
  assert.equal(await service.verify(forged), null);
  assert.equal(await service.verify(token + "x"), null);
  assert.equal(await service.verify(""), null);

  const expired = await jwt.signAsync(
    { typ: "admin-session", oidcSessionId: "sid-1", mercurySubject: "sub-1" },
    { secret: "test-secret", expiresIn: -10 },
  );
  assert.equal(await service.verify(expired), null);
});

test("AdminAuthService accepts a signed admin-only session cookie only when the verified token has mercury-admin", async () => {
  const jwt = new JwtService({});
  const configStub = adminTestConfig();
  const adminSessions = new AdminSessionService(jwt, configStub);
  const cookies = new AuthCookieService(configStub);
  const sessionId = randomUUID();
  const token = await adminSessions.sign({
    oidcSessionId: sessionId,
    mercurySubject: "kc-admin-sub",
  });

  const make = (claims) => {
    const oidc = {
      adminSessionAccess: async (sid, sub) => {
        assert.equal(sid, sessionId);
        assert.equal(sub, "kc-admin-sub");
        return claims
          ? { mercurySubject: "kc-admin-sub", accessToken: "kc-access", claims }
          : null;
      },
    };
    return new AdminAuthService(
      jwt,
      configStub,
      {
        query: async () => {
          throw new Error("admin-only session must not query local users");
        },
      },
      cookies,
      oidc,
      adminSessions,
    );
  };
  const request = {
    headers: { cookie: `budget-admin-session=${encodeURIComponent(token)}` },
  };

  const admin = await make({
    sub: "kc-admin-sub",
    email: "admin@example.com",
    name: "관리자",
    realm_access: { roles: ["mercury-admin"] },
  }).resolve(request);
  assert.equal(admin.authenticated, true);
  assert.equal(admin.admin, true);
  assert.equal(admin.accessToken, "kc-access");
  assert.deepEqual(admin.principal, {
    userId: null,
    mercurySubject: "kc-admin-sub",
    email: "admin@example.com",
    name: "관리자",
  });

  const regular = await make({
    sub: "kc-admin-sub",
    email: "admin@example.com",
    realm_access: { roles: ["mercury-user"] },
  }).resolve(request);
  assert.equal(regular.authenticated, true);
  assert.equal(regular.admin, false);

  const expired = await make(null).resolve(request);
  assert.deepEqual(expired, { authenticated: false, admin: false });

  // 관리자 세션 쿠키 자리에 일반 앱 JWT를 넣어도 통과하지 못한다.
  const appToken = await jwt.signAsync(
    { sub: randomUUID(), email: "user@example.com", sessionVersion: 0 },
    { secret: "test-secret" },
  );
  assert.deepEqual(
    await make({
      realm_access: { roles: ["mercury-admin"] },
    }).resolve({
      headers: { cookie: `budget-admin-session=${encodeURIComponent(appToken)}` },
    }),
    { authenticated: false, admin: false },
  );
});

test("AdminAuthService does not accept an admin-session token as the app session token", async () => {
  const jwt = new JwtService({});
  const configStub = adminTestConfig();
  const adminSessions = new AdminSessionService(jwt, configStub);
  const adminToken = await adminSessions.sign({
    oidcSessionId: randomUUID(),
    mercurySubject: "kc-admin-sub",
  });
  let queried = false;
  const auth = new AdminAuthService(
    jwt,
    configStub,
    {
      query: async () => {
        queried = true;
        return [];
      },
    },
    { read: () => "" },
    {
      adminAccess: async () => ({
        mercurySubject: "kc-admin-sub",
        accessToken: "kc-access",
        claims: { realm_access: { roles: ["mercury-admin"] } },
      }),
    },
    adminSessions,
  );
  const result = await auth.resolve({
    headers: { authorization: `Bearer ${adminToken}` },
  });
  assert.deepEqual(result, { authenticated: false, admin: false });
  assert.equal(queried, false);
});

test("OidcService.adminSessionAccess only accepts unlinked admin sessions and refreshes expiring tokens", async () => {
  const sessionId = randomUUID();
  const baseSession = {
    id: sessionId,
    userId: null,
    mercurySubject: "kc-sub",
    accessTokenEncrypted: "encrypted-access",
    refreshTokenEncrypted: "encrypted-refresh",
    expiresAt: new Date(Date.now() + 5 * 60_000),
  };
  const make = ({
    session = baseSession,
    verify = async (token, audience) => ({
      sub: "kc-sub",
      aud: audience,
      realm_access: { roles: ["mercury-admin"] },
    }),
    refreshed = null,
  } = {}) => {
    const verified = [];
    const oidc = Object.create(OidcService.prototype);
    Object.assign(oidc, {
      sessions: {
        findOneBy: async (query) =>
          query.id === sessionId ? { ...session } : null,
      },
      crypto: { decrypt: (value) => value.replace("encrypted-", "") },
      verifyJwt: async (token, audience) => {
        verified.push({ token, audience });
        return verify(token, audience);
      },
      refreshSession: async (current) => {
        assert.equal(current.id, sessionId);
        if (refreshed) return refreshed;
        return {
          ...session,
          accessTokenEncrypted: "encrypted-access-2",
          expiresAt: new Date(Date.now() + 5 * 60_000),
        };
      },
    });
    return { oidc, verified };
  };

  const normal = make();
  const result = await normal.oidc.adminSessionAccess(sessionId, "kc-sub");
  assert.deepEqual(normal.verified, [{ token: "access", audience: "mercury-api" }]);
  assert.equal(result.mercurySubject, "kc-sub");
  assert.equal(result.accessToken, "access");

  // 다른 sub·로컬 계정에 연결된 세션·잘못된 id는 거절한다.
  assert.equal(await make().oidc.adminSessionAccess(sessionId, "other-sub"), null);
  assert.equal(
    await make({ session: { ...baseSession, userId: randomUUID() } }).oidc.adminSessionAccess(sessionId, "kc-sub"),
    null,
  );
  assert.equal(await make().oidc.adminSessionAccess("not-a-uuid", "kc-sub"), null);
  assert.equal(await make().oidc.adminSessionAccess(randomUUID(), "kc-sub"), null);

  const expiring = make({
    session: { ...baseSession, expiresAt: new Date(Date.now() - 1000) },
    refreshed: {
      ...baseSession,
      accessTokenEncrypted: "encrypted-access-2",
      expiresAt: new Date(Date.now() + 5 * 60_000),
    },
  });
  const refreshedResult = await expiring.oidc.adminSessionAccess(sessionId, "kc-sub");
  assert.deepEqual(expiring.verified, [{ token: "access-2", audience: "mercury-api" }]);
  assert.equal(refreshedResult.accessToken, "access-2");

  const invalid = make({
    verify: async () => {
      throw new Error("invalid signature");
    },
  });
  assert.equal(await invalid.oidc.adminSessionAccess(sessionId, "kc-sub"), null);
});

test("OIDC callback for an admin-only result sets only the admin session cookie and returns to /admin", async () => {
  const jwt = new JwtService({});
  const configStub = adminTestConfig();
  const cookies = new AuthCookieService(configStub);
  const adminSessions = new AdminSessionService(jwt, configStub);
  const sessionId = randomUUID();
  const oidc = {
    callback: async () => ({
      kind: "admin-only",
      mercurySubject: "kc-admin-sub",
      oidcSessionId: sessionId,
      returnUrl: "/admin",
    }),
  };
  const auth = {
    issueForUser: async () => {
      throw new Error("admin-only login must not issue an app session");
    },
  };
  const controller = new OidcController(configStub, oidc, auth, cookies, adminSessions);
  const out = cookieRecorder();
  await controller.callback(
    { headers: { cookie: "budget-oidc-attempt=attempt-1" } },
    out.response,
    "code",
    "state",
  );

  const adminCookie = out.calls.set.find((entry) => entry.name === "budget-admin-session");
  assert.ok(adminCookie, "admin session cookie must be set");
  assert.equal(adminCookie.options.httpOnly, true);
  assert.equal(adminCookie.options.secure, true);
  assert.equal(adminCookie.options.sameSite, "lax");
  assert.equal(adminCookie.options.path, "/api");
  assert.equal(adminCookie.options.maxAge, adminSessions.maxAgeMs);
  assert.deepEqual(await adminSessions.verify(adminCookie.value), {
    oidcSessionId: sessionId,
    mercurySubject: "kc-admin-sub",
  });
  // 일반 앱 세션 쿠키는 발급하지 않는다.
  assert.equal(out.calls.set.some((entry) => entry.name === "budget-access-token"), false);
  assert.equal(out.calls.set.some((entry) => entry.name === "budget-refresh-token"), false);
  for (const name of ["budget-access-token", "budget-refresh-token", "budget-oidc-session"]) {
    assert.ok(out.calls.cleared.some((entry) => entry.name === name), `${name} must be cleared`);
  }
  assert.equal(out.calls.redirects[0], "https://household-budget.example.test/admin");
});

test("OIDC callback for a normal result clears any admin session cookie", async () => {
  const jwt = new JwtService({});
  const configStub = adminTestConfig();
  const cookies = new AuthCookieService(configStub);
  const adminSessions = new AdminSessionService(jwt, configStub);
  const oidc = {
    callback: async () => ({
      kind: "authenticated",
      userId: randomUUID(),
      oidcSessionId: randomUUID(),
      returnUrl: "/admin",
    }),
  };
  const auth = {
    issueForUser: async () => ({
      response: { accessToken: "app-access", user: { id: "u1" } },
      refreshToken: "app-refresh",
    }),
  };
  const controller = new OidcController(configStub, oidc, auth, cookies, adminSessions);
  const out = cookieRecorder();
  await controller.callback(
    { headers: { cookie: "budget-oidc-attempt=attempt-1" } },
    out.response,
    "code",
    "state",
  );

  assert.ok(out.calls.set.some((entry) => entry.name === "budget-access-token"));
  assert.ok(out.calls.set.some((entry) => entry.name === "budget-refresh-token"));
  assert.equal(out.calls.set.some((entry) => entry.name === "budget-admin-session"), false);
  assert.ok(out.calls.cleared.some((entry) => entry.name === "budget-admin-session"));
  assert.equal(
    out.calls.redirects[0],
    "https://household-budget.example.test/auth/oidc/complete?returnUrl=%2Fadmin",
  );
});

test("logout ends the admin-only OIDC session and clears the admin session cookie", async () => {
  const jwt = new JwtService({});
  const configStub = adminTestConfig();
  const cookies = new AuthCookieService(configStub);
  const adminSessions = new AdminSessionService(jwt, configStub);
  const sessionId = randomUUID();
  const token = await adminSessions.sign({
    oidcSessionId: sessionId,
    mercurySubject: "kc-admin-sub",
  });
  const calls = { appLogout: [], logoutOidc: [] };
  const controller = new AuthController(
    {
      logout: async (refreshToken) => {
        calls.appLogout.push(refreshToken);
      },
    },
    cookies,
    {
      logoutUrl: async (id, redirect) => {
        calls.logoutOidc.push({ id, redirect });
        return "https://accounts.example.test/logout";
      },
    },
    adminSessions,
  );
  const out = cookieRecorder();
  const result = await controller.logout(
    { headers: { cookie: `budget-admin-session=${encodeURIComponent(token)}` } },
    out.response,
  );

  assert.deepEqual(calls.appLogout, [""]);
  assert.equal(calls.logoutOidc[0].id, sessionId);
  assert.equal(result.logoutUrl, "https://accounts.example.test/logout");
  assert.ok(out.calls.cleared.some((entry) => entry.name === "budget-admin-session"));
});

test("admin-only session opens /api/admin/me but never a regular JwtAuthGuard API over HTTP", async (t) => {
  const jwt = new JwtService({});
  const configStub = adminTestConfig();
  const cookies = new AuthCookieService(configStub);
  const adminSessions = new AdminSessionService(jwt, configStub);
  const sessionId = randomUUID();
  const subject = randomUUID();
  let claims = {
    sub: subject,
    email: "admin@example.com",
    name: "관리자",
    realm_access: { roles: ["mercury-admin"] },
  };
  const oidc = {
    adminSessionAccess: async (sid, sub) =>
      sid === sessionId && sub === subject
        ? { mercurySubject: subject, accessToken: "kc-access", claims }
        : null,
  };
  const db = {
    query: async () => {
      throw new Error("admin-only session must not query local users");
    },
    manager: { findOne: async () => null },
  };
  const adminAuth = new AdminAuthService(jwt, configStub, db, cookies, oidc, adminSessions);
  const oidcCallback = {
    callback: async () => ({
      kind: "admin-only",
      mercurySubject: subject,
      oidcSessionId: sessionId,
      returnUrl: "/admin",
    }),
  };
  const callbackController = new OidcController(
    configStub,
    oidcCallback,
    {
      issueForUser: async () => {
        throw new Error("no app session for admin-only login");
      },
    },
    cookies,
    adminSessions,
  );
  const out = cookieRecorder();
  await callbackController.callback(
    { headers: { cookie: "budget-oidc-attempt=attempt-1" } },
    out.response,
    "code",
    "state",
  );
  const adminCookie = out.calls.set.find((entry) => entry.name === "budget-admin-session");
  assert.ok(adminCookie);

  const service = {
    activity: async () => ({ totals: { registeredUsers: 1, activeUsers: 1 }, daily: [] }),
    accounts: async () => ({ date: null, accounts: [], nextCursor: null }),
    accessLogs: async () => ({ logs: [], nextCursor: null }),
    inactiveAccounts: async () => ({ generatedAt: "", inactiveDays: 30, cutoff: "", accounts: [], nextCursor: null }),
    deleteInactiveAccount: async () => ({ deleted: true }),
    presenceSummary: async () => ({ status: "ready" }),
  };

  class UsersProbeController {
    me() {
      return { id: "probe-user" };
    }
  }
  Controller("users")(UsersProbeController);
  Get("me")(
    UsersProbeController.prototype,
    "me",
    Object.getOwnPropertyDescriptor(UsersProbeController.prototype, "me"),
  );
  UseGuards(AuthGuard("jwt"))(UsersProbeController);

  class AdminSessionHttpTestModule {}
  Module({
    imports: [PassportModule.register({ defaultStrategy: "jwt" })],
    controllers: [AdminController, UsersProbeController],
    providers: [
      { provide: AdminAuthService, useValue: adminAuth },
      AdminGuard,
      { provide: AdminService, useValue: service },
      JwtStrategy,
      { provide: ConfigService, useValue: configStub },
      { provide: DataSource, useValue: db },
      { provide: AuthCookieService, useValue: cookies },
    ],
  })(AdminSessionHttpTestModule);
  const app = await NestFactory.create(AdminSessionHttpTestModule, { logger: false });
  app.setGlobalPrefix("api");
  await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const base = await app.getUrl();
  const cookieHeader = `budget-admin-session=${encodeURIComponent(adminCookie.value)}`;

  const me = await fetch(`${base}/api/admin/me`, { headers: { cookie: cookieHeader } });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), {
    admin: true,
    userId: null,
    mercurySubject: subject,
    email: "admin@example.com",
    name: "관리자",
  });

  // 일반 가계부 API는 관리자 전용 세션 쿠키만으로는 열리지 않는다.
  const usersMe = await fetch(`${base}/api/users/me`, { headers: { cookie: cookieHeader } });
  assert.equal(usersMe.status, 401);

  // 관리자 세션 토큰을 Bearer 앱 토큰으로 복사해 넣어도 JwtStrategy가 거절한다.
  const bearerReplay = await fetch(`${base}/api/users/me`, {
    headers: { authorization: `Bearer ${adminCookie.value}` },
  });
  assert.equal(bearerReplay.status, 401);

  const tampered = await fetch(`${base}/api/admin/me`, {
    headers: { cookie: `budget-admin-session=${encodeURIComponent(adminCookie.value + "x")}` },
  });
  assert.equal(tampered.status, 401);

  const anonymous = await fetch(`${base}/api/admin/me`);
  assert.equal(anonymous.status, 401);

  // 관리자 역할이 회수된 토큰이면 403으로 막힌다.
  claims = { sub: subject, email: "admin@example.com", realm_access: { roles: ["mercury-user"] } };
  const forbidden = await fetch(`${base}/api/admin/me`, { headers: { cookie: cookieHeader } });
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).email, "admin@example.com");
});
