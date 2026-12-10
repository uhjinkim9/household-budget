const key = "budget-large-text";

export function readLargeText() {
  return window.localStorage.getItem(key) === "1";
}

export function applyLargeText(enabled: boolean) {
  document.documentElement.toggleAttribute("data-large-text", enabled);
}

export function saveLargeText(enabled: boolean) {
  applyLargeText(enabled);
  window.localStorage.setItem(key, enabled ? "1" : "0");
}
