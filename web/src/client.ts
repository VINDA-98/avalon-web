import { reserveSeat, releaseSeat } from "./seatLock";
import { closeToast, showToast } from "vant";
import "vant/es/toast/style/index.mjs";
import { initialView, tab } from "./session";
import { measure } from "./timing";
import { ref, shallowRef, computed, watch } from "vue";
export type Config = {
  RoleVariety?: boolean;
  Hunt?: "classic" | "continuous" | "hunt";
  N: number;
  First: number;
  Twins: boolean;
  Lady: boolean;
  Early: boolean;
  Morgana: boolean;
  Assassin: boolean;
  Percy: boolean;
  Mordred: boolean;
  Oberon: boolean;
};
export const preset: Config = {
  RoleVariety: false,
  Hunt: "continuous",
  N: 8,
  First: 0,
  Twins: true,
  Lady: true,
  Early: true,
  Morgana: true,
  Assassin: true,
  Percy: true,
  Mordred: false,
  Oberon: false,
};
export const options = {
  Twins: "双兰斯洛特",
  Lady: "湖中女神",
  Early: "提前刺杀",
  Assassin: "独立刺客",
  Morgana: "莫甘娜",
  Percy: "派西维尔",
  Mordred: "莫德雷德",
  Oberon: "奥伯伦",
};
export type Member = {
  Name: string;
  Avatar: number;
  Vacant?: boolean;
  Ready: boolean;
  NextReady?: boolean;
  Left?: boolean;
  Online: boolean;
  BallotCast?: boolean;
  Role?: string;
  Color?: string;
};
export type RecordItem = {
  Quest: number;
  Leader: number;
  Try: number;
  Team: number[];
  Yes: number[] | null;
  No: number[] | null;
  Pass: boolean;
  Result: string;
  Fails: number;
};
export type HallRoom = {
  DefaultPassword?: boolean;
  Title: string;
  Code: string;
  Owner: string;
  Phase: string;
  Seats: number;
  N: number;
  Spectators: number;
  Locked: boolean;
  WatchEnabled: boolean;
  Twins: boolean;
  Lady: boolean;
  Early: boolean;
  Mine: boolean;
  Watching?: boolean;
  Invited?: boolean;
  MySeat?: number;
  Transfer?: string;
};
type Hall = { Rooms: HallRoom[]; People: { Name: string; Status: string }[] };
export const limits = ref({
  Hours: 24,
  Watchers: 2,
  Inherit: 120,
  Recycle: 60,
});
export const bulletins = ref<string[]>([]),
  needsPassword = ref(false);
export const account = shallowRef<{
  Name: string;
  Login: string;
  Version: number;
  Until: number;
} | null>(null);
export const hall = shallowRef<Hall>({ Rooms: [], People: [] });
export type Table = {
  CanReview?: boolean;
  Title: string;
  Parked?: boolean;
  Spectating?: boolean;
  Spectators?: { Name: string; Online: boolean }[] | null;
  WatchEnabled?: boolean;
  BlockedWatch?: string[];
  DefaultPassword?: boolean;
  PendingActions?: number[];
  Attempts?: number[];
  ID: string;
  Code: string;
  Invite: string;
  Phase: string;
  Winner: string;
  Reason: string;
  Notice: string;
  NoticeRev?: number;
  Rev: number;
  Stage: number;
  Game: number;
  Me: number;
  Host: number;
  Deputy: number;
  Speaker?: number;
  Offer: number;
  Leader: number;
  Quest: number;
  Blue: number;
  Red: number;
  Rejected: number;
  Lady: number;
  Reader: number;
  Assailant: number;
  Target: number;
  Count: number;
  Threshold: number;
  Control: boolean;
  Recording?: string;
  Done: boolean;
  Locked: boolean;
  Paused: boolean;
  AdminPaused?: boolean;
  EarlyUsed: boolean;
  Flipped: boolean;
  CanInherit: boolean;
  Config: Config;
  Sizes: number[];
  Team: number[] | null;
  Holders: number[] | null;
  Roles: string[];
  Plan: boolean[] | null;
  Members: Member[];
  NextSeats?: number[];
  PendingConfirmations?: number[];
  SeatRequest?: { ID: string; From: number; To: number; Remaining: number };
  History: RecordItem[] | null;
};
export type Secret = {
  LastCheck?: {
    Quest: number;
    To: number;
    Name: string;
    Red: boolean;
    Swapped: boolean;
  };
  Allies?: { Seat: number; What: string }[];
  Role: string;
  Red: boolean;
  Assassin: boolean;
  Held: boolean;
  Success: boolean;
  Fail: boolean;
  Hints: { Seat: number; What: string }[] | null;
  Checks: { Quest: number; To: number; Red: boolean }[] | null;
};
export const identitySeconds = 10;
export const extendedIdentitySeconds = 20;
export const voteSeconds = 24;
export const missionSeconds = 14;
export const draft = ref<number[]>([]);
export const table = shallowRef<Table | null>(null),
  privateCard = shallowRef<Secret | null>(null);
export const busy = ref(false),
  connected = ref(false),
  loaded = ref(false),
  panel = ref("");
export const verifying = ref(false);
const pendingBallot = shallowRef<Table | null>(null);
export const sending = computed(() => {
  const old = pendingBallot.value,
    t = table.value;
  return (
    !!old &&
    t?.ID === old.ID &&
    t.Stage === old.Stage &&
    t.Control &&
    !t.Done &&
    !t.Paused
  );
});
export const confirmingLeave = ref(false);
export const initialFailure = ref(false);
export const restoring = ref(false);
export const parked = computed(() => !!table.value?.Parked);
export const canInvite = computed(() => {
  const r = table.value;
  return !!(
    r &&
    r.Control &&
    r.Host === r.Me &&
    !r.Parked &&
    r.Invite &&
    connected.value
  );
});
// The invitation only locates a room. Never retain passwords or spectator codes.
const invitationKey = "avalon.pending-invite";
let inviteUntil = 0;
export const invite = ref("");
export function forgetInvite() {
  invite.value = "";
  inviteUntil = 0;
  try {
    sessionStorage.removeItem(invitationKey);
  } catch {}
}
try {
  const pending = JSON.parse(sessionStorage.getItem(invitationKey) || "null");
  if (
    pending?.until > Date.now() &&
    /^[a-zA-Z0-9_-]{1,80}$/.test(pending.token)
  ) {
    inviteUntil = pending.until;
    invite.value = pending.token;
  } else forgetInvite();
} catch {
  forgetInvite();
}

export const invitationChange = ref(0);
function readInvitation() {
  if (!location.hash.startsWith("#join=")) return;
  const token = location.hash.slice(6, 86);
  history.replaceState(null, "", location.pathname + location.search);
  forgetInvite();
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(token) || table.value || busy.value) return;
  inviteUntil = Date.now() + 15 * 60 * 1000;
  try {
    sessionStorage.setItem(
      invitationKey,
      JSON.stringify({ token, until: inviteUntil }),
    );
  } catch {}
  hide();
  invite.value = token;
  invitationChange.value++;
  if (loaded.value) void sync();
}
window.addEventListener("hashchange", readInvitation);
let csrf = "",
  socket: WebSocket | null = null,
  last = 0,
  wsTime = 0,
  wait = 1000,
  retryAt = 0;
let activePeek: AbortController | undefined;
let owner: symbol | undefined;
let generation = 0,
  cardTimer = 0,
  acting = 0;
export function toast(s: string) {
  showToast({ message: s, position: "top", duration: 2500 });
}
export function shield() {
  generation++;
  activePeek?.abort();
  activePeek = undefined;
  privateCard.value = null;
  clearTimeout(cardTimer);
}
// A deliberate extension never overrides blur, loss of control or a new stage.
export function holdCard(ms: number) {
  clearTimeout(cardTimer);
  cardTimer = window.setTimeout(
    ["identity", "hunt"].includes(panel.value) ? hide : shield,
    ms,
  );
}
export function cover() {
  owner = undefined;
  shield();
  if (
    [
      "identity",
      "mission",
      "read",
      "confirm",
      "roster",
      "spectators",
      "vote",
      "earlyConfirm",
      "confirmKill",
      "hunt",
      "confirmLady",
      "line",
    ].includes(panel.value)
  )
    panel.value = "";
}
export function hide() {
  cover();
  panel.value = "";
}
export function show(s: string) {
  if (s === "invite" && !canInvite.value) {
    if (!connected.value) return toast("正在恢复连接，请稍后再试");
    if (!table.value?.Control) return toast("请先在此页接管圆桌");
    return toast("邀请信息已更新，请重新同步");
  }
  cover();
  panel.value = s;
}
export const host = computed(
  () => !!table.value && table.value.Me === table.value.Host,
);
export const occupied = computed(
  () => table.value?.Members.filter((p) => !p.Vacant).length ?? 0,
);
export const seatRequest = shallowRef<Table["SeatRequest"]>();
watch(
  () => table.value?.SeatRequest,
  (invitation, _, cleanup) => {
    seatRequest.value = invitation;
    if (!invitation) return;
    const timer = window.setTimeout(
      () => (seatRequest.value = undefined),
      invitation.Remaining,
    );
    cleanup(() => clearTimeout(timer));
  },
);
export function vacant(n: number) {
  const player = table.value?.Members[n - 1];
  return !player || !!player.Vacant;
}
export function name(i: number) {
  const p = table.value?.Members[i - 1];
  return p && !p.Vacant ? i + " " + p.Name : i + " 号空位";
}
export const list = (ns: number[] | null) => ns?.map(name).join("、") || "无";
export const pendingDelivery = shallowRef<number[]>([]);
let useLegacy = false;
function acknowledge(ws: WebSocket, r: Table) {
  if (
    ws === socket &&
    ws.readyState === 1 &&
    ws.protocol === "avalon.v2" &&
    r.Phase === "deal" &&
    r.Control &&
    !r.Spectating &&
    !document.hidden
  )
    ws.send(JSON.stringify({ Game: r.Game, Stage: r.Stage }));
}
// Direct frames contain public table data for this controller only. They
// cannot renew a session, take control or restore a tab in the background.
function receive(r: Table, source: "stream" | "action", entering = false) {
  const current = table.value;
  if (
    !account.value ||
    !connected.value ||
    document.hidden ||
    changingSession.value ||
    !r?.Control ||
    r.Parked ||
    r.Spectating ||
    !Number.isSafeInteger(r.Rev)
  )
    return false;
  if (current) {
    if (
      !current.Control ||
      current.Parked ||
      current.Spectating ||
      current.ID !== r.ID
    )
      return false;
    if (
      r.Rev <= current.Rev ||
      r.Game < current.Game ||
      (r.Game === current.Game && r.Stage < current.Stage)
    ) {
      if (socket && current.Rev === r.Rev) acknowledge(socket, current);
      return true;
    }
  } else if (!entering) return false;
  if (!current) {
    currentRead?.abort();
    void reserveSeat(r.ID);
    hall.value = { Rooms: [], People: [] };
    bulletins.value = [];
  }
  const start = performance.now();
  applyTable(r, { Account: account.value });
  measure(source, start, { phase: r.Phase, rev: r.Rev });
  // The command already returned a complete seat. Give the board and
  // stream handshake priority over the first optional bulletin read.
  if (!current) {
    const entered = Date.now();
    setTimeout(
      () => {
        if (
          table.value?.ID === r.ID &&
          table.value.Phase === "lobby" &&
          last < entered &&
          !reading &&
          connected.value
        )
          void sync();
      },
      3200 + r.Me * 140,
    );
  }
  return true;
}
function openWS() {
  const room = table.value;
  if (!room || socket || Date.now() < retryAt || document.hidden) return;
  const direct =
    !!room.Control && !room.Parked && !room.Spectating && !useLegacy;
  const ws = new WebSocket(
    (location.protocol === "https:" ? "wss" : "ws") +
      "://" +
      location.host +
      "/api/v1/events",
    direct ? ["avalon.v2"] : [],
  );
  socket = ws;
  wsTime = Date.now();
  let opened = false;
  const hello = performance.now();
  const watchdog = window.setTimeout(() => {
    if (socket === ws && !opened) ws.close();
  }, 5000);
  ws.onopen = () => {
    if (socket !== ws) return;
    opened = true;
    clearTimeout(watchdog);
    wait = 1000;
    measure("socket", hello, { direct: Number(ws.protocol === "avalon.v2") });
    if (ws.protocol === "avalon.v2")
      ws.send(JSON.stringify({ Room: room.ID, Tab: tab }));
    else void sync();
  };
  ws.onmessage = (event) => {
    if (socket !== ws || document.hidden) return;
    wsTime = Date.now();
    if (event.data === "heartbeat") {
      if (wsTime - last >= 24000) void sync();
      return;
    }
    if (event.data === "update") {
      // A v2 stream falls back to a read when its seat projection is lost.
      // Cover private content immediately, even if that read is slow.
      if (ws.protocol === "avalon.v2") cover();
      void sync();
      return;
    }
    try {
      const msg = JSON.parse(event.data);
      if (msg.Heartbeat) {
        if (msg.Rev > (table.value?.Rev ?? -1) || wsTime - last >= 24000)
          void sync();
      } else if (Array.isArray(msg.Missing)) {
        if (
          host.value &&
          table.value?.Phase === "deal" &&
          table.value.Stage === msg.Stage
        )
          pendingDelivery.value = msg.Missing;
      } else if (!receive(msg.View, "stream")) void sync();
    } catch {
      void sync();
    }
  };
  ws.onclose = () => {
    clearTimeout(watchdog);
    if (socket === ws) {
      socket = null;
      if (direct && !opened) useLegacy = true;
      retryAt = Date.now() + wait + Math.random() * 400;
      wait = Math.min(15000, wait * 2);
      void sync();
    }
  };
}
export const audioRoom = computed(() => {
  const t = table.value;
  return connected.value &&
    t &&
    t.Control &&
    t.Me > 0 &&
    !t.Parked &&
    !t.Spectating &&
    !t.Paused
    ? t.ID
    : "";
});
export class RecordingDenied extends Error {}
export class RecordingBusy extends Error {
  constructor(readonly delay: number) {
    super("声音正在恢复");
  }
}
export async function readRecording(
  kind: string,
  cacheID: string,
  signal: AbortSignal,
  onProgress?: (percent: number) => void,
) {
  const room = audioRoom.value;
  if (!room || signal.aborted || document.hidden) throw Error("请先进入房间");
  return request(
    "peek",
    { Kind: kind, Room: room, CacheID: cacheID },
    signal,
    onProgress,
  );
}
let returning = true;
let lastResume = 0;
export const rejection = ref("");
export const retrySeconds = ref(0);
let coolUntil = 0;
function retryTick() {
  retrySeconds.value = Math.max(0, Math.ceil((coolUntil - Date.now()) / 1000));
}
class Refused extends Error {}
export const changingSession = ref(false);
let currentRead: AbortController | undefined;
let entrance: Promise<void> | undefined;
export const sessionCheck = ref<"" | "login" | "logout">("");
export const operationHint = ref("");
let retries = 0,
  retryTimer = 0;
function clearRetry() {
  clearTimeout(retryTimer);
  retryTimer = 0;
}
function scheduleRead() {
  clearRetry();
  if (document.hidden || !navigator.onLine || retries >= 3) return;
  const delay = 600 * 2 ** retries++ + Math.random() * 380;
  retryTimer = window.setTimeout(() => {
    retryTimer = 0;
    if (!reading && !connected.value) void sync();
  }, delay);
}
async function request(
  path: string,
  body?: unknown,
  audio?: AbortSignal,
  onProgress?: (percent: number) => void,
  cancel?: AbortSignal,
) {
  const ac = new AbortController();
  const start = performance.now();
  let status = 0,
    timedOut = false,
    complete = false,
    trace = "";
  const abort = () => ac.abort();
  const deadline =
    path === "action" && (body as { Kind?: string })?.Kind === "lookup"
      ? 3400
      : path === "view" && sessionCheck.value
        ? 5500
        : path === "action" && changingSession.value
          ? 12000
          : path === "view" &&
              table.value &&
              !table.value.Parked &&
              !table.value.Spectating
            ? 4300
            : 10500;
  let timeout = window.setTimeout(
    () => {
      timedOut = true;
      abort();
    },
    audio ? 20000 : deadline,
  );
  cancel?.addEventListener("abort", abort, { once: true });
  audio?.addEventListener("abort", abort, { once: true });
  try {
    const r = await fetch("/api/v1/" + path, {
      method: body ? "POST" : "GET",
      priority: audio ? "low" : "high",
      headers: {
        "X-Tab": tab,
        ...(path === "view" && invite.value
          ? { "X-Invite": invite.value }
          : {}),
        ...(path === "view" && returning ? { "X-Resume": "1" } : {}),
        ...(path === "action" ? { "X-Avalon-Snapshot": "1" } : {}),
        "X-CSRF": csrf,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: ac.signal,
    });
    status = r.status;
    const id = r.headers.get("X-Avalon-Trace");
    if (id && /^[a-f0-9]{32}$/.test(id)) trace = id;
    if (audio) {
      if (r.status === 429)
        throw new RecordingBusy(
          Math.max(1, Number(r.headers.get("Retry-After")) || 3) * 1000,
        );
      if ([401, 403, 404, 410].includes(r.status))
        throw new RecordingDenied("请检查当前房间和席位");
      if (!onProgress && r.ok) return await r.json();
      if (!r.ok || r.headers.get("Content-Type") !== "application/octet-stream")
        throw Error("音频暂不可用");
      // The audio response can take longer than 20 seconds while the other
      // phones load the table. Time out only while the stream is idle.
      if (!r.body) return await r.arrayBuffer();
      const size = Number(r.headers.get("Content-Length"));
      let received = 0;
      const parts: Uint8Array[] = [];
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value.length) continue;
        window.clearTimeout(timeout);
        timeout = window.setTimeout(abort, 20000);
        parts.push(value);
        received += value.length;
        if (size > 0)
          onProgress?.(Math.min(100, Math.floor((received * 100) / size)));
      }
      if (!received || (size > 0 && received !== size))
        throw Error("录音下载不完整");
      const recording = new Uint8Array(received);
      let offset = 0;
      for (const part of parts) {
        recording.set(part, offset);
        offset += part.length;
      }
      return recording.buffer;
    }
    const data = await r.json();
    if (r.status === 429 && !account.value) {
      coolUntil =
        Date.now() + Number(r.headers.get("Retry-After") || 60) * 1000;
      retryTick();
    }

    if (r.status === 428) needsPassword.value = true;
    complete = true;
    if (!r.ok) throw new Refused(data.Error || "操作失败");
    return data;
  } finally {
    if (!audio)
      measure("api", start, {
        path,
        status,
        trace,
        result: timedOut
          ? "timeout"
          : ac.signal.aborted
            ? "cancel"
            : complete
              ? "response"
              : "network",
      });
    cancel?.removeEventListener("abort", abort);
    audio?.removeEventListener("abort", abort);
    clearTimeout(timeout);
  }
}
// A command can finish while a WebSocket-triggered view is still in flight.
// Coalesce invalidations, but resolve callers only after reading a fresh snapshot.
let reading: Promise<void> | undefined;
let dirty = false;
export async function sync() {
  if (document.hidden || changingSession.value) return;
  clearRetry();
  if (reading) {
    dirty = true;
    return reading;
  }
  reading = drain();
  return reading;
}
async function drain() {
  try {
    do {
      dirty = false;
      await readView();
    } while (dirty && !document.hidden);
  } finally {
    reading = undefined;
  }
}
function applyTable(
  r: Table | null,
  data: { Account: unknown; Closed?: boolean },
  target = "",
) {
  const old = table.value;
  if (
    old &&
    (old.ID !== r?.ID ||
      old.Game !== r?.Game ||
      old.Me !== r?.Me ||
      old.Stage !== r?.Stage ||
      old.Control !== r?.Control ||
      old.Host !== r?.Host ||
      old.Parked !== r?.Parked ||
      old.Done !== r?.Done ||
      r.Paused !== old.Paused)
  ) {
    // Seats can change on a swap. Compare ownership, not the old index.
    const isOwner = !!r && r.Host === r.Me;
    const wasOwner = old.Host === old.Me;
    const sameTable =
      r &&
      r.ID === old.ID &&
      r.Control === old.Control &&
      isOwner === wasOwner &&
      r.Parked === old.Parked &&
      r.Game === old.Game &&
      r.Paused === old.Paused;
    const rosterChange =
      old.Phase === "lobby" &&
      r?.Phase === "lobby" &&
      ((panel.value === "invite" && !!r.Invite) ||
        (panel.value === "depart" && isOwner) ||
        (panel.value === "confirm" && confirmingLeave.value));
    if (
      !sameTable ||
      (old.Phase === "result" && r?.Phase === "lobby") ||
      (!rosterChange && !["history", "latest"].includes(panel.value))
    )
      hide();
    if (!r && !busy.value && data.Account && !data.Closed)
      toast("本桌已结束或座位已变更，已返回大厅");
    if (r && wasOwner && !isOwner) toast("管理权已移交，可从房间菜单离开");
    if (r && old.Stage !== r.Stage)
      document.getElementById("screen")?.scrollTo(0, 0);
  }
  if (
    r &&
    old &&
    r.ID === old.ID &&
    r.Game === old.Game &&
    r.NoticeRev &&
    r.NoticeRev !== old.NoticeRev &&
    r.Notice &&
    !panel.value
  )
    toast(r.Notice);
  if (panel.value === "invite" && !r?.Invite) hide();
  if (
    old?.ID !== r?.ID ||
    old?.Stage !== r?.Stage ||
    old?.Control !== r?.Control ||
    old?.Host !== r?.Host
  )
    pendingDelivery.value = [];
  if (
    socket &&
    (!r ||
      old?.ID !== r.ID ||
      old?.Control !== r.Control ||
      old?.Parked !== r.Parked ||
      old?.Spectating !== r.Spectating)
  ) {
    const ws = socket;
    socket = null;
    ws.close();
    retryAt = 0;
  }
  if (r && (old?.Phase !== r.Phase || old?.Game !== r.Game))
    measure("phase", performance.now(), { phase: r.Phase, rev: r.Rev });
  table.value = r;
  if (socket && r) acknowledge(socket, r);
  if (
    !r &&
    data.Account &&
    invite.value &&
    target === invite.value &&
    !hall.value.Rooms.some((room) => room.Invited)
  ) {
    forgetInvite();
    toast("邀请已失效，请在大厅重新选择");
  }
  if (old && r && r.ID === old.ID && old.Control && r.Control) {
    const before = old.Spectators ?? [],
      after = r.Spectators ?? [];
    if (panel.value !== "spectators") {
      // Coalesced snapshots may replace a viewer without changing the count.
      const joined = after.filter(
        (v) => !before.some((u) => u.Name === v.Name),
      );
      const left = before.filter((v) => !after.some((u) => u.Name === v.Name));
      if (joined.length || left.length) {
        const names = (list: typeof after) =>
          list.map((v) => v.Name).join("、");
        const changes = [
          left.length && names(left) + " 离开观战",
          joined.length && names(joined) + " 加入观战",
        ].filter(Boolean);
        toast(
          !r.WatchEnabled
            ? "房主已关闭观战"
            : changes.join("，") +
                " · 观战 " +
                after.length +
                "/" +
                limits.value.Watchers,
        );
      }
    }
  }
  if (r) {
    if (invite.value) forgetInvite();
    openWS();
  }
}
async function readView() {
  const requestedAt = table.value;
  const readingNow = (currentRead = new AbortController());
  const view = () =>
    request("view", undefined, undefined, undefined, readingNow.signal);
  try {
    const resumeRequest = returning;
    if (invite.value && Date.now() >= inviteUntil) {
      forgetInvite();
      toast("邀请已过期，请重新选择房间");
    }
    const target = invite.value;
    const opening = initialView();
    let data = await (opening ?? view());
    if (readingNow.signal.aborted) return;
    if (opening && target && data.Account && !data.View) {
      csrf = data.CSRF;
      data = await view();
    }
    if (entrance) await entrance;
    if (readingNow.signal.aborted) return;
    const first: Table | null = data.View;
    if (!loaded.value && first && !first.Control && !document.hidden) {
      restoring.value = true;
      if (await reserveSeat(first.ID, true)) {
        try {
          if (document.hidden) return;
          csrf = data.CSRF;
          await request("action", {
            Kind: "claim",
            Room: first.ID,
            Stage: first.Stage,
            Rev: first.Rev,
            Op: crypto.randomUUID(),
          });
        } catch {
          // A concurrent controller or revision can win. Re-read, never retry blindly.
        }
        data = await request("view");
      }
    }
    const r: Table | null = data.View;
    const outdated = () =>
      document.hidden ||
      readingNow.signal.aborted ||
      !!(r && table.value?.ID === r.ID && r.Rev < table.value.Rev);
    if (outdated()) return;
    if (r?.Control) await reserveSeat(r.ID);
    else releaseSeat();
    if (outdated()) return;
    initialFailure.value = false;
    csrf = data.CSRF;
    if (data.Limits) limits.value = data.Limits;
    if (resumeRequest) {
      lastResume = Date.now();
      returning = false;
    }
    if (account.value && !data.Account) {
      hide();
      if (!busy.value && !sessionCheck.value)
        toast(
          requestedAt
            ? "当前设备已退出，换机后请在新设备继续"
            : "登录已到期，请重新登录",
        );
    }
    account.value = data.Account;
    bulletins.value = data.Announcements || [];
    if (data.Closed) toast("房间已由管理员解散，已返回大厅");
    hall.value = data.Hall || { Rooms: [], People: [] };

    applyTable(r, data, target);
    if (
      sessionCheck.value &&
      !busy.value &&
      (sessionCheck.value === "logout") === !!data.Account
    )
      toast(data.Account ? "尚未退出，请重新操作" : "未确认登录，请重新登录");
    sessionCheck.value = "";
    retries = 0;
    connected.value = true;
    loaded.value = true;
    last = Date.now();
  } catch {
    if (readingNow.signal.aborted) return;
    // A failed old presence check must not take a newly delivered table
    // offline or close its current ballot. The next poll still validates auth.
    if (
      requestedAt &&
      table.value?.ID === requestedAt.ID &&
      table.value.Rev > requestedAt.Rev &&
      connected.value &&
      !sessionCheck.value
    ) {
      last = Date.now();
      return;
    }
    cover();
    if (["invite", "audio", "depart"].includes(panel.value)) hide();
    connected.value = false;
    if (!loaded.value) initialFailure.value = true;
    last = Date.now();
    scheduleRead();
  } finally {
    if (currentRead === readingNow) currentRead = undefined;
    restoring.value = false;
  }
}
// Authentication rotates the browser session. Discard reads from the old
// session and reconcile an uncertain write exclusively with fresh GETs.
export async function authenticate(
  kind: "login" | "register" | "logout",
  args: object = {},
  animate?: () => Promise<void>,
) {
  if (busy.value || sessionCheck.value) return false;
  busy.value = true;
  acting = Date.now();
  rejection.value = "";
  const logout = kind === "logout";
  const hint = window.setTimeout(() => {
    operationHint.value = logout ? "正在退出登录…" : "正在验证身份…";
  }, 2000);
  try {
    if (!connected.value) {
      operationHint.value = "正在重新连接…";
      await sync();
      if (!connected.value || document.hidden) {
        rejection.value = "暂时无法连接，操作尚未发送";
        return false;
      }
      if (logout !== !!account.value) return true;
    }
    if (table.value) {
      rejection.value = "请先离开房间";
      return false;
    }
    changingSession.value = true;
    dirty = false;
    currentRead?.abort();
    let accepted = false;
    try {
      await request("action", { Kind: kind, Op: crypto.randomUUID(), ...args });
      accepted = true;
    } catch (e) {
      if (e instanceof Refused && !logout) {
        rejection.value = e.message;
        if (!needsPassword.value && !retrySeconds.value) {
          changingSession.value = false;
          void sync();
        }
        return false;
      }
      if (e instanceof Refused) rejection.value = e.message;
    } finally {
      changingSession.value = false;
    }
    clearTimeout(hint);
    sessionCheck.value = logout ? "logout" : "login";
    operationHint.value = logout
      ? "正在确认退出…"
      : accepted
        ? "正在进入圆桌…"
        : "正在核对登录状态…";
    if (logout && accepted) {
      account.value = null;
      hall.value = { Rooms: [], People: [] };
      bulletins.value = [];
      forgetInvite();
      csrf = "";
    }
    if (!logout && accepted) entrance = animate?.();
    await sync();
    if (sessionCheck.value) {
      if (!connected.value) rejection.value = "正在核对会话，请勿重复操作";
      return false;
    }
    if (logout !== !!account.value) {
      if (logout) forgetInvite();
      return true;
    }
    rejection.value ||= logout ? "尚未退出，请重试" : "未确认登录，请重新登录";
    return false;
  } finally {
    clearTimeout(hint);
    entrance = undefined;
    operationHint.value = "";
    busy.value = false;
  }
}

export async function lookupRoom(code: string, signal: AbortSignal) {
  const find = () =>
    request(
      "action",
      { Kind: "lookup", Code: code },
      undefined,
      undefined,
      signal,
    );
  const rooms: HallRoom[] = await find().catch(async (err) => {
    // Only an idempotent read may be retried. Never resubmit an admission.
    if (signal.aborted || err instanceof Refused || !navigator.onLine)
      throw err;
    await new Promise((resolve) =>
      setTimeout(resolve, 250 + Math.random() * 350),
    );
    if (signal.aborted || document.hidden || !account.value || table.value)
      throw err;
    return find();
  });
  if (signal.aborted || !account.value || table.value || !Array.isArray(rooms))
    return;
  const room = rooms.find((x) => x.Code === code);
  if (room)
    hall.value = {
      ...hall.value,
      Rooms: [room, ...hall.value.Rooms.filter((x) => x.Code !== code)],
    };
  return room;
}
// A confirmed seat update can arrive before the HTTP response. Release
// the control as soon as that exact change is visible, without replaying it.
async function submitReady(t: Table, body: object, value: boolean) {
  const controller = new AbortController();
  let stop = () => {};
  const confirmation = new Promise<{ View: Table }>((resolve) => {
    stop = watch(table, (r) => {
      if (
        r &&
        r.ID === t.ID &&
        r.Stage === t.Stage &&
        r.Phase === "lobby" &&
        r.Rev > t.Rev &&
        r.Me === t.Me &&
        r.Control &&
        !r.Spectating &&
        r.Members[r.Me - 1]?.Ready === value &&
        t.Members[t.Me - 1]?.Ready !== value
      )
        resolve({ View: r });
    });
  });
  try {
    return await Promise.race([
      request("action", body, undefined, undefined, controller.signal),
      confirmation,
    ]);
  } finally {
    stop();
    controller.abort();
  }
}
export async function act(kind: string, args: object = {}) {
  if (busy.value || !connected.value) return false;
  if (["vote", "mission", "early", "read", "deal"].includes(kind)) cover();
  rejection.value = "";
  const t = table.value;
  // A socket update can open the next ballot before this HTTP request settles.
  const sourcePanel = panel.value;
  const stillAtSource = () =>
    panel.value === sourcePanel &&
    table.value?.ID === t?.ID &&
    table.value?.Game === t?.Game &&
    table.value?.Stage === t?.Stage;
  busy.value = true;
  acting = Date.now();
  if (kind === "vote" || kind === "mission") pendingBallot.value = t;
  const hints: Record<string, string> = {
    vote: "正在封存…",
    mission: "正在提交…",
    propose: "正在传令…",
  };
  const pendingHint = hints[kind]
    ? window.setTimeout(() => {
        if (stillAtSource()) operationHint.value = hints[kind];
      }, 2000)
    : 0;
  const verifyTimer = ["vote", "mission"].includes(kind)
    ? window.setTimeout(() => {
        if (stillAtSource() && !table.value?.Done) verifying.value = true;
      }, 2400)
    : 0;
  try {
    const body = {
      Kind: kind,
      Room: t?.ID,
      Stage: t?.Stage,
      Game: t?.Game,
      Rev: t?.Rev,
      Op: crypto.randomUUID(),
      ...args,
    };
    const res =
      kind === "ready" &&
      t &&
      "Value" in args &&
      typeof args.Value === "boolean"
        ? await submitReady(t, body, args.Value)
        : await request("action", body);
    if (kind === "leave" || kind === "close") {
      forgetInvite();
      toast(kind === "close" ? "房间已解散" : "已返回大厅");
    }
    if (
      stillAtSource() &&
      kind !== "allowSpectator" &&
      !(kind === "watchMode" && panel.value === "spectators")
    )
      hide();
    if (
      !res?.View ||
      !receive(res.View, "action", !t && (kind === "create" || kind === "join"))
    )
      await sync();
    return true;
  } catch (e) {
    if (stillAtSource()) cover();
    const ballot = kind === "vote" || kind === "mission";
    if (ballot) verifying.value = true;
    rejection.value =
      e instanceof Error && e.name === "Error"
        ? e.message
        : "连接中断，请稍后再试";
    if (t && !ballot)
      toast(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "正在核对提交结果，请查看最新桌面",
      );
    await sync();
    if (ballot && t && connected.value && table.value?.ID === t.ID) {
      if (table.value.Stage === t.Stage)
        toast(table.value.Done ? "已收到你的选择" : "尚未收到，请重新选择");
      else toast("本轮已结束，已同步最新进度");
    }
    return false;
  } finally {
    clearTimeout(pendingHint);
    operationHint.value = "";
    clearTimeout(verifyTimer);
    verifying.value = false;
    pendingBallot.value = null;
    busy.value = false;
  }
}
export function peek(p = "identity") {
  const r = table.value;
  if (
    !r?.Control ||
    !connected.value ||
    document.hidden ||
    r.Parked ||
    r.Paused ||
    busy.value ||
    activePeek
  )
    return () => {};
  shield();
  // Open a neutral, cancellable sheet immediately. No secret is prefetched.
  if (p === "identity" || p === "hunt") panel.value = p;
  const id = generation;
  const token = (owner = Symbol());
  const controller = (activePeek = new AbortController());
  const source = panel.value;
  const started = performance.now();
  const hint = window.setTimeout(() => {
    if (id === generation) operationHint.value = "正在揭牌…";
  }, 2000);
  controller.signal.addEventListener(
    "abort",
    () => {
      clearTimeout(hint);
      if (operationHint.value === "正在揭牌…") operationHint.value = "";
    },
    { once: true },
  );
  void request(
    "peek",
    {
      Room: r.ID,
      Stage: r.Stage,
      ...(r.Phase === "lobby" && r.CanReview
        ? { Kind: "lastCheck", Game: r.Game }
        : {}),
    },
    undefined,
    undefined,
    controller.signal,
  )
    .then((card: Secret) => {
      const current = table.value;
      if (
        id !== generation ||
        document.hidden ||
        !connected.value ||
        source !== panel.value ||
        current?.ID !== r.ID ||
        current.Game !== r.Game ||
        current.Stage !== r.Stage ||
        current.Done !== r.Done ||
        !current.Control ||
        current.Paused ||
        current.Parked
      )
        return;
      closeToast();
      privateCard.value = card;
      panel.value = p;
      // The viewing window begins on delivery, never while waiting on the network.
      holdCard(
        (p === "hunt"
          ? 20
          : p === "identity" || p === "read"
            ? identitySeconds
            : p === "mission"
              ? missionSeconds
              : 5) * 1000,
      );
      measure("private", started, { state: "opened" });
    })
    .catch(() => {
      if (id !== generation) return;
      if (p === "identity" || p === "hunt") hide();
      toast("暂时无法查看，请重新打开");
      void sync();
    })
    .finally(() => {
      clearTimeout(hint);
      if (activePeek === controller) {
        activePeek = undefined;
        if (operationHint.value === "正在揭牌…") operationHint.value = "";
      }
    });
  return () => {
    if (owner !== token || (panel.value !== source && panel.value !== p))
      return;
    cover();
    measure("private", started, { state: "released" });
  };
}
function background() {
  clearRetry();
  currentRead?.abort();
  hide();
  connected.value = false;
  if (socket) {
    const s = socket;
    socket = null;
    s.close();
  }
}
function resume() {
  if (document.hidden || (reading && returning && !currentRead?.signal.aborted))
    return;
  if (!connected.value || Date.now() - lastResume > 1200) returning = true;
  void sync();
}
document.addEventListener("visibilitychange", () =>
  document.hidden ? background() : resume(),
);
window.addEventListener("pagehide", background);
window.addEventListener("pageshow", (event) => {
  if (event.persisted || (loaded.value && !connected.value)) resume();
});
window.addEventListener("blur", cover);
window.addEventListener("focus", () => {
  if (!connected.value || Date.now() - lastResume > 1200) resume();
});
window.addEventListener("offline", background);
window.addEventListener("online", () => void sync());
window.setInterval(() => {
  if (document.hidden) return;
  if (retrySeconds.value) retryTick();
  if (socket && Date.now() - wsTime > 42000) socket.close();
  if (connected.value && table.value) openWS();
  if (
    !reading &&
    !retryTimer &&
    !changingSession.value &&
    Date.now() - last >
      (connected.value && socket?.readyState === 1
        ? 32000
        : table.value || !connected.value
          ? 6000
          : account.value
            ? 12000
            : Infinity)
  )
    void sync();
  if (invite.value && Date.now() >= inviteUntil) {
    forgetInvite();
    toast("邀请已过期，请在大厅重新选择");
  }
  if (busy.value && Date.now() - acting > 10000) cover();
}, 1500);
readInvitation();
void sync();
