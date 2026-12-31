<script setup lang="ts">
defineProps({ kind: String });
</script>
<template>
  <svg
    v-if="kind === 'sword'"
    class="seal"
    viewBox="0 0 190 86"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="brass" x2=".15" y2="1">
        <stop stop-color="#975422" />
        <stop offset=".18" stop-color="#fff4ca" />
        <stop offset=".43" stop-color="#cd8e44" />
        <stop offset=".62" stop-color="#fff0b1" />
        <stop offset="1" stop-color="#996533" />
      </linearGradient>
    </defs>
    <g
      v-for="i in [1, -1]"
      :key="i"
      :transform="i === 1 ? '' : 'translate(190) scale(-1 1)'"
      fill="url(#brass)"
    >
      <path
        d="M89 74Q51 67 48 28Q53 64 89 73 M77 76H2L68 74M29 75l6-2 9 2-9 2Z"
      />
      <g
        v-for="n in 7"
        :key="n"
        :transform="'rotate(' + (-n * 10 + 8) + ' 92 28)'"
      >
        <path d="M48 35Q41 25 46 18Q49 21 48 35 M49 37Q49 23 57 22L55 29Z" />
      </g>
    </g>
    <g fill="url(#brass)" stroke="#ffdc96" stroke-width=".7">
      <path
        d="M95 1l4 6-2 4v17l-2 5-2-5V11l-2-4ZM69 34l4-7 18 2 4-4 4 4 18-2 4 7-5-3-17 5-4 6-4-6-17-5Z"
      />
      <path d="M91 37l4 6 4-6-1 34-3 14-3-14Z" />
    </g>
    <path d="M95 43v39l3-12 1-33Z" fill="#fff4bb" />
    <path d="M95 29l3 3-3 4-3-4Z" fill="#234c75" />
  </svg>
  <svg v-else-if="kind === 'corner'" viewBox="0 0 64 64" aria-hidden="true">
    <g stroke="currentColor" fill="none" stroke-width="1.15">
      <path
        d="M2 47V2h45M7 40V7h33M1 1L24 24Q10 23 10 13Q10 7 18 7M1 1L24 24Q23 10 13 10Q7 10 7 18M8 30C8 21 19 29 13 33Q9 36 7 45 M30 8C21 8 29 19 33 13Q36 9 45 7"
      />
      <path
        fill="currentColor"
        d="M24 24l8 8-5-2Zm-22 22l2 5-2 6-2-6ZM46 2l5-2 6 2-6 2Z"
      />
    </g>
  </svg>
  <svg
    v-else-if="kind === 'trim'"
    viewBox="0 0 68 38"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    stroke-width="1"
  >
    <path
      d="M0 19H36L55 2H68M0 19H36L55 36H68M21 19Q42 21 46 4Q36 16 27 9Q17 1 19 13Q22 18 25 13 M21 19Q42 17 46 34Q36 22 27 29Q17 37 19 25Q22 20 25 25"
    />
    <path d="M4 19l8-3 7 3-7 3Zm29 0 6-5 6 5-6 5Z" fill="currentColor" />
  </svg>
  <svg v-else viewBox="0 0 320 320" class="dial" aria-hidden="true">
    <g fill="none" stroke="currentColor">
      <circle cx="160" cy="160" r="148" opacity=".5" />
      <circle cx="160" cy="160" r="143" stroke-width="1.7" />
      <circle cx="160" cy="160" r="134" stroke-dasharray="1 5.38" />
      <circle cx="160" cy="160" r="89" stroke-width=".65" />
      <circle cx="160" cy="160" r="85" opacity=".4" />
      <g
        v-for="n in 32"
        :key="n"
        :transform="'rotate(' + n * 11.25 + ' 160 160)'"
      >
        <path d="M160 18V71" opacity=".29" stroke-width=".65" />
        <path
          v-if="n % 4 === 2"
          d="M160 7l4 9-4 13-4-13ZM160 50l3 20 11 1-11 2-3 11-2-11-12-2 12-1Z"
          fill="currentColor"
        />
        <path
          v-if="n % 4 === 0"
          d="M160 32L105 77 70 122 61 160 70 198 105 243 160 288"
          stroke-width=".45"
          opacity=".33"
        />
      </g>
    </g>
  </svg>
</template>
