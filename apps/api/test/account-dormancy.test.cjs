require("reflect-metadata");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const test = require("node:test");
const { ConfigService } = require("@nestjs/config");
const { DataSource } = require("typeorm");
const { User } = require("../dist/entities/user.entity");
const { RefreshSession } = require("../dist/entities/refresh-session.entity");
const { UserIdentityLink } = require("../dist/entities/user-identity-link.entity");
const { OidcSession } = require("../dist/entities/oidc-session.entity");
const { CreateUserAccessLogs1796688000002 } = require("../dist/database/migrations/1796688000002-CreateUserAccessLogs");
const { AddAccountDormancy1796688000006 } = require("../dist/database/migrations/1796688000006-AddAccountDormancy");
const { AddDormancyReauthentication1796688000007 } = require("../dist/database/migrations/1796688000007-AddDormancyReauthentication");
const { AccessHistoryService } = require("../dist/access-history/access-history.service");
const { AccountDormancyService } = require("../dist/access-history/account-dormancy.service");
const { AccountDormancyController } = require("../dist/access-history/account-dormancy.controller");
const { AuthService } = require("../dist/auth/auth.service");
const { JwtStrategy } = require("../dist/auth/jwt.strategy");
const { OidcService } = require("../dist/auth/oidc.service");
const { MonitoringService } = require("../dist/monitoring/monitoring.service");
const { MonitoringController } = require("../dist/monitoring/monitoring.controller");
const { MonitoringGuard } = require("../dist/monitoring/monitoring.guard");

const url = process.env.DORMANCY_TEST_DATABASE_URL;
const day = 86_400_000;

test("internal cron and monitoring enforce their own credentials", async () => {
  const service = { transitionInactiveAccounts: async () => 5 };
  const cron = (settings) => new AccountDormancyController(new ConfigService(settings), service);
  const enabled = cron({ INTERNAL_CRON_TOKEN: "cron-key", DORMANCY_ENABLED: "true" });
  await assert.rejects(enabled.run(), { status: 401 });
  await assert.rejects(enabled.run("wrong"), { status: 401 });
  await assert.rejects(cron({}).run("cron-key"), { status: 503 });
  assert.deepEqual(await cron({ INTERNAL_CRON_TOKEN: "cron-key" }).run("cron-key"), { enabled: false, transitioned: 0 });
  assert.deepEqual(await enabled.run("cron-key"), { enabled: true, transitioned: 5 });

  const guard = (key) => new MonitoringGuard(new ConfigService({ MERCURY_CURATION_MONITORING_API_KEY: key }));
  const request = (key) => ({ switchToHttp: () => ({ getRequest: () => ({ headers: { "x-mercury-curation-key": key } }) }) });
  assert.throws(() => guard(undefined).canActivate(request("monitor-key")), { status: 503 });
  assert.throws(() => guard("monitor-key").canActivate(request()), { status: 401 });
  assert.throws(() => guard("monitor-key").canActivate(request("cron-key")), { status: 401 });
  assert.equal(guard("monitor-key").canActivate(request("monitor-key")), true);
});

test("local dormancy on PostgreSQL", { skip: !url, timeout: 30_000 }, async (t) => {
  const schema = "dormancy_test_" + randomUUID().replaceAll("-", "");
  const db = new DataSource({
    type: "postgres", url, schema, extra: { options: "-c search_path=" + schema },
    entities: [User, RefreshSession, UserIdentityLink, OidcSession],
  });
  await db.initialize();
  t.after(async () => {
    await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await db.destroy();
  });
  await db.query(`
    CREATE SCHEMA ${schema};
    CREATE TABLE users (
      id uuid PRIMARY KEY, email varchar NOT NULL, name varchar NOT NULL,
      password_hash varchar, profile_image_url text, provider varchar NOT NULL DEFAULT 'LOCAL',
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
    );
    CREATE TABLE refresh_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
      token_hash text NOT NULL, expires_at timestamptz NOT NULL, created_at timestamptz DEFAULT now()
    );
    CREATE TABLE user_identity_links (
      id uuid PRIMARY KEY, user_id uuid NOT NULL, status text NOT NULL,
      linked_at timestamptz NOT NULL, mercury_subject text NOT NULL,
      observed_email varchar, migration_status varchar, migrated_at timestamptz,
      last_error varchar, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
    );
    CREATE TABLE oidc_login_attempts (id uuid PRIMARY KEY);
    CREATE TABLE oidc_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, mercury_subject text NOT NULL,
      access_token_encrypted text, refresh_token_encrypted text, id_token_encrypted text,
      expires_at timestamptz, refresh_expires_at timestamptz,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
    );
    CREATE TABLE workspaces (id uuid PRIMARY KEY, created_by uuid NOT NULL);
    CREATE TABLE workspace_members (workspace_id uuid NOT NULL, user_id uuid NOT NULL, role text NOT NULL);
    CREATE TABLE transactions (id uuid PRIMARY KEY, workspace_id uuid NOT NULL);
  `);

  const runner = db.createQueryRunner();
  try {
    await new CreateUserAccessLogs1796688000002().up(runner);
  } finally {
    await runner.release();
  }

  const now = new Date();
  const cutoff = new Date(now.getTime() - 365 * day);
  async function account(email, lastAccess) {
    const id = randomUUID();
    const link = randomUUID();
    await db.query("INSERT INTO users (id, email, name) VALUES ($1, $2, $2)", [id, email]);
    await db.query("INSERT INTO user_identity_links VALUES ($1, $2, 'LINKED', $3, $4)",
      [link, id, new Date(now.getTime() - 400 * day), id]);
    if (lastAccess) await db.query("INSERT INTO user_access_logs (user_id, event_type, occurred_at) VALUES ($1, 'LOGIN', $2)", [id, lastAccess]);
    return { id, link, email };
  }

  const owner = await account("owner@example.test", cutoff);
  const recent = await account("recent@example.test", new Date(cutoff.getTime() + 1));
  await db.query("INSERT INTO user_access_logs (user_id, event_type, occurred_at) VALUES ($1, 'APP_OPEN', $2)", [recent.id, cutoff]);
  const missing = await account("missing@example.test");
  const concurrent = await account("concurrent@example.test", cutoff);
  const deletable = await account("delete@example.test", new Date(now.getTime() - 40 * day));
  const workspaceId = randomUUID();
  await db.query("INSERT INTO workspaces VALUES ($1, $2)", [workspaceId, owner.id]);
  await db.query("INSERT INTO workspace_members VALUES ($1, $2, 'OWNER'), ($1, $3, 'MEMBER')", [workspaceId, owner.id, recent.id]);
  await db.query("INSERT INTO transactions VALUES ($1, $2)", [randomUUID(), workspaceId]);
  await db.transaction((manager) => new AddAccountDormancy1796688000006().up(manager.queryRunner));
  await db.transaction((manager) => new AddDormancyReauthentication1796688000007().up(manager.queryRunner));

  const config = new ConfigService({ JWT_SECRET: "test-only" });
  const history = new AccessHistoryService(db);
  const scheduler = new AccountDormancyService(db);
  const refreshSessions = db.getRepository(RefreshSession);
  const auth = new AuthService(db.getRepository(User), null, refreshSessions,
    { sign: () => "test-token" }, null, db, config, history);
  const strategy = new JwtStrategy(config, db);
  const tokenHash = createHash("sha256").update("old-refresh").digest("hex");
  const oldRefresh = { userId: owner.id, tokenHash, expiresAt: new Date(now.getTime() + day) };
  await refreshSessions.insert(oldRefresh);
  await db.query("INSERT INTO oidc_sessions VALUES ($1, $2, $2::uuid::text)", [randomUUID(), owner.id]);
  await strategy.validate({}, { sub: owner.id, email: owner.email });
  await auth.refresh("old-refresh");

  const access = db.createQueryRunner();
  await access.startTransaction();
  let batch;
  try {
    await history.record(concurrent.id, "APP_OPEN", access.manager);
    batch = Promise.all([
      scheduler.transitionInactiveAccounts(now),
      scheduler.transitionInactiveAccounts(now),
    ]);
    await delay(50);
    await access.commitTransaction();
    const counts = await batch;
    assert.deepEqual(counts.sort(), [0, 1]);
  } finally {
    if (access.isTransactionActive) await access.rollbackTransaction();
    await access.release();
    await batch;
  }
  assert.equal(await scheduler.transitionInactiveAccounts(now), 0);
  for (const user of [recent, missing, concurrent]) {
    assert.equal((await db.getRepository(User).findOneByOrFail({ id: user.id })).dormantAt, null);
  }
  assert.equal((await db.getRepository(User).findOneByOrFail({ id: owner.id })).dormantAt.toISOString(), now.toISOString());
  assert.equal(await refreshSessions.countBy({ userId: owner.id }), 0);
  assert.equal((await db.query("SELECT * FROM oidc_sessions")).length, 0);

  await assert.rejects(strategy.validate({}, { sub: owner.id, email: owner.email }), { status: 401 });
  await assert.rejects(auth.refresh("old-refresh"), { status: 401 });
  await refreshSessions.insert(oldRefresh);
  await assert.rejects(auth.refresh("old-refresh"), { status: 401 });
  await refreshSessions.delete({ userId: owner.id });
  await assert.rejects(auth.issueForUser(owner.id), { status: 401 });
  await assert.rejects(history.record(owner.id, "APP_OPEN"), { status: 401 });
  const oidcConfig = new ConfigService({
    OIDC_ISSUER: "https://accounts.example.test/realms/test",
    OIDC_REDIRECT_URI: "http://localhost:3000/auth/callback",
  });
  const state = "test-state";
  const attempt = {
    expiresAt: new Date(now.getTime() + day),
    createdAt: now,
    purpose: "login",
    returnUrl: "/profile",
    stateHash: createHash("sha256").update(state).digest("hex"),
    nonce: "test-nonce",
  };
  let attemptConsumed = true;
  let createdAttempt;
  const oidc = new OidcService(oidcConfig, {
    findOneBy: async () => attempt,
    delete: async () => ({ affected: Number(attemptConsumed) }),
    create: (data) => data,
    save: async (data) => {
      createdAttempt = data;
      return { id: randomUUID(), ...data };
    },
  }, {
    findOneBy: async () => ({ userId: owner.id, expiresAt: new Date(now.getTime() + day) }),
  }, {
    findOneBy: async () => ({ id: owner.link, status: "LINKED", userId: owner.id }),
  }, null, db, { encrypt: (value) => value }, {
    sync: () => assert.fail("Dormant account should be rejected before Identity sync"),
  }, auth);
  oidc.discovery = async () => ({ authorization_endpoint: "https://accounts.example.test/auth" });
  const reauthentication = new URL((await oidc.begin("/profile", "login", "reactivate")).url);
  assert.equal(createdAttempt.purpose, "reactivate");
  assert.equal(reauthentication.searchParams.get("prompt"), "login");
  assert.equal(reauthentication.searchParams.get("max_age"), "0");
  const login = new URL((await oidc.begin()).url);
  assert.equal(createdAttempt.purpose, "login");
  assert.equal(login.searchParams.get("prompt"), null);
  oidc.exchangeCode = async () => ({ id_token: "id", access_token: "access", expires_in: 60 });
  oidc.verifyJwt = async () => ({
    sub: owner.id, nonce: attempt.nonce, realm_access: { roles: ["mercury-user"] },
  });
  await assert.rejects(oidc.callback(randomUUID(), "code", state), { status: 401 });
  await assert.rejects(oidc.ensureActive(randomUUID()), { status: 401 });
  await assert.rejects(oidc.saveSession({}, owner.id, owner.id), { status: 401 });

  assert.equal((await db.query("SELECT * FROM transactions WHERE workspace_id = $1", [workspaceId])).length, 1);
  assert.equal((await db.query("SELECT * FROM workspaces WHERE id = $1 AND created_by = $2", [workspaceId, owner.id])).length, 1);
  const roles = await db.query("SELECT role FROM workspace_members WHERE workspace_id = $1 ORDER BY role", [workspaceId]);
  assert.deepEqual(roles.map(({ role }) => role), ["MEMBER", "OWNER"]);

  await db.query("DELETE FROM user_access_logs");
  const monitoring = new MonitoringService(db);
  const year = await monitoring.inactiveAccounts(undefined, 365);
  const dormant = year.accounts.find(({ id }) => id === owner.id);
  assert.equal(dormant.status, "DORMANT");
  assert.equal(new Date(dormant.lastAccessedAt).toISOString(), cutoff.toISOString());
  assert.deepEqual(Object.keys(dormant).sort(), ["dormantAt", "id", "inactiveForDays", "lastAccessedAt", "status"]);
  assert.ok(!year.accounts.some(({ id }) => id === missing.id));
  const defaultPage = await monitoring.inactiveAccounts();
  assert.equal(defaultPage.inactiveDays, 30);
  assert.ok(defaultPage.accounts.some(({ id }) => id === deletable.id));
  assert.ok(!defaultPage.accounts.some(({ id }) => id === concurrent.id));
  const controller = new MonitoringController(monitoring);
  assert.throws(() => controller.inactiveAccounts(undefined, "366"), { status: 400 });
  await assert.rejects(controller.inactiveAccounts("wrong", "365"), { status: 400 });
  await assert.rejects(monitoring.deleteInactiveAccount(owner.link, owner.email), { status: 409 });
  assert.deepEqual(await monitoring.deleteInactiveAccount(deletable.link, deletable.email), { deleted: true });

  await db.query(`
    WITH added AS (
      INSERT INTO users (id, email, name, last_accessed_at)
      SELECT gen_random_uuid(), 'paging-' || n || '@example.test', 'Paging', now() - interval '400 days'
      FROM generate_series(1, 50) n RETURNING id
    )
    INSERT INTO user_identity_links
    SELECT gen_random_uuid(), id, 'LINKED', now() - interval '400 days', id::text FROM added
  `);
  const first = await monitoring.inactiveAccounts();
  assert.equal(first.accounts.length, 50);
  assert.match(first.nextCursor, /^[A-Za-z0-9_-]+$/);
  const second = await controller.inactiveAccounts(first.nextCursor);
  assert.equal(second.accounts.length, 2);
  assert.equal(second.nextCursor, null);
  assert.equal(new Set([...first.accounts, ...second.accounts].map(({ id }) => id)).size, 52);

  attempt.purpose = "reactivate";
  await assert.rejects(oidc.callback(randomUUID(), "code", state), { status: 401 });
  oidc.verifyJwt = async () => ({
    sub: owner.id, nonce: attempt.nonce, realm_access: { roles: ["mercury-user"] },
    auth_time: Math.floor(Date.now() / 1000),
  });
  const restored = await oidc.callback(randomUUID(), "code", state);
  assert.equal(restored.kind, "reactivated");
  assert.equal(restored.returnUrl, "/profile");
  const reactivated = await db.getRepository(User).findOneByOrFail({ id: owner.id });
  assert.equal(reactivated.accountStatus, "ACTIVE");
  assert.equal(reactivated.dormantAt, null);
  assert.ok(reactivated.lastAccessedAt >= now);
  await assert.rejects(strategy.validate({}, { sub: owner.id, email: owner.email }), { status: 401 });
  await strategy.validate({}, { sub: owner.id, email: owner.email, sessionVersion: 1 });
  await auth.refresh(restored.appSession.refreshToken);
  attemptConsumed = false;
  await assert.rejects(oidc.callback(randomUUID(), "code", state), { status: 400 });
});
