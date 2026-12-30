import { ref } from "vue";
import lake from "./lake.webp";
import roles from "./roles.webp";
import dial from "./dial.webp";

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
function dataURL(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Keep a single decoded source for every use of a sprite. A CSS background
// must not start an independent transfer after the checked request succeeds.
function artwork(name: string, url: string) {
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
    if (src.value || loading) return;
    loading = true;
    for (const [attempt, delay] of [0, 600, 1800, 4000].entries()) {
      if (delay)
        await new Promise((r) => setTimeout(r, delay + Math.random() * 280));
      cameOnline = false;
      const start = performance.now();
      const abort = new AbortController();
      // Reset the idle timeout on progress, with a separate total limit.
      const reset = () => window.setTimeout(() => abort.abort(), 16000);
      let timeout = reset();
      const limit = window.setTimeout(() => abort.abort(), 90000);
      let error = "transfer";
      try {
        const res = await fetch(attempt ? url + "?retry=" + attempt : url, {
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
            parts.push(new Uint8Array(value));
          }
          bytes = new Blob(parts, {
            type: res.headers.get("Content-Type") || "image/webp",
          });
        } else bytes = await res.blob();
        clearTimeout(timeout);
        if (!bytes.size) throw Error();
        error = "decode";
        const image = new Image();
        image.src = await dataURL(bytes);
        await image.decode();
        if (!image.naturalWidth) throw Error();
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
        clearTimeout(limit);
        clearTimeout(timeout);
      }
    }
    loading = false;
    if (cameOnline && !src.value) void load();
  }
  window.addEventListener("online", () => {
    cameOnline = true;
    if (requested && !src.value) void load();
  });
  return { src, load, seen };
}
export const portraits = artwork("roles", roles);
export const roundArt = artwork("dial", dial);
void artwork("lake", lake).load();
