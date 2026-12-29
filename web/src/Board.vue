<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from "vue";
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
import { publicBoard, recap, advance } from "./round";
import Piece from "./Piece.vue";
import Crest from "./Crest.vue";
import Action from "./Action.vue";
import dial from "./dial.webp";
import { scene } from "./ui";
import { sound, replay, stop } from "./audio";
import {
  ArrowLeftRight,
  Flower2,
  Crown,
  Check,
  X,
  Plus,
  Volume2,
  VolumeX,
  Ellipsis,
  ScrollText,
  History as Clock,
  SlidersHorizontal,
  Pause,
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
const s = computed(() => publicBoard(t.value));
const last = computed(() => s.value.history.at(-1));
const k = computed(() => recap.value || t.value.Phase);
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
const picks = ref<number[]>([]),
  vote = ref<boolean | null>(null);
watch(
  () => [t.value.Stage, t.value.Control, t.value.Done].join(":"),
  () => {
    picks.value = [];
    vote.value = null;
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
      return observer.value ? "等待队长组队" : "轮到你组队";
    case "vote":
      return "表决队伍";
    case "ballot":
      return last.value!.pass ? "组队通过" : "组队未通过";
    case "mission":
      return "执行任务";
    case "quest":
      return last.value!.success ? "任务成功" : "任务失败";
    case "lady":
      return observer.value ? "湖中女神" : "选择查验对象";
    case "read":
      return "查验完成";
    case "kill":
      return observer.value ? "刺杀讨论" : "选择刺杀目标";
    case "early":
      return "回合确认";
    case "result":
      return s.value.reason.length > 9 ? "五次组队未通过" : s.value.reason;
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
function lock() {
  const ids = picks.value.slice(),
    i = ids[0];
  if (!picking.value || ids.length !== capacity.value) return;
  if (k.value === "propose")
    emit(
      "ask",
      "提交这支队伍？",
      ids.map(label).join("、") + "。提交后全桌表决。",
      "propose",
      { Team: ids },
    );
  else if (k.value === "lady")
    emit(
      "ask",
      "查验 " + label(i) + "？",
      "查验当前阵营，随后女神传给对方。",
      "lady",
      { Seat: i },
    );
  else
    emit(
      "ask",
      "刺杀 " + label(i) + "？",
      "选定后立即结算。若目标不是梅林，蓝方获胜。",
      "kill",
      { Seat: i },
    );
}
function identity() {
  if (!blocked.value) void privateView();
}
const banner = computed(() =>
  lobby.value
    ? "等候室"
    : finished.value
      ? s.value.winner + "方胜利"
      : k.value === "deal"
        ? "身份已分配"
        : k.value === "kill"
          ? "刺杀阶段"
          : "任务" + labels[quest.value - 1],
);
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
        : "已选 " + picks.value.length + " / " + need.value;
    case "vote":
      return "至少 " + (Math.floor(seats.value / 2) + 1) + " 票赞成";
    case "ballot":
      return (
        last.value!.yes.length + " 赞成 · " + last.value!.no.length + " 反对"
      );
    case "mission":
      return "队员秘密出牌";
    case "quest":
      return (
        need.value -
        last.value!.fails! +
        " 成功 · " +
        last.value!.fails +
        " 失败"
      );
    case "lady":
      return r.Lady + " 号持有";
    case "read":
      return r.Reader + " 号 → " + r.Lady + " 号";
    case "early":
      return "请私下确认";
    case "kill":
      return r.Assailant + " 号执行";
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
  if (waiting.value) return "正在等待其他玩家";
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
      return r.Rejected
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
        r.Leader +
        " 号队长 · 第 " +
        (r.Rejected + 1) +
        " 队 · " +
        list(s.value.team) +
        " 出征"
      );
    case "ballot":
      return "蓝底是队员，勾为赞成，叉为反对";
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
      return "女神已传给 " + r.Lady + " 号 · 仅 " + r.Reader + " 号可看结果";
    case "early":
      return "所有玩家请打开身份页完成确认";
    case "kill":
      return "讨论后选定一人，确认后立即结算";
    case "result":
      return compactEnd.value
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
function position(n: number) {
  const r = ((n - 1) * Math.PI * 2) / seats.value;
  return {
    left: 50 + Math.sin(r) * 41.1 + "%",
    top:
      50 -
      Math.cos(r) *
        (finished.value && n % 2 === 0 && seats.value === 8 ? 43 : 40) +
      "%",
  };
}

const grid = ref<HTMLElement>(),
  portraitArea = ref<HTMLElement>();
const diameter = ref(0);
const compactEnd = computed(() => diameter.value < 280 || seats.value >= 9);
const dense = computed(() => seats.value === 10 && diameter.value < 322);
function roleInset(n: number) {
  if (!dense.value) return undefined;
  // In a ten-seat ring the labels above and below the horizontal axis
  // need a little extra clearance from the adjacent counters.
  return {
    marginLeft: ([2, 8].includes(n) ? -6 : [4, 10].includes(n) ? 6 : 0) + "px",
  };
}
let measured: ResizeObserver | undefined;
onMounted(() => {
  measured = new ResizeObserver(
    ([e]) => (diameter.value = e.contentRect.width),
  );
  if (grid.value) measured.observe(grid.value);
});
onUnmounted(() => measured?.disconnect());
watch(
  () => s.value.people.length,
  async (n, prev) => {
    await nextTick();
    grid.value?.querySelectorAll(".token").forEach((el, i) => {
      if (i >= prev && i < n)
        draw(
          el,
          [
            { opacity: 0, transform: "translateY(10px) scale(.86)" },
            { opacity: 1, transform: "none" },
          ],
          260,
          55 * (i - prev),
        );
    });
  },
);
watch(
  () => s.value.people.map((p) => p.id).join(","),
  async (next, prev) => {
    if (!lobby.value || next.length !== prev.length || !grid.value) return;
    const old = Array.from(grid.value.querySelectorAll(".token")).map((el) =>
      el.getBoundingClientRect(),
    );
    await nextTick();
    grid.value?.querySelectorAll(".token").forEach((el, i) => {
      const from = old[prev.split(",").indexOf(next.split(",")[i])];
      if (!from) return;
      const to = el.getBoundingClientRect();
      draw(
        el,
        [
          {
            transform:
              "translate(" +
              (from.left - to.left) +
              "px," +
              (from.top - to.top) +
              "px)",
          },
          { transform: "none" },
        ],
        235,
      );
    });
  },
);
watch(k, async (key, prev) => {
  await nextTick();
  if (portraitArea.value) portraitArea.value.scrollTop = 0;
  const icons = grid.value?.querySelectorAll(".token");
  if (key === "deal" || key === "result")
    icons?.forEach((e, i) =>
      draw(
        e,
        [
          { opacity: 0.3, transform: "perspective(280px) rotateY(85deg)" },
          { opacity: 1, transform: "none" },
        ],
        300,
        i * 36,
      ),
    );
  if (key === "ballot")
    grid.value?.querySelectorAll(".token-vote").forEach((el, i) =>
      draw(
        el,
        [
          { opacity: 0, transform: "scale(.65)" },
          { opacity: 1, transform: "scale(1.08)" },
          { opacity: 1, transform: "none" },
        ],
        175,
        i * 18,
      ),
    );
  if (key === "propose" || key === "quest") {
    const step = document.querySelectorAll(".round-node")[quest.value - 1];
    if (
      step &&
      key === "propose" &&
      s.value.plan[quest.value - 1] &&
      !s.value.rejects
    )
      draw(
        step,
        [
          { transform: "perspective(300px) rotateY(0)" },
          { transform: "perspective(300px) rotateY(90deg) scale(1.1)" },
          { transform: "perspective(300px) rotateY(0)" },
        ],
        315,
      );
    else if (step && (key !== "propose" || !s.value.rejects))
      draw(
        step,
        [
          { transform: "scale(.82)" },
          { transform: "scale(1.18)" },
          { transform: "none" },
        ],
        295,
      );
  }
  if (key === "read" && prev === "lady" && icons) {
    const from = icons[s.value.chain.at(-2)! - 1].getBoundingClientRect(),
      to = icons[holder.value - 1].getBoundingClientRect();
    const flower = grid.value?.querySelector(".token-lady");
    if (flower)
      draw(
        flower,
        [
          {
            transform:
              "translate(" +
              (from.left - to.left) +
              "px," +
              (from.top - to.top) +
              "px) scale(1.4)",
          },
          { transform: "translateY(-6px) scale(1.12)" },
          { transform: "none" },
        ],
        320,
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
</script>
<template>
  <div
    class="relative flex flex-col h-full bg-[#03273d] text-[#0b243b] isolate [container-type:size] overflow-hidden"
  >
    <div
      :style="scene"
      class="absolute inset-0 -z-1 dark:brightness-[.78] pointer-events-none"
    />
    <header class="toolbar !px-3 !pt-[max(env(safe-area-inset-top),4px)]">
      <button
        v-if="!lobby && !finished"
        class="tap !text-inherit !font-semibold justify-self-start touch-none select-none"
        :disabled="busy || blocked"
        @pointerdown="hold"
        @click.prevent="peek"
        @contextmenu.prevent
      >
        <ShieldHalf :size="19" />身份
      </button>
      <button
        v-else
        class="tap !text-inherit !font-semibold justify-self-start"
        @click="show('rules')"
      >
        <ScrollText :size="18" />规则
      </button>
      <div class="row">
        <span
          class="max-[355px]:hidden w-[3cqw] h-px bg-gradient-to-r from-transparent to-[#b28539] relative"
          ><i
            class="absolute right-0 w-1.25 h-1.25 -top-0.5 bg-[#b68534] rotate-45" /></span
        ><b class="book-title text-[clamp(20px,6cqw,26px)] tracking-[.1em]"
          >阿瓦隆</b
        ><span
          class="max-[355px]:hidden w-[3cqw] h-px bg-gradient-to-l from-transparent to-[#b28539] relative"
          ><i
            class="absolute left-0 w-1.25 h-1.25 -top-0.5 bg-[#b68534] rotate-45"
        /></span>
      </div>
      <div class="row !gap-0 justify-self-end -mr-1">
        <button
          class="icon-button !min-w-[clamp(34px,10.4cqw,44px)]"
          aria-label="语音主持"
          @click="show('audio')"
        >
          <component :is="sound.enabled ? Volume2 : VolumeX" :size="18" />
        </button>
        <button
          class="icon-button !min-w-[clamp(34px,10.4cqw,44px)]"
          aria-label="投票记录"
          @click="show('history')"
        >
          <Clock :size="21" />
        </button>
        <button
          class="icon-button !min-w-[clamp(34px,10.4cqw,44px)]"
          aria-label="房间管理"
          @click="show('menu')"
        >
          <Ellipsis :size="22" />
        </button>
      </div>
    </header>
    <section
      class="hero flex flex-col justify-center items-start pl-[6.5cqw] gap-[.9cqh] shrink-0 h-[clamp(68px,calc(20cqh-48px),140px)]"
    >
      <h1
        class="book-title text-[clamp(24px,3.9cqh,34px)] [text-shadow:0_1px_4px_#fff7]"
      >
        {{ banner }}
      </h1>
      <div
        v-if="lobby || k === 'deal'"
        class="room-code text-sm font-semibold tracking-wide"
      >
        {{
          lobby
            ? "房号 " +
              s.code +
              (t.Spectators?.length
                ? " · 上帝 " + t.Spectators.length + " 位"
                : "")
            : seats +
              " 人局 · " +
              (extensions === "双兰 · 女神 · 提前刺杀" ? "三扩展" : extensions)
        }}
      </div>
      <div
        v-else
        class="row !gap-2"
        :aria-label="'蓝方 ' + s.blue + ' 分，红方 ' + s.red + ' 分'"
      >
        <template v-for="(points, i) in [s.blue, s.red]">
          <b v-if="i" class="text-lg -mt-1">:</b>
          <span class="relative drop-shadow-md"
            ><i
              class="absolute left-[-8%] -top-0.5 w-[116%] h-[3px] rounded-full bg-gradient-to-b from-[#f3cd7e] to-[#95621e] z-1"
            />
            <b
              class="grid place-items-center text-[#fff6df] font-book text-[clamp(16px,2.45cqh,22px)] w-[clamp(26px,3.9cqh,34px)] aspect-[1.06/1] pb-0.5 [clip-path:polygon(0_0,100%_0,100%_100%,50%_81%,0_100%)] shadow-[inset_0_1px_4px_#0005]"
              :class="
                i
                  ? 'bg-gradient-to-r from-[#7b1f21] via-[#b8463d] to-[#841d20]'
                  : 'bg-gradient-to-r from-[#0e386b] via-[#326fb0] to-[#134077]'
              "
              >{{ points }}</b
            ></span
          >
        </template>
        <button
          v-if="last && !recap && !finished"
          class="relative text-xs ml-1 font-semibold rounded-full py-1.5 px-2 bg-white/80 after:absolute after:inset-x-0 after:-inset-y-2"
          @click="show('latest')"
        >
          上次表决 {{ last.yes.length }}∶{{ last.no.length }}
        </button>
      </div>
    </section>
    <div
      v-if="lobby || k === 'deal'"
      class="ivory rounded-full apart mx-auto px-3 w-[84%] shrink-0"
    >
      <button
        class="tap !px-0.5 !text-inherit"
        @click="show(lobby && host && t.Control ? 'config' : 'rules')"
      >
        <SlidersHorizontal :size="15" />{{ seats }} 人局</button
      ><button
        class="text-[13px] row !gap-1 min-h-11 font-medium"
        @click="show('rules')"
      >
        {{ extensions }} <ChevronRight :size="13" />
      </button>
    </div>
    <button
      v-else
      aria-label="任务进度与规则"
      class="relative grid grid-cols-5 shrink-0 rounded-full mx-auto w-[82%] justify-items-center ivory px-[3cqw] pt-[5px] pb-[4px]"
      @click="show('rules')"
    >
      <i
        class="absolute left-[12%] right-[12%] top-[16px] h-[1.5px] bg-[#ba8847]"
      />
      <span
        v-for="(n, i) in sizes"
        :key="i"
        class="relative flex flex-col items-center text-xs font-semibold gap-0.5"
      >
        <span
          class="round-node rounded-full w-[22px] h-[22px] grid place-items-center text-sm border border-[#c19457] bg-gradient-to-b from-[#fffdf8] to-[#f3dfbb] shadow-sm font-book"
          :class="
            i === quest - 1 && !finished
              ? '!border-[#9e640b] ring-2 ring-[#f8cd66] shadow-[0_0_8px_#b9791a]'
              : ''
          "
        >
          <component
            v-if="resultAt(i + 1) !== undefined"
            :is="resultAt(i + 1) ? Check : X"
            :class="resultAt(i + 1) ? 'text-[#15528e]' : 'text-[#8d1c1d]'"
            :size="16"
            :stroke-width="3.5"
          /><template v-else>{{ i + 1 }}</template>
        </span>
        <span>{{ n }} 人</span
        ><span
          v-if="s.plan[i]"
          aria-label="双兰转换"
          class="absolute left-1/2 -translate-x-1/2 -top-[20px] p-0.5 rounded-full bg-[#093254] shadow"
          ><Repeat2 :size="13" :stroke-width="2.5" class="text-[#ffdf94]"
        /></span>
      </span>
    </button>
    <div
      ref="portraitArea"
      class="flex-1 min-h-0 flex flex-col justify-center items-center pt-1"
    >
      <div
        class="[container-type:size] min-h-0 flex-1 w-full grid place-items-center"
      >
        <div
          ref="grid"
          :class="
            finished
              ? 'w-[min(90cqw,83cqh,400px)]'
              : 'w-[min(92cqw,90cqh,404px)]'
          "
          class="seats aspect-square relative -translate-y-[1.5%] [container-type:inline-size]"
        >
          <img
            :src="dial"
            alt=""
            draggable="false"
            class="pointer-events-none absolute inset-[4.1%] w-[91.8%] h-[91.8%] drop-shadow-[0_8px_12px_#00182875]"
          />
          <div
            :key="k + heading"
            class="absolute inset-[27%] flex flex-col justify-center items-center text-center text-[#fff8e8] select-none pointer-events-none pb-1"
            aria-live="polite"
            v-appear
          >
            <Crest
              :kind="k"
              class="w-[clamp(25px,10cqw,40px)] h-auto mb-[1.5cqw]"
            />
            <h2
              class="headline !tracking-normal whitespace-nowrap"
              :class="
                heading.length > 8
                  ? '!text-[4.1cqw]'
                  : heading.length > 7
                    ? '!text-[4.6cqw]'
                    : heading.length > 5
                      ? '!text-[5.4cqw]'
                      : '!text-[6.2cqw]'
              "
            >
              {{ heading }}
            </h2>
            <span
              class="h-px bg-gradient-to-r from-transparent via-[#bd9856] to-transparent w-[85%] grid place-items-center my-[2.5cqw]"
              ><i
                class="w-[5px] h-[5px] border border-[#f2ce8b] bg-[#123049] rotate-45 -mt-[2px]"
            /></span>
            <p
              class="text-[clamp(12px,4.05cqw,16px)] leading-5 text-[#ffe7b6] font-semibold whitespace-nowrap"
            >
              {{ line }}
            </p>
          </div>
          <button
            v-for="n in seats"
            :key="s.people[n - 1]?.id || -n"
            class="seat !absolute -translate-x-1/2 -translate-y-1/2 !gap-0 !p-0 min-h-11 min-w-11 aspect-square"
            :class="seats >= 9 ? 'w-[14%]' : 'w-[15.5%]'"
            :style="position(n)"
            :disabled="
              busy ||
              (picking && forbidden(n)) ||
              (!s.people[n - 1] && (!host || !t.Control))
            "
            :aria-label="label(n)"
            :aria-description="description(n)"
            :aria-pressed="picking ? picks.includes(n) : undefined"
            @click="choose(n)"
          >
            <span
              class="token relative w-full block"
              :class="picking && forbidden(n) ? 'opacity-48' : ''"
            >
              <Piece
                :n="n"
                size="100%"
                :empty="!s.people[n - 1]"
                :selected="active.includes(n)"
                class="align-middle"
              >
                <Plus
                  v-if="!s.people[n - 1]"
                  class="absolute -right-1 -bottom-1 text-ink rounded-full p-0.5 bg-[#ffefd1]"
                  :size="17"
                />
                <Crown
                  v-if="n === (lobby ? s.host : leader) && !finished"
                  class="absolute -top-[24%] -left-[4%] fill-[#f5c96e] text-[#a46320] -rotate-[24deg] drop-shadow-[0_1px_1px_#1b1727a8] !w-[46%] !h-[46%]"
                  :stroke-width="1.35"
                />
                <span
                  v-if="!lobby && !finished && n === holder && quest <= 4"
                  class="token-lady absolute z-3 -right-[8%] -top-[10%] rounded-full shadow-md bg-[#eafafc] p-0.5 text-[#17637e] ring-1 ring-[#c69648]"
                  ><Flower2 :size="16"
                /></span>
                <span
                  v-if="
                    k === 'ballot' ||
                    (lobby && s.people[n - 1]?.ready) ||
                    (picking && picks.includes(n))
                  "
                  class="token-vote absolute -right-[5%] bottom-[1%] rounded-full ring-[1.5px] ring-[#fff2cc] shadow-md text-white p-0.5"
                  :class="
                    k === 'ballot' && last?.no.includes(n)
                      ? 'bg-[#a52e3b]'
                      : 'bg-[#164c8c]'
                  "
                  ><component
                    :is="k === 'ballot' && last?.no.includes(n) ? X : Check"
                    :size="13"
                    :stroke-width="3.2"
                /></span>
              </Piece>
            </span>
            <span
              v-if="!finished || !compactEnd"
              class="absolute top-[103%] left-1/2 -translate-x-1/2 rounded-md text-center lake-label leading-tight !text-[clamp(11px,3.75cqw,14px)] px-0.5 bg-[#041d32]/50 max-w-[22cqw] truncate"
              :class="
                n === me && k !== 'early' ? '!text-[#ffe4a3] !font-bold' : ''
              "
              >{{ s.people[n - 1]?.name || "待入座" }}</span
            >
            <span
              v-if="finished"
              :style="roleInset(n)"
              class="absolute text-[clamp(10px,3.3cqw,13px)] whitespace-nowrap rounded px-1 font-semibold text-white shadow-sm leading-[1.3]"
              :class="[
                red(n) ? 'bg-[#922d39]' : 'bg-[#205292]',
                compactEnd ? 'top-[102%]' : 'top-[calc(103%+1.42em)]',
                seats >= 9 ? '!px-0.5' : '',
              ]"
              >{{ role(n).replace("兰斯洛特", "兰")
              }}<template v-if="role(n).endsWith('兰斯洛特') && t.Flipped"
                >→{{ red(n) ? "红" : "蓝" }}方</template
              ><template v-else-if="!dense">
                · {{ red(n) ? "红" : "蓝" }}</template
              ></span
            >
          </button>
        </div>
      </div>
      <div
        class="text-center min-h-[clamp(25px,4cqh,37px)] flex flex-col items-center justify-center pt-0.5"
        :class="finished ? 'mt-3' : ''"
      >
        <p class="lake-label !text-[13px]">{{ helper }}</p>
        <van-progress
          v-if="waiting || (observer && k === 'mission')"
          class="w-30 mt-1.5"
          :show-pivot="false"
          color="#ffe4a6"
          track-color="#ffffff40"
          :percentage="
            Math.min(100, (t.Count / (k === 'mission' ? need : seats)) * 100)
          "
        />
      </div>
    </div>

    <footer
      :inert="busy || !connected"
      class="relative px-3 shrink-0 pb-[max(1.65cqh,env(safe-area-inset-bottom))]"
    >
      <div
        class="row justify-center !gap-[clamp(6px,2.4cqw,11px)] min-h-[clamp(48px,7cqh,58px)]"
      >
        <Action v-if="!t.Control" @click="act('claim')">在此页接管</Action>
        <Action
          v-else-if="t.Paused"
          :disabled="!host"
          @click="act('pause', { Value: false })"
          >{{ host ? "恢复对局" : "已暂停" }}</Action
        >
        <button
          v-else-if="waiting || observer"
          class="lake-link"
          @click="show('history')"
        >
          <Clock :size="16" />查看记录
        </button>
        <template v-else-if="lobby">
          <template v-if="host"
            ><button
              class="lake-link"
              @click="show('swap')"
              :disabled="s.people.length < 2"
              :class="s.people.length < 2 ? 'opacity-55' : ''"
            >
              <ArrowLeftRight :size="15" />调整座次</button
            ><i class="w-px h-4 bg-[#ffe8c8]/55"
          /></template>
          <Action
            v-if="host && s.people.length < seats"
            @click="s.locked ? act('lock', { Value: false }) : show('invite')"
            >{{ s.locked ? "解除锁定" : "邀请好友" }}</Action
          >
          <Action
            v-else-if="host && doneCount === seats"
            @click="
              emit(
                'ask',
                '开始发牌？',
                '全员已准备。本局角色、规则和座次将锁定。',
                'start',
              )
            "
            >开始发牌</Action
          >
          <Action
            v-else
            :disabled="s.people.length < seats"
            @click="act('ready', { Value: !ready })"
            >{{ ready ? "取消准备" : "准备" }}</Action
          >
        </template>
        <template v-else-if="picking">
          <template v-if="k === 'propose'">
            <button
              class="lake-link min-w-21"
              :disabled="!picks.length"
              :class="!picks.length ? 'opacity-55' : ''"
              @click="picks = []"
            >
              清空选择
            </button>
            <i class="w-px h-4 bg-[#ffe8c8]/55"
          /></template>
          <Action
            :aria-label="
              k === 'propose'
                ? '确认队伍'
                : k === 'lady'
                  ? '确认查验'
                  : '确认刺杀'
            "
            :disabled="picks.length !== capacity"
            @click="lock"
            >{{
              k === "propose"
                ? picks.length === need
                  ? "确认队伍"
                  : "还差 " + (need - picks.length) + " 人"
                : k === "lady"
                  ? "确认查验"
                  : "确认刺杀"
            }}</Action
          >
        </template>
        <template v-else-if="k === 'vote'">
          <Action
            v-for="yes in [true, false]"
            plain
            :marked="vote === yes"
            :aria-pressed="vote === yes"
            @click="vote = yes"
            ><Check
              :size="13"
              v-if="vote === yes"
              class="absolute left-[5px]"
            />{{ yes ? "赞成" : "反对" }}</Action
          >
          <Action
            :disabled="vote === null"
            @click="act('vote', { Value: vote })"
            >确认表决</Action
          >
        </template>
        <Action v-else-if="k === 'deal' || k === 'early'" @click="identity()"
          >查看身份</Action
        >
        <Action v-else-if="k === 'ballot'" @click="advance">{{
          last?.pass ? "执行任务" : "下一位队长"
        }}</Action>
        <Action v-else-if="k === 'mission'" @click="privateView('mission')"
          >秘密出牌</Action
        >
        <Action v-else-if="k === 'quest'" @click="advance">{{
          afterText
        }}</Action>
        <Action v-else-if="k === 'read'" @click="privateView('read')"
          >私下查看结果</Action
        >
        <template v-else-if="finished">
          <button class="lake-link" @click="show('history')">查看复盘</button
          ><i v-if="host" class="w-px h-4 bg-[#ffe8c8]/55" /><Action
            v-if="host"
            @click="
              emit(
                'ask',
                '原房再来一局？',
                '保留座次与规则，清空本局记录，房间保持锁定。',
                'again',
              )
            "
            >再来一局</Action
          >
        </template>
      </div>
      <div
        class="flex items-center justify-center gap-[clamp(7px,2.6cqw,13px)] pt-[.45cqh]"
      >
        <button
          v-if="lobby"
          class="dock"
          @click="show(host && t.Control ? 'config' : 'rules')"
        >
          <SlidersHorizontal :size="19" />设置
        </button>
        <button v-else-if="k === 'early'" class="dock" @click="show('rules')">
          <ScrollText :size="19" />规则
        </button>
        <button v-else class="dock" @click="emit('player', me)">
          <UsersRound :size="19" />{{ me }} 号
        </button>
        <i class="w-px h-4 bg-[#ffe8c8]/35" />
        <button
          v-if="!lobby"
          class="dock"
          @click="
            sound.playing ? stop() : sound.enabled ? replay() : show('audio')
          "
        >
          <component
            :is="sound.playing ? Pause : sound.enabled ? Mic : VolumeX"
            :size="19"
          />{{ sound.playing ? "停止播报" : sound.enabled ? "重播" : "已静音" }}
        </button>
        <button
          v-else-if="host && t.Control"
          class="dock"
          @click="show('invite')"
        >
          <Link2 :size="19" />邀请玩家</button
        ><button v-else class="dock" @click="emit('player', me)">
          <UsersRound :size="19" />{{ me }} 号
        </button>
        <i class="w-px h-4 bg-[#ffe8c8]/35" />
        <button
          v-if="t.Control && t.Offer === me"
          class="dock"
          @click="act('accept')"
        >
          <Crown :size="19" />接受房主
        </button>
        <button
          v-else-if="t.Control && t.CanInherit"
          class="dock"
          @click="act('inherit')"
        >
          <Crown :size="19" />接管房间
        </button>
        <button v-else class="dock" @click="show('menu')">
          <UsersRound :size="19" />房间
        </button>
      </div>
    </footer>
  </div>
</template>
