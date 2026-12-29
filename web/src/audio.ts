import { reactive, ref, computed, watch } from "vue";
import { audioRoom, readRecording, table } from "./client";
import { cues, recording } from "./cues";
export const canListen = computed(
  () => !!audioRoom.value && table.value?.Recording === recording,
);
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
export const openingLabels = [
  "风往哪儿吹，我知道。",
  "人心嘛，难说。",
  "天黑，请闭眼",
  "各位兄弟姐妹们",
  "猎杀开始了…",
];
export const opening = ref(-1),
  recent = ref<string[]>([]);
export const sound = reactive({
  enabled: false,
  voice: true,
  effects: true,
  asides: true,
  volume: 92,
  fxVolume: 61,
  groups: groups.map(() => true),
  playing: false,
  line: "",
  sample: "",
  failure: false,
  buffering: false,
});
const settingsKey = "avalon.voice";
let explicit = false;
try {
  const old = JSON.parse(window.localStorage.getItem(settingsKey) || "{}");
  if (typeof old.enabled === "boolean") {
    sound.enabled = old.enabled;
    explicit = true;
  }
  for (const key of ["voice", "effects", "asides"] as const)
    if (typeof old[key] === "boolean") sound[key] = old[key];
  for (const key of ["volume", "fxVolume"] as const)
    if (Number.isFinite(old[key]))
      sound[key] = Math.min(100, Math.max(0, old[key]));
  if (Array.isArray(old.groups))
    sound.groups = groups.map((_, i) => old.groups[i] !== false);
} catch {}
const preferences = () => ({
  enabled: explicit ? sound.enabled : undefined,
  voice: sound.voice,
  effects: sound.effects,
  asides: sound.asides,
  volume: sound.volume,
  fxVolume: sound.fxVolume,
  groups: [...sound.groups],
});
watch(preferences, (settings) => {
  try {
    window.localStorage.setItem(settingsKey, JSON.stringify(settings));
  } catch {}
});
export function defaultVoice(owner: boolean) {
  if (!explicit) sound.enabled = owner;
}
const voiceOn = computed(
  () => sound.enabled && sound.voice && sound.volume > 0,
);
const effectsOn = computed(
  () => sound.enabled && sound.effects && sound.fxVolume > 0,
);
export const audible = computed(
  () => canListen.value && (voiceOn.value || effectsOn.value),
);
const aside = (id: string) => ["wind", "ask", "bluff"].includes(id);
function category(id: string) {
  if (["wind", "night", "recognize", "early"].includes(id)) return 0;
  if (id === "vote") return 1;
  if (/^(cnt|yes|no|ask|text:)/.test(id)) return 2;
  if (["success", "failure"].includes(id)) return 3;
  if (["lake", "send"].includes(id)) return 4;
  if (id === "swap") return 5;
  if (["assassinate", "final", "bluff"].includes(id)) return 6;
  return 7;
}
function selected(id: string) {
  return (sound.asides || !aside(id)) && sound.groups[category(id)];
}
export function describe(ids: string[]) {
  return ids
    .filter((id) => sound.asides || !aside(id))
    .map((id) => (id.startsWith("text:") ? id.slice(5) : cues[id][0]))
    .join("");
}
let ctx: AudioContext | undefined,
  voice: GainNode | undefined,
  fx: GainNode | undefined;
let loading: Promise<AudioBuffer> | undefined,
  request: AbortController | undefined;
let epoch = 0,
  queue: string[] = [],
  last: string[] = [],
  speaking = false;
const running = new Set<AudioBufferSourceNode>(),
  timers = new Set<number>();
const tts = window.speechSynthesis;
function gains() {
  if (!ctx || !voice || !fx) return;
  voice.gain.setTargetAtTime(
    voiceOn.value ? sound.volume / 100 : 0,
    ctx.currentTime,
    0.006,
  );
  fx.gain.setTargetAtTime(
    effectsOn.value ? sound.fxVolume / 100 : 0,
    ctx.currentTime,
    0.006,
  );
}
function prepare() {
  if (!audible.value || document.hidden) return;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      voice = ctx.createGain();
      fx = ctx.createGain();
      voice.connect(ctx.destination);
      fx.connect(ctx.destination);
      gains();
    }
    const audio = ctx;
    if (audio.state !== "running") void audio.resume().catch(() => {});
    if (!loading) {
      const controller = new AbortController();
      request = controller;
      sound.buffering = true;
      sound.failure = false;
      loading = readRecording(recording, controller.signal).then((b) =>
        audio.decodeAudioData(b),
      );
      loading.then(
        () => {
          if (request === controller) {
            sound.buffering = false;
            sound.failure = false;
          }
        },
        () => {
          if (request === controller) {
            sound.buffering = false;
            sound.failure = true;
            loading = undefined;
          }
        },
      );
    }
  } catch {
    sound.failure = true;
  }
}
function release() {
  forget();
  request?.abort();
  request = undefined;
  loading = undefined;
  if (ctx) void ctx.close().catch(() => {});
  ctx = undefined;
  voice = fx = undefined;
  sound.buffering = false;
  sound.failure = false;
}
watch(
  audioRoom,
  (_, old) => {
    if (old) release();
  },
  { flush: "sync" },
);
function later(fn: () => void, ms: number) {
  const ticket = epoch;
  const timer = window.setTimeout(() => {
    timers.delete(timer);
    if (ticket === epoch) fn();
  }, ms);
  timers.add(timer);
}
function resetTrack() {
  ++epoch;
  for (const t of timers) clearTimeout(t);
  timers.clear();
  for (const src of running) {
    try {
      src.stop();
    } catch {}
  }
  running.clear();
  if (speaking) {
    speaking = false;
    tts?.cancel();
  }
}
export function stop() {
  resetTrack();
  queue = [];
  opening.value = -1;
  sound.playing = false;
  sound.sample = "";
}
export function forget() {
  stop();
  last = [];
  recent.value = [];
  sound.line = "";
}
export function rememberPhase(ids: string[]) {
  stop();
  last = ids;
  sound.line = describe(ids);
}
export function mute() {
  if (!canListen.value) return;
  explicit = true;
  sound.enabled = !sound.enabled;
  if (sound.enabled) prepare();
}
watch(
  [voiceOn, effectsOn, () => sound.volume, () => sound.fxVolume],
  () => {
    gains();
    if (!voiceOn.value && speaking) tts?.cancel();
    if (!audible.value && opening.value < 0) stop();
  },
  { flush: "sync" },
);
watch(
  () => [sound.asides, ...sound.groups],
  () => {
    if (opening.value < 0) stop();
  },
);
export function replay() {
  announce(last.length ? last : ["wind", "night"], true);
}

export function announce(ids: string[], demo = false) {
  if (!audioRoom.value) return;
  const night = ids.includes("night");
  if (demo || sound.sample || night) stop();
  if (!demo) {
    last = ids;
    sound.line = describe(ids);
    if (sound.line) recent.value = [sound.line, ...recent.value].slice(0, 12);
  }
  if (document.hidden) return;
  if (demo) {
    if (!audible.value) return;
    sound.sample = ids.join(" ");
  }
  // Only results survive a rapid stage change. Never announce an expired decision.
  queue = queue.filter(
    (id) => [2, 3, 7].includes(category(id)) && id !== "ask",
  );
  for (const id of ids) {
    if (!demo && (id === "night" || (id === "wind" && sound.asides)))
      queue.push(id);
    else if (audible.value && selected(id)) queue.push(id);
  }
  if (!sound.playing) next();
}
function next() {
  resetTrack();
  const id = queue.shift();
  if (!id || document.hidden || !audioRoom.value) {
    stop();
    return;
  }
  const ritual = !sound.sample && (id === "wind" || id === "night");
  sound.playing = true;
  if (ritual) opening.value = id === "wind" ? 0 : 2;
  else opening.value = -1;
  if (id.startsWith("text:")) {
    if (!voiceOn.value || !tts || !window.SpeechSynthesisUtterance)
      return next();
    const u = new SpeechSynthesisUtterance(id.slice(5)),
      ticket = epoch;
    u.lang = "zh-CN";
    u.volume = sound.volume / 100;
    u.onend = u.onerror = () => {
      if (ticket === epoch) {
        speaking = false;
        next();
      }
    };
    speaking = true;
    later(next, 6500);
    try {
      tts.speak(u);
    } catch {
      next();
    }
    return;
  }
  void play(id, epoch, ritual);
}
function schedule(
  out: GainNode,
  b: AudioBuffer,
  at: number,
  offset: number,
  duration: number,
) {
  const src = ctx!.createBufferSource();
  src.buffer = b;
  src.connect(out);
  src.onended = () => running.delete(src);
  running.add(src);
  src.start(at, offset, duration);
}
async function play(id: string, ticket: number, ritual: boolean) {
  const [, effectAt, effectLength, voiceAt, voiceLength, gap] = cues[id];
  let data: AudioBuffer | undefined;
  if (audible.value && selected(id)) {
    prepare();
    if (loading) {
      try {
        // An explicit preview can wait for the download. Live prompts must not
        // stall the opening captions or announce an expired decision.
        data = sound.sample
          ? await loading
          : await Promise.race([
              loading,
              new Promise<undefined>((resolve) =>
                window.setTimeout(resolve, ritual ? 1700 : 4000),
              ),
            ]);
      } catch {}
    }
  }
  if (ticket !== epoch) return;
  if (!audioRoom.value || document.hidden) {
    stop();
    return;
  }
  const ready = data && ctx?.state === "running" && selected(id);
  const withFX = ready && effectsOn.value,
    withVoice = ready && voiceOn.value;
  if (!ready && audible.value && selected(id)) sound.failure = true;
  if (ready) sound.failure = false;
  if (!ritual && !withFX && !withVoice) {
    next();
    return;
  }
  // Muted phones follow the same public opening captions, without fetching the track.
  const lead = withFX || (ritual && !withVoice) ? effectLength + gap : 0;
  const ms = 1000 * (withVoice || ritual ? lead + voiceLength : effectLength);
  const offset = 30;
  if (ritual) {
    if (id === "wind")
      later(() => (opening.value = 1), offset + 1000 * (lead + 2.09));
    else {
      later(() => (opening.value = 3), offset + 1000 * (lead + 2.06));
      later(() => (opening.value = 4), offset + 1000 * (lead + 4.28));
    }
  }
  if (ready && ctx && data && voice && fx) {
    const at = ctx.currentTime + offset / 1000;
    if (withFX) schedule(fx, data, at, effectAt, effectLength);
    if (withVoice) schedule(voice, data, at + lead, voiceAt, voiceLength);
  }
  later(() => {
    if (id === "night") opening.value = -1;
    if (!queue.length) stop();
    else later(next, id === "wind" ? 670 : 420);
  }, ms + offset);
}
function unlock() {
  if (
    audioRoom.value &&
    audible.value &&
    (!loading || ctx?.state !== "running")
  )
    prepare();
}
document.addEventListener("pointerup", unlock);
document.addEventListener("keydown", unlock);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
});
window.addEventListener("pagehide", stop);
