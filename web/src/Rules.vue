<script setup lang="ts">
import { computed } from "vue";
import { options, type Config } from "./client";
const cfg = defineModel<Config>({ required: true });
const tasks = [
  "2 · 3 · 2 · 3 · 3",
  "2 · 3 · 4 · 3 · 4",
  "2 · 3 · 3 · 4 · 4",
  "3 · 4 · 4 · 5 · 5",
];
const red = computed(() => [2, 2, 3, 3, 3, 4][cfg.value.N - 5]);
const count = computed(() => {
  const c = cfg.value;
  return [+c.Twins, +c.Assassin, +c.Morgana, +c.Mordred, +c.Oberon].reduce(
    (a, b) => a + b,
    0,
  );
});
</script>
<template>
  <div class="group">
    <label class="line"
      ><span>房间人数</span
      ><select v-model.number="cfg.N" aria-label="人数">
        <option v-for="n in 6" :value="n + 4">{{ n + 4 }} 人</option>
      </select></label
    >
    <label class="line"
      ><span>首任队长</span
      ><select v-model.number="cfg.First">
        <option :value="0">随机</option>
        <option v-for="n in cfg.N" :value="n">{{ n }} 号</option>
      </select></label
    >
    <div class="line">
      <span>五次任务</span>{{ tasks[Math.min(cfg.N - 5, 3)] }}
    </div>
  </div>
  <div class="group">
    <label v-for="(v, k) in options" class="line"
      ><span>{{ v }}</span
      ><input type="checkbox" v-model="cfg[k]" role="switch"
    /></label>
  </div>
  <p>
    {{ cfg.N - red }} 蓝 · {{ red }} 红　{{
      cfg.Assassin ? "刺客执行刺杀" : "莫甘娜兼任刺杀"
    }}<br />梅林固定在场，其余席位以忠臣和爪牙补足。
  </p>
  <p v-if="cfg.N < 7 && (cfg.Lady || cfg.Twins)" class="red">
    5–6 人局请关闭女神和双兰。
  </p>
  <p v-else-if="count > red" class="red">
    红方角色超出 {{ count - red }} 席，请调整阵容。
  </p>
  <p v-else-if="!cfg.Morgana && (!cfg.Assassin || cfg.Percy)" class="red">
    请检查刺杀执行人和派西维尔的候选角色。
  </p>
</template>
