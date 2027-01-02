<script setup lang="ts">
import { limits } from "./client";
import { ref, computed, watch, onUnmounted, nextTick } from "vue";
import {
  table,
  host,
  pendingDelivery,
  sync,
  act,
  peek as privateView,
  privateCard,
  toast,
  show,
  busy,
  canInvite,
  occupied,
  vacant,
  seatRequest,
  sending,
  verifying,
  connected,
  panel,
  name as label,
} from "./client";
import "./lake-table.css";
import { draw, less, lakeTable, haptic, supportsHaptic } from "./ux";
import {
  publicBoard,
  recap,
  advance,
  swapEvent,
  swapID,
  recapDuration,
  handoff,
} from "./round";
import {
  Flag,
  ArrowLeftRight,
  LockKeyhole,
  ScrollText,
  Crosshair,
} from "lucide-vue-next";

import Scenery from "./Scenery.vue";
import HouseMark from "./HouseMark.vue";
import Ornament from "./Ornament.vue";
import Medallion from "./Medallion.vue";
import Endgame from "./Endgame.vue";
import { huntRules } from "./hunt";
import ConfirmationProgress from "./ConfirmationProgress.vue";
import { position } from "./seating";
import { DoorOpen, Swords } from "lucide-vue-next";
import preview from "./table-preview.webp";

import Relic from "./Relic.vue";
import { roundArt } from "./artwork";
import {
  mute,
  canListen,
  audioStatus,
  soundReady,
  retryAudio,
  swapCue,
} from "./audio";
import {
  WifiOff,
  RefreshCw,
  ShieldCheck,
  Clock3,
  Undo2,
  ChevronsRight,
  Eye,
  BookOpen,
  RotateCcw,
  AudioLines,
} from "lucide-vue-next";

import { draft } from "./client";

import { sound, replay, stop } from "./audio";
import {
  Crown,
  Check,
  X,
  Volume2,
  VolumeX,
  Ellipsis,
  History as Clock,
  ChevronRight,
  Link2,
  ShieldHalf,
  Mic,
  UsersRound,
} from "lucide-vue-next";
const emit = defineEmits<{
  ask: [question: string, detail: string, kind: string, data?: object];
  player: [seat: number];
  leave: [];
}>();
const t = computed(() => table.value!);
const guest = computed(() => !!t.value.Spectating);
const s = computed(() => publicBoard(t.value));
const last = computed(() => s.value.history.at(-1));
const changing = ref(false);
const k = computed(
  () => recap.value || (changing.value ? "swap" : t.value.Phase),
);

const lobby = computed(() => k.value === "lobby"),
  finished = computed(() => k.value === "result");
const seats = computed(() => t.value.Config.N),
  me = computed(() => t.value.Me);
const sizes = computed(() => t.value.Sizes);
const quest = computed(() => (recap.value ? last.value!.quest : t.value.Quest));
const leader = computed(() =>
  recap.value ? last.value!.leader : t.value.Leader,
);
const need = computed(() => sizes.value[quest.value - 1]);
const threshold = computed(() =>
  quest.value === 4 && seats.value >= 7 ? 2 : 1,
);
const holder = computed(() => t.value.Lady);

const role = (n: number) => t.value.Members[n - 1]?.Role || "";
const red = (n: number) => t.value.Members[n - 1]?.Color === "红";

const list = (team: number[]) => team.join("、") + " 号";
const extensions = computed(() => {
  const c = t.value.Config;
  return (
    [
      c.Twins ? "双兰斯洛特" : "",
      c.Lady ? "湖中女神" : "",
      c.Early ? "提前刺杀" : "",
    ]
      .filter(Boolean)
      .join(" · ") || "标准局"
  );
});
const actor = computed(
  () =>
    (
      ({
        propose: t.value.Leader,
        lady: t.value.Lady,
        kill: t.value.Assailant,
        read: t.value.Reader,
      }) as Record<string, number>
    )[k.value],
);
const blocked = computed(
  () => !t.value.Control || t.value.Paused || !connected.value,
);
const picking = computed(
  () =>
    !blocked.value &&
    actor.value === me.value &&
    k.value !== "read" &&
    !(k.value === "kill" && !t.value.EarlyUsed),
);
const observer = computed(
  () =>
    (!!actor.value && actor.value !== me.value) ||
    (k.value === "mission" && !s.value.team.includes(me.value)),
);
const waiting = computed(() => !recap.value && t.value.Done);
const confirming = computed(
  () =>
    connected.value &&
    !t.value.Paused &&
    (k.value === "deal" || k.value === "early"),
);
const submittingStage = computed(
  () =>
    connected.value &&
    !t.value.Paused &&
    ["vote", "mission"].includes(k.value) &&
    !!t.value.PendingActions,
);
const progress = computed(() => confirming.value || submittingStage.value);
const privateKill = computed(() => k.value === "kill" && !t.value.EarlyUsed);
const nextPlayers = computed(
  () =>
    t.value.NextSeats?.filter((n) => n !== t.value.Host) ??
    t.value.Members.flatMap((m, i) =>
      m.Left || m.Vacant || i + 1 === t.value.Host ? [] : [i + 1],
    ),
);
const nextWaiting = computed(() =>
  nextPlayers.value.filter((n) => !t.value.Members[n - 1].NextReady),
);
const nextOffline = computed(() =>
  nextPlayers.value.filter((n) => !t.value.Members[n - 1].Online),
);
const missingSeats = computed(
  () => t.value.Config.N - 1 - nextPlayers.value.length,
);
const canRedeal = computed(
  () =>
    finished.value &&
    host.value &&
    !blocked.value &&
    !busy.value &&
    !missingSeats.value &&
    !nextWaiting.value.length &&
    !nextOffline.value.length &&
    t.value.Members[t.value.Host - 1]?.Online,
);
const nextHint = computed(() => {
  if (missingSeats.value > 0)
    return "缺 " + missingSeats.value + " 人 · 需补位";
  const away = nextOffline.value;
  const pending = away.length ? away : nextWaiting.value;
  if (!pending.length) return host.value ? "全员就绪" : "等待房主发牌";
  const nums =
    pending.length === 1
      ? pending[0] + " 号 " + t.value.Members[pending[0] - 1].Name + " "
      : pending.length > 3
        ? pending.length + " 人"
        : pending.join("、") + " 号";
  return nums + (away.length ? "离线" : "待准备");
});
const waitTime = ref(0);
watch(
  [() => t.value.Stage, () => t.value.ID, blocked],
  (_, __, clean) => {
    waitTime.value = 0;
    if (
      blocked.value ||
      ![
        "lobby",
        "deal",
        "vote",
        "mission",
        "early",
        "propose",
        "lady",
        "read",
        "kill",
      ].includes(t.value.Phase)
    )
      return;
    const timers = [10, 20, 30].map((seconds) =>
      window.setTimeout(() => {
        waitTime.value = seconds;
        const r = t.value;
        if (
          seconds !== 30 ||
          guest.value ||
          document.hidden ||
          panel.value ||
          busy.value ||
          r.Done ||
          blocked.value
        )
          return;
        if (
          r.PendingActions?.includes(r.Me) ||
          r.PendingConfirmations?.includes(r.Me) ||
          actor.value === r.Me
        )
          toast("轮到你了 · " + heading.value);
      }, seconds * 1000),
    );
    clean(() => timers.forEach(clearTimeout));
  },
  { immediate: true },
);
function confirmed(n: number) {
  if (
    submittingStage.value &&
    !vacant(n) &&
    (k.value === "vote" || t.value.Team?.includes(n))
  )
    return !t.value.PendingActions!.includes(n);

  const pending = t.value.PendingConfirmations;
  if (confirming.value && pending && !vacant(n)) return !pending.includes(n);
}
function seatCheck(n: number) {
  if (!lobby.value) return confirmed(n);
  const m = t.value.Members[n - 1];
  return m?.Online ? m.Ready : undefined;
}
function seatStatus(n: number) {
  const done = confirmed(n);
  if (done === undefined) return readiness(n);
  return (
    (done ? "已" : "待") +
    (k.value === "vote" ? "表决" : k.value === "mission" ? "出牌" : "确认")
  );
}
const capacity = computed(() => (k.value === "propose" ? need.value : 1));
const picks = draft;
watch(
  () =>
    [
      t.value.Stage,
      t.value.Control,
      t.value.Done,
      t.value.Paused,
      connected.value,
    ].join(":"),
  () => {
    picks.value = [];
  },
);
watch(panel, (_, previous) => {
  if (previous === "confirmLady") picks.value = [];
});
const active = computed(() =>
  recap.value
    ? last.value!.team
    : ["vote", "mission"].includes(k.value)
      ? s.value.team
      : picks.value,
);
const doneCount = computed(
  () => t.value.Members.filter((p) => p.Ready && p.Online).length,
);
const ready = computed(() => !!t.value.Members[me.value - 1]?.Ready);
const hostPrimary = computed(
  () =>
    host.value &&
    (occupied.value < seats.value || doneCount.value === seats.value),
);
function readiness(n: number) {
  const member = t.value.Members[n - 1];
  if (!lobby.value || !member || member.Vacant) return "";
  if (member.Left) return "已退出";
  if (!member.Online) return "离线";
  return member.Ready ? "已准备" : "待准备";
}
const trackVisible = computed(
  () =>
    !!quest.value &&
    ["propose", "vote", "mission", "ballot", "lady", "kill"].includes(k.value),
);
function connectionLabel(n: number) {
  const m = t.value.Members[n - 1];
  if (!m || m.Vacant || m.Left) return "";
  if (!connected.value && n === me.value) return "重连中";
  return m.Online === false ? "离线" : "";
}
const absence = computed(() => {
  if (
    lobby.value ||
    (!trackVisible.value && !progress.value) ||
    t.value.Paused ||
    !connected.value
  )
    return "";
  const absent = t.value.Members.flatMap((_, i) =>
    connectionLabel(i + 1) ? [i + 1] : [],
  );
  if (!absent.length) return "";
  if (k.value === "mission" || confirming.value) {
    const waiting = absent.filter((n) => confirmed(n) === false);
    if (!waiting.length) return "";
    const name =
      label(waiting[0]) +
      (waiting.length > 1 ? " 等 " + waiting.length + " 人" : "");
    return name + "离线 · " + (k.value === "mission" ? "待出牌" : "待确认");
  }
  const voting = k.value === "vote" && t.value.Phase === "vote";
  const pending = absent.filter((n) => !t.value.Members[n - 1].BallotCast);
  const n = (voting && pending[0]) || absent[0];
  const suffix = absent.length > 1 ? " 等 " + absent.length + " 人" : "";
  const seat = n + " 号" + t.value.Members[n - 1].Name;
  if (!voting) return seat + suffix + "离线，席位保留";
  if (absent.length > 1 && pending.length && pending.length < absent.length)
    return "离线 " + absent.length + " 人 · " + pending.length + " 人未交票";
  return seat + suffix + "离线 · " + (pending.length ? "待交票" : "已交票");
});
function toggleReady() {
  if (!lobby.value || guest.value || blocked.value || busy.value) return;
  void act("ready", { Value: !ready.value });
}
const delayedDeal = ref(false);
// Two bounded reads cover a silent socket around the only hand-off where
// every phone is waiting for the host. Never replay "ready" or "start".
watch(
  () =>
    lobby.value &&
    !host.value &&
    !guest.value &&
    t.value.Control &&
    !t.value.Paused &&
    ready.value &&
    doneCount.value === seats.value &&
    connected.value,
  (waiting, _, cleanup) => {
    delayedDeal.value = false;
    if (!waiting) return;
    const first = setTimeout(() => void sync(), 3200 + me.value * 85);
    const next = setTimeout(
      () => {
        delayedDeal.value = true;
        void sync();
      },
      8000 + me.value * 120,
    );
    cleanup(() => {
      clearTimeout(first);
      clearTimeout(next);
    });
  },
  { immediate: true },
);
const seatAlert = computed(() => {
  if (!lobby.value || !t.value.Control) return "";
  const left = t.value.Members.flatMap((p, i) => (p.Left ? [i + 1] : []));
  const absent = t.value.Members.flatMap((p, i) =>
    !p.Vacant && !p.Online && !p.Left ? [i + 1] : [],
  );
  if (left.length) return list(left) + " 已退出 · 可移除";
  if (absent.length) return list(absent) + " 暂时离线";
  const missing = t.value.Members.flatMap((p, i) =>
    !p.Vacant && !p.Ready ? [i + 1] : [],
  );
  if (!missing.length || occupied.value < seats.value) return "";
  return missing.length <= 4
    ? list(missing) + " 尚未准备"
    : "还有 " + missing.length + " 人未准备";
});
const needsAction = computed(
  () =>
    !blocked.value &&
    !guest.value &&
    !waiting.value &&
    !observer.value &&
    ["vote", "mission", "lady", "read", "early", "kill", "propose"].includes(
      k.value,
    ),
);
const heading = computed(() => {
  if (!t.value.Control) return "继续这局？";
  if (t.value.Paused) return "对局已暂停";
  if (sending.value) return verifying.value ? "正在核对" : "正在送达";
  if (k.value === "deal" && guest.value) return "等待确认";
  if (waiting.value)
    return k.value === "vote"
      ? "已表决"
      : k.value === "mission"
        ? "已出牌"
        : "已确认";
  switch (k.value) {
    case "lobby":
      return occupied.value === seats.value ? "全员入座" : "等候朋友入座";
    case "deal":
      return "领取身份";
    case "propose":
      return observer.value ? "等待队长组队" : "你是队长";
    case "vote":
      return "全员表决";
    case "ballot":
      return last.value!.pass ? "组队通过" : "组队否决";
    case "mission":
      return "执行任务";
    case "quest":
      return last.value!.success ? "任务成功" : "任务失败";
    case "lady":
      return "女神查验";
    case "read":
      return "女神已传递";
    case "kill":
      return t.value.EarlyUsed
        ? "刺杀已发动"
        : t.value.Attempts?.length
          ? "第 " + (t.value.Attempts.length + 1) + " 刀"
          : "终局刺杀";
    case "early":
      return "回合确认";
    case "result":
      return t.value.Winner ? t.value.Winner + "方获胜" : "追猎完成";
    case "swap":
      return "双兰换阵";
    default:
      return "阿瓦隆";
  }
});
const resultAt = (q: number) =>
  s.value.history.find((h) => h.quest === q && h.success !== undefined)
    ?.success;
const forbidden = (n: number) =>
  k.value === "lady"
    ? s.value.chain.includes(n)
    : k.value === "kill" && n === me.value;
function choose(n: number) {
  if (busy.value) return;
  if (vacant(n)) {
    if (lobby.value && !guest.value && !blocked.value)
      emit(
        "ask",
        "移至 " + n + " 号空位？",
        "只移动你的座位，其他人保持原位。你需要重新准备。",
        "move",
        { Seat: n },
      );
    return;
  }
  if (!picking.value) {
    emit("player", n);
    return;
  }
  if (forbidden(n)) return;
  if (picks.value.includes(n)) picks.value = picks.value.filter((i) => i !== n);
  else if (capacity.value === 1) picks.value = [n];
  else if (picks.value.length >= capacity.value) {
    toast("已选满，请先取消一位");
    return;
  } else picks.value.push(n);
  if (k.value === "lady" && picks.value.length) {
    confirmPick();
    return;
  }
  const el = grid.value?.querySelectorAll(".token")[n - 1];
  if (el)
    draw(
      el,
      [
        { transform: "scale(.94)" },
        { transform: "scale(1.045)" },
        { transform: "scale(1)" },
      ],
      115,
    );
}
function identity() {
  if (!blocked.value) void privateView();
}
const afterText = computed(
  () =>
    (
      ({
        result: "结算",
        kill: "终局刺杀",
        lady: "女神查验",
        early: "回合确认",
        mission: "执行任务",
        propose: t.value.Rejected ? "重新组队" : "任务 " + t.value.Quest,
      }) as Record<string, string>
    )[t.value.Phase],
);
const line = computed(() => {
  const r = t.value;
  if (!r.Control) return "当前仅可旁观";
  if (r.Paused) return r.AdminPaused ? "等待管理员恢复" : "等待房主恢复";
  if (sending.value) return "请勿重复提交";
  if (k.value === "deal" && confirming.value)
    return waiting.value || guest.value ? "等待其他玩家" : "还需确认身份";
  if (guest.value && ["deal", "vote", "mission", "early"].includes(k.value))
    return (
      "已收 " +
      r.Count +
      " / " +
      (k.value === "mission" ? need.value : seats.value)
    );
  if (waiting.value)
    return (
      "已收 " +
      r.Count +
      " / " +
      (k.value === "mission" ? need.value : seats.value)
    );
  switch (k.value) {
    case "lobby":
      return occupied.value < seats.value
        ? occupied.value + " / " + seats.value + " 入座"
        : doneCount.value + " / " + seats.value + " 准备";
    case "deal":
      return "请私下查看";
    case "propose":
      return observer.value
        ? r.Leader + " 号 · 选 " + need.value + " 人"
        : "已选 " + picks.value.length + " / " + need.value + " 人";
    case "vote":
      return "等你表决 · " + r.Count + "/" + seats.value;
    case "ballot":
      return (
        last.value!.yes.length + " 赞成 · " + last.value!.no.length + " 反对"
      );
    case "mission":
      return observer.value ? "等待队员出牌" : "你在队内 · 请出牌";
    case "swap":
      return "双方阵营已互换";
    case "quest":
      return (
        need.value -
        last.value!.fails! +
        " 成功 · " +
        last.value!.fails +
        " 失败"
      );
    case "lady":
      return observer.value ? r.Lady + " 号持有" : "轮到你查验";
    case "read":
      return (
        r.Reader + " 号查验了 " + r.Lady + " 号，女神传至 " + r.Lady + " 号"
      );
    case "early":
      return "请私下确认";
    case "kill":
      return observer.value ? r.Assailant + " 号执行" : "选定目标";
    case "result":
      return r.Target
        ? (r.EarlyUsed ? "提前" : "终局") +
            "刺杀 · " +
            r.Assailant +
            " → " +
            r.Target
        : r.Blue + r.Red === 0
          ? "尚未执行任务"
          : "任务 " + r.Blue + " ∶ " + r.Red;
  }
});
const helper = computed(() => {
  const r = t.value;
  if (!r.Control) return "此页只读 · 继续后，原页面将自动盖牌";
  if (r.Paused) return "暂停期间无法查看身份或提交操作";
  if (guest.value)
    return s.value.team.length
      ? "出征　" + list(s.value.team)
      : "只读观战 · 请勿向玩家展示身份";
  if (sending.value) return "正在确认服务器是否收到你的选择";
  if (waiting.value && confirming.value) return "全员确认后自动继续";
  if (waiting.value) return "正在等待其他玩家";
  if (seatAlert.value) return seatAlert.value;
  switch (k.value) {
    case "lobby":
      if (ready.value && !host.value) return "你已准备 · 发牌前可随时取消";
      return r.Locked
        ? "暂停新玩家入座 · 仍可调整座次"
        : occupied.value === seats.value
          ? "点座号看详情 · " + r.Host + " 号房主"
          : host.value
            ? "点空位换座 · 点头像管理成员"
            : "你在 " + r.Me + " 号 · 点空位可换座";
    case "deal":
      return "点开身份牌，查看本人和开局信息";
    case "propose":
      if (r.Rejected === 4) return "最后一次提案 · 再次否决，红方获胜";
      if (picking.value && !lakeTable && !absence.value)
        return "提交后全员表决，队长也要投票";
      return picking.value
        ? picks.value.length
          ? "已选 " +
            list([...picks.value].sort((a, b) => a - b)) +
            " · 再点可取消"
          : "点座号选人，提交后全桌另行投票"
        : r.Rejected
          ? "第 " +
            (r.Rejected + 1) +
            " 队 · 已否决 " +
            r.Rejected +
            " 次，连续 5 次红方胜"
          : (r.Plan?.[r.Quest - 1] ? "双兰已转换  ·  " : "") +
            (threshold.value === 2
              ? "本次需 2 张失败牌"
              : observer.value
                ? "等待队长提交队伍"
                : "点座号选人，再点可取消");
    case "vote":
      return (
        "你还没投票 · 已收 " + r.Count + " / " + seats.value + " 票，可随时继续"
      );
    case "ballot":
      return (
        (last.value!.no.length ? "反对 " + list(last.value!.no) : "全票赞成") +
        (last.value!.pass ? " · 接下来由队员出牌" : " · 换队长，任务不变")
      );
    case "mission":
      return (
        list(s.value.team) + " 出征 · " + threshold.value + " 张失败牌判负"
      );
    case "quest":
      return threshold.value === 2
        ? "任务四需 2 张失败牌才失败"
        : "仅公布任务牌总数";
    case "lady":
      return picking.value
        ? "点座号查验 · 已持有过女神的座位不可选"
        : "等待 " + r.Lady + " 号选择查验对象";
    case "read":
      return observer.value
        ? "等待 " + r.Reader + " 号私下阅读查验结果"
        : "仅你可见 · 请避开旁人视线";
    case "early":
      return "所有玩家请打开身份页完成确认";
    case "swap":
      return "不公开座号 · 请在身份牌查看当前阵营";
    case "kill":
      return r.EarlyUsed
        ? "确认目标后立即结算"
        : r.Attempts?.length
          ? r.Config.Hunt === "continuous"
            ? "首刀未中，蓝方已胜 · 继续寻找梅林"
            : "上一刀未中 · 继续寻找梅林"
          : huntRules[r.Config.Hunt || "classic"].detail;
    case "result":
      if (!r.Winner) return "无限追猎 · 共 " + r.Attempts?.length + " 刀";
      return (
        (red(r.Me) === (r.Winner === "红") ? "你赢了" : "本局落败") +
        " · " +
        r.Me +
        " 号初始" +
        role(r.Me) +
        "，最终" +
        (red(r.Me) ? "红" : "蓝") +
        "方"
      );
  }
});
// A tap belongs to a single pointer sequence. Losing focus, the seat or
// the current stage invalidates both the hold and its compatibility click.
let allowTap = false;
let endHold: (() => void) | undefined;
function cancelGesture() {
  allowTap = false;
  endHold?.();
}
watch(
  () =>
    [
      table.value?.ID,
      table.value?.Game,
      table.value?.Stage,
      table.value?.Control,
      table.value?.Done,
      table.value?.Paused,
      connected.value,
    ].join(":"),
  cancelGesture,
  { flush: "sync" },
);
onUnmounted(cancelGesture);
function hold(e: PointerEvent) {
  if (
    e.button !== 0 ||
    !e.isPrimary ||
    busy.value ||
    blocked.value ||
    panel.value
  )
    return;
  cancelGesture();
  const trigger = e.currentTarget as HTMLButtonElement;
  trigger.setPointerCapture?.(e.pointerId);
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  let release: (() => void) | undefined;
  const delay = window.setTimeout(() => {
    if (
      !trigger.isConnected ||
      document.hidden ||
      panel.value ||
      busy.value ||
      blocked.value
    )
      return cancelGesture();
    release = privateView();
  }, 245);
  function finish(event?: Event) {
    if (event instanceof PointerEvent && event.pointerId !== e.pointerId)
      return;
    endHold = undefined;
    clearTimeout(delay);
    listeners.abort();
    allowTap =
      !release &&
      event?.type === "pointerup" &&
      event.timeStamp - e.timeStamp < 245 &&
      !document.hidden &&
      !panel.value;
    release?.();
  }
  endHold = finish;
  trigger.addEventListener("lostpointercapture", finish, options);
  window.addEventListener("blur", finish, { signal: listeners.signal });
  for (const type of ["pointerup", "pointercancel", "pagehide", "offline"])
    window.addEventListener(type, finish, options);
  document.addEventListener("visibilitychange", finish, options);
}
function peek(event: MouseEvent) {
  const ok = allowTap || event.detail === 0;
  allowTap = false;
  if (ok && !document.hidden && !panel.value) identity();
}
function description(n: number) {
  return [
    n === (lobby.value ? s.value.host : leader.value) && !finished.value
      ? lobby.value
        ? "房主"
        : "队长"
      : "",
    !lobby.value && !finished.value && n === holder.value && quest.value <= 4
      ? "湖中女神"
      : "",
    seatStatus(n),
    !lobby.value && connectionLabel(n),
    active.value.includes(n) ? "队员" : "",
    k.value === "ballot" ? (last.value?.yes.includes(n) ? "赞成" : "反对") : "",
    finished.value ? role(n) + "，最终" + (red(n) ? "红" : "蓝") + "方" : "",
  ]
    .filter(Boolean)
    .join("，");
}

const grid = ref<HTMLElement>();
const q = quest,
  lead = computed(() => (lobby.value ? t.value.Host : leader.value));
const now = k;
const attempt = computed(() =>
  recap.value ? last.value?.attempt || 1 : t.value.Rejected + 1,
);
const icon = computed(
  () =>
    (
      ({
        lobby: "crown",
        propose: "flag",
        vote: "flag",
        ballot: last.value?.pass ? "yes" : "no",
        mission: "ok",
        quest: last.value?.success ? "ok" : "bad",
        lady: "lady",
        read: "lady",
        kill: "blade",
        result: "crown",
      }) as Record<string, string>
    )[k.value] || "mask",
);
// Returning from a first look must not re-open the ritual or confirm a deal.
const viewedDeal = ref<number>();
watch(privateCard, (card) => {
  if (card && panel.value === "identity" && t.value.Phase === "deal")
    viewedDeal.value = t.value.Game;
});
const ritual = computed(
  () =>
    !guest.value &&
    !blocked.value &&
    k.value === "deal" &&
    !waiting.value &&
    viewedDeal.value !== t.value.Game,
);
function confirmPick() {
  if (!picking.value || picks.value.length !== capacity.value) return;
  picks.value = picks.value.slice().sort((a, b) => a - b);
  show(
    k.value === "propose"
      ? "line"
      : k.value === "kill"
        ? "confirmKill"
        : "confirmLady",
  );
}
function replayHost() {
  if (sound.playing) stop();
  else if (!sound.enabled || !sound.line) show("audio");
  else replay();
}
const dialSrc = roundArt.src;

let swapTimer = 0,
  shownSwap = "";
// Sound may still be queued. Never extend the time before the leader can act.
watch(
  [
    () => t.value.Stage,
    () => t.value.Control,
    () => t.value.Paused,
    recap,
    swapEvent,
    connected,
  ],
  ([stage, control, paused, summary, , online], prior) => {
    changing.value = false;
    clearTimeout(swapTimer);
    if (!online || !control || paused || summary || document.hidden) return;
    const r = t.value;
    if (
      r.Phase === "propose" &&
      !r.Rejected &&
      r.Plan?.[r.Quest - 1] &&
      prior.length &&
      swapEvent.value === swapID(r) &&
      shownSwap !== swapEvent.value
    ) {
      shownSwap = swapEvent.value;
      changing.value = true;
      swapTimer = window.setTimeout(() => (changing.value = false), 3200);
    }
    if (!r.Spectating && r.Phase === "vote" && !r.Done && !panel.value)
      show("vote");
  },
  { immediate: true, flush: "post" },
);
onUnmounted(() => {
  clearTimeout(swapTimer);
  draft.value = [];
});
// Keep a tap on a disappearing recap from reaching the next decision.
const settling = ref(false);
watch(k, (phase, _, cleanup) => {
  settling.value = phase !== "lobby";
  const timer = window.setTimeout(() => (settling.value = false), 300);
  cleanup(() => clearTimeout(timer));
});

// After any recap and conversion, follow the seat ellipse, including the wrap.
watch(k, async (phase) => {
  if (phase !== "propose") return;
  await nextTick();
  const r = table.value;
  if (
    !r ||
    !grid.value ||
    k.value !== "propose" ||
    document.hidden ||
    handoff.value !== [r.ID, r.Game, r.Stage].join("/")
  )
    return;
  if (r.Me === r.Leader && haptic.value && supportsHaptic)
    navigator.vibrate(35);
  const crown = grid.value.querySelector(".chief");
  if (!crown || less.value) return;
  const { clientWidth: w, clientHeight: h } = grid.value;
  const angle = (2 * Math.PI) / seats.value;
  const end = angle * (r.Leader - 1);
  draw(
    crown,
    Array.from({ length: 13 }, (_, i) => {
      const a = end - angle * (1 - i / 12);
      const x = 0.41 * w * (Math.sin(a) - Math.sin(end));
      const y = 0.4 * h * (Math.cos(end) - Math.cos(a));
      return {
        transform:
          "translate(" +
          x +
          "px," +
          y +
          "px) scale(" +
          (1 + 0.25 * Math.sin((Math.PI * i) / 12)) +
          ")",
      };
    }),
    1200,
  );
});

const journeyTitle = computed(
  () =>
    (
      ({
        lobby: "等待入座",
        deal: "确认身份",
        early: "回合确认",
        vote: "组队表决",
        mission: "执行任务",
        propose: "队长组队",
        read: "女神传递",
        lady: "女神查验",
        kill: t.value.EarlyUsed
          ? "提前刺杀"
          : t.value.Attempts?.length
            ? "追猎 · " + heading.value
            : "终局刺杀",
        result: "本局结算",
        swap: "双兰换阵",
        ballot: "表决结果",
        quest: "任务结果",
      }) as Record<string, string>
    )[k.value],
);

const mayReveal = computed(
  () => !guest.value || (t.value.Control && !t.value.Paused),
);
const strike = ref(false);
watch(
  () => t.value.Phase,
  (phase, prior, cleanup) => {
    if (
      prior !== "kill" ||
      phase !== "result" ||
      !t.value.Target ||
      !t.value.Control ||
      !mayReveal.value ||
      less.value ||
      document.hidden
    )
      return;
    strike.value = true;
    const done = () => {
      strike.value = false;
    };
    const timeout = setTimeout(done, 2950);
    document.addEventListener("visibilitychange", done);
    cleanup(() => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", done);
      done();
    });
  },
);
</script>
<template>
  <div
    id="citadel"
    class="world game boardWrap"
    :class="[
      'p-' + now,
      'scene-' + now,
      {
        still: less,
        dense: seats >= 9,
        private: ritual,
        lakeside: lakeTable && !ritual && trackVisible,
        'scene-result': finished,
      },
    ]"
  >
    <Scenery />
    <header v-if="!ritual" :inert="strike">
      <button
        v-if="trackVisible && !lakeTable && !guest"
        class="moon-score"
        aria-label="圆桌规则"
        @click="show('rules')"
      >
        <span class="blue">蓝 {{ s.blue }}</span> ✦
        <span class="red">{{ s.red }} 红</span>
      </button>
      <HouseMark v-else @click="show('rules')" aria-label="圆桌规则" />
      <nav>
        <button
          v-if="(lobby || guest) && t.Control"
          :aria-label="guest ? '退出观战' : '返回大厅'"
          @click="emit('leave')"
        >
          <DoorOpen />{{ guest ? "退出观战" : "大厅" }}
        </button>
        <template v-if="!guest && !lobby">
          <button
            v-for="title in ['身份', '我的身份']"
            :key="title"
            :class="[title === '身份' ? 'mobile' : 'wide', 'identity']"
            :disabled="blocked || busy"
            @pointerdown="hold"
            @click.prevent="peek"
            @contextmenu.prevent
          >
            <ShieldHalf />{{ title }}
          </button>
        </template>
        <button
          v-if="guest"
          aria-label="上帝"
          :disabled="blocked"
          @click="show('roster')"
        >
          <ShieldHalf />
        </button>
        <button v-if="canListen" aria-label="语音主持" @click="show('audio')">
          <component :is="sound.enabled ? Volume2 : VolumeX" /><span>逐风</span>
        </button>
        <button aria-label="投票记录" @click="show('history')">
          <Clock /><span>记录</span>
        </button>
        <button v-if="!guest" aria-label="房间管理" @click="show('menu')">
          <Ellipsis /><span>房间管理</span>
        </button>
      </nav>
    </header>
    <main
      v-if="!ritual"
      :inert="strike || settling"
      :class="{ board: !finished }"
      :key="k"
    >
      <Endgame
        v-if="finished && mayReveal"
        :table="t"
        @player="emit('player', $event)"
      />
      <template v-else>
        <section class="rail">
          <div v-if="lobby" class="eyebrow">
            <button
              class="room-code"
              @click="
                guest
                  ? show('rules')
                  : canInvite && !s.locked && occupied < seats
                    ? show('invite')
                    : show('menu')
              "
            >
              <span v-if="s.locked && !guest">已锁房</span
              ><LockKeyhole v-else /><small v-if="!guest">{{ t.Code }}</small
              ><span v-else>只读观战</span><ChevronRight />
            </button>
            <button
              @click="show('spectators')"
              :aria-label="'观战 ' + (t.Spectators?.length || 0) + ' 人'"
            >
              <Eye />{{
                t.WatchEnabled
                  ? "观战 " +
                    (t.Spectators?.length || 0) +
                    "/" +
                    limits.Watchers
                  : "观战 0 人"
              }}
            </button>
          </div>
          <template v-else-if="trackVisible">
            <div
              class="eyebrow"
              :class="lakeTable ? 'lake-score' : 'moon-only'"
            >
              <span class="task-counter">任务 {{ q }} / 5</span
              ><span>蓝 {{ s.blue }}</span> <span>红 {{ s.red }}</span>
            </div>
            <div class="track">
              <button
                v-for="(cnt, i) in sizes"
                :key="i"
                :class="[
                  { now: i === q - 1 },
                  resultAt(i + 1) === undefined
                    ? ''
                    : resultAt(i + 1)
                      ? '蓝'
                      : '红',
                ]"
                @click="show('history')"
                :aria-label="
                  '任务 ' +
                  (i + 1) +
                  ' · ' +
                  cnt +
                  ' 人' +
                  (s.plan[i] ? ' · 换阵' : '') +
                  (resultAt(i + 1) === undefined
                    ? ''
                    : resultAt(i + 1)
                      ? ' · 成功'
                      : ' · 失败')
                "
              >
                <b
                  ><component
                    v-if="resultAt(i + 1) !== undefined"
                    :is="resultAt(i + 1) ? Check : X"
                  /><template v-else>{{
                    lakeTable ? i + 1 : ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ"][i]
                  }}</template></b
                ><small>{{ cnt }} 人 <em v-if="s.plan[i]">换阵</em></small>
              </button>
            </div>
          </template>
          <h2 v-if="lobby" class="moon-only">等待入座</h2>
        </section>
        <div
          v-if="k === 'swap'"
          class="cross twins"
          :class="{ queued: swapCue === 'queued' }"
        >
          <Medallion role="蓝兰斯洛特" /><Medallion
            role="红兰斯洛特"
          /><ArrowLeftRight />
        </div>
        <div v-if="k === 'quest'" class="reckon">
          <Relic
            v-for="n in need"
            :key="n"
            :style="{ '--n': n }"
            :kind="n > need - (last?.fails || 0) ? 'bad' : 'ok'"
            :size="64"
          />
        </div>
        <div
          v-if="k === 'early' || k === 'read'"
          class="sigil"
          :class="{ pool: k === 'read' }"
        >
          <Ornament v-if="k === 'early'" kind="dial" /><Relic
            :kind="icon"
            :size="87"
          />
        </div>
        <div
          v-if="['swap', 'quest', 'early', 'read'].includes(k)"
          class="spell special"
        >
          <h2
            class="sceneTitle"
            :class="k === 'quest' ? (last?.success ? 'blue' : 'red') : ''"
          >
            {{ k === "swap" ? journeyTitle : heading }}
          </h2>
          <p
            v-if="!confirming"
            class="sub"
            :class="{ transfer: k === 'read' }"
            role="status"
          >
            {{
              k === "swap"
                ? "第 " + q + " 次任务前 · 两位兰斯洛特交换阵营"
                : line
            }}
          </p>
          <div v-if="k === 'read' && t.Reader && t.Lady" class="transfer-pair">
            <span
              ><b>{{ t.Reader }}</b
              >{{ t.Members[t.Reader - 1]?.Name }} · 查验者</span
            >
            <span aria-hidden="true">→</span>
            <span
              ><b>{{ t.Lady }}</b
              >{{ t.Members[t.Lady - 1]?.Name }} · 新持有人</span
            >
            <small
              >等待 {{ label(t.Reader) }} 私下确认
              {{ connectionLabel(t.Reader) }}</small
            >
          </div>
          <div v-if="k === 'quest'" class="score">
            <span class="blue">蓝方 {{ s.blue }}</span> ✦
            <span class="red">{{ s.red }} 红方</span>
          </div>
          <ConfirmationProgress v-else-if="confirming" :table="t" />
        </div>
        <template v-else>
          <h1 :class="{ roomTitle: lobby }">
            {{
              t.Paused
                ? "对局暂停"
                : lobby
                  ? t.Title || "月下圆桌"
                  : k === "ballot"
                    ? heading
                    : journeyTitle
            }}
          </h1>
          <ConfirmationProgress
            v-if="progress"
            :table="t"
            :class="{ highlight: waitTime >= 20 }"
            on-dial
          />
          <p v-else class="sub phaseHelp">
            <template v-if="lobby"
              >{{ seats }} 人局 · {{ extensions }}</template
            >
            <template v-else-if="actor && (k !== 'propose' || observer)"
              >{{ observer || guest ? "等待" : "轮到你 · " }} {{ label(actor) }}
              {{ k === "kill" ? "刺杀" : k === "lady" ? "查验" : "组队" }}
              {{ connectionLabel(actor) }}
              <small v-if="k === 'kill' && t.Attempts?.length">
                · 已排除 {{ t.Attempts.join("、") }} 号</small
              ></template
            >
            <template v-else-if="guest">只读观战 · {{ heading }}</template>
            <template v-else-if="k === 'propose' || k === 'vote'"
              >{{ lead }} 号队长 {{ t.Members[lead - 1]?.Name }} · 任务
              {{ q }} · 第 {{ attempt }} 次提案</template
            >

            <template v-else-if="k === 'ballot'"
              >{{ lead }} 号提案 · {{ line
              }}<template v-if="!last?.pass && t.Phase === 'propose'">
                · {{ last?.yes.length === last?.no.length ? "平票否决 · " : ""
                }}{{ t.Leader }} 号接任队长</template
              >
              <template v-else-if="t.Config.Lady && holder">
                · 女神 {{ label(holder) }}</template
              ></template
            >
            <template v-else-if="k === 'mission'"
              >{{ list(s.team) }} 出征 · 只公布合计</template
            >
            <template v-else>{{ heading }}</template>
          </p>
          <div
            ref="grid"
            class="orbit seats"
            :class="{
              kill: k === 'kill',
              lady: k === 'lady',
              wait: lobby || progress,
              balloting: submittingStage,
              team: k === 'propose',
            }"
          >
            <div
              class="glass wheel"
              :data-loaded="!!dialSrc"
              :style="{ '--dial': 'url(' + (dialSrc || preview) + ')' }"
            ></div>
            <Ornament kind="dial" />
            <div class="heart spell">
              <Relic :kind="waiting ? 'mask' : icon" :size="44" />
              <h2
                :class="
                  k === 'propose' && picking ? 'captain-note' : 'moon-only'
                "
              >
                {{ heading }}
              </h2>
              <template v-if="lobby"
                ><strong>{{ occupied }} / {{ seats }}</strong
                ><small>{{
                  doneCount === seats ? "全员就绪" : doneCount + " 人准备"
                }}</small></template
              >
              <template v-else-if="k === 'propose' && picking"
                ><strong>{{ picks.length }} / {{ need }}</strong
                ><small>点座号选人</small></template
              >
              <template v-else-if="k === 'ballot'"
                ><strong>{{ last?.yes.length }} : {{ last?.no.length }}</strong
                ><small>赞成 / 反对</small></template
              >
              <template v-else-if="(k === 'lady' || k === 'kill') && picking"
                ><strong>{{
                  picks.length ? picks[0] + " 号" : "选择目标"
                }}</strong
                ><small>{{
                  picks.length
                    ? t.Members[picks[0] - 1]?.Name
                    : k === "lady"
                      ? "查验与传递"
                      : "寻找梅林"
                }}</small></template
              >
              <template v-else
                ><strong class="heart-title">{{ heading }}</strong
                ><small>{{ line }}</small></template
              >
            </div>
            <button
              v-for="n in seats"
              :key="n"
              class="orbit-seat chair"
              :class="{
                captain: k === 'propose' && n === lead,
                vacant: vacant(n),
                away: !!connectionLabel(n),
                reconnecting: n === me && !connected,
                prepared: seatCheck(n) === true,
                overdue:
                  waitTime >= 10 && (seatCheck(n) === false || actor === n),
                picked: active.includes(n),
                self: n === me,
                excluded: picking && forbidden(n),
              }"
              :style="position(n, seats)"
              :disabled="
                guest ||
                (vacant(n) && !lobby) ||
                busy ||
                blocked ||
                changing ||
                (picking && forbidden(n))
              "
              @click="choose(n)"
              :aria-label="label(n)"
              :aria-description="description(n)"
              :aria-pressed="picking ? active.includes(n) : undefined"
            >
              <span class="token">
                {{ n }}
                <Relic
                  v-if="lead === n"
                  class="chief"
                  kind="crown"
                  :size="29"
                />
                <Relic
                  v-if="holder === n && !lobby"
                  class="lotus"
                  kind="lady"
                  :size="20"
                />
                <i
                  v-if="k === 'ballot'"
                  class="pin token-vote"
                  :class="{ nay: last?.no.includes(n) }"
                  ><component :is="last?.no.includes(n) ? X : Check"
                /></i>
                <i v-else-if="active.includes(n)" class="pin"
                  ><component
                    :is="k === 'kill' ? Crosshair : k === 'lady' ? Eye : Flag"
                /></i>
                <i
                  v-else-if="seatCheck(n) !== undefined"
                  class="pin ready-pin"
                  aria-hidden="true"
                >
                  <component :is="seatCheck(n) ? Check : Clock3" />
                </i>
                <i v-if="connectionLabel(n)" class="offline" aria-hidden="true"
                  ><component
                    :is="n === me && !connected ? RefreshCw : WifiOff"
                  /><template v-if="!progress">{{
                    connectionLabel(n)
                  }}</template></i
                >
              </span>
              <span class="who"
                >{{ t.Members[n - 1]?.Name || "空位"
                }}<em
                  v-if="n === me && (t.Members[n - 1]?.Name.length || 0) <= 2"
                >
                  · 我</em
                ><small v-if="seatStatus(n)" class="seat-status"
                  ><template v-if="progress && connectionLabel(n)"
                    >{{ connectionLabel(n) }} · </template
                  >{{ seatStatus(n) }}</small
                ></span
              >
            </button>
          </div>
        </template>
      </template>
      <div :inert="busy || !connected" class="bottom-controls">
        <p v-if="absence" class="seat-alert" role="status">
          <WifiOff :size="15" />{{ absence }}
        </p>
        <p
          v-else-if="k === 'propose' && picking && !lakeTable"
          class="team-summary"
        >
          {{
            picks.length
              ? "已选 " +
                list([...picks].sort((a, b) => a - b)) +
                " · 再点可取消"
              : "选择 " + need + " 人出征"
          }}
        </p>
        <div class="actions controls" :class="{ needsAction }">
          <button
            class="primary goldBtn cta"
            v-if="!t.Control"
            @click="
              emit(
                'ask',
                '在此页继续？',
                '接管后，原页面将停止操作并关闭身份牌。已提交的选择会保留。',
                'claim',
              )
            "
          >
            <span> 在此页接管 </span>
          </button>
          <button
            v-else-if="guest"
            class="primary goldBtn cta"
            :disabled="blocked"
            @click="show('roster')"
          >
            <span> <Eye :size="16" />只读 · 身份与进度 </span>
          </button>
          <button
            class="primary goldBtn cta"
            v-else-if="t.Paused"
            :disabled="!host || t.AdminPaused"
            @click="act('pause', { Value: false })"
          >
            <span>
              {{
                t.AdminPaused ? "管理员已暂停" : host ? "恢复对局" : "已暂停"
              }}
            </span>
          </button>
          <button v-else-if="sending" class="textaction" disabled role="status">
            {{ verifying ? "正在核对…" : "正在送达…" }}
          </button>
          <button
            v-else-if="waiting || observer"
            class="textaction"
            @click="show('history')"
          >
            查看记录
          </button>
          <template v-else-if="lobby">
            <button v-if="delayedDeal" class="textaction" @click="sync()">
              同步进度
            </button>
            <button v-if="hostPrimary" class="textaction" @click="toggleReady">
              <component :is="ready ? Undo2 : ShieldCheck" :size="16" />{{
                ready ? "取消准备" : "我已就绪"
              }}
            </button>
            <button
              v-else-if="!delayedDeal"
              class="textaction"
              @click="show('swap')"
            >
              <ArrowLeftRight :size="16" />调整座次
            </button>
            <button
              v-if="host && occupied < seats"
              :disabled="!s.locked && !canInvite"
              class="primary goldBtn cta"
              @click="s.locked ? act('lock', { Value: false }) : show('invite')"
            >
              <span>
                <Link2 :size="16" />{{ s.locked ? "解除锁定" : "邀请玩家" }}
              </span>
            </button>
            <button
              v-else-if="host && doneCount === seats"
              :disabled="t.Members.some((m) => !m.Online)"
              class="primary goldBtn cta"
              @click="act('start')"
            >
              <span> 开始发牌 </span>
            </button>
            <button v-else class="primary goldBtn cta" @click="toggleReady">
              <span>
                <component :is="ready ? Undo2 : ShieldCheck" :size="16" />{{
                  ready ? "取消准备" : "我已就绪"
                }}
              </span>
            </button>
          </template>
          <p
            v-else-if="picking && k === 'lady'"
            class="lake-prompt"
            role="status"
          >
            <Eye :size="17" /> 轮到你查验
          </p>
          <button
            v-else-if="privateKill"
            class="primary goldBtn cta"
            :disabled="busy || blocked"
            @click="privateView('hunt')"
          >
            <span
              ><Relic kind="blade" :size="20" />{{
                t.Attempts?.length ? "继续追猎" : "选择刺杀目标"
              }}</span
            >
          </button>
          <template v-else-if="picking">
            <button
              class="textaction"
              v-if="k === 'propose'"
              @click="picks = []"
              :disabled="!picks.length"
            >
              <RotateCcw :size="14" />重选
            </button>
            <button
              class="primary goldBtn cta"
              :class="{ danger: k === 'kill' }"
              :disabled="picks.length !== capacity"
              @click="confirmPick"
            >
              <span>
                <Relic v-if="k === 'kill'" kind="blade" :size="22" /><Flag
                  v-else
                  :size="16"
                />{{
                  k === "kill"
                    ? "锁定目标"
                    : picks.length === need
                      ? "核对名单"
                      : "还差 " + (need - picks.length) + " 人"
                }}<ChevronRight :size="15" />
              </span>
            </button>
          </template>
          <button
            class="primary goldBtn cta"
            v-else-if="k === 'vote'"
            @click="show('vote')"
          >
            <span> <Relic kind="flag" :size="23" />继续表决 </span>
          </button>
          <template v-else-if="recap">
            <button class="textaction" @click="show('history')">看记录</button>
            <button
              class="textaction auto-next"
              @click="advance"
              aria-label="跳过回顾"
              :style="{ '--duration': recapDuration + 'ms' }"
            >
              即将进入{{ afterText }} <ChevronsRight :size="16" />
            </button>
          </template>
          <button
            class="primary goldBtn cta"
            v-else-if="k === 'mission'"
            @click="privateView('mission')"
          >
            <span> <Relic kind="mask" :size="23" />秘密出牌 </span>
          </button>
          <button
            class="primary goldBtn cta"
            v-else-if="k === 'read'"
            @click="privateView('read')"
          >
            <span><Eye :size="17" /> 翻开查验结果 </span>
          </button>
          <button
            class="primary goldBtn cta"
            v-else-if="k === 'deal'"
            @click="identity"
          >
            <span>查看身份牌</span>
          </button>
          <button
            class="primary goldBtn cta"
            v-else-if="k === 'early'"
            @click="identity"
          >
            <span> 查看身份并确认 </span>
          </button>
          <template v-else-if="k === 'swap'"
            ><button class="textaction" @click="identity">看身份</button
            ><button class="primary goldBtn cta" @click="changing = false">
              <span> 跳过换阵动画 </span>
            </button></template
          >
          <template v-else-if="finished">
            <button class="textaction" @click="show('history')">
              <ScrollText />查看战报
            </button>
            <button
              v-if="host"
              class="primary goldBtn cta replay"
              :disabled="!canRedeal"
              @click="act('rematch')"
            >
              <span
                ><Swords />{{
                  missingSeats
                    ? "等待补位"
                    : nextOffline.length
                      ? "等待上线"
                      : nextWaiting.length
                        ? "等待准备"
                        : "再来一局"
                }}</span
              >
            </button>
            <button
              v-else
              class="primary goldBtn cta replay"
              :disabled="blocked || busy"
              @click="act('nextReady', { Value: !t.Members[me - 1].NextReady })"
            >
              <span
                ><Swords />{{
                  t.Members[me - 1].NextReady ? "已准备 · 取消" : "再来一局"
                }}</span
              >
            </button>
          </template>
        </div>
        <div class="rematch-meta" v-if="finished && !guest && t.Control">
          <button
            class="next-status"
            aria-haspopup="dialog"
            @click="show('nextRoster')"
          >
            {{ nextPlayers.length - nextWaiting.length }} /
            {{ t.Config.N - 1 }} 已准备 · {{ nextHint }} ›
          </button>
          <button
            v-if="host"
            class="change-lineup"
            @click="
              emit('ask', '调整阵容与座次？', '全员返回等待圆桌。', 'again')
            "
          >
            调整阵容与座次
          </button>
        </div>
        <p v-else-if="!finished" class="helper" aria-live="polite">
          <button
            class="swap-hint"
            v-if="lobby && seatRequest"
            @click="show('swap')"
          >
            {{
              seatRequest.To === me
                ? seatRequest.From + " 号邀请你换座 · 查看"
                : "等待 " + seatRequest.To + " 号换座回应 · 查看"
            }}
          </button>
          <button
            v-else-if="
              lobby &&
              host &&
              !seatAlert &&
              audioStatus &&
              (!soundReady || doneCount === seats)
            "
            @click="sound.failure ? retryAudio() : show('audio')"
          >
            {{ audioStatus }}
          </button>
          <span
            class="voice-line"
            v-else-if="
              !lobby &&
              canListen &&
              !needsAction &&
              !blocked &&
              sound.playing &&
              !sound.sample &&
              sound.line
            "
            ><AudioLines />{{ sound.line }}</span
          >
          <template v-else>{{ helper }}</template>
        </p>
      </div>
      <p class="handoffHint" v-if="!guest && t.CanInherit && t.Control">
        房主已离线，可接管房间或继续等待
      </p>
    </main>
    <footer v-if="!ritual" :inert="busy || !connected || strike">
      <button
        v-if="!lobby"
        @click="show('spectators')"
        :aria-label="'观战 ' + (t.Spectators?.length || 0) + ' 人'"
      >
        <Eye />观战 {{ t.Spectators?.length || 0 }} 人
      </button>
      <button v-else-if="!guest" @click="emit('player', me)">
        <UsersRound />{{ me }} 号{{ host ? " · 房主" : "" }}
      </button>
      <button
        v-if="!guest && !lobby && !finished"
        @click="emit('player', me)"
        aria-label="我的公开记录"
      >
        <UsersRound />{{ me }} 号
      </button>
      <button
        v-if="
          !lakeTable &&
          holder &&
          !guest &&
          !lobby &&
          !finished &&
          !canListen &&
          !t.CanInherit &&
          t.Offer !== me
        "
        @click="emit('player', holder)"
      >
        <Relic kind="lady" :size="18" />女神 {{ holder }} 号
      </button>
      <button @click="show('rules')"><BookOpen />手册</button>
      <button v-if="guest" @click="show('history')"><Clock />公开记录</button>
      <button v-if="canListen" @click="replayHost">
        <component :is="sound.playing ? AudioLines : Mic" />{{
          sound.playing ? "停止" : "主持"
        }}
      </button>
      <button
        v-if="!guest && t.Control && t.Offer === me"
        @click="act('accept')"
      >
        <Crown />接受房主
      </button>
      <button
        v-else-if="!guest && t.Control && t.CanInherit"
        @click="act('inherit')"
      >
        <Crown />接管房间
      </button>
    </footer>
    <template v-else>
      <header>
        <HouseMark @click="show('menu')" aria-label="房间" />
        <nav>
          <button @click="show('spectators')">
            <Eye />观战 {{ t.Spectators?.length || 0 }} 人
          </button>
          <button v-if="canListen" aria-label="静音" @click="mute">
            <component :is="sound.enabled ? Volume2 : VolumeX" />
          </button>
        </nav>
      </header>
      <main class="ritual dawn">
        <div class="eyebrow">仅自己可见 · {{ label(me) }}</div>
        <button class="cardBack back" @click="identity">
          <div class="sigil">
            <Ornament kind="dial" /><Relic kind="mask" :size="80" />
          </div>
          <b>查看身份牌</b>
        </button>
        <small class="helper">请遮住屏幕，独自查看并确认</small>
        <ConfirmationProgress v-if="confirming" :table="t" />
        <small
          v-if="host && pendingDelivery.length"
          class="helper"
          role="status"
          >正在同步 {{ pendingDelivery.join("、") }} 号位</small
        >
      </main>
    </template>
    <div v-if="strike && finished && mayReveal" class="finale" role="status">
      <div class="strike">
        <Relic kind="blade" :size="95" /><Medallion :role="role(t.Target)" />
      </div>
      <h1>
        {{
          t.Attempts && t.Attempts.length > 1
            ? "第 " + t.Attempts.length + " 刀找到梅林"
            : role(t.Target) === "梅林"
              ? "命中梅林"
              : "刺杀落空"
        }}
      </h1>
      <p class="sub">{{ label(t.Target) }} · {{ role(t.Target) }}</p>
      <p
        v-if="t.Config.Hunt === 'continuous' && (t.Attempts?.length || 0) > 1"
        class="sub"
      >
        首刀未中 · 蓝方胜利不变
      </p>
      <button class="textaction" @click="strike = false">
        <ChevronsRight />查看结算
      </button>
    </div>
  </div>
</template>
