<script setup lang="ts">
import { Clock3, WifiOff } from "lucide-vue-next";
import type { Table } from "./client";

defineProps<{ table: Table; onDial?: boolean }>();
</script>

<template>
  <div class="confirm-progress" role="status" aria-atomic="true">
    <div class="confirm-count">
      <Clock3 :size="15" aria-hidden="true" />
      已确认 {{ table.Count }} / {{ table.Config.N }}
      <strong v-if="table.PendingConfirmations?.length">
        待确认 {{ table.PendingConfirmations.length }} 人
      </strong>
    </div>
    <!-- On the round table each pending seat already has a clock and a label.
         Repeat the last few names together so the table can call them out. -->
    <div
      v-if="
        onDial &&
        table.PendingConfirmations &&
        table.PendingConfirmations.length > 3
      "
      class="remaining-numbers"
    >
      {{ table.PendingConfirmations.join("、") }} 号
    </div>
    <ul v-else-if="table.PendingConfirmations?.length" aria-label="待确认玩家">
      <li v-for="n in table.PendingConfirmations" :key="n">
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
</style>
