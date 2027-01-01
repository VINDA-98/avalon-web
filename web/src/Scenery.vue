<script setup lang="ts">
import Ornament from "./Ornament.vue";
import { less } from "./ux";
</script>
<template>
  <div class="land" aria-hidden="true"></div>
  <div v-if="!less" class="dust" aria-hidden="true">
    <i
      v-for="n in 16"
      :key="n"
      :style="{
        left: ((n * 137.53) % 100) + '%',
        top: ((n * n * 13.3) % 98) + '%',
        animationDelay: -(n % 12) + 's',
        animationDuration: 7 + (n % 9) + 's',
      }"
    ></i>
  </div>
  <div class="rim" aria-hidden="true">
    <Ornament kind="corner" v-for="i in 4" :key="i" />
  </div>
</template>
