import { onUnmounted, ref } from "vue";
import { panel, hide } from "./client";

// Sensitive views without a card must close without sending a choice.
export function usePrivateCover(name: string, seconds: number) {
  const remaining = ref(seconds),
    held = ref(false);
  let deadline = Date.now() + seconds * 1000;
  const tick = () => {
    if (panel.value !== name) return;
    const left = Math.ceil((deadline - Date.now()) / 1000);
    if (left <= 0) hide();
    else if (!held.value) remaining.value = left;
  };
  const timer = panel.value === name ? window.setInterval(tick, 150) : 0;
  onUnmounted(() => clearInterval(timer));
  function hold(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || panel.value !== name || held.value)
      return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    held.value = true;
    deadline = Date.now() + 30000;
  }
  function release() {
    if (!held.value) return;
    held.value = false;
    deadline = Date.now() + remaining.value * 1000;
  }
  return {
    remaining,
    held,
    handlers: {
      pointerdown: hold,
      lostpointercapture: release,
      pointerup: release,
      pointercancel: release,
    },
  };
}
