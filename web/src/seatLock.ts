// Only a browser that previously controlled this room may resume automatically.
// The browser releases Web Locks on process death. A background tab keeps its
// lock, so another live page must ask before handing off. No bearer token is stored.
const lastRoom = "avalon.last-table";
let held = "",
  release: (() => void) | undefined;

export function releaseSeat() {
  release?.();
  held = "";
  release = undefined;
}
window.addEventListener("pagehide", releaseSeat);

export function reserveSeat(id: string, automatic = false): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(false);
  if (held === id) return Promise.resolve(true);
  try {
    if (automatic && localStorage.getItem(lastRoom) !== id)
      return Promise.resolve(false);
  } catch {
    return Promise.resolve(false);
  }
  releaseSeat();
  return new Promise((resolve) => {
    const signal = new AbortController();
    const limit = setTimeout(() => signal.abort(), 800);
    navigator.locks
      .request(
        "avalon-seat-" + id,
        automatic ? { ifAvailable: true } : { steal: true },
        async (lock) => {
          clearTimeout(limit);
          if (!lock || signal.signal.aborted || document.hidden)
            return resolve(false);
          try {
            localStorage.setItem(lastRoom, id);
          } catch {
            return resolve(false);
          }
          held = id;
          await new Promise<void>((done) => {
            release = done;
            resolve(true);
          });
        },
      )
      .catch(() => resolve(false));
    signal.signal.addEventListener("abort", () => resolve(false), {
      once: true,
    });
  });
}
