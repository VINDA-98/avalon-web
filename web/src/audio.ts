import { reactive, ref, computed, watch } from "vue";
import { audioRoom, table } from "./client";
import { RecordingSession, cacheState, inspectCache } from "./recordings";
import { measure } from "./artwork";
import { protectArrival } from "./timing";
import { ballots, cues, recording, partOf } from "./cues";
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
type Playback = {
  id: string;
  status:
    | "等待播放"
    | "播放中"
    | "已播放"
    | "未播放"
    | "已中断"
    | "已过时"
    | "仅音效";
  queued: number;
  stage?: number;
};
export const opening = ref(-1),
  recent = ref<Playback[]>([]);
let playing: Playback | undefined;
function complete(status: Playback["status"]) {
  if (playing) playing.status = status;
  playing = undefined;
}
export const sound = reactive({
  enabled: false,
  voice: true,
  effects: true,
  cyber: true,
  asides: true,
  volume: 92,
  fxVolume: 61,
  groups: groups.map(() => true),
  playing: false,
  line: "",
  sample: "",
  failure: false,
  buffering: false,
  waiting: false,
  percent: 0,
});
const settingsKey = "avalon.voice";
let explicit = false;
let preferenceOn = true;
let audioSeat = "";
try {
  const old = JSON.parse(window.localStorage.getItem(settingsKey) || "{}");
  if (typeof old.enabled === "boolean") {
    preferenceOn = old.enabled;
    sound.enabled = old.enabled;
    explicit = true;
  }
  for (const key of ["voice", "effects", "cyber", "asides"] as const)
    if (typeof old[key] === "boolean") sound[key] = old[key];
  for (const key of ["volume", "fxVolume"] as const)
    if (Number.isFinite(old[key]))
      sound[key] = Math.min(100, Math.max(0, old[key]));
  if (Array.isArray(old.groups))
    sound.groups = groups.map((_, i) => old.groups[i] !== false);
} catch {}
const preferences = () => {
  // Keep tracking local changes while excluding automatic table hand-offs.
  void sound.enabled;
  return {
    enabled: explicit ? preferenceOn : undefined,
    voice: sound.voice,
    effects: sound.effects,
    cyber: sound.cyber,
    asides: sound.asides,
    volume: sound.volume,
    fxVolume: sound.fxVolume,
    groups: [...sound.groups],
  };
};
watch(preferences, (settings) => {
  try {
    window.localStorage.setItem(settingsKey, JSON.stringify(settings));
  } catch {}
});
export function defaultVoice(owner: boolean) {
  const room = table.value;
  if (!room) return;
  const seat = [room.ID, room.Speaker || 0, room.Host, room.Me].join("/");
  if (seat === audioSeat) return;
  audioSeat = seat;
  sound.enabled = owner && preferenceOn;
  if (!sound.enabled) stop();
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
  if (/^(cnt|yes|no|ask)/.test(id)) return 2;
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
    .map((id) => ballots[id]?.text ?? cues[id][0])
    .join("");
}
let ctx: AudioContext | undefined,
  voice: GainNode | undefined,
  fx: GainNode | undefined;
let session: RecordingSession | undefined;
let epoch = 0,
  queue: Playback[] = [],
  last: string[] = [],
  active = "",
  fading = false;
const running = new Set<AudioBufferSourceNode>(),
  timers = new Set<number>();
const decoded = ref(false),
  unlocked = ref(false);
export const preparingOpening = computed(
  () => audible.value && !decoded.value && !sound.failure,
);
export const startReady = computed(
  () => !audible.value || (decoded.value && unlocked.value),
);
export const swapCue = ref<"queued" | "playing" | "">("");
export const audioStatus = computed(() => {
  if (!audible.value) return "";
  if (sound.failure) return "主持加载失败，点此重试";
  if (cacheState.retrying) return "部分声音恢复中…";
  if (cacheState.failed) return "部分声音未就绪，打开声音设置重试";
  if (!decoded.value) {
    if (sound.percent === 100) return "正在解码逐风主持…";
    return sound.percent
      ? "正在加载逐风主持 " + sound.percent + "%"
      : "正在加载逐风主持…";
  }
  if (!unlocked.value) return "轻点启用本机声音";
  return cacheState.cleared
    ? "声音按需加载 · 暂停缓存"
    : cacheState.available && cacheState.count < 5
      ? "开场已就绪 · 正在准备后续声音"
      : "逐风主持已就绪";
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
// Colour existing public recordings only. The final channel gains still
// control both dry and delayed paths, including during a mute or hand-off.
function timbre(ac: AudioContext, output: GainNode, narration: boolean) {
  const low = ac.createBiquadFilter();
  low.type = "lowshelf";
  low.frequency.value = narration ? 240 : 160;
  low.gain.value = narration ? 3 : 4;
  const dry = ac.createGain();
  dry.gain.value = 0.84;
  low.connect(dry).connect(output);
  const echo = ac.createDelay(0.2);
  echo.delayTime.value = narration ? 0.078 : 0.113;
  const wet = ac.createGain();
  wet.gain.value = narration ? 0.105 : 0.175;
  low.connect(echo).connect(wet).connect(output);
  return low;
}
let colouredVoice: AudioNode | undefined, colouredFx: AudioNode | undefined;
function context() {
  if (!ctx) {
    const ac = new AudioContext();
    ctx = ac;
    voice = ac.createGain();
    fx = ac.createGain();
    voice.connect(ac.destination);
    fx.connect(ac.destination);
    colouredVoice = timbre(ac, voice, true);
    colouredFx = timbre(ac, fx, false);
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
function bind(current: RecordingSession) {
  current.onDenied = () => {
    if (current !== session) return;
    release(false);
    sound.failure = true;
  };
}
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
    if (session || sound.failure) return;
    sound.buffering = true;
    sound.percent = 0;
    const started = performance.now();
    const current = (session = new RecordingSession(ac, (id, percent) => {
      if (current !== session || decoded.value) return;
      if (id === "A" || id === "B")
        sound.percent = Math.max(
          sound.percent,
          Math.round(id === "A" ? percent * 0.64 : 64 + percent * 0.36),
        );
    }));
    bind(current);
    // After explicit clearing, reconnect without refilling any pack.
    // The first requested cue still requires a fresh seat grant.
    if (cacheState.cleared) {
      sound.buffering = false;
      decoded.value = true;
      return;
    }
    // The twins may change sides on the very first mission.
    void (async () => {
      try {
        await current.get("A");
        await current.get("B");
        if (current !== session) return;
        decoded.value = true;
        sound.buffering = false;
        measure("ready", started, { packs: 2 });
        // A/B are enough for the opening. Fast delivery of these two to the
        // host alone does not mean the seven guests have downloaded the board.
        // A requested cue always bypasses this background-only wait.
        const currentPhase = () => table.value?.Phase;
        if (currentPhase() === "lobby" && cacheState.count < 5) {
          const slow = protectArrival();
          await new Promise<void>((resolve) => {
            const end = () => {
              clearTimeout(timer);
              unwatch();
              resolve();
            };
            const timer = setTimeout(end, slow ? 16000 : 6800);
            const unwatch = watch(() => table.value?.Phase, end);
          });
          if (current === session && currentPhase() === "deal")
            await new Promise((resolve) => setTimeout(resolve, 1400));
        }
        if (current === session) await current.background();
      } catch {
        if (current !== session) return;
        current.close();
        session = undefined;
        decoded.value = false;
        sound.buffering = false;
        sound.failure = true;
      }
    })();
  } catch {
    sound.failure = true;
  }
}
export function retryAudio() {
  sound.failure = false;
  prepare(true);
  if (session?.incomplete) void session.retryMissing();
}
// Refresh in a separate session. Never retire a working set until the
// replacement is complete, and never switch sets mid-game.
export async function refreshAudio() {
  if (
    !audible.value ||
    !ctx ||
    cacheState.refreshing ||
    sound.playing ||
    table.value?.Phase !== "lobby"
  )
    return;
  const old = session,
    fresh = (refresh = new RecordingSession(ctx, () => {}, true));
  cacheState.refreshing = true;
  try {
    for (const id of ["A", "B", "C", "D", "E"] as const) await fresh.get(id);
    if (
      fresh !== refresh ||
      session !== old ||
      table.value?.Phase !== "lobby" ||
      sound.playing
    )
      return;
    session = fresh;
    bind(fresh);
    fresh.allowStorage();
    refresh = undefined;
    old?.close();
    decoded.value = true;
    sound.failure = false;
    sound.buffering = false;
    await inspectCache();
    return true;
  } finally {
    if (refresh === fresh) {
      fresh.close();
      refresh = undefined;
    }
    cacheState.refreshing = false;
  }
}
let refresh: RecordingSession | undefined;
function release(leaving = true) {
  if (leaving) forget();
  else stop();
  session?.close();
  session = undefined;
  refresh?.close();
  refresh = undefined;
  sound.waiting = false;
  decoded.value = unlocked.value = false;
  if (ctx) void ctx.close().catch(() => {});
  ctx = undefined;
  voice = fx = undefined;
  colouredVoice = colouredFx = undefined;
  sound.buffering = sound.failure = false;
  sound.percent = 0;
}
watch(
  [audioRoom, canListen],
  ([room, allowed], [previous]) => {
    if (previous && (previous !== room || !allowed)) {
      const t = table.value;
      release(!t || t.ID !== previous || !t.Control || !!t.Spectating);
    }
    if (room && allowed && !audible.value) void inspectCache();
  },
  { flush: "sync", immediate: true },
);
watch(
  [audioRoom, audible],
  () => {
    if (audible.value) prepare();
    else if (session && opening.value < 0) release(false);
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
}
export function stop() {
  complete("已中断");
  for (const item of queue) item.status = "已过时";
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
  sound.waiting = false;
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
  preferenceOn = !sound.enabled;
  sound.enabled = preferenceOn;
  if (sound.enabled) retryAudio();
}
watch(
  [voiceOn, effectsOn, () => sound.volume, () => sound.fxVolume],
  () => {
    gains();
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
  complete("已中断");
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
  }
  if (document.hidden) return;
  if (demo) {
    if (!audible.value) return;
    sound.sample = ids.join(" ");
  }
  queue = queue.filter((item) => {
    if (!prompt(item.id)) return true;
    item.status = "已过时";
    return false;
  });
  for (let id of ids) {
    const ritual = !demo && (id === "night" || (id === "wind" && sound.asides));
    const track = audible.value && selected(id);
    if (!ritual && !track) continue;
    if (id === "send" && queue.at(-1)?.id === "lake") {
      const previous = queue.pop()!;
      previous.status = "已过时";
      recent.value = recent.value.filter((x) => x !== previous);
      id = "handoff";
    }
    const item = reactive<Playback>({
      id,
      status: "等待播放",
      queued: performance.now(),
      stage: table.value?.Stage,
    });
    if (!demo && track) recent.value = [item, ...recent.value].slice(0, 12);
    queue.push(item);
    if (id === "swap" && !demo) swapCue.value = "queued";
  }
  if (prompt(active)) fadePrompt();
  else if (!sound.playing) next();
}
function next() {
  invalidate();
  fading = false;
  playing = queue.shift();
  const id = playing?.id;
  if (!id || !playing || document.hidden || !audioRoom.value) {
    stop();
    return;
  }
  if (
    !sound.sample &&
    performance.now() - playing.queued > 12000 &&
    playing.stage !== table.value?.Stage
  ) {
    complete("已过时");
    if (id === "swap") swapCue.value = "";
    return next();
  }
  active = id;
  sound.playing = true;
  const ritual = !sound.sample && (id === "wind" || id === "night");
  opening.value = ritual ? (id === "wind" ? 0 : 2) : -1;
  void play(id, epoch, ritual);
}
function schedule(
  out: GainNode,
  b: AudioBuffer,
  at: number,
  offset: number,
  duration: number,
  rate = 1,
) {
  const src = ctx!.createBufferSource();
  src.buffer = b;
  src.playbackRate.value = rate;
  const channel = out === voice ? colouredVoice : colouredFx;
  src.connect(sound.cyber && channel ? channel : out);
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
  const tally = ballots[id];
  const key = combined ? "send" : (tally?.verdict ?? id);
  const [, , duration, voiceAt, voiceLength, gap] = cues[key];
  let buffer: AudioBuffer | undefined;
  sound.waiting = false;
  if (audible.value && selected(key)) {
    prepare();
    if (session) {
      sound.waiting = true;
      let timer = 0;
      try {
        const pending = session.get(partOf(key));
        // A late ballot must not freeze later cues. Leave the fetch running.
        buffer =
          sound.sample || ritual
            ? await pending
            : await Promise.race([
                pending,
                new Promise<undefined>((resolve) => {
                  timer = window.setTimeout(
                    () => resolve(undefined),
                    prompt(key) && !["final", "assassinate"].includes(key)
                      ? 1300
                      : 7000,
                  );
                }),
              ]);
        if (!buffer && ticket === epoch)
          measure("late", performance.now(), { id: key });
      } catch {
        if (ticket === epoch) cacheState.failed = true;
      } finally {
        clearTimeout(timer);
        if (ticket === epoch) sound.waiting = false;
      }
    }
  }
  if (ticket !== epoch) return;
  if (!audioRoom.value || document.hidden) {
    stop();
    return;
  }
  const expired =
    !sound.sample &&
    playing &&
    playing.stage !== table.value?.Stage &&
    performance.now() - playing.queued > 7000;
  const ready = !expired && buffer && ctx?.state === "running" && selected(key);
  const withFX = ready && effectsOn.value,
    withVoice = ready && voiceOn.value;
  const done = () => {
    if (ticket !== epoch) return;
    complete(
      expired ? "已过时" : withVoice ? "已播放" : withFX ? "仅音效" : "未播放",
    );
    active = "";
    if (id === "night") {
      opening.value = -1;
      if (!audible.value && session) release(false);
    }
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
  // Keep subtitles on the same timebase as the slower opening. Never
  // stretch the packed tallies, whose phrase offsets are sample-accurate.
  const rate = id === "night" ? 0.91 : 1;
  if (ritual) {
    if (id === "wind")
      later(() => (opening.value = 1), 1000 * (offset + lead + 2.09));
    else {
      later(() => (opening.value = 3), 1000 * (offset + lead + 2.06 / rate));
      later(() => (opening.value = 4), 1000 * (offset + lead + 4.28 / rate));
    }
  }
  if (id === "swap" && !sound.sample) swapCue.value = "playing";
  const tracks: Promise<void>[] = [];
  if (ready && ctx && buffer && voice && fx) {
    gains();
    const at = ctx.currentTime + offset;
    if (extra) tracks.push(effect(buffer, "lake", at, 0.15));
    if (withFX) tracks.push(effect(buffer, key, at + extra, length));
    if (withVoice && tally) {
      // One queue item, one sound effect, one audio clock for all clauses.
      let cursor = at + lead;
      for (const [from, seconds, gap] of tally.phrases) {
        cursor += gap;
        tracks.push(schedule(voice, buffer, cursor, from, seconds));
        cursor += seconds;
      }
    } else if (withVoice)
      tracks.push(
        schedule(voice, buffer, at + lead, voiceAt, voiceLength, rate),
      );
  }
  if (playing && tracks.length && ready) playing.status = "播放中";
  // A timer can run ahead of the audio device on a busy phone. Only silent
  // captions use a wall clock. Audible tracks finish on their ended events.
  if (ritual && !withVoice)
    tracks.push(
      new Promise((resolve) =>
        later(() => resolve(), 1000 * (offset + lead + voiceLength / rate)),
      ),
    );
  await Promise.all(tracks);
  done();
}
function unlock() {
  if (audible.value && (!session || !unlocked.value)) prepare(true);
}
document.addEventListener("pointerup", unlock);
document.addEventListener("keydown", unlock);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
  else prepare();
});
window.addEventListener("pagehide", stop);
