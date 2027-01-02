<script setup lang="ts">
import { computed, ref } from "vue";
import { ShieldCheck, EyeOff } from "lucide-vue-next";
import { table, privateCard, busy, connected, act, hide } from "./client";
import { huntRules } from "./hunt";
import { haptic, supportsHaptic } from "./ux";
import Relic from "./Relic.vue";
const t = computed(() => table.value!);
const chosen = ref(0);
function choose(seat: number) {
  chosen.value = chosen.value === seat ? 0 : seat;
  if (haptic.value && supportsHaptic) navigator.vibrate(25);
}
const rule = computed(() => huntRules[t.value.Config.Hunt || "classic"]);
const attempts = computed(() => t.value.Attempts || []);
const allies = computed(() => privateCard.value?.Allies);
const candidates = computed(() =>
  allies.value
    ? t.value.Members.flatMap((m, i) =>
        i + 1 === t.value.Me ||
        m.Vacant ||
        allies.value!.some((a) => a.Seat === i + 1) ||
        attempts.value.includes(i + 1)
          ? []
          : [i + 1],
      )
    : [],
);
const allowed = computed(
  () =>
    t.value.Phase === "kill" &&
    !t.value.EarlyUsed &&
    t.value.Me === t.value.Assailant &&
    t.value.Control &&
    !t.value.Paused &&
    connected.value,
);
</script>
<template>
  <section v-if="allowed && allies" class="hunt-panel" data-private>
    <div class="phaseTag"><EyeOff :size="15" />仅你可见 · {{ rule.title }}</div>
    <h3 class="oathTitle">第 {{ attempts.length + 1 }} 刀 · 找出梅林</h3>
    <p>
      {{
        attempts.length && t.Config.Hunt === "continuous"
          ? "首刀未中，蓝方已胜。继续寻找梅林，不改变胜负。"
          : rule.detail
      }}
    </p>
    <div class="allies">
      <strong><ShieldCheck :size="16" /> 当前红方 · 已排除</strong>
      <ul>
        <li v-for="a of allies" :key="a.Seat">
          <b>{{ a.Seat }} 号 {{ t.Members[a.Seat - 1].Name }}</b> {{ a.What }}
        </li>
      </ul>
    </div>
    <p v-if="attempts.length">
      {{ attempts.at(-1) }} 号未中 · 还可选 {{ candidates.length }} 人
    </p>
    <div class="targets" aria-label="可刺杀目标">
      <button
        v-for="n of candidates"
        :key="n"
        :disabled="busy"
        :aria-pressed="chosen === n"
        @click="choose(n)"
      >
        <b>{{ n }}</b> {{ t.Members[n - 1].Name }}
      </button>
    </div>
    <p role="status">
      {{
        chosen
          ? "目标 · " + chosen + " 号 " + t.Members[chosen - 1].Name
          : "请选择一位目标"
      }}
    </p>
    <div class="actions">
      <button class="withdraw" @click="hide">返回</button>
      <button
        class="cta danger"
        :disabled="!candidates.includes(chosen) || busy"
        @click="act('kill', { Seat: chosen })"
      >
        <span><Relic kind="blade" :size="18" />刺杀！梅林！</span>
      </button>
    </div>
  </section>
  <p v-else class="centered">正在核对目标…</p>
</template>
<style scoped>
.hunt-panel {
  text-align: center;
  font-size: 14px;
  line-height: 1.6;
}
.hunt-panel h3 {
  margin: 10px 0;
}
.allies {
  margin: 14px 0;
  padding: 12px 0;
  border-block: 1px solid #be916449;
  background: linear-gradient(90deg, transparent, #c64e4821, transparent);
}
.allies strong,
.allies ul,
.targets {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px 16px;
  flex-wrap: wrap;
}
.allies ul {
  margin: 8px auto 0;
  font-size: 13px;
}
.targets {
  gap: 10px;
  margin: 15px auto;
}
.targets button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px solid #a88d58b5;
  border-radius: 26px;
  min-height: 48px;
  padding: 6px 11px;
}
.targets button b {
  font-size: 19px;
  font-family: var(--serif);
}
.targets [aria-pressed="true"] {
  color: #301d18;
  background: linear-gradient(#fff4d2, #e7b673);
  box-shadow: 0 0 18px #e8ae5955;
}
.hunt-panel .actions {
  margin-top: 18px;
}
</style>
