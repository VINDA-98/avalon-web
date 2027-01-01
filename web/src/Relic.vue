<script setup lang="ts">
import { useId } from "vue";
defineProps<{ kind: string; size?: number }>();
const k = "gold" + useId(),
  g = "url(#" + k + ")",
  c = "url(#c" + k + ")";
</script>
<template>
  <svg
    viewBox="0 0 64 64"
    fill="none"
    :width="size || 48"
    :height="size || 48"
    class="relic"
    aria-hidden="true"
  >
    <defs>
      <linearGradient :id="k" x1="0" x2="1" y1=".2" y2=".45">
        <stop stop-color="#9e6227" />
        <stop offset=".22" stop-color="#fff3bb" />
        <stop offset=".45" stop-color="#d3954a" />
        <stop offset=".65" stop-color="#fff8cb" />
        <stop offset="1" stop-color="#b8742d" />
      </linearGradient>
      <linearGradient :id="'c' + k" x1=".1" x2=".92" y1=".1" y2=".45">
        <stop
          :stop-color="kind === 'no' || kind === 'bad' ? '#8d1d32' : '#092659'"
        />
        <stop
          offset=".46"
          :stop-color="kind === 'no' || kind === 'bad' ? '#db545a' : '#3478bd'"
        />
        <stop
          offset="1"
          :stop-color="kind === 'no' || kind === 'bad' ? '#75132d' : '#092b61'"
        />
      </linearGradient>
    </defs>
    <g
      :stroke="g"
      stroke-width="1.6"
      stroke-linejoin="round"
      stroke-linecap="round"
    >
      <g v-if="kind === 'yes' || kind === 'no'">
        <path d="M9 5H55V61L32 51 9 61Z" :fill="c" />
        <path
          d="M13 10V55L32 47 51 55V10M13 14H51M16 18L19 20 22 18M42 18L45 20 48 18"
          stroke-width=".9"
        />
        <rect x="4" y="4" width="56" height="3" rx="1.5" :fill="g" />
        <circle cx="4" cy="5" r="2" :fill="g" />
        <circle cx="60" cy="5" r="2" :fill="g" />
        <path
          :d="kind === 'yes' ? 'M22 32l7 7 14-15' : 'M24 24l16 16M24 40l16-16'"
          stroke="#fffae8"
          stroke-width="3.5"
        />
      </g>
      <g v-else-if="kind === 'crown'" :fill="g">
        <path d="M5 18L19 31L32 9L45 31L59 18L52 46H12Z M12 50H52V54H12Z" />
        <circle cx="32" cy="8" r="3.3" />
        <circle cx="5" cy="17" r="3.2" />
        <circle cx="59" cy="17" r="3.2" />
        <path fill="#124475" d="M32 23l6 9-6 9-6-9Z" />
      </g>
      <g v-else-if="kind === 'blade'">
        <path d="M32 2l4 5-2 3v12h-4V10l-2-3Z" :fill="g" />
        <path d="M26 25l1 21 5 16 5-16 1-21Z" fill="#e2eff6" />
        <path d="M32 28v32l5-15 1-19Z" fill="#7e9aba" />
        <path
          d="M8 24l4-5 4 3 10-1 6-5 6 5 10 1 4-3 4 5-5 4-5-3-9 2-5 5-5-5-9-2-5 3Z"
          fill="#7f4a22"
        />
        <path d="M32 20l4 4-4 4-4-4Z" fill="#ef6269" />
      </g>
      <g v-else-if="kind === 'lady'">
        <path
          d="M32 52Q5 54 2 33Q22 31 32 52M32 52Q59 54 62 33Q42 31 32 52"
          fill="#12a7bd"
        />
        <path
          d="M32 51Q7 42 13 17Q31 23 32 51M32 51Q57 42 51 17Q33 23 32 51"
          fill="#7cdeea"
        />
        <path d="M32 3Q12 29 32 48Q52 29 32 3" fill="#e1ffff" />
        <path d="M32 15l4 12-4 10-4-10Z" fill="#169ab8" />
        <path d="M7 54Q32 47 57 54M17 58Q32 62 47 58" />
      </g>
      <g v-else-if="kind === 'ok' || kind === 'bad' || kind === 'mask'">
        <path
          d="M32 3Q19 12 8 11L10 34Q12 49 32 61Q52 49 54 34L56 11Q45 12 32 3"
          :fill="c"
        />
        <path
          d="M32 9Q20 16 13 15L15 34Q17 47 32 55Q47 47 49 34L51 15Q44 16 32 9Z"
          stroke-width=".8"
        />
        <path v-if="kind === 'ok'" d="M21 31l8 8 14-17" stroke-width="4" />
        <path
          v-else-if="kind === 'bad'"
          d="M32 7L24 27l11 1-7 9 6 1-4 18 12-23-6-1 6-10-11 1Z"
          :fill="g"
        />
        <path
          v-else
          d="M32 14Q34 29 45 30Q35 33 32 47Q30 33 19 30Q30 29 32 14Z"
          :fill="g"
        />
      </g>
      <g v-else transform="rotate(9 32 32)">
        <path
          d="M12 11Q23 1 38 8Q47 12 58 6L52 18L58 30Q51 37 38 31Q26 25 12 34Z"
          :fill="c"
        />
        <path
          d="M12 14Q23 4 38 11Q47 15 55 10M12 31Q25 22 38 28Q49 33 56 28"
          stroke-width=".8"
        />
        <path d="M12 6V60M10 6V60" stroke-width="2" />
        <path d="M11 0l4 6-4 5-4-5Z" :fill="g" />
        <path d="M31 10l2 6 6 1-6 1-2 6-2-6-6-1 6-1Z" :fill="g" />
      </g>
    </g>
  </svg>
</template>
