<script setup lang="ts">
import { computed, onMounted } from "vue";
import {
  WandSparkles,
  Eye,
  ShieldCheck,
  Sword,
  MoonStar,
  Slice,
  Swords,
  Crown,
  PawPrint,
  VenetianMask,
} from "lucide-vue-next";
import { art } from "./guide";
import { portraitReady, portraits } from "./artwork";
const p = defineProps<{ index: number }>();
const emblems = [
  WandSparkles,
  Eye,
  ShieldCheck,
  Sword,
  MoonStar,
  Slice,
  Swords,
  Crown,
  PawPrint,
  VenetianMask,
];
const pos = computed(() => art[p.index]);
const loaded = computed(() => pos.value >= 0 && portraitReady.value);
onMounted(() => {
  void portraits.load();
});
</script>
<template>
  <div
    class="paint"
    :class="{ alt: !loaded, preview: loaded && !portraits.src.value }"
    :style="
      loaded
        ? {
            backgroundPosition:
              (pos % 2 ? '100%' : '0') +
              ' ' +
              (Math.floor(pos / 2) * 100) / 3 +
              '%',
          }
        : {}
    "
    aria-hidden="true"
  >
    <component
      :is="emblems[index] || ShieldCheck"
      class="crest"
      :class="{ crimson: index > 3 }"
      :stroke-width="1.5"
    />
  </div>
</template>
