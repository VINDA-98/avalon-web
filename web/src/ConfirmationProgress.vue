<script setup lang="ts">
import { Clock3, WifiOff } from "lucide-vue-next";
import { computed } from "vue";
import type { Table } from "./client";

const props = defineProps<{
  table: Table;
  onDial?: boolean;
  compact?: boolean;
}>();
const task = computed(() => props.table.Phase === "mission");
const voting = computed(() => props.table.Phase === "vote" || task.value);
const verb = computed(() =>
  task.value ? "出牌" : voting.value ? "表决" : "确认",
);
const total = computed(() =>
  task.value ? props.table.Team?.length : props.table.Config.N,
);
const pending = computed(() =>
  voting.value ? props.table.PendingActions : props.table.PendingConfirmations,
);
</script>

<template>
  <div
    class="confirm-progress"
    :class="{ compact, balloting: voting }"
    role="status"
    aria-atomic="true"
  >
    <div class="confirm-count">
      <Clock3 :size="15" aria-hidden="true" />
      已{{ verb }} {{ table.Count }} / {{ total }}
      <strong v-if="pending?.length">
        待{{ verb }} {{ pending.length }} 人
      </strong>
    </div>
    <!-- On the round table each pending seat already has a clock and a label.
         Repeat the last few names together so the table can call them out. -->
    <div
      v-if="(onDial || compact) && pending && pending.length > 3"
      class="remaining-numbers"
    >
      {{ pending.join("、") }} 号
    </div>
    <ul v-else-if="pending?.length" :aria-label="'待' + verb + '玩家'">
      <li v-for="n in pending" :key="n">
        <b>{{ n }} 号</b>
        {{ table.Members[n - 1].Name }}
        <span v-if="!table.Members[n - 1].Online" class="absent">
          <WifiOff :size="12" aria-hidden="true" />离线
        </span>
        <span v-else-if="n === table.Me" class="self">我</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.confirm-progress {
  width: min(100%, 410px);
  margin: 14px auto;
  font: 500 14px/1.5 var(--sans);
  letter-spacing: normal;
  color: #f4f7ff;
  text-shadow: 0 1px 4px #020b19;
}
.confirm-count,
ul,
li,
.absent {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}
.confirm-count {
  color: #d6e2f1;
  font-variant-numeric: tabular-nums;
}
.confirm-count::before,
.confirm-count::after {
  content: "";
  height: 1px;
  width: 36px;
  background: linear-gradient(90deg, transparent, #c39855);
}
.confirm-count::after {
  transform: scaleX(-1);
}
strong,
b,
.absent {
  color: #ffda92;
}
strong {
  margin-left: 5px;
}
.remaining-numbers {
  margin-top: 5px;
  color: #ffdfab;
}
ul {
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-top: 9px;
}
li {
  white-space: nowrap;
}
.absent,
.self {
  font-size: 12px;
  gap: 2px;
}
.self {
  color: #a9dbff;
}
@media (max-height: 700px), (max-width: 360px) {
  .confirm-progress {
    font-size: 13px;
    margin-block: 6px;
  }
  ul {
    margin-top: 4px;
    gap: 3px 10px;
  }
}
.balloting {
  margin: 4px auto;
  min-height: 62px;
  font-size: 13px;
}
.balloting ul {
  margin-top: 3px;
  gap: 2px 11px;
}
.compact {
  font-size: 12px;
  min-height: 58px;
}
.compact .remaining-numbers {
  margin-top: 2px;
}
:global(.van-theme-light) .compact {
  color: inherit;
  text-shadow: none;
}
:global(.van-theme-light) .compact :is(b, strong, .absent, .remaining-numbers) {
  color: #88500e;
}
</style>
