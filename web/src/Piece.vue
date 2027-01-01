<script setup lang="ts">
import { computed } from "vue";
const p = withDefaults(
  defineProps<{
    n: number;
    selected?: boolean;
    moon?: boolean;
    empty?: boolean;
    size?: string;
  }>(),
  { size: "44px" },
);
const enamel = computed(() =>
  p.moon
    ? "radial-gradient(circle at 35% 24%,#224366,#040f21 72%)"
    : p.selected
      ? "radial-gradient(ellipse at 35% 22%,#3863b2,#12387c 52%,#04183e 95%)"
      : "radial-gradient(ellipse at 35% 22%,#fffef9,#f3e9d6 57%,#e3c497 95%)",
);
</script>
<template>
  <span
    class="relative shrink-0 inline-grid place-items-center aspect-square rounded-full select-none"
    :style="{
      width: size,
      containerType: 'inline-size',
      background:
        'linear-gradient(143deg,#88501b 2%,#f7d184 12%,#fff5d7 24%,#be7d2d 40%,#ffebaa 56%,#804513 78%,#ffdf88 96%)',
      boxShadow:
        '0 2px 2px #24130872, 0 5px 10px #06132630, inset 0 0 0 .65px #eed08b',
    }"
  >
    <span
      class="absolute inset-[4.6%] rounded-full grid place-items-center leading-none"
      :style="{
        background: empty ? '#10314b' : enamel,
        color: moon
          ? '#ffefcf'
          : selected
            ? '#fffdf5'
            : empty
              ? '#f5dfa8'
              : '#0c263e',
        boxShadow:
          'inset 0 0 0 1px #9063329c,inset 0 0 0 1.7px #fffff1af,inset 0 2px 5px #91683b30',
      }"
    >
      <b
        class="text-[66cqw] tabular-nums relative"
        :class="[
          n > 9 ? '!text-[53cqw]' : '',
          selected ? 'drop-shadow-md' : '',
        ]"
        style="
          font-family: Baskerville, Georgia, &quot;Times New Roman&quot;, serif;
          line-height: 1;
        "
        >{{ n }}</b
      >
    </span>
    <slot />
  </span>
</template>
