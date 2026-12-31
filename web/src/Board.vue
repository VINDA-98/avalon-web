<script setup lang="ts">
import { limits } from "./client";
import { ref, computed, watch, onUnmounted } from "vue";
import {
  table,
  host,
  act,
  peek as privateView,
  cover,
  toast,
  show,
  busy,
  canInvite,
  sending,
  verifying,
  connected,
  panel,
  name as label,
} from "./client";
import { draw } from "./ux";
import { publicBoard, recap, advance, swapEvent, swapID } from "./round";
import {
  Flag,
  Waves,
  Plus,
  Trophy,
  ArrowLeftRight,
  KeyRound,
  LockKeyhole,
  ScrollText,
  Crosshair,
} from "lucide-vue-next";
import { dark } from "./ux";
import { portraits } from "./artwork";
import preview from "./table-preview.webp";

import Relic from "./Relic.vue";
import { roundArt } from "./artwork";
import {
  opening,
  mute,
  openingLabels,
  canListen,
  audioStatus,
  startReady,
  retryAudio,
  swapCue,
} from "./audio";
import {
  LogOut,
  WifiOff,
  ShieldCheck,
  ChevronLeft,
  ChevronsRight,
  Eye,
  BookOpen,
  RotateCcw,
  AudioLines,
} from "lucide-vue-next";
import { less } from "./ux";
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
    [c.Twins ? "双兰" : "", c.Lady ? "女神" : "", c.Early ? "提前刺杀" : ""]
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
  () => !blocked.value && actor.value === me.value && k.value !== "read",
);
const observer = computed(
  () =>
    (!!actor.value && actor.value !== me.value) ||
    (k.value === "mission" && !s.value.team.includes(me.value)),
);
const lastRejection = computed(() =>
  finished.value && t.value.Rejected === 5
    ? t.value.History?.at(-1)
    : undefined,
);
const waiting = computed(() => !recap.value && t.value.Done);
const capacity = computed(() => (k.value === "propose" ? need.value : 1));
const picks = draft;
watch(
  () => [t.value.Stage, t.value.Control, t.value.Done].join(":"),
  () => {
    picks.value = [];
  },
);
const active = computed(() =>
  recap.value
    ? last.value!.team
    : ["vote", "mission"].includes(k.value)
      ? s.value.team
      : picks.value,
);
const doneCount = computed(() => s.value.people.filter((p) => p.ready).length);
const ready = computed(() => t.value.Members[me.value - 1].Ready);
const seatAlert = computed(() => {
  if (!lobby.value || !host.value || !t.value.Control) return "";
  const left = t.value.Members.flatMap((p, i) => (p.Left ? [i + 1] : []));
  const absent = t.value.Members.flatMap((p, i) =>
    !p.Online && !p.Left ? [i + 1] : [],
  );
  if (left.length) return list(left) + " 已退出 · 可移除或找回";
  if (absent.length) return list(absent) + " 暂时离线";
  const missing = t.value.Members.flatMap((p, i) => (!p.Ready ? [i + 1] : []));
  return t.value.Members.length === seats.value &&
    missing.length <= 2 &&
    missing.length
    ? list(missing) + " 尚未准备"
    : "";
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
  if (waiting.value)
    return k.value === "vote"
      ? "已表决"
      : k.value === "mission"
        ? "已出牌"
        : "已确认";
  switch (k.value) {
    case "lobby":
      return s.value.people.length === seats.value
        ? "全员入座"
        : "等候朋友入座";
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
      return t.value.EarlyUsed ? "刺杀已发动" : "终局刺杀";
    case "early":
      return "回合确认";
    case "result":
      return t.value.Winner + "方获胜";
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
  if (!s.value.people[n - 1]) {
    if (canInvite.value) show("invite");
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
        result: "查看结算",
        kill: "进入刺杀",
        lady: "湖中女神",
        early: "回合确认",
      }) as Record<string, string>
    )[t.value.Phase] || "下一次任务",
);
const line = computed(() => {
  const r = t.value;
  if (!r.Control) return "当前仅可旁观";
  if (r.Paused) return r.AdminPaused ? "等待管理员恢复" : "等待房主恢复";
  if (sending.value) return "请勿重复提交";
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
      return r.Members.length < seats.value
        ? r.Members.length + " / " + seats.value + " 入座"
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
      return observer.value
        ? r.Reader + " 号 → " + r.Lady + " 号"
        : "请私下查看结果";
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
  if (waiting.value) return "正在等待其他玩家";
  if (seatAlert.value) return seatAlert.value;
  switch (k.value) {
    case "lobby":
      return r.Locked
        ? "已锁房 · 仅原玩家可找回座位"
        : r.Members.length === seats.value
          ? "点座号看详情 · " + r.Host + " 号房主"
          : host.value
            ? "点空位邀请朋友，按现实座次入座"
            : "你的座号是 " + r.Me + " 号 · 等待朋友入座";
    case "deal":
      return "点开身份牌，查看本人和开局信息";
    case "propose":
      if (r.Rejected === 4) return "最后一次提案 · 再次否决，红方获胜";
      return picking.value
        ? "点座号选人，再点取消 · 选满后核对名单"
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
      return "已持有过女神的座位不可再选";
    case "read":
      return "新持有者 " + r.Lady + " 号 · 仅 " + r.Reader + " 号可看结果";
    case "early":
      return "所有玩家请打开身份页完成确认";
    case "swap":
      return "不公开座号 · 请在身份牌查看当前阵营";
    case "kill":
      return "讨论后选定一人，确认后立即结算";
    case "result":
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
let suppressClick = 0;
function hold(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary || busy.value || blocked.value) return;
  const trigger = e.currentTarget as HTMLButtonElement;
  trigger.setPointerCapture?.(e.pointerId);
  const phase = t.value.Stage;
  let showing = false;
  const delay = window.setTimeout(() => {
    if (
      !trigger.isConnected ||
      phase !== table.value?.Stage ||
      document.hidden ||
      !!panel.value ||
      busy.value ||
      blocked.value
    )
      return;
    showing = true;
    identity();
  }, 245);
  const finish = (up: Event) => {
    if (up instanceof PointerEvent && up.pointerId !== e.pointerId) return;
    clearTimeout(delay);
    window.removeEventListener("pointerup", finish, true);
    window.removeEventListener("pointercancel", finish, true);
    window.removeEventListener("blur", finish, false);
    if (showing) {
      suppressClick = performance.now() + 360;
      cover();
    }
  };
  window.addEventListener("pointerup", finish, true);
  window.addEventListener("pointercancel", finish, true);
  window.addEventListener("blur", finish, false);
}
function peek() {
  if (performance.now() > suppressClick) identity();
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
const now = computed(() => (opening.value >= 0 ? "night" : k.value));
const attempt = computed(() =>
  recap.value ? last.value?.attempt || 1 : t.value.Rejected + 1,
);
const icon = computed(
  () =>
    (
      ({
        lobby: "crown",
        propose: "crown",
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
const ritual = computed(
  () => !guest.value && !blocked.value && k.value === "deal" && !waiting.value,
);
function thread(n: number) {
  const t = ((n - 1) * 2 * Math.PI) / seats.value,
    x = Math.sin(t),
    y = -Math.cos(t);
  return (
    "M" +
    (50 + 38 * x) +
    " " +
    (49 + 37 * y) +
    " L" +
    (50 + 23 * x) +
    " " +
    (49 + 23 * y)
  );
}
function position(n: number) {
  const a = ((n - 1) * 2 * Math.PI) / seats.value;
  return {
    left: 50 + Math.sin(a) * 42 + "%",
    top: 49 - Math.cos(a) * 40 + "%",
  };
}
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
  ],
  ([stage, control, paused, summary], prior) => {
    changing.value = false;
    clearTimeout(swapTimer);
    if (!control || paused || summary || document.hidden) return;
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
        kill: t.value.EarlyUsed ? "提前刺杀" : "终局刺杀",
        result: "本局结算",
        swap: "双兰换阵",
        ballot: "表决结果",
        quest: "任务结果",
      }) as Record<string, string>
    )[k.value],
);
const portraitsSrc = portraits.src;
</script>
<template>
  <div
    id="citadel"
    class="game boardWrap"
    :class="['p-' + now, { still: less, day: !dark, dense: seats >= 9 }]"
  >
    <header :inert="ritual">
      <div class="wrap bar">
        <button
          v-if="(lobby || finished || guest) && t.Control"
          class="backHall"
          aria-label="返回大厅"
          @click="emit('leave')"
        >
          <ChevronLeft :size="19" />大厅
        </button>
        <button class="brand" @click="show('rules')" aria-label="圆桌规则">
          <svg
            viewBox="0 0 54 58"
            class="logo"
            fill="none"
            stroke="currentColor"
            stroke-linejoin="round"
          >
            <path
              d="M27 2 32 13 48 8 46 24 40 41 27 54 14 41 8 24 6 8 22 13Z"
              stroke-width="1.5"
            />
            <path d="M12 15 19 19 27 10 35 19 42 15 40 24 27 45 14 24Z" />
            <path d="M17 34 27 12 37 34 27 27Z" fill="currentColor" />
            <path d="m24 34 3 7 3-7-3-3Z" fill="currentColor" /></svg
          ><span>阿瓦隆<small>AVALON</small></span>
        </button>
        <span class="spacer"></span>
        <button
          class="tool"
          v-if="guest"
          aria-label="上帝"
          :disabled="blocked"
          @click="show('roster')"
        >
          <ShieldHalf :size="19" />
        </button>
        <button
          v-if="canListen"
          class="tool"
          aria-label="语音主持"
          @click="show('audio')"
        >
          <component :is="sound.enabled ? Volume2 : VolumeX" :size="20" />
        </button>
        <button aria-label="投票记录" class="tool" @click="show('history')">
          <Clock :size="20" />
        </button>
        <button
          v-if="guest"
          class="tool"
          aria-label="圆桌手册"
          @click="show('rules')"
        >
          <BookOpen :size="20" />
        </button>
        <button v-else class="tool" aria-label="房间管理" @click="show('menu')">
          <Ellipsis :size="22" />
        </button>
      </div>
    </header>
    <main class="wrap gamewrap enter" :inert="ritual">
      <div class="gamehead">
        <button
          class="text room-code"
          @click="
            guest
              ? show('rules')
              : canInvite && lobby && !s.locked && s.people.length < seats
                ? show('invite')
                : show('menu')
          "
        >
          <LockKeyhole :size="14" /><span>{{ t.Title || "圆桌" }}</span
          ><small v-if="!guest"> · {{ t.Code }}</small
          ><ChevronRight :size="14" />
        </button>
        <button
          class="eye"
          @click="show('spectators')"
          :aria-label="'观战 ' + (t.Spectators?.length || 0) + ' 人'"
        >
          <Eye :size="16" />{{
            t.WatchEnabled
              ? "观战 " + (t.Spectators?.length || 0) + "/" + limits.Watchers
              : "观战关闭"
          }}
        </button>
      </div>
      <div class="gamegrid">
        <section class="rail">
          <div class="eyebrow">
            {{ guest ? "只读观战 · " : ""
            }}{{ lobby ? "等待开局" : !q ? "发牌中" : "任务 " + q + " / 5"
            }}<span v-if="q">蓝 {{ s.blue }} · 红 {{ s.red }}</span>
          </div>
          <h2 :key="now">{{ t.Paused ? "对局暂停" : journeyTitle }}</h2>
          <p v-if="!lobby" class="phaseHelp">
            {{
              guest
                ? "只读观战"
                : k === "propose" || k === "vote"
                  ? lead + " 号队长 · 第 " + attempt + " 次提案"
                  : k === "kill"
                    ? (t.EarlyUsed ? "一击定胜负" : "最后一击") +
                      " · " +
                      t.Assailant +
                      " 号执行"
                    : heading
            }}<span v-if="holder && q"> · {{ holder }} 号女神</span>
          </p>
          <div class="journey" v-if="!lobby && k !== 'deal'">
            <div
              v-for="(cnt, i) in sizes"
              :class="{ current: i === q - 1 && !finished }"
            >
              <b
                :class="
                  resultAt(i + 1) === undefined
                    ? ''
                    : resultAt(i + 1)
                      ? 'won'
                      : 'lost'
                "
                >{{
                  resultAt(i + 1) === undefined
                    ? i + 1
                    : resultAt(i + 1)
                      ? "✓"
                      : "×"
                }}</b><small>{{ cnt }} 人</small
              ><small
                v-if="t.Config.Twins && s.plan.length"
                :class="{ gold: s.plan[i] }"
                >{{ s.plan[i] ? "转换" : "不变" }}</small
              >
            </div>
          </div>
          <div v-else-if="lobby" class="waitnote">
            {{ seats }} 人局 · {{ extensions }}<br />已入座
            {{ t.Members.length }} 人 · {{ doneCount }} 人准备
          </div>
          <div class="deskinfo">
            <button
              class="outline"
              v-if="!guest && !lobby && !finished"
              :disabled="blocked || busy"
              @pointerdown="hold"
              @click.prevent="peek"
              @contextmenu.prevent
            >
              <ShieldHalf :size="19" />我的身份
            </button>
            <button class="text" @click="show('rules')">
              <BookOpen :size="17" />手册
            </button>
          </div>
        </section>
        <section class="tablecol">
          <button
            class="mobile identity"
            v-if="!guest && !lobby && !finished"
            :disabled="blocked || busy"
            @pointerdown="hold"
            @click.prevent="peek"
            @contextmenu.prevent
          >
            <ShieldHalf :size="17" />身份
          </button>
          <div
            v-if="finished && (!guest || (t.Control && !t.Paused))"
            class="special endgame"
          >
            <div class="victorylight"></div>
            <Trophy class="ico" :size="48" />
            <h2>{{ heading }}</h2>
            <p>{{ t.Reason }} · {{ line }}</p>
            <button
              v-if="lastRejection"
              class="last-decision"
              @click="show('latest')"
            >
              末次表决 · {{ lastRejection.Yes?.length || 0 }} 赞成
              {{ lastRejection.No?.length || 0 }} 反对
              <ChevronRight :size="14" />
            </button>
            <div class="reveal">
              <button
                v-for="(m, i) in t.Members"
                :style="{ '--i': i }"
                :disabled="guest"
                @click="emit('player', i + 1)"
              >
                <b>{{ i + 1 }} · {{ m.Name }}</b
                ><small :class="red(i + 1) ? 'red' : 'blue'"
                  >{{ role(i + 1) }} · {{ m.Color }}方</small
                >
              </button>
            </div>
          </div>
          <div v-else-if="k === 'swap'" class="special">
            <div class="twins" :class="{ queued: swapCue === 'queued' }">
              <span
                v-for="j in [0, 1]"
                class="portrait"
                :style="{
                  backgroundImage: 'url(' + portraitsSrc + ')',
                  backgroundSize: '200% 400%',
                  backgroundPosition: j ? '0% 100%' : '0% 66.6667%',
                }"
                ><ArrowLeftRight v-if="!j" :size="26"
              /></span>
            </div>
            <h2>双兰转换阵营</h2>
            <p>身份牌不变，当前阵营已更新。</p>
          </div>
          <div
            v-else
            ref="grid"
            class="roundtable seats"
            :class="{ targeting: k === 'kill' }"
          >
            <div
              class="wheel"
              :data-loaded="!!dialSrc"
              :style="{ '--dial': 'url(' + (dialSrc || preview) + ')' }"
            ></div>
            <svg
              v-if="['propose', 'vote', 'ballot', 'mission'].includes(k)"
              viewBox="0 0 100 100"
              class="threads"
              aria-hidden="true"
            >
              <path
                v-for="n in active"
                :key="n"
                :d="thread(n)"
                pathLength="100"
              />
            </svg>
            <div class="orbit" aria-hidden="true"><b></b><b></b></div>
            <div class="middle spell" :key="k + t.Stage">
              <span v-if="recap" class="burst"></span>
              <Relic
                v-if="waiting && ['vote', 'mission'].includes(k)"
                kind="mask"
                class="seal-pulse"
                :size="34"
              /><ScrollText v-else-if="k === 'vote'" :size="33" /><KeyRound
                v-else-if="k === 'mission'"
                :size="34"
              /><Relic v-else :kind="icon" :size="39" />
              <h2>{{ heading }}</h2>
              <small>{{ line }}</small>
            </div>
            <button
              v-for="n in seats"
              :key="n"
              class="seat chair"
              :class="{
                vacant: !t.Members[n - 1],
                away: t.Members[n - 1]?.Online === false,
                pick: active.includes(n),
                captain: lead === n,
                own: n === me,
                deny: k === 'ballot' && last?.no.includes(n),
                excluded: k === 'lady' && forbidden(n),
              }"
              :style="position(n)"
              :disabled="
                guest ||
                (!t.Members[n - 1] && !canInvite) ||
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
              <span class="num token" :key="t.Members[n - 1]?.Avatar ?? -1"
                ><Plus v-if="!t.Members[n - 1]" :size="18" /><template v-else>{{
                  n
                }}</template>
                <span v-if="n === me" class="self-mark" aria-hidden="true"
                  >我</span
                >
                <Crown
                  v-if="lead === n && !lobby"
                  class="coronet"
                  fill="#b27d30"
                  :size="22"
                />
                <Flag
                  v-if="active.includes(n) && !['lady', 'kill'].includes(k)"
                  class="flag"
                  fill="#bd8136"
                  :size="16"
                />
                <Crosshair
                  v-if="k === 'kill' && active.includes(n)"
                  class="sight"
                  :stroke-width="1"
                />
                <Waves v-if="holder === n" class="drop" :size="17" />
                <span
                  v-if="t.Members[n - 1]?.Online === false"
                  class="away-mark"
                  :aria-label="t.Members[n - 1]?.Left ? '已退出' : '暂时离线'"
                  ><WifiOff :size="12"
                /></span>
                <span
                  v-else-if="lobby && t.Members[n - 1]?.Ready"
                  class="insignia"
                  ><ShieldCheck :size="13"
                /></span>
                <span
                  class="insignia token-vote"
                  v-if="k === 'ballot'"
                  :class="{ nay: last?.no.includes(n) }"
                  ><component :is="last?.no.includes(n) ? X : Check" :size="13"
                /></span> </span
              ><span class="name"
                >{{ t.Members[n - 1]?.Name || "空位"
                }}<b
                  v-if="
                    lobby &&
                    lead === n &&
                    (t.Members[n - 1]?.Name.length || 0) <= 2
                  "
                >
                  · 房主</b
                ></span
              >
            </button>
          </div>
          <footer :inert="busy || !connected">
            <p class="helper" aria-live="polite">
              <button
                v-if="
                  lobby &&
                  host &&
                  !seatAlert &&
                  audioStatus &&
                  (!startReady || doneCount === seats)
                "
                @click="sound.failure ? retryAudio() : show('audio')"
              >
                {{ audioStatus }}
              </button>
              <template v-else>{{ helper }}</template>
            </p>
            <div class="controls actionzone" :class="{ needsAction }">
              <button
                class="primary goldBtn"
                v-if="!t.Control"
                @click="
                  emit(
                    'ask',
                    '在此页继续？',
                    '接管后，原页面将停止操作并盖上身份。已提交的选择会保留。',
                    'claim',
                  )
                "
              >
                在此页接管
              </button>
              <button
                v-else-if="guest"
                class="primary goldBtn"
                :disabled="blocked"
                @click="show('roster')"
              >
                <Eye :size="16" />只读 · 身份与进度
              </button>
              <button
                class="primary goldBtn"
                v-else-if="t.Paused"
                :disabled="!host || t.AdminPaused"
                @click="act('pause', { Value: false })"
              >
                {{
                  t.AdminPaused ? "管理员已暂停" : host ? "恢复对局" : "已暂停"
                }}
              </button>
              <button
                v-else-if="sending"
                class="outline mutedAction"
                disabled
                role="status"
              >
                {{ verifying ? "正在核对…" : "正在送达…" }}
              </button>
              <button
                v-else-if="waiting || observer"
                class="outline mutedAction"
                @click="show('history')"
              >
                查看记录
              </button>
              <template v-else-if="lobby">
                <button
                  v-if="host"
                  class="outline mutedAction"
                  :disabled="s.people.length < 2"
                  @click="show('swap')"
                >
                  <ArrowLeftRight :size="16" />调整座次
                </button>
                <button
                  v-if="host && s.people.length < seats"
                  :disabled="!s.locked && !canInvite"
                  class="primary goldBtn"
                  @click="
                    s.locked ? act('lock', { Value: false }) : show('invite')
                  "
                >
                  <Link2 :size="16" />{{ s.locked ? "解除锁定" : "邀请玩家" }}
                </button>
                <button
                  v-else-if="host && doneCount === seats"
                  :disabled="t.Members.some((m) => !m.Online)"
                  class="primary goldBtn"
                  @click="
                    emit(
                      'ask',
                      '开始发牌？',
                      '全员已准备。本局角色、规则和座次将锁定。',
                      'start',
                    )
                  "
                >
                  开始发牌
                </button>
                <button
                  v-else
                  class="primary goldBtn"
                  :disabled="s.people.length < seats"
                  @click="act('ready', { Value: !ready })"
                >
                  <ShieldCheck :size="16" />{{
                    ready ? "取消准备" : "我已就绪"
                  }}
                </button>
              </template>
              <template v-else-if="picking">
                <button
                  class="outline mutedAction"
                  v-if="k === 'propose'"
                  @click="picks = []"
                  :disabled="!picks.length"
                >
                  <RotateCcw :size="14" />清空
                </button>
                <button
                  class="primary goldBtn"
                  :class="{ danger: k === 'kill' }"
                  :disabled="picks.length !== capacity"
                  @click="confirmPick"
                >
                  <Relic v-if="k === 'kill'" kind="blade" :size="22" /><Flag
                    v-else-if="k === 'propose'"
                    :size="16"
                  /><Waves v-else :size="16" />{{
                    k === "kill"
                      ? "锁定目标"
                      : k === "lady"
                        ? "湖中女神 · 查验"
                        : picks.length === need
                          ? "举旗组队"
                          : "还差 " + (need - picks.length) + " 人"
                  }}<ChevronRight :size="15" />
                </button>
              </template>
              <button
                class="primary goldBtn"
                v-else-if="k === 'vote'"
                @click="show('vote')"
              >
                <Relic kind="flag" :size="23" />继续表决
              </button>
              <template v-else-if="recap">
                <button class="outline mutedAction" @click="show('history')">
                  看记录
                </button>
                <button class="primary goldBtn" @click="advance">
                  {{
                    k === "ballot"
                      ? last?.pass
                        ? "进入任务"
                        : "重新组队"
                      : afterText
                  }}<ChevronRight :size="15" />
                </button>
              </template>
              <button
                class="primary goldBtn"
                v-else-if="k === 'mission'"
                @click="privateView('mission')"
              >
                <Relic kind="mask" :size="23" />秘密出牌
              </button>
              <button
                class="primary goldBtn"
                v-else-if="k === 'read'"
                @click="show('read')"
              >
                私下看结果
              </button>
              <button
                class="primary goldBtn"
                v-else-if="k === 'early'"
                @click="show('identity')"
              >
                查看身份并确认
              </button>
              <template v-else-if="k === 'swap'"
                ><button class="outline mutedAction" @click="show('identity')">
                  看身份</button
                ><button class="primary goldBtn" @click="changing = false">
                  开始组队
                </button></template
              >
              <template v-else-if="finished"
                ><button class="outline" v-if="!host" @click="emit('leave')">
                  回到大厅</button
                ><button
                  class="outline mutedAction"
                  v-if="host"
                  @click="
                    emit(
                      'ask',
                      '原房再来一局？',
                      '保留座次和规则，清空本局记录。',
                      'again',
                    )
                  "
                >
                  再战一局</button
                ><button class="primary goldBtn" @click="show('history')">
                  查看复盘
                </button></template
              >
            </div>
            <nav v-if="guest">
              <button @click="show('rules')"><BookOpen />手册</button
              ><button @click="show('history')"><Clock />公开记录</button
              ><button
                v-if="t.Control"
                @click="
                  emit(
                    'ask',
                    '退出观战？',
                    '重新加入需要房主提供新的观战码。',
                    'leave',
                  )
                "
              >
                <LogOut />退出观战
              </button>
            </nav>
            <p class="handoffHint" v-if="!guest && t.CanInherit && t.Control">
              房主已离线，可接管房间或继续等待
            </p>
            <nav v-if="!guest">
              <button @click="emit('player', me)">
                <UsersRound />{{ me }} 号{{ host ? " · 房主" : "" }}
              </button>
              <button @click="show('rules')"><BookOpen />手册</button>
              <button v-if="canListen" @click="replayHost">
                <component :is="sound.playing ? AudioLines : Mic" />{{
                  sound.playing ? "停止" : "主持"
                }}
              </button>
              <button v-if="t.Control && t.Offer === me" @click="act('accept')">
                <Crown />接受房主
              </button>
              <button
                v-else-if="t.Control && t.CanInherit"
                @click="act('inherit')"
              >
                <Crown />接管房间
              </button>
            </nav>
          </footer>
        </section>
        <aside class="history panel">
          <div class="row between">
            <h3>圆桌动态</h3>
            <button class="text" @click="show('history')">全部记录</button>
          </div>
          <div v-for="h in s.history.slice().reverse().slice(0, 4)" class="log">
            <small>任务 {{ h.quest }} · 第 {{ h.attempt }} 次提案</small>
            <div>赞成 {{ h.yes.length }}　反对 {{ h.no.length }}</div>
            <small>{{
              !h.pass
                ? "组队未通过"
                : h.success === undefined
                  ? "任务中"
                  : h.success
                    ? "任务成功"
                    : "任务失败"
            }}</small>
          </div>
          <p v-if="!s.history.length">
            {{
              lobby
                ? "准备完成后，由房主开局。"
                : "首轮表决结束后显示公开票型。"
            }}
          </p>
          <div class="sideinfo">
            <span>{{ lobby ? "房主" : "当前队长" }}</span><b>{{ lead }} 号</b
            ><template v-if="holder"
              ><span>持有女神</span><b>{{ holder }} 号</b></template
            >
          </div>
          <p v-if="canListen && sound.line">{{ sound.line }}</p>
        </aside>
      </div>
    </main>
  </div>
  <div v-if="ritual" class="nw openingStage" :class="{ still: less }">
    <section v-if="ritual" class="ritual" :class="{ dawn: now === 'deal' }">
      <div class="between">
        <button @click="show('menu')"><ChevronLeft :size="17" />房间</button
        ><button @click="show('spectators')">
          <Eye :size="16" />观战 {{ t.Spectators?.length || 0 }} 人</button
        ><button v-if="canListen" @click="mute">
          <component :is="sound.enabled ? Volume2 : VolumeX" :size="18" />{{
            sound.enabled ? "有声" : "静音"
          }}
        </button>
      </div>
      <div class="nightArt">
        <div class="orbit"></div>
        <div class="orbit second"></div>
        <div class="stars"></div>
        <template v-if="now === 'night'"
          ><div class="moon"></div>
          <Relic kind="blade" :size="136"
        /></template>
        <button v-else class="cardBack" @click="show('identity')">
          <b>✦</b><Relic kind="mask" :size="72" /><span>阿 瓦 隆</span><b>✦</b>
        </button>
      </div>
      <div class="ritualText">
        <p>✦　{{ now === "night" ? "夜 幕 降 临" : "身 份 识 别" }}　✦</p>
        <h2 :key="opening + now">
          {{ now === "night" ? openingLabels[opening] : "你的身份牌已送达" }}
        </h2>
        <div class="bars" v-if="now === 'night'">
          <i
            v-for="n in 27"
            :style="{
              animationDelay: -n * 0.132 + 's',
              height: 4 + Math.abs(Math.sin(n * 7.9)) * 18 + 'px',
            }"
          ></i>
        </div>
        <p v-else>请遮住屏幕，独自查看</p>
      </div>
      <div class="controls">
        <button v-if="now === 'night'" class="mutedAction" @click="stop()">
          跳过开场 <ChevronsRight :size="17" /></button
        ><button v-else class="goldBtn" @click="show('identity')">
          查看身份牌 <ChevronRight :size="16" />
        </button>
      </div>
    </section>
  </div>
</template>
