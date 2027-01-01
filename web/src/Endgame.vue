<script setup lang="ts">
import { lakeTable } from "./ux";
import { computed, ref } from "vue";
import { Compass, Flag, ChevronRight } from "lucide-vue-next";
import type { Table } from "./client";
import { show } from "./client";
import Ornament from "./Ornament.vue";
import Relic from "./Relic.vue";
import Medallion from "./Medallion.vue";
import { position } from "./seating";
const props = defineProps<{ table: Table }>();
const emit = defineEmits<{ player: [seat: number] }>();

const merlin = computed(
  () => props.table.Members.findIndex((m) => m.Role === "梅林") + 1,
);
const hasDuel = computed(
  () =>
    !!(
      merlin.value &&
      props.table.Members[props.table.Assailant - 1]?.Role &&
      props.table.Members[props.table.Target - 1]?.Role
    ),
);
const mode = ref(hasDuel.value && !lakeTable.value ? "duel" : "seats");
const flips = computed(
  () =>
    props.table.Plan?.slice(0, props.table.Quest).flatMap((swap, i) =>
      swap ? [i + 1] : [],
    ) || [],
);
const twins = computed(() =>
  props.table.Members.flatMap((m, i) =>
    m.Role?.endsWith("兰斯洛特") ? [{ ...m, seat: i + 1 }] : [],
  ),
);
const t = computed(() => props.table);
const sides = computed(() =>
  ["蓝", "红"].map((color) => ({
    color,
    score: color === "蓝" ? t.value.Blue : t.value.Red,
    members: t.value.Members.map((member, i) => ({
      ...member,
      n: i + 1,
    })).filter((m) => m.Color === color),
  })),
);
const identity = (seat: number) => {
  const m = t.value.Members[seat - 1];
  return seat + " 号 " + m.Name + "，" + m.Role + "，最终" + m.Color + "方";
};
const last = computed(() =>
  t.value.Rejected === 5 ? t.value.History?.at(-1) : undefined,
);
const short = (role?: string) =>
  role?.endsWith("兰斯洛特") ? "兰斯洛特" : role;
</script>
<template>
  <div class="tabs resultswitch">
    <button
      v-if="hasDuel"
      :class="{ on: mode === 'duel' }"
      :aria-pressed="mode === 'duel'"
      @click="mode = 'duel'"
    >
      刺杀回顾
    </button>
    <button
      :class="{ on: mode === 'seats' }"
      :aria-pressed="mode === 'seats'"
      @click="mode = 'seats'"
    >
      <Compass />圆桌揭晓
    </button>
    <button
      :class="{ on: mode === 'flags' }"
      :aria-pressed="mode === 'flags'"
      @click="mode = 'flags'"
    >
      <Flag />阵营双旗
    </button>
  </div>
  <div class="endgame revealhead">
    <Relic v-if="mode === 'duel'" kind="crown" :size="68" />
    <h2>{{ t.Winner ? t.Winner + "方获胜" : "追猎完成" }}</h2>
    <p class="sub">
      {{ t.Reason
      }}<template v-if="mode === 'duel'">
        · 任务比分 {{ t.Blue }} 比 {{ t.Red }}</template
      ><template v-else-if="t.Target">
        · {{ t.EarlyUsed ? "提前" : "终局" }}刺杀 {{ t.Assailant }} →
        {{ t.Target }} 号</template
      >
    </p>
    <button v-if="last" class="last-decision" @click="show('latest')">
      末次表决 · {{ last.Yes?.length || 0 }} 赞成
      {{ last.No?.length || 0 }} 反对<ChevronRight />
    </button>
  </div>
  <section v-if="mode === 'duel'" class="reveal duel-review">
    <h3>{{ t.EarlyUsed ? "提前" : "终局" }}刺杀</h3>
    <div class="transfer-pair">
      <template v-for="(seat, i) in [t.Assailant, t.Target]" :key="seat">
        <Relic v-if="i" kind="blade" :size="38" />
        <button
          :aria-label="identity(seat)"
          :disabled="t.Spectating"
          @click="emit('player', seat)"
        >
          <b>{{ seat }}</b>{{ t.Members[seat - 1].Name }} ·
          {{ short(t.Members[seat - 1].Role) }}
        </button>
      </template>
    </div>
    <p v-if="t.Attempts?.length">
      共 {{ t.Attempts.length }} 刀 ·
      {{ t.Attempts.map((n) => n + " 号").join(" → ") }}
    </p>
    <p v-if="merlin">梅林是 {{ merlin }} 号{{ t.Members[merlin - 1].Name }}</p>
    <template v-if="twins.length">
      <h3>
        {{
          flips.length
            ? "任务 " + flips.join("、") + " 前换阵"
            : "本局双兰未换阵"
        }}
      </h3>
      <p v-for="m in twins" :key="m.seat">
        {{ m.seat }} 号{{ m.Name }}　初始{{ m.Role?.slice(0, 1) }}兰　→　
        <span :class="m.Color === '蓝' ? 'blue' : 'red'"
          >最终{{ m.Color }}方</span
        >
      </p>
    </template>
  </section>
  <div v-else-if="mode === 'seats'" class="orbit result reveal">
    <div class="glass"></div>
    <Ornament kind="dial" />
    <div class="heart">
      <Relic
        :kind="!t.Winner ? 'blade' : t.Winner === '蓝' ? 'ok' : 'bad'"
        :size="50"
      />
      <strong
        ><span class="blue">{{ t.Blue }}</span> ·
        <span class="red">{{ t.Red }}</span></strong
      >
      <small>任务比分</small>
    </div>
    <button
      v-for="(m, i) in t.Members"
      :key="i"
      class="orbit-seat"
      :class="m.Color === '红' ? 'scarlet' : 'azure'"
      :style="position(i + 1, t.Config.N)"
      :aria-label="identity(i + 1)"
      :disabled="t.Spectating"
      @click="emit('player', i + 1)"
    >
      <span class="token"
        ><Medallion :role="m.Role" /><b class="serial">{{ i + 1 }}</b
        ><Relic v-if="t.Target === i + 1" class="chief" kind="blade" :size="26"
      /></span>
      <span class="who"
        >{{ m.Name }}<em v-if="i + 1 === t.Me && m.Name.length <= 2"> · 我</em
        ><small>{{ short(m.Role) }}</small></span
      >
    </button>
  </div>
  <div v-else class="standards reveal">
    <div
      v-for="side in sides"
      :key="side.color"
      class="standard"
      :class="{ wine: side.color === '红', many: side.members.length > 5 }"
    >
      <strong>{{ side.color }}方 · {{ side.score }} 分</strong>
      <div>
        <button
          v-for="m in side.members"
          :key="m.n"
          :aria-label="identity(m.n)"
          :disabled="t.Spectating"
          @click="emit('player', m.n)"
        >
          <Medallion :role="m.Role" /><span
            ><b>{{ m.n }} · {{ m.Name }}</b
            ><small>{{ short(m.Role) }}</small></span
          >
        </button>
      </div>
    </div>
  </div>
</template>
