import { closeToast, showToast } from "vant";
import { ref, shallowRef, computed } from "vue";
export type Config = {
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
  Ready: boolean;
  Online: boolean;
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
export type Table = {
  ID: string;
  Code: string;
  Invite: string;
  Phase: string;
  Winner: string;
  Reason: string;
  Notice: string;
  Rev: number;
  Stage: number;
  Game: number;
  Me: number;
  Host: number;
  Deputy: number;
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
  Done: boolean;
  Locked: boolean;
  Paused: boolean;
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
  History: RecordItem[] | null;
};
export type Secret = {
  Role: string;
  Red: boolean;
  Assassin: boolean;
  Held: boolean;
  Success: boolean;
  Fail: boolean;
  Hints: { Seat: number; What: string }[] | null;
  Checks: { Quest: number; To: number; Red: boolean }[] | null;
};
export const table = shallowRef<Table | null>(null),
  privateCard = shallowRef<Secret | null>(null);
export const busy = ref(false),
  connected = ref(false),
  loaded = ref(false),
  panel = ref(""),
  recovery = ref(""),
  until = ref(0);
export const invite = ref(
  location.hash.startsWith("#join=") ? location.hash.slice(6) : "",
);
if (invite.value) history.replaceState(null, "", location.pathname);
const reload =
  (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)
    ?.type === "reload";
const tab =
  (reload && sessionStorage.getItem("controller")) || crypto.randomUUID();
sessionStorage.setItem("controller", tab);
let csrf = "",
  socket: WebSocket | null = null,
  last = 0,
  wsTime = 0,
  wait = 1000,
  retryAt = 0;
let generation = 0,
  cardTimer = 0,
  acting = 0;
export function toast(s: string) {
  showToast({ message: s, position: "top", duration: 2500 });
}
export function cover() {
  generation++;
  privateCard.value = null;
  clearTimeout(cardTimer);
  if (["identity", "mission", "early", "read", "confirm"].includes(panel.value))
    panel.value = "";
}
export function hide() {
  cover();
  panel.value = "";
}
export function show(s: string) {
  cover();
  panel.value = s;
}
export const host = computed(
  () => !!table.value && table.value.Me === table.value.Host,
);
export function name(i: number) {
  const p = table.value?.Members[i - 1];
  return p ? i + " " + p.Name : i + " 号";
}
export const list = (ns: number[] | null) => ns?.map(name).join("、") || "无";
function openWS() {
  if (!table.value || socket || Date.now() < retryAt || document.hidden) return;
  const ws = new WebSocket(
    (location.protocol === "https:" ? "wss" : "ws") +
      "://" +
      location.host +
      "/api/v1/events",
  );
  socket = ws;
  wsTime = Date.now();
  ws.onopen = () => {
    wait = 1000;
    void sync();
  };
  ws.onmessage = () => {
    wsTime = Date.now();
    void sync();
  };
  ws.onclose = () => {
    if (socket === ws) {
      socket = null;
      cover();
      retryAt = Date.now() + wait + Math.random() * 400;
      wait = Math.min(15000, wait * 2);
      void sync();
    }
  };
}
async function request(path: string, body?: unknown) {
  const ac = new AbortController(),
    timeout = window.setTimeout(() => ac.abort(), 10500);
  try {
    const r = await fetch("/api/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "X-Tab": tab,
        "X-CSRF": csrf,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: ac.signal,
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.Error || "操作失败");
    return data;
  } finally {
    clearTimeout(timeout);
  }
}
let reading = false,
  dirty = false;
export async function sync() {
  if (document.hidden) return;
  if (reading) {
    dirty = true;
    return;
  }
  reading = true;
  try {
    const data = await request("view");
    const r: Table | null = data.View,
      old = table.value;
    if (document.hidden) return;
    csrf = data.CSRF;
    if (
      old &&
      (old.ID !== r?.ID ||
        old.Stage !== r?.Stage ||
        old.Control !== r?.Control ||
        old.Done !== r?.Done ||
        r.Paused !== old.Paused)
    ) {
      // Keep the host's QR code up as guests arrive. Only public views
      // can follow stage changes without closing.
      const sameTable =
        r &&
        r.ID === old.ID &&
        r.Control === old.Control &&
        r.Game === old.Game &&
        r.Paused === old.Paused;
      const receivingGuests =
        panel.value === "invite" && r?.Invite && r.Phase === "lobby";
      if (!sameTable || (!receivingGuests && panel.value !== "history")) hide();
      if (!r) toast("已退出房间或席位已失效");
      if (r && old.Stage !== r.Stage)
        document.getElementById("screen")?.scrollTo(0, 0);
    }
    if (old && r && old.ID === r.ID && old.Game === r.Game) {
      const latest = r.History?.at(-1);
      if (latest && old.History?.length !== r.History?.length)
        toast(
          (latest.Pass ? "组队通过" : "组队被否决") +
            " · " +
            (latest.Yes?.length || 0) +
            " 赞成，" +
            (latest.No?.length || 0) +
            " 反对",
        );
      else if (latest?.Result && !old.History?.at(-1)?.Result)
        toast("任务" + latest.Result + " · " + latest.Fails + " 张失败牌");
    }
    table.value = r;
    if (r) {
      invite.value = "";
      recovery.value = "";
      openWS();
    } else if (socket) {
      const ws = socket;
      socket = null;
      ws.close();
    }
    connected.value = true;
    loaded.value = true;
    last = Date.now();
  } catch {
    cover();
    connected.value = false;
    loaded.value = true;
    last = Date.now();
  } finally {
    reading = false;
    if (dirty) {
      dirty = false;
      void sync();
    }
  }
}
export async function act(kind: string, args: object = {}) {
  if (busy.value || !connected.value) return false;
  const t = table.value;
  busy.value = true;
  acting = Date.now();
  try {
    const res = await request("action", {
      Kind: kind,
      Room: t?.ID,
      Stage: t?.Stage,
      Rev: t?.Rev,
      Op: crypto.randomUUID(),
      ...args,
    });
    if (res?.Recovery) {
      recovery.value = res.Recovery;
      until.value = res.Until;
    }
    if (kind === "leave") {
      invite.value = "";
    }
    hide();
    await sync();
    return true;
  } catch (e) {
    cover();
    toast(
      e instanceof Error && e.name === "Error"
        ? e.message
        : "正在核对提交结果，请查看最新桌面",
    );
    await sync();
    return false;
  } finally {
    busy.value = false;
  }
}
export async function peek(p = "identity") {
  const r = table.value;
  if (!r || !r.Control || !connected.value || document.hidden) return;
  cover();
  const id = generation;
  try {
    const card: Secret = await request("peek", { Room: r.ID, Stage: r.Stage });
    if (
      id !== generation ||
      document.hidden ||
      !connected.value ||
      table.value?.Stage !== r.Stage ||
      !table.value?.Control
    )
      return;
    closeToast();
    privateCard.value = card;
    panel.value = p;
    cardTimer = window.setTimeout(cover, p === "identity" ? 5000 : 14000);
  } catch {
    toast("暂时无法查看，请刷新桌面");
    void sync();
  }
}
function background() {
  hide();
  connected.value = false;
  if (socket) {
    const s = socket;
    socket = null;
    s.close();
  }
}
document.addEventListener("visibilitychange", () =>
  document.hidden ? background() : void sync(),
);
window.addEventListener("pagehide", background);
window.addEventListener("pageshow", () => {
  if (loaded.value) void sync();
});
window.addEventListener("blur", cover);
window.addEventListener("focus", () => void sync());
window.addEventListener("offline", background);
window.addEventListener("online", () => void sync());
window.setInterval(() => {
  if (document.hidden) return;
  if (socket && Date.now() - wsTime > 34000) socket.close();
  if (connected.value && table.value) openWS();
  if (
    Date.now() - last >
    (socket?.readyState === 1
      ? 12000
      : table.value || recovery.value || !connected.value
        ? 2900
        : 30000)
  )
    void sync();
  if (recovery.value && Date.now() > until.value * 1000) {
    recovery.value = "";
    toast("展示码已过期，请重新申请");
  }
  if (busy.value && Date.now() - acting > 10000) cover();
}, 500);
void sync();
