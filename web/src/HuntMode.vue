<script setup lang="ts">
import type { Config } from "./client";
import { huntRules } from "./hunt";
const mode = defineModel<Config["Hunt"]>();
</script>
<template>
  <section class="hunt-mode" aria-label="终局刺杀">
    <b>终局刺杀</b>
    <div class="pills">
      <button
        v-for="(rule, id) in huntRules"
        type="button"
        :key="id"
        :aria-pressed="(mode || 'classic') === id"
        :class="{ on: (mode || 'classic') === id }"
        @click="mode = id"
      >
        {{ rule.title }}
      </button>
    </div>
    <small>{{ huntRules[mode || "classic"].detail }}</small>
  </section>
</template>
<style scoped>
.hunt-mode {
  margin: 12px auto;
  padding: 8px 0;
  text-align: center;
  font-size: 14px;
}
.hunt-mode .pills {
  display: flex;
  justify-content: center;
  gap: 6px;
  margin: 8px 0;
}
.hunt-mode .pills button {
  flex: 0 1 104px;
  padding: 0 3px;
  min-height: 38px;
  font-size: 13px;
  border: 1px solid #95b2d45e;
  border-radius: 22px;
  color: inherit;
}
.hunt-mode .pills .on {
  background: linear-gradient(#ffe9b8, #deb777);
  color: #201509;
  border-color: #f5cf91;
}
.hunt-mode small {
  display: block;
  font-size: 12px;
  line-height: 1.6;
  opacity: 0.92;
}
</style>
