import { ref, watch } from "vue";
export const dark = ref(true);
export const lakeTable = ref(false);
export const less = ref(matchMedia("(prefers-reduced-motion:reduce)").matches);

export const haptic = ref(false);
export const supportsHaptic = typeof navigator.vibrate === "function";

for (const [key, flag] of [
  ["dark", dark],
  ["lakeTable", lakeTable],
  ["less", less],
  ["haptic", haptic],
] as const) {
  const name = "avalon." + key;
  try {
    const pref = localStorage.getItem(name);
    if (pref !== null) flag.value = pref === "true";
  } catch {}
  watch(flag, (v) => {
    try {
      localStorage.setItem(name, String(v));
    } catch {}
  });
}
export function draw(el: Element, key: Keyframe[], duration = 230, delay = 0) {
  if (less.value || !el?.animate) return;
  el.animate(key, {
    duration,
    delay,
    easing: "cubic-bezier(.2,.75,.25,1)",
    fill: "backwards",
  });
}
export function enter(el: Element) {
  draw(
    el,
    [
      { opacity: 0, transform: "translateY(7px)" },
      { opacity: 1, transform: "none" },
    ],
    185,
  );
}
