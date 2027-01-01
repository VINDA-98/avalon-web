<script setup lang="ts">
import { ref, onUnmounted } from "vue";
import { Eye, EyeOff } from "lucide-vue-next";
const value = defineModel<string>({ required: true });
defineProps<{
  hint: string;
  fill?: string;
  label?: string;
  invalid?: boolean;
}>();
const visible = ref(false);
function mask() {
  visible.value = false;
}
window.addEventListener("blur", mask);
document.addEventListener("visibilitychange", mask);
onUnmounted(() => {
  window.removeEventListener("blur", mask);
  document.removeEventListener("visibilitychange", mask);
});
</script>
<template>
  <span class="field"
    ><input
      :type="visible ? 'text' : 'password'"
      v-model="value"
      :placeholder="hint"
      :aria-label="label"
      :aria-invalid="invalid"
      maxlength="128"
      :autocomplete="fill || 'off'"
      required />
    <button
      type="button"
      :aria-label="visible ? '隐藏密码' : '显示密码'"
      @click="visible = !visible"
    >
      <component :is="visible ? EyeOff : Eye" :size="18" /></button
  ></span>
</template>
