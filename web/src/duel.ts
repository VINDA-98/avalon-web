import { ref, watch, type ComputedRef } from "vue";
import url from "./duel.webp";
import { measure } from "./timing";

// Decode without blocking input. The full image replaces the tiny preview only
// after a successful decode. A failed transfer can be retried without reloading.
export function useDuel(screen: ComputedRef<string>) {
  const art = ref("");
  watch(
    screen,
    (mode, _, cleanup) => {
      if (mode !== "auth" || art.value) return;
      const started = performance.now();
      let timer = 0,
        attempt = 0,
        cancelled = false,
        loading = false;
      const load = async () => {
        if (
          loading ||
          cancelled ||
          art.value ||
          document.hidden ||
          !navigator.onLine
        )
          return;
        loading = true;
        const image = new Image();
        image.fetchPriority = "low";
        image.decoding = "async";
        image.src = attempt ? url + "?retry=" + attempt : url;
        try {
          await image.decode();
          if (cancelled) return;
          art.value = 'url("' + image.src + '")';
          measure("duel", started, { attempt, result: "ready" });
        } catch {
          if (cancelled) return;
          measure("duel", started, { attempt, result: "error" });
          if (++attempt <= 3)
            timer = window.setTimeout(
              load,
              500 * 2 ** attempt + Math.random() * 400,
            );
        } finally {
          loading = false;
        }
      };
      window.addEventListener("online", load);
      document.addEventListener("visibilitychange", load);
      const frame = requestAnimationFrame(() => void load());
      cleanup(() => {
        cancelled = true;
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        window.removeEventListener("online", load);
        document.removeEventListener("visibilitychange", load);
      });
    },
    { immediate: true },
  );
  return art;
}
