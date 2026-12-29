const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createPkceChallenge,
  hasAudience,
  isAdminReturnUrl,
  safeAppReturnUrl,
} = require("../dist/auth/oidc-security.js");

test("PKCE S256 challenge follows RFC 7636 example", () => {
  assert.equal(
    createPkceChallenge(
      "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
    ),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

test("return URL only accepts an application-relative path", () => {
  assert.equal(safeAppReturnUrl("/transactions?type=VARIABLE"), "/transactions?type=VARIABLE");
  assert.equal(safeAppReturnUrl("/admin"), "/admin");
  assert.equal(safeAppReturnUrl("https://evil.example"), "/home");
  assert.equal(safeAppReturnUrl("//evil.example"), "/home");
});

test("only /admin and its subpaths count as admin return URLs", () => {
  assert.equal(isAdminReturnUrl("/admin"), true);
  assert.equal(isAdminReturnUrl("/admin/"), true);
  assert.equal(isAdminReturnUrl("/admin?tab=accounts"), true);
  assert.equal(isAdminReturnUrl("/admin#section"), true);
  assert.equal(isAdminReturnUrl("/admin/users"), true);
  assert.equal(isAdminReturnUrl("/administrator"), false);
  assert.equal(isAdminReturnUrl("/admin-tools"), false);
  assert.equal(isAdminReturnUrl("/home"), false);
  assert.equal(isAdminReturnUrl("https://evil.example/admin"), false);
  assert.equal(isAdminReturnUrl("//evil.example/admin"), false);
  assert.equal(isAdminReturnUrl(""), false);
  assert.equal(isAdminReturnUrl(undefined), false);
});

test("audience accepts string and array claims", () => {
  assert.equal(hasAudience("mercury-api", "mercury-api"), true);
  assert.equal(hasAudience(["account", "mercury-api"], "mercury-api"), true);
  assert.equal(hasAudience(["account"], "mercury-api"), false);
});
