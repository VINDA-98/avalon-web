// Start the guest/session read while the login UI downloads. Only client.ts
// may apply the snapshot, resume a seat or decide which page is visible.
const reload =
  (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)
    ?.type === "reload";
export const tab =
  (reload && sessionStorage.getItem("controller")) || crypto.randomUUID();
sessionStorage.setItem("controller", tab);
const retryKey = "avalon.boot.retry";
const abort = new AbortController();
let stale = false;
const started = performance.now();
const expire = () => {
  stale = true;
  abort.abort();
};
const timer = window.setTimeout(expire, 10500);
const hidden = () => {
  if (document.hidden) expire();
};
document.addEventListener("visibilitychange", hidden);
let pending = document.hidden
  ? undefined
  : fetch("/api/v1/view", {
      cache: "no-store",
      priority: "high",
      signal: abort.signal,
      headers: {
        "X-Tab": tab,
        "X-Resume": "1",
        "X-CSRF": "",
        "Content-Type": "application/json",
      },
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        return await r.json();
      })
      .catch(() => null)
      .finally(() => clearTimeout(timer));

export function initialView() {
  const current = pending;
  if (performance.now() - started > 10500) expire();
  pending = undefined;
  if (!current || stale) {
    document.removeEventListener("visibilitychange", hidden);
    return;
  }
  return current
    .then((data) => {
      if (stale || !data) throw Error("Initial synchronization interrupted");
      return data;
    })
    .finally(() => document.removeEventListener("visibilitychange", hidden));
}
export function mounted() {
  sessionStorage.removeItem(retryKey);
}
export function recoverBundle() {
  // A failed module stays failed in the document's module map. Never loop on a bad release.
  if (
    !document.hidden &&
    navigator.onLine &&
    !sessionStorage.getItem(retryKey)
  ) {
    sessionStorage.setItem(retryKey, "1");
    location.reload();
    return;
  }
  document.querySelector("#boot")?.classList.add("failed");
}
