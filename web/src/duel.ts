import { ref, watch, type ComputedRef } from "vue";
import duel from "./duel.webp";
import { imageTurn } from "./imageQueue";
import castle from "./avalon.webp";
import { measure, protectArrival } from "./timing";

// A single checked download per original. Only public, fingerprinted art is
// kept for the lifetime of this document. The normal HTTP cache handles reloads.
function scene(name: string, url: string) {
  const art = ref("");
  const hint = "avalon.scene." + name;
  let warm = false;
  try {
    warm = localStorage.getItem(hint) === url;
  } catch {}
  let selectedAt = 0;
  let afterSession = false;
  let desired = false,
    attempt = 0,
    timer = 0;
  let active: AbortController | undefined;
  let fraction = 0;
  let queued = false;
  async function load() {
    if (
      !desired ||
      document.hidden ||
      !navigator.onLine ||
      active ||
      art.value ||
      queued
    )
      return;
    queued = true;
    const release = await imageTurn();
    queued = false;
    if (
      !desired ||
      document.hidden ||
      !navigator.onLine ||
      active ||
      art.value
    ) {
      release();
      return;
    }
    const start = performance.now();
    const controller = (active = new AbortController());
    fraction = 0;
    let idle = 0;
    const progress = () => {
      clearTimeout(idle);
      idle = window.setTimeout(() => controller.abort("timeout"), 16000);
    };
    progress();
    let size = 0,
      objectURL = "";
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        priority: "low",
        cache: attempt ? "reload" : "default",
      });
      if (!res.ok) throw Error();
      const total = Number(res.headers.get("content-length"));
      const parts: BlobPart[] = [];
      if (res.body) {
        const reader = res.body.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          progress();
          size += value.length;
          if (total > 0) fraction = size / total;
          parts.push(value as Uint8Array<ArrayBuffer>);
        }
      } else {
        const bytes = await res.blob();
        parts.push(bytes);
        size = bytes.size;
      }
      clearTimeout(idle);
      if (
        !size ||
        (total && !res.headers.has("content-encoding") && total !== size)
      )
        throw Error();
      objectURL = URL.createObjectURL(new Blob(parts, { type: "image/webp" }));
      const image = new Image();
      image.src = objectURL;
      await image.decode();
      if (controller.signal.aborted || !image.naturalWidth) throw Error();
      art.value = 'url("' + objectURL + '")';
      objectURL = "";
      warm = true;
      try {
        localStorage.setItem(hint, url);
      } catch {}
      measure(name, start, { result: "ready", attempt, bytes: size });
    } catch {
      const reason = controller.signal.reason;
      const cancelled = reason === "retired";
      measure(name, start, {
        result: cancelled
          ? "cancel"
          : reason === "timeout"
            ? "timeout"
            : "error",
        attempt,
        bytes: size,
      });
      if (
        desired &&
        !document.hidden &&
        navigator.onLine &&
        (cancelled || ++attempt <= 3)
      )
        timer = window.setTimeout(
          load,
          cancelled ? 0 : 400 * 2 ** attempt + Math.random() * 400,
        );
    } finally {
      if (objectURL) URL.revokeObjectURL(objectURL);
      clearTimeout(idle);
      active = undefined;
      release();
    }
  }
  function schedule() {
    clearTimeout(timer);
    if (!desired || document.hidden || !navigator.onLine) {
      // Don't throw away the last few packets of a nearly complete image.
      // Let a running castle transfer finish across hall/search/seat changes.
      // Aborting a shared HTTP/2 stream wastes bytes and can stall the next read.
      if (
        !navigator.onLine ||
        (fraction < 0.88 &&
          (fraction === 0 || document.hidden || name === "duel"))
      )
        active?.abort("retired");
      return;
    }
    attempt = 0;
    // A fresh lobby or logout can be followed immediately by a new action.
    // On slow starts spread those cold downloads across devices. A cache hit
    // or returning directly to a game incurs no extra delay.
    const cost =
      performance.getEntriesByName("avalon.interactive")[0]?.duration ?? 0;
    const delay =
      name === "castle" && protectArrival()
        ? 8200 + Math.random() * 3100
        : afterSession && cost > 1400
          ? 1650 + Math.random() * 750
          : 350 + Math.random() * 450;
    timer = window.setTimeout(load, warm ? 0 : delay);
  }
  // Leave the connection available when a returning player fills both
  // fields immediately. Never defer the original indefinitely while typing.
  if (name === "duel")
    document.addEventListener("input", () => {
      if (
        !desired ||
        warm ||
        active ||
        attempt ||
        performance.now() - selectedAt > 1600
      )
        return;
      clearTimeout(timer);
      timer = window.setTimeout(load, 1250);
    });
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("online", schedule);
  window.addEventListener("offline", schedule);
  return {
    art,
    select(value: boolean, transition: boolean) {
      if (desired === value) return;
      desired = value;
      afterSession = transition;
      selectedAt = performance.now();
      schedule();
    },
  };
}
const login = scene("duel", duel),
  hall = scene("castle", castle);
export function useScenes(screen: ComputedRef<string>) {
  watch(
    screen,
    (mode, previous) => {
      const transition =
        previous !== undefined &&
        !!performance.getEntriesByName("avalon.interactive").length;
      login.select(mode === "auth", transition);
      hall.select(mode === "hall", transition);
    },
    { immediate: true },
  );
  return hall.art;
}
export const duelArt = login.art;
