<script setup lang="ts">
import { computed, ref } from "vue";
import {
  Check,
  ChevronRight,
  ChevronLeft,
  X,
  UsersRound,
} from "lucide-vue-next";
import { zh } from "./guide";
import type { RecordItem } from "./client";

// The summary can only see names and the public proposal log, even during a reveal.
const props = defineProps<{
  names: string[];
  history: RecordItem[];
  players: boolean;
  seat: number;
}>();
const emit = defineEmits<{ player: [seat: number]; vote: [quest: number] }>();
const missions = computed(() => props.history.filter((row) => row.Pass));
const complete = computed(() =>
  missions.value.filter(
    (row) => row.Result === "成功" || row.Result === "失败",
  ),
);
const losses = computed(() =>
  complete.value.filter((row) => row.Result === "失败"),
);
const selection = ref<number[]>();
const selected = computed(
  () =>
    selection.value ??
    (losses.value.length > 1 ? losses.value.map((row) => row.Quest) : []),
);
function compare(q: number) {
  const current = selected.value;
  selection.value = current.includes(q)
    ? current.filter((v) => v !== q)
    : [...current, q];
}
const comparisons = computed(() => {
  const chosen = complete.value.filter((row) =>
    selected.value.includes(row.Quest),
  );
  if (chosen.length < 2) return [];
  const appearances = (n: number) =>
    chosen.filter((row) => row.Team.includes(n)).length;
  const common = chosen[0].Team.filter((n) => appearances(n) === chosen.length);
  return [
    { label: chosen.length === 2 ? "两次都在" : "三次都在", members: common },
    ...chosen.map((row) => ({
      label: "仅任务" + zh[row.Quest],
      members: row.Team.filter((n) => appearances(n) === 1),
    })),
  ];
});
const roster = computed(() =>
  props.names.map((name, i) => ({
    name,
    n: i + 1,
    trips: complete.value.filter((row) => row.Team.includes(i + 1)),
  })),
);
const player = computed(() => roster.value[props.seat - 1]);
const votes = computed(() =>
  props.history.filter(
    (r) => r.Yes?.includes(props.seat) || r.No?.includes(props.seat),
  ),
);
const total = (result: string) =>
  player.value.trips.filter((row) => row.Result === result).length;
const seatName = (n: number) => n + " 号 " + props.names[n - 1];
const picked = (q: number) => selected.value.includes(q);
</script>

<template>
  <section class="journeys">
    <template v-if="!players">
      <section
        class="compare"
        v-if="complete.length >= 2"
        aria-label="共同出征"
      >
        <div class="line">
          <b
            ><UsersRound :size="17" />{{
              !selection && losses.length >= 2 ? "失败任务共同出征" : "对比出征"
            }}</b
          >
          <button v-if="selected.length" @click="selection = []">
            清除选择
          </button>
        </div>
        <div class="choices">
          <button
            v-for="row in complete"
            :key="row.Quest"
            :aria-pressed="picked(row.Quest)"
            :aria-label="'对比任务' + zh[row.Quest]"
            :disabled="!picked(row.Quest) && selected.length >= 3"
            @click="compare(row.Quest)"
          >
            任务{{ zh[row.Quest] }}
          </button>
        </div>
        <p v-if="!comparisons.length" class="muted-note">
          选择两次或三次已完成的任务，查看共同出征。
        </p>
        <div v-else aria-live="polite">
          <div class="match" v-for="g in comparisons" :key="g.label">
            <span>{{ g.label }}</span>
            <span v-if="!g.members.length">无</span>
            <button v-for="n in g.members" :key="n" @click="emit('player', n)">
              {{ n }} {{ names[n - 1] }}
            </button>
          </div>
          <p v-if="selected.length === 3" class="muted-note">
            只参加其中两次的玩家可在下方名单查看。
          </p>
        </div>
      </section>
      <p v-if="!missions.length" class="muted-note">
        暂无出征记录。被否决的提案可在「投票」查看。
      </p>
      <article v-for="row in missions" :key="row.Quest" class="trip">
        <button
          class="line"
          @click="emit('vote', row.Quest)"
          :aria-label="'任务' + zh[row.Quest] + ' · 查看组队投票'"
        >
          <b>任务{{ zh[row.Quest] }}</b>
          <span
            :class="{ won: row.Result === '成功', lost: row.Result === '失败' }"
          >
            <component
              v-if="row.Result"
              :is="row.Result === '成功' ? Check : X"
              :size="16"
            />
            {{ row.Result || "执行中" }} <ChevronRight :size="15" />
          </span>
        </button>
        <div class="squad">
          <button
            v-for="n in row.Team"
            :key="n"
            :aria-label="seatName(n)"
            @click="emit('player', n)"
          >
            <i>{{ n }}</i
            >{{ names[n - 1] }}
          </button>
        </div>
        <p class="muted-note">
          {{ row.Leader }} 号带队 ·
          {{ row.Result ? row.Fails + " 张失败牌" : "等待任务结果"
          }}<template v-if="names.length >= 7 && row.Quest === 4">
            · 需 2 张才失败</template
          >
        </p>
      </article>
    </template>
    <template v-else-if="!player">
      <p class="muted-note">点座号查看同队成员和表决记录</p>
      <div class="travelers">
        <button
          v-for="p in roster"
          :key="p.n"
          :aria-label="seatName(p.n)"
          @click="emit('player', p.n)"
        >
          <i>{{ p.n }}</i><b>{{ p.name }}</b>
          <span class="trips"
            ><span
              v-for="row in p.trips"
              :key="row.Quest"
              :title="'任务' + zh[row.Quest] + row.Result"
              :class="row.Result === '成功' ? 'won' : 'lost'"
            >
              {{ zh[row.Quest]
              }}<component
                :is="row.Result === '成功' ? Check : X"
                :size="13"
              /> </span
            ><small v-if="!p.trips.length">暂未出征</small></span
          >
          <ChevronRight :size="14" />
        </button>
      </div>
    </template>
    <template v-else>
      <button class="back" @click="emit('player', 0)">
        <ChevronLeft :size="16" />全员出征记录
      </button>
      <h3>{{ seatName(seat) }}</h3>
      <p class="totals">
        出征 {{ player.trips.length }} 次　<span class="won"
          >成功 {{ total("成功") }}</span
        >　<span class="lost">失败 {{ total("失败") }}</span>
      </p>
      <article v-for="row in missions" :key="row.Quest" class="log">
        <div class="line">
          <b>任务{{ zh[row.Quest] }}</b>
          <span
            v-if="row.Team.includes(seat)"
            :class="{ won: row.Result === '成功', lost: row.Result === '失败' }"
            >{{ row.Result || "执行中" }}</span
          >
          <span v-else>未出征</span>
        </div>
        <div class="match" v-if="row.Team.includes(seat)">
          <span>同队</span>
          <button
            v-for="n in row.Team.filter((n) => n !== seat)"
            :key="n"
            @click="emit('player', n)"
          >
            {{ n }} {{ names[n - 1] }}
          </button>
        </div>
      </article>
      <details class="ballots">
        <summary>
          组队表决 · 赞成
          {{ votes.filter((r) => r.Yes?.includes(seat)).length }} 次 · 反对
          {{ votes.filter((r) => r.No?.includes(seat)).length }} 次
        </summary>
        <div class="line" v-for="row in votes" :key="row.Quest + '-' + row.Try">
          <span
            >任务{{ zh[row.Quest] }} · 第{{ row.Try }}次{{
              row.Leader === seat ? " · 队长" : ""
            }}
            <small
              >{{
                row.Team.includes(seat)
                  ? row.Pass
                    ? "入队"
                    : "提名未出征"
                  : "未入选"
              }}
              · {{ row.Pass ? "通过" : "否决" }}</small
            ></span
          >
          <b :class="{ lost: row.No?.includes(seat) }">{{
            row.No?.includes(seat) ? "反对" : "赞成"
          }}</b>
        </div>
      </details>
      <p class="muted-note">
        仅统计公开的组队表决和任务结果。个人任务牌始终保密。
      </p>
    </template>
  </section>
</template>
<style scoped>
.journeys {
  --gold: #735012;
  --faint: #52627d;
  --edge: #aa80454d;
  --success: #116a62;
  --failure: #ac3430;
  font-size: 14px;
  line-height: 1.55;
}
:is(.van-theme-dark, .moonSheet) .journeys {
  --gold: #ffdb92;
  --faint: #c1cfe1;
  --success: #99e5df;
  --failure: #ffa292;
}
.journeys .line,
.journeys .line > b,
.line > span,
.back,
.choices,
.match,
.travelers button,
.trips,
.trips span {
  display: flex;
  align-items: center;
  gap: 6px;
}
.journeys .line {
  width: 100%;
  justify-content: space-between;
  min-height: 36px;
}
.journeys b,
.back,
.ballots summary {
  color: var(--gold);
}
.journeys .line > b {
  font: 600 16px var(--serif);
}
.journeys .won {
  color: var(--success);
}
.journeys .lost {
  color: var(--failure);
}
.journeys .muted-note,
.match > span,
.journeys small {
  color: var(--faint);
  font-size: 13px;
}
.journeys .muted-note {
  margin: 4px 0 8px;
}
.compare,
.trip,
.log,
.travelers button,
.ballots .line {
  padding: 7px 0;
  border-bottom: 1px solid var(--edge);
}
.choices {
  gap: 4px;
  padding: 4px 0 7px;
}
.choices button {
  flex: 1;
  min-height: 35px;
  max-width: 84px;
  border-radius: 24px;
  border: 1px solid var(--edge);
  font-size: 13px;
}
.choices button[aria-pressed="true"] {
  background: linear-gradient(#ffe7b6, #ecba6a);
  color: #12233d;
  font-weight: 700;
}
.choices button:disabled {
  opacity: 0.58;
}
.match {
  flex-wrap: wrap;
  gap: 0 9px;
  min-height: 30px;
}
.match > span:first-child {
  min-width: 4.5em;
}
.match button,
.back,
.line button {
  min-height: 34px;
}
.squad {
  display: flex;
  justify-content: space-evenly;
  gap: 2px;
  margin: 6px 0;
}
.squad button {
  display: grid;
  gap: 4px;
  justify-items: center;
  min-width: 0;
  flex: 1;
  font-size: clamp(11px, 3.4vw, 14px);
  overflow-wrap: anywhere;
}
.journeys i {
  display: grid;
  place-items: center;
  border: 1px solid #bc945d;
  border-radius: 50%;
  font: 700 18px Georgia;
  width: 34px;
  aspect-ratio: 1;
  color: #ffdea1;
  background: radial-gradient(ellipse at 30% 0, #25446a, #061730);
}
.trip .muted-note,
.totals,
.journeys h3 {
  text-align: center;
}
.travelers button {
  width: 100%;
  text-align: left;
  min-height: 52px;
}
.travelers b {
  font-size: clamp(12px, 3.5vw, 14px);
}
.trips {
  margin-left: auto;
  flex-wrap: wrap;
  justify-content: end;
  gap: 5px;
}
.trips span {
  gap: 1px;
  font-size: 13px;
}
.log .match > span:first-child {
  min-width: 2.5em;
}
.log .line > span {
  font-size: 13px;
}
.ballots summary {
  cursor: pointer;
  min-height: 44px;
  line-height: 44px;
}
.ballots .line > span {
  align-items: flex-start;
  display: grid;
  gap: 1px;
}
</style>
