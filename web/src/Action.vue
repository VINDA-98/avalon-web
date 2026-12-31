<script setup lang="ts">
import { Button as VanButton } from "vant";
import "vant/es/button/style/index.mjs";
import { computed } from "vue";
const props = defineProps<{
  plain?: boolean;
  marked?: boolean;
  disabled?: boolean;
}>();
const appearance = computed(() =>
  props.plain
    ? {
        borderColor: props.marked ? "#ffedcd" : "#fceaca8a",
        color: "#fff4dc",
        background: "#041e3859",
        boxShadow: props.marked ? "inset 0 0 0 .7px #ffedcdbb" : "none",
      }
    : props.disabled
      ? { color: "#e0e7eb", borderColor: "#9db2be85", background: "#1e4057b0" }
      : {
          borderColor: "#fff4d2",
          background: "linear-gradient(180deg,#fff8e7 0%,#f3d8a3 100%)",
          color: "#0a2943",
          boxShadow:
            "inset 0 0 0 1px #bf934e,inset 0 0 0 2.4px #fff4d4,0 3px 7px #00182860",
        },
);
</script>
<template>
  <van-button
    :disabled="disabled"
    round
    class="!h-11 !px-0.5 !bg-transparent !border-none !opacity-100 !text-[14px] press"
  >
    <span
      class="relative inline-flex whitespace-nowrap items-center justify-center rounded-full text-[14px] font-semibold border"
      :class="plain ? 'w-[66px] h-8' : 'px-[15px] min-w-[92px] h-[34px]'"
      :style="appearance"
      ><slot
    /></span>
  </van-button>
</template>
