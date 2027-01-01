<script setup lang="ts">
import { computed, onMounted } from "vue";
import { Crown, PawPrint, VenetianMask, Shield } from "lucide-vue-next";
import { portraitReady, portraits } from "./artwork";
import { roles, art } from "./guide";
const props = defineProps<{ role?: string }>();
const idx = computed(() => roles.findIndex(([r]) => r === props.role));
const image = computed(() => art[idx.value] ?? -1);
const fallback = computed(
  () => [Crown, PawPrint, VenetianMask][idx.value - 7] || Shield,
);
onMounted(() => void portraits.load());
</script>
<template>
  <i
    v-if="image >= 0 && portraitReady"
    aria-hidden="true"
    class="face"
    :style="{
      backgroundPosition:
        (image % 2 ? 66.6667 : 0) +
        '% ' +
        (100 * Math.floor(image / 2)) / 3 +
        '%',
    }"
  ></i>
  <i v-else class="face placeholder" aria-hidden="true"
    ><component :is="fallback"
  /></i>
</template>
