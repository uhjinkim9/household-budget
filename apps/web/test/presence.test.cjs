const test = require("node:test");
const assert = require("node:assert/strict");
const { watchPresence } = require("../.test-dist/presence");
const { storeSession, removeStoredSession } = require("../.test-dist/http");

test("presence follows session, visible ticks, focus and cleanup", async () => {
  const storage = new Map();
  global.localStorage = {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  let tick;
  global.window = Object.assign(new EventTarget(), {
    setInterval(fn, delay) {
      assert.equal(delay, 180000);
      tick = fn;
      return 1;
    },
    clearInterval() { tick = undefined; },
  });
  global.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, ...init });
    throw new Error("offline");
  };
  const cleanup = watchPresence();
  assert.equal(tick, undefined);
  storeSession({ user: { id: "one" } });
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/auth\/presence$/);
  assert.equal(calls[0].credentials, "include");
  assert.deepEqual(JSON.parse(calls[0].body), {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  await tick();
  document.visibilityState = "hidden";
  await tick();
  window.dispatchEvent(new Event("focus"));
  assert.equal(calls.length, 2);
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
  assert.equal(calls.length, 4);
  removeStoredSession();
  assert.equal(tick, undefined);
  cleanup();
  storeSession({ user: { id: "two" } });
  const unmount = watchPresence();
  await Promise.resolve();
  unmount();
  window.dispatchEvent(new Event("focus"));
  assert.equal(calls.length, 5);
  assert.equal(tick, undefined);
});
