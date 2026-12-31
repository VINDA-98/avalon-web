<script setup lang="ts">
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
const flags = ref(false);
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
      :class="{ on: !flags }"
      :aria-pressed="!flags"
      @click="flags = false"
    >
      <Compass />圆桌揭晓
    </button>
    <button :class="{ on: flags }" :aria-pressed="flags" @click="flags = true">
      <Flag />阵营双旗
    </button>
  </div>
  <div class="endgame revealhead">
    <h2>{{ t.Winner }}方获胜</h2>
    <p class="sub">
      {{ t.Reason
      }}<template v-if="t.Target">
        · {{ t.EarlyUsed ? "提前" : "终局" }}刺杀 {{ t.Assailant }} →
        {{ t.Target }} 号</template
      >
    </p>
    <button v-if="last" class="last-decision" @click="show('latest')">
      末次表决 · {{ last.Yes?.length || 0 }} 赞成
      {{ last.No?.length || 0 }} 反对<ChevronRight />
    </button>
  </div>
  <div v-if="!flags" class="orbit result reveal">
    <div class="glass"></div>
    <Ornament kind="dial" />
    <div class="heart">
      <Relic :kind="t.Winner === '蓝' ? 'ok' : 'bad'" :size="50" />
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
