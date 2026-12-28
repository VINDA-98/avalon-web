<script setup lang="ts">
import { ref } from "vue";
import { ThumbsUp, ThumbsDown, CheckCircle2, XCircle } from "lucide-vue-next";
import { act, busy, connected } from "./client";
import { primary } from "./ui";
const props = defineProps<{
  mission?: boolean;
  success?: boolean;
  fail?: boolean;
}>();
const choice = ref<boolean | null>(null);
function submit() {
  if (choice.value !== null)
    void act(props.mission ? "mission" : "vote", { Value: choice.value });
}
</script>
<template>
  <div class="stack">
    <div
      class="grid grid-cols-2 gap-3"
      role="group"
      :aria-label="mission ? '任务牌' : '组队表决'"
    >
      <van-button
        v-for="yes in [true, false]"
        :key="String(yes)"
        class="choice !h-14 !font-semibold press"
        :type="yes ? 'primary' : 'danger'"
        :plain="choice !== yes"
        :aria-pressed="choice === yes"
        :disabled="busy || (mission && !(yes ? success : fail))"
        @click="choice = yes"
      >
        <span class="row"
          ><component
            :is="
              mission
                ? yes
                  ? CheckCircle2
                  : XCircle
                : yes
                  ? ThumbsUp
                  : ThumbsDown
            "
            :size="19"
          />{{
            mission ? (yes ? "任务成功" : "任务失败") : yes ? "赞成" : "反对"
          }}</span
        >
      </van-button>
    </div>
    <van-button
      class="commit"
      :color="primary"
      block
      :disabled="choice === null || !connected"
      :loading="busy"
      @click="submit"
      >{{ mission ? "确认出牌" : "确认表决" }}</van-button
    >
  </div>
</template>
