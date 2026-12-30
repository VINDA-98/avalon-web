import { reactive, ref, computed, watch } from "vue";
import { audioRoom, readRecording, RecordingDenied, table } from "./client";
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
  percent: 0,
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
let buffer: AudioBuffer | undefined, request: AbortController | undefined;
let loading: Promise<AudioBuffer> | undefined;
let epoch = 0,
  queue: string[] = [],
  last: string[] = [],
  active = "",
  speaking = false,
  fading = false;
const running = new Set<AudioBufferSourceNode>(),
  timers = new Set<number>();
const tts = window.speechSynthesis;
const decoded = ref(false),
  unlocked = ref(false);
export const startReady = computed(
  () => !audible.value || (decoded.value && unlocked.value),
);
export const swapCue = ref<"queued" | "playing" | "">("");
export const audioStatus = computed(() => {
  if (!audible.value) return "";
  if (sound.failure) return "主持加载失败，点此重试";
  if (!decoded.value) {
    if (sound.percent === 100) return "正在解码逐风主持…";
    return sound.percent
      ? "正在加载逐风主持 " + sound.percent + "%"
      : "正在加载逐风主持…";
  }
  return unlocked.value ? "逐风主持已就绪" : "轻点启用本机声音";
});
function gains() {
  if (!ctx || !voice || !fx) return;
  for (const [out, level] of [
    [voice, voiceOn.value ? sound.volume : 0],
    [fx, effectsOn.value ? sound.fxVolume : 0],
  ] as const) {
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(level / 100, ctx.currentTime, 0.006);
  }
}
function context() {
  if (!ctx) {
    const ac = new AudioContext();
    ctx = ac;
    voice = ac.createGain();
    fx = ac.createGain();
    voice.connect(ac.destination);
    fx.connect(ac.destination);
    gains();
    ac.onstatechange = () => {
      if (ac === ctx) unlocked.value = ac.state === "running";
    };
  }
  unlocked.value = ctx.state === "running";
  return ctx;
}
// Fetch only in the controlling seat. Decode while guests join, even if the
// browser still needs a gesture to resume its audio device.
function prepare(gesture = false) {
  if (!audible.value || document.hidden) return;
  try {
    const ac = context();
    if (gesture && ac.state !== "running")
      void ac
        .resume()
        .then(() => {
          if (ctx === ac) unlocked.value = ac.state === "running";
        })
        .catch(() => {
          if (ctx === ac) unlocked.value = false;
        });
    if (loading || sound.failure) return;
    const controller = new AbortController();
    request = controller;
    sound.buffering = true;
    loading = download(ac, controller.signal);
    loading.then(
      (data) => {
        if (request !== controller) return;
        buffer = data;
        decoded.value = true;
        sound.buffering = false;
      },
      () => {
        if (request !== controller) return;
        sound.buffering = false;
        sound.failure = true;
        loading = undefined;
      },
    );
  } catch {
    sound.failure = true;
  }
}
async function download(ac: AudioContext, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    try {
      sound.percent = 0;
      const bytes = await readRecording(recording, signal, (percent) => {
        if (!signal.aborted) sound.percent = percent;
      });
      if (signal.aborted) throw new Error("已离房");
      return await ac.decodeAudioData(bytes);
    } catch (error) {
      if (
        signal.aborted ||
        attempt >= 1 ||
        document.hidden ||
        !audible.value ||
        error instanceof RecordingDenied
      )
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 650));
      if (signal.aborted || !audible.value) throw error;
    }
  }
}
export function retryAudio() {
  sound.failure = false;
  prepare(true);
}
function release() {
  forget();
  request?.abort();
  request = undefined;
  loading = undefined;
  buffer = undefined;
  decoded.value = unlocked.value = false;
  if (ctx) void ctx.close().catch(() => {});
  ctx = undefined;
  voice = fx = undefined;
  sound.buffering = sound.failure = false;
  sound.percent = 0;
}
watch(
  audioRoom,
  (_, old) => {
    if (old) release();
  },
  { flush: "sync" },
);
watch(
  [audioRoom, audible],
  () => {
    if (audible.value) prepare();
  },
  { flush: "post", immediate: true },
);
function later(fn: () => void, ms: number) {
  const ticket = epoch;
  const timer = window.setTimeout(() => {
    timers.delete(timer);
    if (ticket === epoch) fn();
  }, ms);
  timers.add(timer);
}
function invalidate() {
  ++epoch;
  for (const t of timers) clearTimeout(t);
  timers.clear();
  if (speaking) {
    speaking = false;
    tts?.cancel();
  }
}
export function stop() {
  invalidate();
  for (const src of running) {
    try {
      src.stop();
    } catch {}
  }
  running.clear();
  fading = false;
  active = "";
  queue = [];
  swapCue.value = "";
  opening.value = -1;
  sound.playing = false;
  sound.sample = "";
  gains();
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
  if (sound.enabled) retryAudio();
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
// Only prompts expire on a stage change. Ballots, mission outcomes and
// transfers are facts. Never let a stale prompt talk over a new result.
function prompt(id: string) {
  return [
    "vote",
    "ask",
    "recognize",
    "early",
    "bluff",
    "final",
    "assassinate",
  ].includes(id);
}
function fadePrompt() {
  if (fading) return;
  invalidate();
  active = "";
  fading = true;
  if (!ctx || !running.size) {
    next();
    return;
  }
  const now = ctx.currentTime,
    end = now + 0.045;
  for (const out of [voice, fx]) {
    if (!out) continue;
    const gain = out.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, end);
  }
  for (const src of running) src.stop(end);
  // Wait for the audio clock, including a suspended or throttled tab.
  const done = () => {
    if (running.size) {
      later(done, 12);
      return;
    }
    next();
  };
  later(done, 48);
}
export function announce(ids: string[], demo = false) {
  if (!audioRoom.value) return;
  if (demo || sound.sample || ids.includes("night")) stop();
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
  queue = queue.filter((id) => !prompt(id));
  for (const id of ids) {
    if (!demo && (id === "night" || (id === "wind" && sound.asides)))
      queue.push(id);
    else if (audible.value && selected(id)) {
      // A fast handoff subsumes the pending invitation to inspect. Keep both
      // earcons and say the complete, now-current recorded sentence once.
      if (id === "send" && queue.at(-1) === "lake")
        queue.splice(-1, 1, "handoff");
      else queue.push(id);
      if (id === "swap" && !demo) swapCue.value = "queued";
    }
  }
  if (prompt(active)) fadePrompt();
  else if (!sound.playing) next();
}
function next() {
  invalidate();
  fading = false;
  const id = queue.shift();
  if (!id || document.hidden || !audioRoom.value) {
    stop();
    return;
  }
  active = id;
  sound.playing = true;
  const ritual = !sound.sample && (id === "wind" || id === "night");
  opening.value = ritual ? (id === "wind" ? 0 : 2) : -1;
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
  running.add(src);
  const done = new Promise<void>((resolve) => {
    src.onended = () => {
      running.delete(src);
      resolve();
    };
  });
  src.start(at, offset, duration);
  return done;
}
function effect(b: AudioBuffer, id: string, at: number, len: number) {
  const out = fx!,
    gain = out.gain;
  gain.setValueAtTime(sound.fxVolume / 100, at);
  if (len < cues[id][2]) {
    gain.setValueAtTime(sound.fxVolume / 100, at + len - 0.045);
    gain.linearRampToValueAtTime(0, at + len);
  }
  return schedule(out, b, at, cues[id][1], len);
}
function leadTime(id: string) {
  if (id === "wind" || id === "night" || category(id) === 7) return cues[id][2];
  if (id === "final" || id === "assassinate") return 0.62;
  if (id === "swap") return 0.32;
  if (id === "vote" || category(id) === 2) return 0.19;
  return 0.24;
}
async function play(id: string, ticket: number, ritual: boolean) {
  const combined = id === "handoff";
  const key = combined ? "send" : id;
  const [, , duration, voiceAt, voiceLength, gap] = cues[key];
  if (audible.value && selected(key) && !buffer) {
    prepare();
    try {
      if (loading) await loading;
    } catch {}
  }
  if (ticket !== epoch) return;
  if (!audioRoom.value || document.hidden) {
    stop();
    return;
  }
  const ready = buffer && ctx?.state === "running" && selected(key);
  const withFX = ready && effectsOn.value,
    withVoice = ready && voiceOn.value;
  const done = () => {
    if (ticket !== epoch) return;
    active = "";
    if (id === "night") opening.value = -1;
    if (id === "swap") swapCue.value = "";
    if (!queue.length) stop();
    else later(next, id === "wind" ? 670 : 95);
  };
  if (!ritual && !withFX && !withVoice) {
    done();
    return;
  }
  const length = withVoice ? Math.min(duration, leadTime(key)) : duration;
  const extra = combined && withFX ? 0.18 : 0;
  const lead =
    withFX || (ritual && !withVoice)
      ? extra + length + (length < duration ? 0.055 : gap)
      : 0;
  const offset = 0.03;
  if (ritual) {
    if (id === "wind")
      later(() => (opening.value = 1), 1000 * (offset + lead + 2.09));
    else {
      later(() => (opening.value = 3), 1000 * (offset + lead + 2.06));
      later(() => (opening.value = 4), 1000 * (offset + lead + 4.28));
    }
  }
  if (id === "swap" && !sound.sample) swapCue.value = "playing";
  const tracks: Promise<void>[] = [];
  if (ready && ctx && buffer && voice && fx) {
    gains();
    const at = ctx.currentTime + offset;
    if (extra) tracks.push(effect(buffer, "lake", at, 0.15));
    if (withFX) tracks.push(effect(buffer, key, at + extra, length));
    if (withVoice)
      tracks.push(schedule(voice, buffer, at + lead, voiceAt, voiceLength));
  }
  // A timer can run ahead of the audio device on a busy phone. Only silent
  // captions use a wall clock. Audible tracks finish on their ended events.
  if (ritual && !withVoice)
    tracks.push(
      new Promise((resolve) =>
        later(() => resolve(), 1000 * (offset + lead + voiceLength)),
      ),
    );
  await Promise.all(tracks);
  done();
}
function unlock() {
  if (audible.value && (!loading || !unlocked.value)) prepare(true);
}
document.addEventListener("pointerup", unlock);
document.addEventListener("keydown", unlock);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
  else prepare();
});
window.addEventListener("pagehide", stop);
