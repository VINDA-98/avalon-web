// Never include room IDs, player data or resource contents in diagnostics.
export function measure(
  name: string,
  start: number,
  detail: Record<string, number | string>,
) {
  const id = "avalon." + name;
  try {
    if (performance.getEntriesByName(id).length >= 64)
      performance.clearMeasures(id);
    performance.measure(id, { start, detail });
  } catch {}
}
// A cached login shell measures CPU rather than available bandwidth.
// Treat it as unknown capacity until the first cold room assets are loaded.
export function protectArrival() {
  const interactive = performance.getEntriesByName("avalon.interactive")[0];
  if ((interactive?.duration ?? 0) > 1400) return true;
  return performance.getEntriesByType("resource").some((entry) => {
    const r = entry as PerformanceResourceTiming;
    return (
      (r.initiatorType === "script" || r.initiatorType === "link") &&
      r.name.startsWith(location.origin + "/assets/") &&
      !r.transferSize &&
      r.decodedBodySize > 0
    );
  });
}
// Page-local, bounded performance timeline. Do not persist or send it.
export function observeStartup() {
  const visible = () =>
    document.documentElement.classList.toggle("moon-hidden", document.hidden);
  visible();
  document.addEventListener("visibilitychange", visible);
  if (!("PerformanceObserver" in window)) return;
  const observe = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      if (e.entryType === "navigation") {
        const n = e as PerformanceNavigationTiming;
        measure("navigation", 0, {
          dns: n.domainLookupEnd - n.domainLookupStart,
          connect: n.connectEnd - n.connectStart,
          tls: n.secureConnectionStart
            ? n.connectEnd - n.secureConnectionStart
            : 0,
          ttfb: n.responseStart,
        });
      } else if (e.entryType === "paint" && e.name === "first-contentful-paint")
        measure("paint", 0, { at: e.startTime });
      else if (e.entryType === "resource") {
        const r = e as PerformanceResourceTiming;
        if (!r.name.startsWith(location.origin + "/assets/")) continue;
        measure("asset", e.startTime, {
          kind: r.initiatorType,
          bytes: r.transferSize,
          elapsed: r.duration,
          cache: Number(!r.transferSize && r.decodedBodySize > 0),
        });
      }
    }
  });
  for (const type of ["navigation", "paint", "resource"]) {
    try {
      observe.observe({ type, buffered: true });
    } catch {}
  }
  if (document.querySelector(".authpanel,.hallbody,.boardWrap"))
    measure("interactive", 0, {});
  else {
    const observer = new MutationObserver(() => {
      if (!document.querySelector(".authpanel,.hallbody,.boardWrap")) return;
      observer.disconnect();
      measure("interactive", 0, {});
    });
    observer.observe(document.getElementById("app")!, {
      childList: true,
      subtree: true,
    });
  }
}
