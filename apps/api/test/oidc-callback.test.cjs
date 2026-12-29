require("reflect-metadata");
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { OidcService } = require("../dist/auth/oidc.service.js");
const { User } = require("../dist/entities/user.entity.js");
const { OidcSession } = require("../dist/entities/oidc-session.entity.js");
const { OidcLoginAttempt } = require("../dist/entities/oidc-login-attempt.entity.js");
const { UserIdentityLink } = require("../dist/entities/user-identity-link.entity.js");

const IDX = "IDX_5aaa0b7dd702b774a5a9e1e647";
const EMAIL = "owner@example.test";
const SUB_LINKED = "11111111-1111-4111-8111-111111111111";
const SUB_NEW = "22222222-2222-4222-8222-222222222222";
const STATE = "state-value";
const NOW = Date.now();

function typeormIndexName(table, columns) {
  const key = `${table}_${[...columns].sort().join("_")}`;
  return "IDX_" + createHash("sha1").update(key).digest("hex").slice(0, 26);
}

function criteriaMatch(row, criteria) {
  return Object.entries(criteria).every(([key, value]) => {
    if (value && typeof value === "object" && value.type === "not") {
      return row[key] !== value.value;
    }
    return row[key] === value;
  });
}

function uniqueError(constraint) {
  return Object.assign(
    new Error(`duplicate key value violates unique constraint "${constraint}"`),
    { driverError: { code: "23505", constraint } },
  );
}

class FakeStore {
  constructor() {
    this.users = [];
    this.links = [];
    this.sessions = [];
    this.attempts = [];
    this.raceWinner = null;
  }

  snapshot() {
    return structuredClone({
      users: this.users,
      links: this.links,
      sessions: this.sessions,
      attempts: this.attempts,
    });
  }

  restore(snapshot) {
    this.users = snapshot.users;
    this.links = snapshot.links;
    this.sessions = snapshot.sessions;
    this.attempts = snapshot.attempts;
  }

  tableFor(Entity) {
    if (Entity === User) return this.users;
    if (Entity === UserIdentityLink) return this.links;
    if (Entity === OidcSession) return this.sessions;
    if (Entity === OidcLoginAttempt) return this.attempts;
    throw new Error("unexpected entity " + Entity?.name);
  }

  findOneBy(Entity, criteria) {
    const table = this.tableFor(Entity);
    return table.find((row) => criteriaMatch(row, criteria)) ?? null;
  }

  assertUnique(Entity, row) {
    const table = this.tableFor(Entity);
    const others = table.filter((candidate) => candidate.id !== row.id);
    if (Entity === User) {
      if (others.some((candidate) => candidate.email === row.email)) {
        throw uniqueError("IDX_97672ac88f789774dd47f7c8be");
      }
    }
    if (Entity === UserIdentityLink) {
      if (others.some((candidate) => candidate.mercurySubject === row.mercurySubject)) {
        throw uniqueError("IDX_6e1eba052eaafdaedcac9ef6d7");
      }
      if (row.userId != null && others.some((candidate) => candidate.userId === row.userId)) {
        throw uniqueError(IDX);
      }
    }
  }

  save(Entity, object) {
    const table = this.tableFor(Entity);
    if (!object.id) {
      if (Entity === User && this.failNextUserInsert) {
        this.failNextUserInsert = false;
        // 다른 콜백이 먼저 커밋한 것으로 보고, 롤백 뒤에 반영되도록 보관한다.
        this.conflictWinner = this.raceWinner;
        this.raceWinner = null;
        throw uniqueError("IDX_97672ac88f789774dd47f7c8be");
      }
      object.id = randomUUID();
      this.assertUnique(Entity, object);
      table.push(object);
      return object;
    }
    const existing = table.find((row) => row.id === object.id);
    if (!existing) {
      this.assertUnique(Entity, object);
      table.push(object);
      return object;
    }
    Object.assign(existing, object);
    this.assertUnique(Entity, existing);
    return existing;
  }

  update(Entity, criteria, patch) {
    const table = this.tableFor(Entity);
    const where = typeof criteria === "string" ? { id: criteria } : criteria;
    let affected = 0;
    for (const row of table) {
      if (criteriaMatch(row, where)) {
        Object.assign(row, patch);
        affected += 1;
      }
    }
    return { affected };
  }

  delete(Entity, idOrCriteria) {
    const table = this.tableFor(Entity);
    const where =
      typeof idOrCriteria === "string" ? { id: idOrCriteria } : idOrCriteria;
    const before = table.length;
    for (let index = table.length - 1; index >= 0; index -= 1) {
      if (criteriaMatch(table[index], where)) table.splice(index, 1);
    }
    return { affected: before - table.length };
  }

  manager() {
    const store = this;
    return {
      findOneBy: async (Entity, criteria) => store.findOneBy(Entity, criteria),
      findOne: async (Entity, options) => store.findOneBy(Entity, options.where ?? {}),
      create: (Entity, data) => Object.assign(Object.create(Entity.prototype), data),
      save: async (Entity, object) => store.save(Entity, object),
      update: async (Entity, criteria, patch) => store.update(Entity, criteria, patch),
      delete: async (Entity, id) => store.delete(Entity, id),
    };
  }

  repository(Entity) {
    const store = this;
    return {
      findOneBy: async (criteria) => store.findOneBy(Entity, criteria),
      delete: async (id) => store.delete(Entity, typeof id === "string" ? id : id.id),
      update: async (criteria, patch) => store.update(Entity, criteria, patch),
    };
  }

  dataSource() {
    const store = this;
    return {
      manager: store.manager(),
      transaction: async (fn) => {
        const snapshot = store.snapshot();
        try {
          return await fn(store.manager());
        } catch (error) {
          store.restore(snapshot);
          if (store.conflictWinner) {
            store.users.push(store.conflictWinner.user);
            store.links.push(store.conflictWinner.link);
            store.conflictWinner = null;
          }
          throw error;
        }
      },
    };
  }
}

function seed({ users = [], links = [] } = {}) {
  const store = new FakeStore();
  store.users = users;
  store.links = links;
  store.attempts = [
    {
      id: randomUUID(),
      stateHash: createHash("sha256").update(STATE).digest("hex"),
      nonce: "nonce-1",
      codeVerifier: "verifier-1",
      returnUrl: "/admin",
      purpose: "login",
      expiresAt: new Date(NOW + 10 * 60_000),
      createdAt: new Date(NOW - 1_000),
    },
  ];
  return store;
}

function makeService(store, claims = {}, roles = ["mercury-user"]) {
  const subject = claims.sub ?? SUB_NEW;
  const config = {
    get: (key, fallback) =>
      ({
        OIDC_ISSUER: "https://accounts.example.test/realms/mercury",
        OIDC_CLIENT_ID: "household-budget-web",
        OIDC_REDIRECT_URI: "https://household-budget.example.test/api/auth/oidc/callback",
      })[key] ?? fallback,
  };
  const identity = { sync: async () => undefined };
  const service = new OidcService(
    config,
    store.repository(OidcLoginAttempt),
    store.repository(OidcSession),
    store.repository(UserIdentityLink),
    store.repository(User),
    store.dataSource(),
    { encrypt: (value) => "enc:" + value },
    identity,
    {},
  );
  const tokens = {
    access_token: "access-token",
    id_token: "id-token",
    expires_in: 3600,
  };
  const idClaims = {
    sub: subject,
    iss: "https://accounts.example.test/realms/mercury",
    aud: "household-budget-web",
    exp: Math.floor(NOW / 1000) + 3600,
    nonce: "nonce-1",
    email: EMAIL,
    email_verified: true,
    name: "Owner",
    ...claims,
  };
  const accessClaims = {
    sub: subject,
    iss: idClaims.iss,
    aud: ["account", "mercury-api"],
    exp: idClaims.exp,
    realm_access: { roles },
  };
  service.exchangeCode = async () => tokens;
  service.verifyJwt = async (token, audience) =>
    token === "access-token" && audience === "mercury-api" ? accessClaims : idClaims;
  return { service, store, identity };
}

function runCallback(service, store) {
  return service.callback(store.attempts[0].id, "authorization-code", STATE);
}

function userRow(id = randomUUID(), email = EMAIL) {
  return {
    id,
    email,
    name: "Owner",
    passwordHash: null,
    profileImageUrl: null,
    provider: "LOCAL",
    accountStatus: "ACTIVE",
    sessionVersion: 0,
    dormantAt: null,
    lastAccessedAt: null,
  };
}

function linkRow(overrides) {
  return {
    id: randomUUID(),
    mercurySubject: SUB_LINKED,
    userId: null,
    observedEmail: EMAIL,
    status: "LINKED",
    migrationStatus: "COMPLETED",
    linkedAt: new Date(NOW - 86_400_000),
    migratedAt: new Date(NOW - 86_400_000),
    lastError: null,
    createdAt: new Date(NOW - 86_400_000),
    updatedAt: new Date(NOW - 86_400_000),
    ...overrides,
  };
}

test("IDX_5aaa0b7dd702b774a5a9e1e647 is user_identity_links.user_id", () => {
  // TypeORM DefaultNamingStrategy.indexName: "IDX_" + sha1("<table>_<sorted columns>").slice(0, 26)
  assert.equal(typeormIndexName("user_identity_links", ["user_id"]), IDX);
  assert.notEqual(typeormIndexName("users", ["email"]), IDX);
  assert.notEqual(typeormIndexName("user_identity_links", ["mercury_subject"]), IDX);
});

test("OIDC callback blocks a different central account whose email matches an already linked user", async () => {
  const userId = randomUUID();
  // 기존 연결은 다른 이메일로 소유권을 확인해 연결된 계정이다(예: 기존 가계부 연결).
  const linked = linkRow({
    mercurySubject: SUB_LINKED,
    userId,
    observedEmail: "another@example.test",
  });
  const store = seed({ users: [userRow(userId)], links: [linked] });
  const { service } = makeService(store);

  await assert.rejects(runCallback(service, store), (error) => {
    assert.equal(error.status, 409);
    assert.match(error.message, /이미 다른 Mercury 계정에 연결된/);
    assert.doesNotMatch(error.message, /duplicate key/);
    return true;
  });

  assert.equal(store.links.length, 1);
  assert.equal(store.links[0].mercurySubject, SUB_LINKED);
  assert.equal(store.links[0].userId, userId);
  assert.equal(store.links[0].status, "LINKED");
  assert.equal(store.sessions.length, 0);
});

test("OIDC callback reattaches a linked account to a new sub when the same verified email changed sub", async () => {
  const userId = randomUUID();
  const linked = linkRow({ mercurySubject: SUB_LINKED, userId, observedEmail: EMAIL });
  const oldSession = {
    id: randomUUID(),
    mercurySubject: SUB_LINKED,
    userId,
    accessTokenEncrypted: "a",
    refreshTokenEncrypted: "r",
    idTokenEncrypted: "i",
    expiresAt: new Date(NOW + 3_600_000),
    refreshExpiresAt: new Date(NOW + 86_400_000),
    createdAt: new Date(NOW - 1_000),
  };
  const store = seed({ users: [userRow(userId)], links: [linked] });
  store.sessions.push(oldSession);
  const { service } = makeService(store);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "authenticated");
  assert.equal(result.userId, userId);
  assert.equal(store.links.length, 1);
  assert.equal(store.links[0].id, linked.id);
  assert.equal(store.links[0].mercurySubject, SUB_NEW);
  assert.equal(store.links[0].userId, userId);
  assert.equal(store.links[0].status, "LINKED");
  // 이전 sub의 OIDC 세션은 정리하고 새 세션만 남긴다.
  assert.equal(store.sessions.length, 1);
  assert.equal(store.sessions[0].mercurySubject, SUB_NEW);
  assert.equal(store.sessions[0].userId, userId);
});

test("OIDC callback does not reattach a linked account without a verified email", async () => {
  const userId = randomUUID();
  const linked = linkRow({ mercurySubject: SUB_LINKED, userId, observedEmail: EMAIL });
  const store = seed({ users: [userRow(userId)], links: [linked] });
  const { service } = makeService(store, { email_verified: false });

  await assert.rejects(runCallback(service, store), { status: 409 });
  assert.equal(store.links[0].mercurySubject, SUB_LINKED);
  assert.equal(store.sessions.length, 0);
});

test("OIDC callback takes over an unverified pending link for the same email instead of colliding on user_id", async () => {
  const userId = randomUUID();
  const pending = linkRow({
    mercurySubject: SUB_LINKED,
    userId,
    status: "FAILED",
    migrationStatus: "FAILED",
    linkedAt: null,
    migratedAt: null,
    lastError: "Mercury Identity 계정 연결 실패 (503)",
  });
  const store = seed({ users: [userRow(userId)], links: [pending] });
  const { service } = makeService(store);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "link-required");
  assert.equal(result.returnUrl, "/admin");
  assert.equal(store.links.length, 1);
  assert.equal(store.links[0].id, pending.id);
  assert.equal(store.links[0].mercurySubject, SUB_NEW);
  assert.equal(store.links[0].userId, userId);
  assert.equal(store.links[0].status, "PENDING");
  assert.equal(store.links[0].linkedAt, null);
  assert.equal(store.links[0].migratedAt, null);
  assert.equal(store.links[0].lastError, null);
  assert.equal(store.sessions.length, 1);
  assert.equal(store.sessions[0].userId, null);
});

test("OIDC callback replaces a stale pending link for the current subject with the occupied pending link", async () => {
  const userId = randomUUID();
  const occupied = linkRow({ mercurySubject: SUB_LINKED, userId, status: "PENDING" });
  const current = linkRow({
    mercurySubject: SUB_NEW,
    userId: null,
    status: "PENDING",
    linkedAt: null,
    migratedAt: null,
  });
  const store = seed({ users: [userRow(userId)], links: [occupied, current] });
  const { service } = makeService(store);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "link-required");
  assert.equal(store.links.length, 1);
  assert.equal(store.links[0].id, occupied.id);
  assert.equal(store.links[0].mercurySubject, SUB_NEW);
  assert.equal(store.links[0].userId, userId);
  assert.equal(store.links[0].status, "PENDING");
});

test("OIDC callback creates a pending link when the email matches but no link exists yet", async () => {
  const userId = randomUUID();
  const store = seed({ users: [userRow(userId)] });
  const { service } = makeService(store);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "link-required");
  assert.equal(store.links.length, 1);
  assert.deepEqual(
    {
      mercurySubject: store.links[0].mercurySubject,
      userId: store.links[0].userId,
      observedEmail: store.links[0].observedEmail,
      status: store.links[0].status,
    },
    {
      mercurySubject: SUB_NEW,
      userId,
      observedEmail: EMAIL,
      status: "PENDING",
    },
  );
});

test("OIDC callback signs in an already linked subject without touching identity links", async () => {
  const userId = randomUUID();
  const linked = linkRow({ mercurySubject: SUB_NEW, userId });
  const store = seed({ users: [userRow(userId)], links: [linked] });
  const { service } = makeService(store);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "authenticated");
  assert.equal(result.userId, userId);
  assert.equal(store.links.length, 1);
  assert.equal(store.links[0].status, "LINKED");
  assert.equal(store.sessions.length, 1);
  assert.equal(store.sessions[0].userId, userId);
});

test("OIDC callback creates a new linked user for a verified new email", async () => {
  const store = seed();
  const { service } = makeService(store);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "authenticated");
  assert.equal(store.users.length, 1);
  assert.equal(store.users[0].email, EMAIL);
  assert.equal(store.users[0].provider, "MERCURY_OIDC");
  assert.equal(result.userId, store.users[0].id);
  assert.equal(store.links.length, 1);
  assert.equal(store.links[0].userId, store.users[0].id);
  assert.equal(store.links[0].status, "LINKED");
  assert.equal(store.sessions[0].userId, store.users[0].id);
});

test("OIDC callback retries once when a concurrent callback wins the unique email insert", async () => {
  const winnerUser = userRow(randomUUID());
  const winnerLink = linkRow({
    mercurySubject: SUB_NEW,
    userId: winnerUser.id,
    observedEmail: EMAIL,
    status: "LINKED",
  });
  const store = seed();
  store.failNextUserInsert = true;
  store.raceWinner = { user: winnerUser, link: winnerLink };
  const { service } = makeService(store);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "authenticated");
  assert.equal(result.userId, winnerUser.id);
  assert.equal(store.users.length, 1);
  assert.equal(store.links.length, 1);
  assert.equal(store.sessions.length, 1);
});

test("admin return with mercury-admin issues an admin-only session instead of 409 when the local link has another observed email", async () => {
  const userId = randomUUID();
  const linked = linkRow({
    mercurySubject: SUB_LINKED,
    userId,
    observedEmail: "another@example.test",
  });
  const store = seed({ users: [userRow(userId)], links: [linked] });
  const { service } = makeService(store, {}, ["mercury-user", "mercury-admin"]);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "admin-only");
  assert.equal(result.returnUrl, "/admin");
  assert.equal(result.mercurySubject, SUB_NEW);
  assert.equal(typeof result.oidcSessionId, "string");
  // 로컬 계정과 기존 연결 행은 건드리지 않는다.
  assert.equal(store.users.length, 1);
  assert.equal(store.links.length, 1);
  assert.equal(store.links[0].id, linked.id);
  assert.equal(store.links[0].mercurySubject, SUB_LINKED);
  assert.equal(store.links[0].observedEmail, "another@example.test");
  assert.equal(store.links[0].status, "LINKED");
  assert.equal(store.sessions.length, 1);
  assert.equal(store.sessions[0].id, result.oidcSessionId);
  assert.equal(store.sessions[0].mercurySubject, SUB_NEW);
  assert.equal(store.sessions[0].userId, null);
});

test("admin return with mercury-admin bypasses a linked local account whose observedEmail is null", async () => {
  const userId = randomUUID();
  const linked = linkRow({ mercurySubject: SUB_LINKED, userId, observedEmail: null });
  const store = seed({ users: [userRow(userId)], links: [linked] });
  const { service } = makeService(store, {}, ["mercury-user", "mercury-admin"]);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "admin-only");
  assert.equal(store.links.length, 1);
  assert.equal(store.links[0].observedEmail, null);
  assert.equal(store.links[0].mercurySubject, SUB_LINKED);
  assert.equal(store.sessions[0].userId, null);
});

test("admin return with mercury-admin does not create a pending link when a local email match needs link-account", async () => {
  const userId = randomUUID();
  const store = seed({ users: [userRow(userId)] });
  const { service } = makeService(store, {}, ["mercury-user", "mercury-admin"]);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "admin-only");
  assert.equal(store.links.length, 0);
  assert.equal(store.users.length, 1);
  assert.equal(store.sessions.length, 1);
  assert.equal(store.sessions[0].userId, null);
});

test("admin return with mercury-admin signs in through the local account when the link already resolves", async () => {
  const userId = randomUUID();
  const linked = linkRow({ mercurySubject: SUB_NEW, userId });
  const store = seed({ users: [userRow(userId)], links: [linked] });
  const { service } = makeService(store, {}, ["mercury-user", "mercury-admin"]);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "authenticated");
  assert.equal(result.userId, userId);
  assert.equal(store.sessions[0].userId, userId);
});

test("admin return with mercury-admin creates an admin-only session when no verified email exists", async () => {
  const store = seed({ users: [userRow(randomUUID())] });
  const { service } = makeService(store, { email: "admin@example.test", email_verified: false }, ["mercury-admin"]);
  store.links.push(linkRow({ mercurySubject: SUB_LINKED, userId: store.users[0].id, observedEmail: "other@example.test" }));

  const result = await runCallback(service, store);

  assert.equal(result.kind, "admin-only");
  assert.equal(store.users.length, 1);
  assert.equal(store.sessions.length, 1);
  assert.equal(store.sessions[0].userId, null);
});

test("admin return with mercury-admin falls back to admin-only for a dormant linked local account", async () => {
  const userId = randomUUID();
  const user = { ...userRow(userId), accountStatus: "DORMANT" };
  const linked = linkRow({ mercurySubject: SUB_NEW, userId });
  const store = seed({ users: [user], links: [linked] });
  const { service } = makeService(store, {}, ["mercury-admin"]);

  const result = await runCallback(service, store);

  assert.equal(result.kind, "admin-only");
  assert.equal(store.links.length, 1);
  assert.equal(store.links[0].mercurySubject, SUB_NEW);
  assert.equal(store.sessions.length, 1);
  assert.equal(store.sessions[0].userId, null);
});

test("normal return URL keeps the 409 rule even for mercury-admin", async () => {
  const userId = randomUUID();
  const linked = linkRow({ mercurySubject: SUB_LINKED, userId, observedEmail: "another@example.test" });
  const store = seed({ users: [userRow(userId)], links: [linked] });
  store.attempts[0].returnUrl = "/home";
  const { service } = makeService(store, {}, ["mercury-user", "mercury-admin"]);

  await assert.rejects(runCallback(service, store), { status: 409 });
  assert.equal(store.sessions.length, 0);
});

test("admin return without mercury-admin keeps the 409 rule", async () => {
  const userId = randomUUID();
  const linked = linkRow({ mercurySubject: SUB_LINKED, userId, observedEmail: "another@example.test" });
  const store = seed({ users: [userRow(userId)], links: [linked] });
  const { service } = makeService(store, {}, ["mercury-user"]);

  await assert.rejects(runCallback(service, store), { status: 409 });
  assert.equal(store.sessions.length, 0);
});

test("look-alike admin return paths do not get the admin-only fallback", async () => {
  const userId = randomUUID();
  const linked = linkRow({ mercurySubject: SUB_LINKED, userId, observedEmail: null });
  const store = seed({ users: [userRow(userId)], links: [linked] });
  store.attempts[0].returnUrl = "/administrator";
  const { service } = makeService(store, {}, ["mercury-admin"]);

  await assert.rejects(runCallback(service, store), { status: 409 });
  assert.equal(store.sessions.length, 0);
});

test("link-account completion is idempotent for an already linked subject", async () => {
  const userId = randomUUID();
  const session = {
    id: randomUUID(),
    mercurySubject: SUB_NEW,
    userId: null,
    accessTokenEncrypted: "a",
    refreshTokenEncrypted: "r",
    idTokenEncrypted: "i",
    expiresAt: new Date(NOW + 3_600_000),
    refreshExpiresAt: new Date(NOW + 86_400_000),
    createdAt: new Date(NOW),
  };
  const store = seed({
    users: [userRow(userId)],
    links: [linkRow({ mercurySubject: SUB_NEW, userId })],
  });
  store.sessions.push(session);
  const { service } = makeService(store);

  const result = await service.linkExisting(session.id, "not-used");

  assert.deepEqual(result, { userId });
  assert.equal(store.links.length, 1);
});
