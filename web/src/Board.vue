<script setup lang="ts">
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
  connected,
  panel,
  name as label,
} from "./client";
import { draw } from "./ux";
import { publicBoard, recap, advance, swapEvent, swapID } from "./round";
import Piece from "./Piece.vue";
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
  ChevronLeft,
  ChevronsRight,
  Eye,
  BookOpen,
  Compass,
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
  Repeat2,
} from "lucide-vue-next";
const emit = defineEmits<{
  ask: [question: string, detail: string, kind: string, data?: object];
  player: [seat: number];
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
const labels = ["一", "二", "三", "四", "五"];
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
  if (!t.value.Control) return "另一页操作中";
  if (t.value.Paused) return "对局已暂停";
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
    if (host.value && t.value.Control) show("invite");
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
  if (r.Paused) return "等待房主恢复";
  if (guest.value && ["deal", "vote", "mission", "early"].includes(k.value))
    return (
      "已收 " +
      r.Count +
      " / " +
      (k.value === "mission" ? need.value : seats.value)
    );
  if (waiting.value)
    return (
      "收齐 " +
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
        : "任务 " + r.Blue + " ∶ " + r.Red;
  }
});
const helper = computed(() => {
  const r = t.value;
  if (!r.Control) return "接管后，原页面将自动盖牌";
  if (r.Paused) return "暂停期间无法查看身份或提交操作";
  if (guest.value)
    return s.value.team.length
      ? "出征　" + list(s.value.team)
      : "只读观战 · 请勿向玩家展示身份";
  if (waiting.value) return "正在等待其他玩家";
  if (seatAlert.value) return seatAlert.value;
  switch (k.value) {
    case "lobby":
      return r.Locked
        ? "已锁房 · 仅原玩家可找回座位"
        : r.Members.length === seats.value
          ? "点座号看详情，皇冠为房主"
          : host.value
            ? "点空位邀请朋友，按现实座次入座"
            : "你的座号是 " + r.Me + " 号 · 等待朋友入座";
    case "deal":
      return "点开身份牌，查看本人和开局信息";
    case "propose":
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
      return seats.value >= 9
        ? "点座号查看昵称、身份和投票记录"
        : (red(r.Me) === (r.Winner === "红") ? "你赢了" : "本局落败") +
            " · " +
            r.Me +
            " 号初始" +
            role(r.Me) +
            "，最终" +
            (red(r.Me) ? "红" : "蓝") +
            "方";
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
function position(n: number) {
  const a = ((n - 1) * 2 * Math.PI) / seats.value;
  return {
    left: 50 + Math.sin(a) * 41.3 + "%",
    top: 50 - Math.cos(a) * 40.7 + "%",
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
</script>
<template>
  <div class="nw boardWrap" :class="{ still: less }">
    <section
      class="phone"
      :class="['p-' + now, { 'p-end': finished, dense: seats >= 9 }]"
      :style="{ '--count': seats }"
    >
      <div class="backdrop"></div>
      <header :inert="ritual">
        <button
          v-if="guest"
          class="inline"
          @click="show('roster')"
          :disabled="blocked"
        >
          <Eye :size="19" />上帝
        </button>
        <button v-else-if="lobby" class="inline" @click="show('rules')">
          <BookOpen :size="19" />规则
        </button>
        <button
          v-else
          class="inline"
          :disabled="blocked"
          @pointerdown="hold"
          @click.prevent="peek"
          @contextmenu.prevent
        >
          <ShieldHalf :size="19" />身份
        </button>
        <button class="brand" @click="show('rules')">
          <i>✦</i> 阿瓦隆 <i>✦</i>
        </button>
        <div class="inline tools">
          <button v-if="canListen" aria-label="语音主持" @click="show('audio')">
            <component
              :is="sound.enabled ? Volume2 : VolumeX"
              :size="19"
            /></button
          ><button aria-label="投票记录" @click="show('history')">
            <Clock :size="19" /></button
          ><button v-if="guest" aria-label="圆桌手册" @click="show('rules')">
            <BookOpen :size="20" />
          </button>
          <button v-else aria-label="房间管理" @click="show('menu')">
            <Ellipsis :size="20" />
          </button>
        </div>
      </header>
      <div class="mast" :inert="ritual">
        <div>
          <h2>
            {{
              lobby
                ? "静候开局"
                : k === "deal"
                  ? "确认身份"
                  : finished
                    ? "本局结算"
                    : "任务" + labels[q - 1]
            }}<span v-if="q && !finished" class="miniCount"
              >第{{ labels[attempt - 1] }}次组队</span
            >
          </h2>
          <div class="inline score" v-if="q">
            <b>{{ s.blue }}</b><strong>:</strong><b>{{ s.red }}</b
            ><span v-if="!finished">第{{ labels[attempt - 1] }}次组队</span>
          </div>
          <p v-else-if="guest">只读观战</p>
          <button
            v-else
            class="room-code"
            @click="host ? show('invite') : show('rules')"
          >
            房号 {{ t.Code }}
          </button>
        </div>
        <button class="watchBtn" @click="show('spectators')">
          <Eye :size="15" />观战 {{ t.Spectators?.length || 0 }} 人<ChevronRight
            :size="12"
          />
        </button>
      </div>
      <div class="progressRoute">
        <div
          v-for="(cnt, i) in sizes"
          :class="{
            at: i + 1 === q && !finished && resultAt(i + 1) === undefined,
          }"
        >
          <Repeat2
            v-if="s.plan[i]"
            :size="14"
            class="swapdot"
            :aria-label="'任务' + (i + 1) + '前双兰换阵'"
          />
          <span
            ><template v-if="resultAt(i + 1) !== undefined"
              ><X
                v-if="!resultAt(i + 1)"
                :size="16"
                color="#9d2837"
                :stroke-width="3" /><Check
                v-else
                :size="16"
                color="#144579"
                :stroke-width="3" /></template
            ><template v-else>{{ i + 1 }}</template></span
          >
          <b>{{ cnt }} 人</b>
        </div>
      </div>
      <div class="badges">
        <span
          ><Relic kind="crown" :size="19" />{{ lead }} 号{{
            lobby ? "房主" : "队长"
          }}</span
        >
        <span v-if="lobby">{{ extensions }}</span>
        <span v-if="holder"
          ><Relic kind="lady" :size="19" />{{ holder }} 号女神</span
        >
        <span v-if="s.plan[q - 1]"><Repeat2 :size="14" />双兰已换阵</span
        ><span v-else-if="threshold === 2">两败判负</span>
      </div>
      <section class="well" :inert="ritual">
        <div ref="grid" class="round seats">
          <div
            v-if="!dialSrc"
            class="face dialFallback"
            aria-hidden="true"
          ></div>
          <img v-else :src="dialSrc" class="face" draggable="false" alt="" />
          <div class="spell" :key="k + t.Stage">
            <div
              v-if="k === 'swap'"
              class="twins"
              :class="{ queued: swapCue === 'queued' }"
            >
              <Relic kind="ok" :size="45" /><Relic
                kind="bad"
                :size="45"
              /><Repeat2 :size="22" />
            </div>
            <Relic v-else :kind="icon" :size="51" />
            <h2>{{ heading }}</h2>
            <div class="hair"></div>
            <strong>{{ line }}</strong>
          </div>
          <button
            v-for="n in seats"
            class="chair"
            :style="position(n)"
            :class="{
              captain: lead === n,
              marked: active.includes(n),
              excluded: k === 'lady' && forbidden(n),
            }"
            :disabled="
              guest || busy || blocked || changing || (picking && forbidden(n))
            "
            @click="choose(n)"
            :aria-label="label(n)"
            :aria-description="description(n)"
            :aria-pressed="picking ? active.includes(n) : undefined"
          >
            <Piece
              class="token"
              :n="n"
              size="100%"
              :empty="!t.Members[n - 1]"
              :selected="active.includes(n)"
            >
              <Relic v-if="lead === n" kind="crown" :size="30" class="topper" />
              <Relic v-if="holder === n" kind="lady" :size="27" class="water" />
              <span
                v-if="k === 'ballot'"
                class="seal token-vote"
                :class="{ nay: last!.no.includes(n) }"
                ><component
                  :is="last!.no.includes(n) ? X : Check"
                  :size="13"
                  :stroke-width="3"
              /></span>
              <span
                class="seal"
                v-else-if="
                  active.includes(n) || (lobby && t.Members[n - 1]?.Ready)
                "
                ><Check :size="13" :stroke-width="3"
              /></span>
            </Piece>
            <span
              v-if="!finished || seats < 9"
              class="name"
              :class="{ self: n === me }"
              >{{ t.Members[n - 1]?.Name || "空位" }}</span
            >
            <span v-if="finished" class="endlabel" :class="{ red: red(n) }">{{
              role(n).replace("斯洛特", "")
            }}</span>
          </button>
        </div>
      </section>
      <footer :inert="ritual || busy || !connected">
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
        <div class="controls" :class="{ needsAction }">
          <button class="goldBtn" v-if="!t.Control" @click="act('claim')">
            在此页接管
          </button>
          <button
            v-else-if="guest"
            class="goldBtn"
            :disabled="blocked"
            @click="show('roster')"
          >
            <Eye :size="16" />只读 · 身份与进度
          </button>
          <button
            class="goldBtn"
            v-else-if="t.Paused"
            :disabled="!host"
            @click="act('pause', { Value: false })"
          >
            {{ host ? "恢复对局" : "已暂停" }}
          </button>
          <button
            v-else-if="waiting || observer"
            class="mutedAction"
            @click="show('history')"
          >
            查看记录
          </button>
          <template v-else-if="lobby">
            <button
              v-if="host"
              class="mutedAction"
              :disabled="s.people.length < 2"
              @click="show('swap')"
            >
              调整座次
            </button>
            <button
              v-if="host && s.people.length < seats"
              class="goldBtn"
              @click="s.locked ? act('lock', { Value: false }) : show('invite')"
            >
              {{ s.locked ? "解除锁定" : "邀请好友" }}
            </button>
            <button
              v-else-if="host && doneCount === seats"
              :disabled="t.Members.some((m) => !m.Online)"
              class="goldBtn"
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
              class="goldBtn"
              :disabled="s.people.length < seats"
              @click="act('ready', { Value: !ready })"
            >
              {{ ready ? "取消准备" : "准备" }}
            </button>
          </template>
          <template v-else-if="picking">
            <button
              class="mutedAction"
              v-if="k === 'propose'"
              @click="picks = []"
              :disabled="!picks.length"
            >
              <RotateCcw :size="14" />清空
            </button>
            <button
              class="goldBtn"
              :class="{ ruby: k === 'kill' }"
              :disabled="picks.length !== capacity"
              @click="confirmPick"
            >
              <Relic v-if="k === 'kill'" kind="blade" :size="22" />{{
                k === "kill"
                  ? "核对目标"
                  : k === "lady"
                    ? "查验并传递"
                    : picks.length === need
                      ? "核对名单"
                      : "还差 " + (need - picks.length) + " 人"
              }}<ChevronRight :size="15" />
            </button>
          </template>
          <button
            class="goldBtn"
            v-else-if="k === 'vote'"
            @click="show('vote')"
          >
            <Relic kind="flag" :size="23" />继续表决
          </button>
          <template v-else-if="recap">
            <button class="mutedAction" @click="show('history')">看记录</button>
            <button class="goldBtn" @click="advance">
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
            class="goldBtn"
            v-else-if="k === 'mission'"
            @click="privateView('mission')"
          >
            <Relic kind="ok" :size="23" />秘密出牌
          </button>
          <button
            class="goldBtn"
            v-else-if="k === 'read'"
            @click="show('read')"
          >
            私下看结果
          </button>
          <button
            class="goldBtn"
            v-else-if="k === 'early'"
            @click="show('identity')"
          >
            查看身份并确认
          </button>
          <template v-else-if="k === 'swap'"
            ><button class="mutedAction" @click="show('identity')">
              看身份</button
            ><button class="goldBtn" @click="changing = false">
              开始组队
            </button></template
          >
          <template v-else-if="finished"
            ><button
              class="mutedAction"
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
              再来一局</button
            ><button class="goldBtn" @click="show('history')">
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
        <nav v-else>
          <button v-if="lobby && host" @click="show('invite')">
            <Link2 />邀请玩家</button
          ><button v-else @click="emit('player', me)">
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
          <button v-else-if="t.Control && t.CanInherit" @click="act('inherit')">
            <Crown />接管房间
          </button>
          <button v-else @click="show('menu')"><Compass />房间</button>
        </nav>
      </footer>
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
            <b>✦</b><Relic kind="mask" :size="72" /><span>阿 瓦 隆</span
            ><b>✦</b>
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
    </section>
  </div>
</template>
