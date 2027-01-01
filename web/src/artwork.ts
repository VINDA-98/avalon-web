import { computed, ref } from "vue";

import roles from "./roles.webp";
import faces from "./faces-preview.webp";
import { imageTurn } from "./imageQueue";
import dial from "./dial.webp";

import { measure } from "./timing";
export { measure } from "./timing";

// Keep a single decoded source for every use of a sprite. A CSS background
// must not start an independent transfer after the checked request succeeds.
function artwork(name: "roles" | "dial" | "faces", url: string) {
  const src = ref("");
  const hint = "avalon.art." + name;
  // A hint affects scheduling only. The browser still validates its own cache.
  function seen() {
    try {
      return !!src.value || localStorage.getItem(hint) === url;
    } catch {
      return !!src.value;
    }
  }
  let cameOnline = false;
  let requested = false,
    loading = false;
  async function load() {
    requested = true;
    if (src.value || loading || document.hidden || !navigator.onLine) return;
    loading = true;
    for (const [attempt, delay] of [0, 600, 1800, 4000].entries()) {
      if (delay)
        await new Promise((r) => setTimeout(r, delay + Math.random() * 280));
      if (document.hidden || !navigator.onLine) break;
      // Only the small shared preview can run beside a full-size transfer.
      if (name === "faces" && portraits.src.value) break;
      const release = name === "faces" ? undefined : await imageTurn();
      if (document.hidden || !navigator.onLine) {
        release?.();
        break;
      }
      cameOnline = false;
      const start = performance.now();
      const abort = new AbortController();
      // Reset the idle timeout on progress, with a separate total limit.
      const reset = () => window.setTimeout(() => abort.abort(), 16000);
      let timeout = reset();
      const limit = window.setTimeout(() => abort.abort(), 90000);
      let error = "transfer";
      try {
        const res = await fetch(url, {
          priority: "low",
          cache: attempt ? "reload" : "default",
          signal: abort.signal,
        });
        if (!res.ok) {
          error = "http-" + res.status;
          throw Error();
        }
        let bytes: Blob;
        if (res.body) {
          const reader = res.body.getReader(),
            parts: BlobPart[] = [];
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value.length) continue;
            clearTimeout(timeout);
            timeout = reset();
            parts.push(value as Uint8Array<ArrayBuffer>);
          }
          bytes = new Blob(parts, {
            type: res.headers.get("Content-Type") || "image/webp",
          });
        } else bytes = await res.blob();
        clearTimeout(timeout);
        const total = Number(res.headers.get("content-length"));
        if (
          !bytes.size ||
          (total &&
            !res.headers.has("content-encoding") &&
            total !== bytes.size)
        )
          throw Error();
        error = "decode";
        const image = new Image();
        // A shared blob URL avoids base64 expansion on every component render.
        const objectURL = URL.createObjectURL(bytes);
        try {
          image.src = objectURL;
          await image.decode();
          if (!image.naturalWidth) throw Error();
        } catch (e) {
          URL.revokeObjectURL(objectURL);
          throw e;
        }

        src.value = image.src;
        try {
          localStorage.setItem(hint, url);
        } catch {}
        if (name !== "dial")
          document.documentElement.style.setProperty(
            "--art-" + name,
            'url("' + image.src + '")',
          );
        measure(name, start, { attempt, result: "ready", bytes: bytes.size });
        break;
      } catch {
        measure(name, start, {
          attempt,
          result: abort.signal.aborted ? "timeout" : error,
        });
      } finally {
        release?.();
        clearTimeout(limit);
        clearTimeout(timeout);
      }
    }
    loading = false;
    if (cameOnline && !src.value) void load();
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && requested && !src.value) void load();
  });
  window.addEventListener("online", () => {
    cameOnline = true;
    if (requested && !src.value) void load();
  });
  return { src, load, seen };
}
export const portraits = artwork("roles", roles);
export const roundArt = artwork("dial", dial);
const preview = artwork("faces", faces);
export const portraitReady = computed(
  () => !!(portraits.src.value || preview.src.value),
);
export function previewPortraits() {
  if (!portraits.src.value) void preview.load();
}
