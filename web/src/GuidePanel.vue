<script setup lang="ts">
import { roles, rules } from "./guide";
</script>
<template>
  <h4>基础规则 · 以八人局为例</h4>
  <details v-for="r in rules">
    <summary>{{ r[0] }}</summary>
    <p>{{ r[1] }}</p>
  </details>
  <h4>角色与策略</h4>
  <details v-for="r in roles">
    <summary>{{ r[0] }}</summary>
    <p>{{ r[1] }}</p>
    <p class="gold">{{ r[2] }}</p>
  </details>
</template>
