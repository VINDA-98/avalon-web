<script setup lang="ts">
import {
  Crown,
  Flower2,
  ScrollText,
  Swords,
  ShieldCheck,
  Feather,
  Vote,
  Dices,
} from "lucide-vue-next";
defineProps<{ kind: string }>();
</script>
<template>
  <svg
    v-if="kind === 'propose' || kind === 'early'"
    viewBox="0 0 40 54"
    class="drop-shadow aspect-[40/54]"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="aurum" x1="0%" x2="93%" y1="0%" y2="38%">
        <stop stop-color="#8f581e" />
        <stop offset=".28" stop-color="#ffefa6" />
        <stop offset=".54" stop-color="#e1a453" />
        <stop offset=".74" stop-color="#ffffce" />
        <stop offset="1" stop-color="#b67b31" />
      </linearGradient>
    </defs>
    <g stroke="url(#aurum)" stroke-linejoin="round" stroke-width="1.05">
      <path d="M20 1l3 3-3 3-3-3z" fill="#9e6d37" />
      <path d="M18 7h4v12h-4z M18 8l4 3-4 3 4 3 M18 11l4 3-4 3" />
      <path
        d="M2 21l3.4-3.3L9 20l7.6-1.7L20 16l3.4 2.3L31 20l3.7-2.3L38 21l-3 3-4-2-7.5 1L20 27l-3.5-4L9 22l-4 2z"
        fill="#734524"
      />
      <path
        d="M6 21h10l4-3 4 3h10M16 21l4 3 4-3M17.4 24l.6 18 2 10 2-10 .6-18M20 26v24"
      />
    </g>
    <path d="M20 18l2.5 3-2.5 3-2.5-3z" fill="#fff0ad" />
  </svg>
  <component
    v-else
    :is="
      (
        {
          lady: Flower2,
          read: Flower2,
          kill: Swords,
          lobby: Crown,
          result: Crown,
          quest: Feather,
          mission: ShieldCheck,
          vote: Vote,
          ballot: ScrollText,
          deal: Dices,
        } as any
      )[kind] || ShieldCheck
    "
    class="text-[#ffe2a3] aspect-square p-0.5"
    :stroke-width="1.45"
  />
</template>
