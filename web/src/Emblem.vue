<script setup lang="ts">
import {
  ChessKnight,
  Bird,
  MountainSnow,
  MoonStar,
  Feather,
  Flame,
  Castle,
} from "lucide-vue-next";
defineProps<{ k: number; round?: boolean }>();
const marks = [
  ChessKnight,
  Bird,
  MountainSnow,
  MoonStar,
  Feather,
  Flame,
  Castle,
];
</script>
<template>
  <span class="crest" :class="['c' + (k % 7), { medal: round }]"
    ><span><component :is="marks[k % 7]" :size="27" :stroke-width="1.7" /></span
  ></span>
</template>
