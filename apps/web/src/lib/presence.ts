import { requireApiBase, USER_KEY } from "./http";

export function watchPresence() {
  let timer: number | undefined;
  let disposed = false;

  async function send() {
    if (document.visibilityState !== "visible" || timer === undefined) return;
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!timeZone) return;
      await fetch(`${requireApiBase()}/auth/presence`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeZone }),
      });
    } catch {
      // A failed heartbeat must not interrupt the session.
    }
  }

  function stop() {
    window.clearInterval(timer);
    timer = undefined;
  }

  function sync() {
    if (!localStorage.getItem(USER_KEY)) return stop();
    if (timer !== undefined) return;
    timer = window.setInterval(send, 180_000);
    // Skip the discarded effect during React Strict Mode's initial mount.
    queueMicrotask(() => {
      if (!disposed) void send();
    });
  }

  window.addEventListener("budget:session-change", sync);
  window.addEventListener("storage", sync);
  window.addEventListener("focus", send);
  document.addEventListener("visibilitychange", send);
  sync();
  return () => {
    disposed = true;
    stop();
    window.removeEventListener("budget:session-change", sync);
    window.removeEventListener("storage", sync);
    window.removeEventListener("focus", send);
    document.removeEventListener("visibilitychange", send);
  };
}
