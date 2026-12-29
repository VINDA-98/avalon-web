import { reactive, ref, watch } from "vue";
import { cues } from "./cues";
import file from "./host.m4a?url";
export const sound = reactive({
  enabled: false,
  volume: 78,
  deep: true,
  groups: Array<boolean>(8).fill(true),
  playing: false,
  line: "",
  failure: false,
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
  if (typeof saved.deep === "boolean") sound.deep = saved.deep;
  if (Array.isArray(saved.groups))
    sound.groups = sound.groups.map((_, i) => saved.groups[i] !== false);
  if (Number.isFinite(saved.volume))
    sound.volume = Math.max(0, Math.min(100, saved.volume));
} catch {}
watch(
  () => [sound.enabled, sound.deep, ...sound.groups, sound.volume],
  () => {
    const { deep, groups, volume, enabled } = sound;
    try {
      localStorage.setItem(
        "avalon.voice",
        JSON.stringify({
          deep,
          groups,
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

export const groups = [
  "开场与身份",
  "组队提醒",
  "表决票数",
  "任务结果",
  "湖中女神",
  "双兰换阵",
  "刺杀",
  "终局",
];
export const intro = ["night", "brothers", "hunt"];
export const opening = ref(-1);
function category(id: string) {
  if ([...intro, "recognize", "early"].includes(id)) return 0;
  if (id === "vote") return 1;
  if (/^(vote\d|text:|yes|no)/.test(id)) return 2;
  if (["success", "failure"].includes(id)) return 3;
  if (["lady", "sent"].includes(id)) return 4;
  if (["swap", "same"].includes(id)) return 5;
  if (["assassinate", "final"].includes(id)) return 6;
  return 7;
}
let timeout = 0;
let pending: string[][] = [];
let preview = false;
export function stop() {
  pending = [];
  preview = false;
  epoch++;
  opening.value = -1;
  clearTimeout(timeout);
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
    .join("");
}
export function announce(ids: string[], demo = false) {
  if (demo || preview) stop();
  if (!demo) {
    last = ids;
    sound.line = describe(ids);
    if (sound.line) recent.value = [sound.line, ...recent.value].slice(0, 12);
  }
  if (document.hidden) return;
  const night = ids[0] === "night";
  if (night && !demo) {
    stop();
    opening.value = 0;
    // Silent screens follow the same three captions. Never trap a player if media stalls.
    timeout = window.setTimeout(() => {
      if (opening.value >= 0) stop();
    }, 14000);
  }
  preview = demo;
  if (!sound.enabled || !sound.volume || (!sound.groups[0] && night)) {
    if (night && !demo) silentIntro(epoch);
    return;
  }
  pending = pending.filter(([k]) => [2, 3, 7].includes(category(k)));
  const enabled = ids.filter((k) => sound.groups[category(k)]);
  if (night) pending.push(intro);
  for (const id of enabled) if (!intro.includes(id)) pending.push([id]);
  if (!sound.playing) nextSentence();
}
function silentIntro(ticket: number) {
  let total = 0;
  for (const [i, id] of intro.entries()) {
    window.setTimeout(() => {
      if (ticket === epoch) opening.value = i;
    }, total);
    total += (1000 * cues[id][2]) / (sound.deep ? 0.81 : 1);
  }
  window.setTimeout(() => {
    if (ticket === epoch) {
      opening.value = -1;
      nextSentence();
    }
  }, total);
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
  void play(sentence, ++epoch);
}
function channel(ctx: AudioContext, out: GainNode) {
  if (!sound.deep) return out;
  const input = ctx.createBiquadFilter();
  input.type = "lowshelf";
  input.frequency.value = 320;
  input.gain.value = 4;
  input.connect(out);
  const delay = ctx.createDelay();
  delay.delayTime.value = 0.111;
  const echo = ctx.createGain();
  echo.gain.value = 0.17;
  input.connect(delay);
  delay.connect(echo);
  echo.connect(out);
  const delay2 = ctx.createDelay();
  delay2.delayTime.value = 0.19;
  const tail = ctx.createGain();
  tail.gain.value = 0.08;
  echo.connect(delay2);
  delay2.connect(tail);
  tail.connect(out);
  return input;
}
async function play(ids: string[], ticket: number) {
  const night = ids[0] === "night",
    rate = sound.deep ? (night ? 0.81 : 0.875) : 1;
  const text = describe(ids);
  const finish = () => {
    if (ticket === epoch) {
      if (night) {
        opening.value = -1;
        clearTimeout(timeout);
      }
      nextSentence();
    }
  };
  function fallback() {
    if (night && !preview) {
      silentIntro(ticket);
      return;
    }
    if (!speak || !window.SpeechSynthesisUtterance) {
      finish();
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "zh-CN";
    u.volume = sound.volume / 100;
    u.rate = rate;
    u.pitch = sound.deep ? 0.8 : 1;
    u.onend = u.onerror = finish;
    usingSpeech = true;
    try {
      speak.speak(u);
    } catch {
      finish();
    }
  }
  if (ids[0].startsWith("text:")) return fallback();
  prepare();
  try {
    if (!ctx || !buffer || !gain) throw Error();
    const b = await buffer;
    if (ticket !== epoch) return;
    if (ctx.state !== "running") {
      void ctx.resume().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (ticket !== epoch) return;
      if ((ctx.state as AudioContextState) !== "running") return fallback();
    }
    let at = ctx.currentTime + 0.03;
    const bus = channel(ctx, gain);
    for (const [i, id] of ids.entries()) {
      const [, offset, duration] = cues[id],
        src = ctx.createBufferSource();
      src.buffer = b;
      src.playbackRate.value = rate;
      src.connect(bus);
      if (night && !preview && i < 2)
        src.onended = () => {
          if (ticket === epoch) opening.value = i + 1;
        };
      src.start(at, offset, duration);
      at += duration / rate;
      running.push(src);
    }
    running.at(-1)!.onended = finish;
  } catch {
    if (ticket === epoch) {
      sound.failure = true;
      fallback();
    }
  }
}
export function replay() {
  announce(last.length ? last : intro, true);
}
export function mute() {
  explicit = true;
  sound.enabled = !sound.enabled;
  if (!sound.enabled && opening.value < 0) stop();
  if (sound.enabled) prepare();
  if (gain) gain.gain.value = sound.enabled ? sound.volume / 100 : 0;
}
watch(() => sound.groups.slice(), stop);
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
