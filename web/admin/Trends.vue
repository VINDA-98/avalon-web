<script setup lang="ts">
import { computed, ref } from "vue";
import { exportRows, type Point } from "./api";
import { Download } from "lucide-vue-next";
const props = defineProps<{ points: Point[] }>();
const choice = ref<"games" | "users" | "peak">("games");
const max = computed(() =>
  Math.max(1, ...props.points.map((x) => x[choice.value] || 0)),
);
function download() {
  exportRows(
    [
      ["日期", "完成局数", "新增账号", "在线峰值"],
      ...props.points.map((x) => [x.day, x.games, x.users, x.peak]),
    ],
    "近七日统计",
  );
}
</script>
<template>
  <section class="paper plot">
    <div class="split">
      <h2>近七日趋势</h2>
      <div class="inline">
        <select v-model="choice" aria-label="趋势指标">
          <option value="games">完成局数</option>
          <option value="users">新增账号</option>
          <option value="peak">在线峰值</option></select
        ><button aria-label="导出统计" class="icon" @click="download">
          <Download />
        </button>
      </div>
    </div>
    <div class="chart">
      <div v-for="x in points">
        <b>{{ x[choice] ?? "—" }}</b><i
          :style="{
            height: Math.max(2, (100 * (x[choice] || 0)) / max) + 'px',
          }"
        ></i
        ><small>{{ x.day }}</small>
      </div>
    </div>
  </section>
</template>
