type Layer = { close: () => void };

const layers: Layer[] = [];
const marker = "budgetOverlay";
let page: string | null = null;
let unwinding = false;

// Share one same-page entry when a picker is replaced by an editor.
function syncHistory() {
  if (unwinding) return;
  if (!layers.length) {
    document.removeEventListener("keydown", onKeyDown);
    if (page === location.href && history.state?.[marker]) {
      unwinding = true;
      history.back();
      return;
    }
    window.removeEventListener("popstate", onPop);
    page = null;
    return;
  }
  document.addEventListener("keydown", onKeyDown);
  if (!page && window.matchMedia("(max-width: 850px), (pointer: coarse)").matches) {
    page = location.href;
    window.addEventListener("popstate", onPop);
  }
  if (page === location.href && !history.state?.[marker]) {
    history.pushState({ [marker]: true }, "");
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === "Escape" && !event.repeat) layers.at(-1)?.close();
}

function onPop() {
  if (unwinding) {
    unwinding = false;
  } else if (page === location.href && !history.state?.[marker]) {
    layers.at(-1)?.close();
  }
  // Allow React to remove the closed layer before protecting the one below.
  requestAnimationFrame(syncHistory);
}

export function registerOverlay(close: () => void) {
  const layer = { close };
  layers.push(layer);
  syncHistory();
  return () => {
    const index = layers.indexOf(layer);
    if (index !== -1) layers.splice(index, 1);
    // Strict Mode and sheet-to-sheet transitions can remount in the same commit.
    queueMicrotask(syncHistory);
  };
}
