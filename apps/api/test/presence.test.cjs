const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { OidcService } = require("../dist/auth/oidc.service");
const { MercuryIdentityService } = require("../dist/auth/mercury-identity.service");
const { AuthController } = require("../dist/auth/auth.controller");

test("Identity receives only browser zone and Mercury user authorization", async t => {
  const identity = new MercuryIdentityService({
    get: (key, fallback) => key === "MERCURY_IDENTITY_API_URL" ? "https://identity.test/" : fallback,
  });
  const fetch = t.mock.method(global, "fetch", async () => new Response(null, { status: 401 }));
  assert.equal(await identity.presence("user-token", "Asia/Seoul"), 401);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url, "https://identity.test/v1/me/presence");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Authorization, "Bearer user-token");
  assert.deepEqual(JSON.parse(init.body), { timeZone: "Asia/Seoul" });
});

for (const status of [401, 503, "expired"]) {
  test(`presence refresh is bounded for ${status}`, async t => {
    const id = randomUUID();
    const session = {
      id, userId: randomUUID(), mercurySubject: "subject",
      accessTokenEncrypted: "old", refreshTokenEncrypted: "refresh",
      expiresAt: new Date(status === "expired" ? 0 : Date.now() + 60000),
    };
    const sent = [];
    const fetch = t.mock.method(global, "fetch", async () =>
      Response.json({ access_token: "new", expires_in: 300 }));
    const oidc = Object.assign(Object.create(OidcService.prototype), {
      refreshing: new Map(),
      sessions: {
        findOneBy: async query => query.userId && query.userId !== session.userId ? null : { ...session },
        update: async () => ({ affected: 1 }),
      },
      crypto: { encrypt: x => x, decrypt: x => x },
      discovery: async () => ({ token_endpoint: "https://issuer.test/token" }),
      verifyJwt: async () => ({ sub: session.mercurySubject }),
      identity: { presence: async token => { sent.push(token); return status; } },
    });
    await oidc.presence(id, randomUUID(), "UTC");
    assert.deepEqual(sent, []);
    await oidc.presence(id, session.userId, "UTC");
    assert.equal(fetch.mock.callCount(), status === 503 ? 0 : 1);
    assert.deepEqual(sent, status === 503 ? ["old"] : status === 401 ? ["old", "new"] : ["new"]);
  });
}

test("Identity outage does not propagate to the app", async () => {
  const controller = new AuthController(
    { sessionUser: async () => ({ id: randomUUID() }) },
    { read: () => "session" },
    { presence: async () => { throw new Error("offline"); } },
  );
  await controller.presence({}, { timeZone: "UTC" });
});
