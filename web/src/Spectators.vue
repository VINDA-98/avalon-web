<script setup lang="ts">
import { limits } from "./client";
import { CountDown as VanCountDown, Switch as VanSwitch } from "vant";
import "vant/es/count-down/style/index.mjs";
import "vant/es/switch/style/index.mjs";
import { computed, ref, watch } from "vue";
import { Eye, UserMinus, Copy } from "lucide-vue-next";
import { table, host, act, busy, connected, toast } from "./client";
const emit = defineEmits<{
  ask: [question: string, detail: string, kind: string, data?: object];
}>();
const t = computed(() => table.value!);
const control = computed(() => host.value && t.value.Control);
const expired = ref(false);
watch(
  () => table.value?.WatchCode,
  () => (expired.value = false),
);
function toggle(v: boolean) {
  if (v) void act("watchMode", { Value: true });
  else
    emit(
      "ask",
      "关闭观战并移除所有人？",
      "所有观战者将立即退出，已发出的观战码同时失效。",
      "watchMode",
      { Value: false },
    );
}
async function copy() {
  try {
    await navigator.clipboard.writeText(t.value.WatchCode!);
    toast("已复制观战码");
  } catch {
    toast("请长按复制");
  }
}
</script>
<template>
  <div class="box">
    <div class="between">
      <h3 class="inline">
        <Eye :size="20" />上帝观战 · {{ t.Spectators?.length || 0 }} /
        {{ limits.Watchers }}
      </h3>
      <van-switch
        v-if="control"
        aria-label="允许观战"
        size="24px"
        :disabled="busy || !connected"
        :model-value="!!t.WatchEnabled"
        @update:model-value="toggle"
      />
      <span v-else>{{ t.WatchEnabled ? "已开启" : "已关闭" }}</span>
    </div>
    <p class="small">
      在场所有人都能看到观战人数和名单。上帝只读，可见身份、阵营与公开进度。
    </p>
    <div class="rowline" v-for="p in t.Spectators" :key="p.Name">
      <b class="inline readable"
        ><Eye :size="16" />{{ p.Name }} · {{ p.Online ? "在线" : "离线" }}</b
      >
      <button
        class="textBtn loss shrink-0"
        v-if="control"
        @click="
          emit(
            'ask',
            '移除观战者？',
            p.Name + ' 将立即退出，旧观战码失效。',
            'removeSpectator',
            { Name: p.Name },
          )
        "
      >
        <UserMinus :size="16" />移除
      </button>
    </div>
    <p v-if="!t.Spectators?.length" class="small">目前无人观战</p>
  </div>
  <div class="box" v-if="control && t.WatchEnabled">
    <div class="watch-permissions">
      <strong>上帝可见身份与当前阵营</strong>
      <p>不能组队、投票、出牌或刺杀</p>
      <p>不显示个人任务牌、未揭选票和查验结果</p>
    </div>
    <h3>邀请观战</h3>
    <p v-if="!limits.Watchers" class="small">暂时关闭新增观战。</p>
    <p v-else-if="(t.Spectators?.length || 0) >= limits.Watchers" class="small">
      观战位已满。移除一位后可重新邀请。
    </p>
    <template v-else>
      <p class="small">
        房号 {{ t.Code }} ·
        在「加入房间」选择「上帝观战」，输入房间密码和一次性观战码。
      </p>
      <template v-if="t.WatchCode && !expired">
        <button class="centered code mx-auto text-2xl font-bold" @click="copy">
          {{ t.WatchCode }}<Copy :size="16" />
        </button>
        <van-count-down
          class="text-center"
          :key="t.WatchUntil"
          :time="Math.max(0, (t.WatchUntil || 0) * 1000 - Date.now())"
          format="mm:ss 后失效"
          @finish="expired = true"
        />
        <div class="actions">
          <button class="plain" @click="act('watchCode', { Value: false })">
            撤销观战码
          </button>
        </div></template
      >
      <div class="actions" v-else>
        <button
          class="primary"
          :disabled="busy"
          @click="act('watchCode', { Value: true })"
        >
          生成观战码
        </button>
      </div>
      <p class="centered small">每个码限一人，2 分钟内有效</p>
    </template>
  </div>
  <p class="centered small">
    {{
      control
        ? "开局前、对局中、结算后均可管理观战。"
        : "只有房主可以管理观战。"
    }}
  </p>
</template>
