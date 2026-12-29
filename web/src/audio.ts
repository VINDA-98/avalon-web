import { reactive, ref, watch } from "vue";
import { cues } from "./cues";
import file from "./host.m4a?url";
export const sound = reactive({
  enabled: false,
  volume: 78,
  mode: "标准",
  playing: false,
  line: "",
  failure: false,
  speed: 1.08,
});
const speak = window.speechSynthesis;
let usingSpeech = false;
let ctx: AudioContext | undefined,
  gain: GainNode | undefined,
  buffer: Promise<AudioBuffer> | undefined,
  epoch = 0;
let running: AudioBufferSourceNode[] = [];
let explicit = false;
try {
  const saved = JSON.parse(localStorage.getItem("avalon.voice") || "{}");
  if (typeof saved.enabled === "boolean") {
    sound.enabled = saved.enabled;
    explicit = true;
  }
  if (["标准", "新手", "精简"].includes(saved.mode)) sound.mode = saved.mode;
  if (Number.isFinite(saved.volume))
    sound.volume = Math.max(0, Math.min(100, saved.volume));
} catch {}
watch(
  () => [sound.enabled, sound.mode, sound.volume],
  () => {
    const { mode, volume, enabled } = sound;
    try {
      localStorage.setItem(
        "avalon.voice",
        JSON.stringify({
          mode,
          volume,
          enabled: explicit ? enabled : undefined,
        }),
      );
    } catch {}
  },
);
export function defaultVoice(owner: boolean) {
  if (!explicit) sound.enabled = owner;
}
export const recent = ref<string[]>([]);
let last: string[] = [];
export function prepare() {
  if (!ctx) {
    try {
      ctx = new AudioContext();
      gain = ctx.createGain();
      gain.gain.value = sound.volume / 100;
      gain.connect(ctx.destination);
      const audio = ctx;
      buffer = fetch(file)
        .then((r) => {
          if (!r.ok) throw Error();
          return r.arrayBuffer();
        })
        .then((data) => audio.decodeAudioData(data));
      buffer.catch(() => {
        sound.failure = true;
      });
    } catch {
      sound.failure = true;
    }
  }
  if (ctx?.state === "suspended") ctx.resume().catch(() => {});
}
export function volume(v: number) {
  sound.volume = v;
  if (gain) gain.gain.value = v / 100;
}
// Finish one complete sentence at a time. A newer phase replaces only
// prompts that haven't started. Results stay in chronological order.
type Sentence = { ids: string[]; important: boolean };
let pending: Sentence[] = [];
let preview = false;
export function stop() {
  pending = [];
  preview = false;
  epoch++;
  for (const src of running) {
    src.onended = null;
    try {
      src.stop();
    } catch {}
  }
  running = [];
  if (usingSpeech) speak?.cancel();
  usingSpeech = false;
  sound.playing = false;
}
export function forget() {
  stop();
  last = [];
  recent.value = [];
  sound.line = "";
}
export function describe(ids: string[]) {
  return ids
    .map((id) => (id.startsWith("text:") ? id.slice(5) : cues[id][0]))
    .join("")
    .replace(/号。(?=[一二三四五六七八0-9]+号。)/g, "号、")
    .replace("是，", "是 ");
}
export function announce(ids: string[], demo = false) {
  if (!ids.length) return;
  if (demo || preview) stop();
  if (!demo) {
    last = ids;
    sound.line = describe(ids);
    recent.value = [sound.line, ...recent.value].slice(0, 12);
  }
  if ((!demo && !sound.enabled) || document.hidden) return;
  preview = demo;
  pending = pending.filter((item) => item.important);
  // Keep the roster and the tally together with their numbers. A seat
  // recorded as text is handled by the same Chinese speech fallback.
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (id === "roster") {
      const end = ids.indexOf("ballot", i);
      if (end > i) {
        pending.push({ ids: ids.slice(i, end), important: true });
        i = end - 1;
        continue;
      }
    }
    const important =
      /^(vote[0-9]+|t[0-9]+_|text:.*(票赞成|张成功牌)|success|failure|swap|assassinate|final|redwin|bluewin|failWin|rejectWin)/.test(
        id,
      );
    pending.push({ ids: [id], important });
  }
  if (!sound.playing) nextSentence();
}
function nextSentence() {
  running = [];
  usingSpeech = false;
  const sentence = pending.shift();
  if (!sentence || document.hidden) {
    pending = [];
    sound.playing = false;
    preview = false;
    return;
  }
  sound.playing = true;
  void play(sentence.ids, ++epoch);
}
async function play(ids: string[], ticket: number) {
  const text = describe(ids);
  const finish = () => {
    if (ticket === epoch) nextSentence();
  };
  // The recorded voice covers every eight-seat cue. Other table sizes may
  // require a sentence containing a different seat number or vote total.
  function read() {
    if (!speak || !window.SpeechSynthesisUtterance) {
      finish();
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    u.volume = sound.volume / 100;
    u.rate = sound.speed;
    u.onend = u.onerror = finish;
    usingSpeech = true;
    try {
      speak.speak(u);
    } catch {
      finish();
    }
  }
  if (ids.some((i) => i.startsWith("text:"))) {
    if (speak && window.SpeechSynthesisUtterance) {
      read();
      return;
    }
    ids = ids.filter((i) => !i.startsWith("text:"));
    if (ids.includes("roster")) ids = ["vote"];
    if (!ids.length) {
      finish();
      return;
    }
  }
  prepare();
  try {
    if (!ctx || !buffer || !gain) throw Error();
    const b = await buffer;
    if (ticket !== epoch) return;
    if (ctx.state !== "running") {
      void ctx.resume().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (ticket !== epoch) return;
      if ((ctx.state as AudioContextState) !== "running") {
        read();
        return;
      }
    }
    if (ticket !== epoch) return;
    let at = ctx.currentTime + 0.03;
    for (const id of ids) {
      const [, offset, duration] = cues[id];
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.playbackRate.value = sound.speed;
      src.connect(gain);
      src.start(at, offset, duration);
      at += duration / sound.speed;
      running.push(src);
    }
    running.at(-1)!.onended = finish;
  } catch {
    if (ticket !== epoch) return;
    sound.failure = true;
    read();
  }
}
export function replay() {
  void announce(last.length ? last : ["home"], true);
}
export function mute() {
  explicit = true;
  sound.enabled = !sound.enabled;
  if (!sound.enabled) stop();
  else prepare();
}
export function rememberPhase(ids: string[]) {
  stop();
  last = ids;
  sound.line = describe(ids);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
});
window.addEventListener("pagehide", stop);
function unlock() {
  if (sound.enabled && (ctx || document.querySelector(".seats"))) prepare();
}
document.addEventListener("pointerup", unlock);
document.addEventListener("keydown", unlock);
