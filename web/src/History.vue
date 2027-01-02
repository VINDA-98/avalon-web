<script lang="ts">
// Only public reading position, in memory, for the current table and game.
let bookmark:
  | {
      room: string;
      game: number;
      tab: number;
      open: number;
      seat: number;
      scroll: number;
    }
  | undefined;
</script>
<script setup lang="ts">
import Portrait from "./Portrait.vue";
import { ref, computed, onMounted, nextTick } from "vue";
import { ChevronDown, LockKeyhole } from "lucide-vue-next";
import { huntRules } from "./hunt";
import { roleGuide, roles, rules, hints, zh } from "./guide";
import { publicTimeline, advance } from "./round";
import {
  table,
  show,
  toast,
  name as label,
  connected,
  busy,
  hide,
  panel,
} from "./client";
import Piece from "./Piece.vue";
import Relic from "./Relic.vue";
const p = defineProps<{ manual?: boolean; latest?: boolean }>();
const t = computed(() => table.value!);
const log = computed(() => !p.manual);
const guest = computed(() => t.value.Spectating);
const events = computed(() => publicTimeline(t.value));
function teamChanges(team: number[], i: number) {
  const history = t.value.History!;
  const old = history[i - 1];
  if (!old || old.Quest !== history[i].Quest) return "";
  const added = team.filter((n) => !old.Team.includes(n));
  const removed = old.Team.filter((n) => !team.includes(n));
  return added.length
    ? added.join("、") + " 号替换 " + removed.join("、") + " 号"
    : "与上队相同";
}
const rows = computed(() =>
  (t.value.History || [])
    .map((h, i) => ({
      delta: teamChanges(h.Team, i),
      q: h.Quest,
      a: h.Try,
      lead: h.Leader,
      team: h.Team,
      opp: h.No || [],
      yes: h.Yes || [],
      pass: h.Pass,
      result: h.Result,
      bad: h.Result ? h.Fails : -1,
    }))
    .slice(p.latest ? -1 : 0),
);
const set = (ns: number[]) => ns.join("、");
const n = computed(() => t.value.Config.N);
const red = computed(() => [2, 2, 3, 3, 3, 4][n.value - 5]);
const count = computed(
  () => t.value.Roles?.filter((k) => k === roles[focus.value][0]).length || 0,
);
const selectedRole = computed(() => roleGuide(t.value.Config, focus.value)!);
const activeRules = computed(() => {
  const c = t.value.Config;
  return (
    [c.Twins ? "双兰" : "", c.Lady ? "湖中女神" : "", c.Early ? "提前刺杀" : ""]
      .filter(Boolean)
      .join(" · ") || "标准局"
  );
});
const guide = computed(() =>
  rules
    .map(([h, d], i) => [
      h,
      i === 1
        ? "队长点号码选人，可以不选自己。五次任务依次需要 " +
          t.value.Sizes.join("、") +
          " 人。每次提案后顺时针换队长。"
        : i === 2
          ? "包括队长在内每人一票。" +
            n.value +
            " 人至少 " +
            (Math.floor(n.value / 2) + 1) +
            (n.value % 2 === 0 ? " 票赞成，平票也否决。" : " 票赞成。") +
            "被否决只换队长，任务编号不变。收起弹窗后仍可回来投票。"
          : i === 3
            ? "只有出征队员出牌。蓝方只能出成功牌，" +
              (t.value.Config.Twins ? "当前红兰只能出失败牌，其他" : "") +
              "红方可任选。公开提交进度，不公开个人牌面。" +
              (n.value >= 7
                ? "第 4 次任务至少 2 张失败才会失败，其他任务只需 1 张。"
                : "一张失败牌即失败。")
            : i === 5 && !t.value.Config.Lady
              ? "开局公布五次任务的转换计划。进入新任务才执行一次，当次重新提案不重复转换。"
              : i === 6
                ? (t.value.Config.Early
                    ? "第 2 次任务后，" +
                      (t.value.Config.Lady ? "女神查验完毕，" : "") +
                      "全员确认回合。执行者可从身份牌提前刺杀一次，选择继续仍保留终局刺杀。"
                    : "蓝方完成三次任务后进入终局刺杀。") +
                  (t.value.Config.Assassin
                    ? "由刺客执行。"
                    : "由莫甘娜执行。") +
                  "终局仅执行者可见当前红方，不能选择队友。" +
                  huntRules[t.value.Config.Hunt || "classic"].detail
                : d,
    ])
    .filter(
      (_, i) =>
        !(
          (i === 4 && !t.value.Config.Lady) ||
          (i === 5 && !t.value.Config.Twins) ||
          (i === 7 && !t.value.WatchEnabled)
        ),
    ),
);
const story = computed(() => {
  const r = t.value,
    log = r.History || [];
  const tasks = log.filter((h) => h.Result);
  const swaps = r.Plan?.slice(0, r.Quest).filter(Boolean).length || 0;
  const lines = tasks.map(
    (h) =>
      "任务" +
      zh[h.Quest] +
      " · " +
      (h.Fails === 1 && h.Result === "成功"
        ? "一张失败牌，仍然成功"
        : h.Result + " · " + h.Fails + " 张失败牌"),
  );
  if (r.Attempts?.length)
    r.Attempts.forEach((n, i) =>
      lines.push(
        "第 " +
          (i + 1) +
          " 刀 · " +
          n +
          " 号" +
          (n === r.Target && r.Members[n - 1]?.Role === "梅林"
            ? " 命中梅林"
            : " 未命中"),
      ),
    );
  else if (r.Target)
    lines.push(
      (r.EarlyUsed ? "提前" : "终局") +
        "刺杀 · " +
        r.Assailant +
        " 号选择 " +
        r.Target +
        " 号",
    );
  return {
    lines,
    swaps,
    count: tasks.length,
    rejects: log.filter((h) => !h.Pass).length,
  };
});
const tab = ref(0),
  focus = ref(0),
  open = ref(-1),
  seat = ref(t.value.Me || 1);
const tabsEl = ref<HTMLElement>();
const onlyCurrent = ref(false);
const present = computed(() =>
  roles.flatMap(([role], i) => (t.value.Roles?.includes(role) ? [i] : [])),
);
function filterRoles(local: boolean) {
  onlyCurrent.value = local;
  if (local && !present.value.includes(focus.value))
    focus.value = present.value[0] ?? 0;
}
const guideOrder = computed(() =>
  roles
    .map((_, i) => i)
    .sort(
      (a, b) =>
        Number(t.value.Roles?.includes(roles[b][0])) -
        Number(t.value.Roles?.includes(roles[a][0])),
    ),
);
const pending = computed(() => {
  const r = t.value;
  if (
    !["history", "latest"].includes(panel.value) ||
    !connected.value ||
    !r.Control ||
    r.Paused ||
    r.Spectating ||
    r.Done ||
    busy.value
  )
    return "";
  switch (r.Phase) {
    case "vote":
      return "轮到你表决 · 去投票";
    case "mission":
      return r.Team?.includes(r.Me) ? "有待处理操作 · 回到圆桌" : "";
    case "early":
    case "deal":
      return "有待处理操作 · 回到圆桌";
    case "read":
      return r.Reader === r.Me ? "有待处理操作 · 回到圆桌" : "";
    case "propose":
      return r.Leader === r.Me ? "轮到你组队 · 回到圆桌" : "";
    case "kill":
    case "lady":
      return (r.Phase === "lady" ? r.Lady : r.Assailant) === r.Me
        ? "轮到你行动 · 回到圆桌"
        : "";
    default:
      return "";
  }
});
function respond() {
  if (!pending.value) return;
  if (!p.latest)
    bookmark = {
      room: t.value.ID,
      game: t.value.Game,
      tab: tab.value,
      open: open.value,
      seat: seat.value,
      scroll: tabsEl.value?.closest(".content")?.scrollTop || 0,
    };
  advance();
  if (t.value.Phase === "vote") show("vote");
  else hide();
}
onMounted(async () => {
  const b = bookmark;
  if (!b || p.manual || p.latest || panel.value !== "history") return;
  bookmark = undefined;
  if (b.room !== t.value.ID || b.game !== t.value.Game) return;
  tab.value = b.tab;
  seat.value = b.seat;
  open.value = b.open;
  await nextTick();
  tabsEl.value?.closest(".content")?.scrollTo(0, b.scroll);
});
const ordered = computed(() => rows.value.slice().reverse());
const tasks = computed(() => [...new Set(ordered.value.map((r) => r.q))]);
type Round = (typeof rows.value)[number];
const result = (r: Round) =>
  !r.pass ? "组队否决" : r.result ? "任务" + r.result : "组队通过";
function secret() {
  if (t.value.Phase === "lobby") return toast("房主发牌后即可查看身份");
  if (!connected.value || !t.value.Control || t.value.Paused)
    return toast("当前无法查看身份");
  show("identity");
}
</script>
<template>
  <p v-if="log && t.Phase === 'lobby'" class="small centered pad">
    开局后，这里会记录每轮组队投票与任务结果。
  </p>
  <template v-else-if="log">
    <button
      v-if="pending"
      class="history-action"
      @click="respond"
      aria-live="polite"
    >
      {{ pending }}
    </button>
    <div class="tabs" ref="tabsEl">
      <button
        v-for="(x, i) in ['按任务', '按玩家', '公开事件']"
        :aria-pressed="tab === i"
        :class="{ chosen: tab === i }"
        @click="tab = i"
      >
        {{ x }}
      </button>
    </div>
    <template v-if="tab === 0">
      <article class="box" v-if="t.Phase === 'result' && !latest">
        <div class="between">
          <h3>本局回顾</h3>
          <b>{{ t.Winner ? t.Winner + "方胜利" : "追猎完成" }}</b>
        </div>
        <p
          v-if="
            t.Target &&
            t.Attempts?.length &&
            t.Attempts.length > 1 &&
            t.Config.Hunt === 'continuous'
          "
        >
          首刀未中，蓝方获胜。第 {{ t.Attempts.length }} 刀找到梅林，胜负不变。
        </p>
        <p v-else>{{ t.Reason }}</p>
        <p>任务比分 · 蓝 {{ t.Blue }} / 红 {{ t.Red }}</p>
        <p class="small">
          {{ story.count }} 次任务 · {{ rows.length }} 次组队 ·
          {{ story.rejects }} 次否决
        </p>
        <p class="small" v-if="t.Config.Twins || t.Config.Lady">
          <span v-if="t.Config.Twins">双兰换阵 {{ story.swaps }} 次　</span>
          <span v-if="t.Config.Lady"
            >女神传递 {{ Math.max(0, (t.Holders?.length || 0) - 1) }} 次</span
          >
        </p>
        <p v-for="line in story.lines" class="rowline">{{ line }}</p>
      </article>
      <p class="small between" style="margin: 10px 3px">
        <span>最新在前 · 点开查看每个人的票</span
        ><span>{{ rows.length }} 次组队</span>
      </p>
      <p v-if="!tasks.length" class="box">还没有完成的表决</p>
      <article v-for="q0 in tasks" class="box ledger">
        <div class="between">
          <h3>任务{{ zh[q0] }}</h3>
          <span
            class="state"
            :class="{
              loss:
                result(ordered.find((r) => r.q === q0)!).includes('失败') ||
                result(ordered.find((r) => r.q === q0)!).includes('否决'),
            }"
            >{{ result(ordered.find((r) => r.q === q0)!) }}</span
          >
        </div>
        <div v-for="r in ordered.filter((r) => r.q === q0)" class="attempt">
          <button
            class="all"
            :aria-expanded="open === rows.indexOf(r)"
            @click="open = open === rows.indexOf(r) ? -1 : rows.indexOf(r)"
          >
            <div class="between">
              <b>第{{ zh[r.a] }}次组队</b
              ><span class="inline" :class="{ loss: !r.pass }"
                >{{ r.yes.length }} 赞成 · {{ r.opp.length }} 反对
                {{ !r.pass ? " · 否决" : ""
                }}<ChevronDown
                  :size="15"
                  :style="{
                    transform: open === rows.indexOf(r) ? 'rotate(180deg)' : '',
                  }"
              /></span>
            </div>
            <div class="facts">
              <span>队长</span><b>{{ r.lead }} 号</b
              ><span>{{ r.pass ? "出征" : "提名" }}</span
              ><b>{{ set(r.team) }} 号</b>
            </div>
            <p v-if="r.delta" class="small">{{ r.delta }}</p>
            <p class="small" v-if="r.opp.length">
              <span class="loss">反对</span>　{{ set(r.opp) + " 号" }}
            </p>
            <p class="small" v-else>全票通过</p>
          </button>
          <div class="detail" v-if="open === rows.indexOf(r)">
            <p>赞成　{{ r.yes.map(label).join("、") || "无" }}</p>
            <p>反对　{{ r.opp.map(label).join("、") || "无" }}</p>
            <p v-if="r.bad >= 0">
              失败牌 {{ r.bad }} 张 ·
              {{ q0 === 4 && n >= 7 ? "至少 2 张才失败" : "1 张即失败" }}
            </p>
            <p v-else>{{ !r.pass ? "未执行任务" : "等待任务结果" }}</p>
          </div>
        </div>
      </article>
    </template>
    <div v-if="tab === 1" class="box">
      <div
        class="seatlist"
        :class="{ many: n >= 9 }"
        :style="{ '--seats': t.Config.N }"
      >
        <button
          v-for="n in t.Members.length"
          :aria-label="label(n)"
          :aria-pressed="seat === n"
          @click="seat = n"
        >
          <Piece
            :n="n"
            :selected="seat === n"
            :size="
              t.Config.N >= 9 ? '32px' : 'min(calc(74cqw / var(--seats)),34px)'
            "
          />
        </button>
      </div>
      <h3>{{ label(seat) }} · 投票记录</h3>
      <div class="rowline" v-for="r in ordered">
        <div>
          任务{{ zh[r.q] }} · 第{{ zh[r.a] }}次组队
          <p class="small">
            {{ r.lead === seat ? "队长 · " : ""
            }}{{
              r.team.includes(seat)
                ? r.pass
                  ? "已出征"
                  : "入选提案 · 未出征"
                : "未入选"
            }}
            · {{ result(r) }}
          </p>
        </div>
        <b :class="{ loss: r.opp.includes(seat) }">{{
          r.opp.includes(seat) ? "反对" : "赞成"
        }}</b>
      </div>
      <p class="small">这里只显示组队表决，个人任务牌始终保密。</p>
    </div>
    <div v-if="tab === 2" class="box">
      <p
        v-if="t.Config.Lady && (t.Holders?.length || 0) > 1"
        class="rowline lake-path"
      >
        女神传递　{{ t.Holders?.join(" → ") }}
      </p>
      <p class="rowline" v-for="e in events.slice().reverse()">{{ e }}</p>
      <p v-if="!events.length" class="small">还没有公开事件</p>
      <p v-if="t.Config.Lady" class="small">
        公开查验双方座号，只有查验者能看当时阵营。
      </p>
    </div>
  </template>
  <template v-else>
    <div class="tabs">
      <button
        v-for="(x, i) in ['角色图鉴', '基础规则', '玩法建议']"
        :aria-pressed="tab === i"
        :class="{ chosen: tab === i }"
        @click="tab = i"
      >
        {{ x }}
      </button>
    </div>
    <template v-if="tab === 0">
      <div class="between">
        <h3>{{ zh[n] || n }}人局 · {{ n - red }} 蓝 {{ red }} 红</h3>
        <button class="textBtn" v-if="!guest" @click="secret()">
          <LockKeyhole :size="15" />我的身份
        </button>
      </div>
      <div class="tabs" role="group" aria-label="筛选角色">
        <button
          :aria-pressed="!onlyCurrent"
          :class="{ chosen: !onlyCurrent }"
          @click="filterRoles(false)"
        >
          全部 {{ roles.length }} 种
        </button>
        <button
          :aria-pressed="onlyCurrent"
          :class="{ chosen: onlyCurrent }"
          :disabled="!present.length"
          @click="filterRoles(true)"
        >
          本局 {{ present.length }} 种
        </button>
      </div>
      <div class="roster">
        <button
          v-for="i in onlyCurrent ? present : guideOrder"
          :key="i"
          :class="{
            absent: !t.Roles?.includes(roles[i][0]),
            selected: focus === i,
          }"
          :aria-pressed="focus === i"
          @click="focus = i"
        >
          <Portrait :index="i" />
          <b :class="{ loss: i > 3 }">{{
            roles[i][0].replace("斯洛特", "")
          }}</b>
        </button>
      </div>
      <div class="box">
        <div class="between">
          <h3>{{ roles[focus][0] }}</h3>
          <span class="state" :class="{ loss: focus > 3 }"
            >{{ focus < 4 ? "蓝方" : "红方" }} ·
            {{ count ? "本局 " + count + " 人" : "本局未启用" }}</span
          >
        </div>
        <p>{{ selectedRole[1] }}</p>
        <div class="tip">
          <b>推荐玩法</b>
          <p>{{ selectedRole[2] }}</p>
        </div>
      </div>
      <p v-if="!guest" class="small centered">
        图鉴对全桌一致。点「我的身份」私下看本轮阵营。
      </p>
    </template>
    <div v-else-if="tab === 1">
      <div class="box">
        <h3>本桌设置</h3>
        <p>
          {{ t.Config.N }} 人 · 首任队长{{
            t.Config.First ? t.Config.First + " 号" : "随机"
          }}
        </p>
        <p>{{ activeRules }}</p>
        <p v-if="t.Config.RoleVariety">
          增强角色随机率已开启 · 连续拿到同一角色或红方的机会降低，仍可能重复。
        </p>
        <p v-if="t.Config.Lady && t.Holders?.length">
          女神传递　{{ t.Holders.join(" → ") }}
        </p>
        <p>{{ t.Roles?.join("、") }}</p>
      </div>
      <article class="box" v-for="(a, i) in guide">
        <h3>{{ a[0] }}</h3>
        <p>{{ a[1] }}</p>
      </article>
    </div>
    <div v-else>
      <details class="box">
        <summary>更多玩法 · 可选扩展</summary>
        <p class="small pad" v-for="i in [4, 5, 6, 7]">
          {{ rules[i][0] }} ·
          {{
            i === 6
              ? "开启后，第 2 次任务结束时可提前刺杀一次。若同时启用女神，先查验再确认。"
              : rules[i][1]
          }}
        </p>
      </details>
      <article
        v-for="(tip, i) in t.Config.Lady ? hints : hints.slice(0, -1)"
        class="box"
      >
        <h3>
          {{
            ["第一次玩", "带队时", "投组队票前", "准备出牌", "读懂女神线索"][i]
          }}
        </h3>
        <p>
          {{
            i === 4 && !t.Config.Twins
              ? "只有查验者能看结果。先记住查验对象，再结合组队投票判断。"
              : tip
          }}
        </p>
      </article>
    </div>
  </template>
</template>
