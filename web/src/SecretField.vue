<script setup lang="ts">
import { Field as VanField } from "vant";
import "vant/es/field/style/index.mjs";
import { ref, onMounted, onUnmounted } from "vue";
import type { FieldRule } from "vant";
import { Eye, EyeOff, KeyRound, LockKeyhole } from "lucide-vue-next";
const value = defineModel<string>({ required: true });
defineProps<{
  label: string;
  placeholder: string;
  master?: boolean;
  rules?: FieldRule[];
}>();
const reveal = ref(false);
function conceal() {
  reveal.value = false;
}
onMounted(() => {
  window.addEventListener("blur", conceal);
  document.addEventListener("visibilitychange", conceal);
});
onUnmounted(() => {
  window.removeEventListener("blur", conceal);
  document.removeEventListener("visibilitychange", conceal);
});
</script>
<template>
  <van-field
    v-model="value"
    :type="reveal ? 'text' : 'password'"
    center
    :label="label"
    :name="label"
    :placeholder="placeholder"
    :rules="rules"
    autocomplete="new-password"
    maxlength="128"
    :spellcheck="false"
    autocapitalize="none"
    class="!text-base"
  >
    <template #left-icon
      ><component
        :is="master ? KeyRound : LockKeyhole"
        :size="18"
        class="ocean mr-1"
    /></template>
    <template #button
      ><button
        type="button"
        :aria-label="(reveal ? '隐藏' : '显示') + label"
        :aria-pressed="reveal"
        class="icon-button -mx-2 -my-2 muted"
        @click="reveal = !reveal"
      >
        <component :is="reveal ? EyeOff : Eye" :size="18" /></button
    ></template>
  </van-field>
</template>
