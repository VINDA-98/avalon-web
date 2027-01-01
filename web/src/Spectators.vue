<script setup lang="ts">
import { limits } from "./client";
import { Switch as VanSwitch } from "vant";

import "vant/es/switch/style/index.mjs";
import { computed } from "vue";
import { Eye, UserMinus } from "lucide-vue-next";
import { table, host, act, busy, connected, toast } from "./client";
const emit = defineEmits<{
  ask: [question: string, detail: string, kind: string, data?: object];
}>();
const t = computed(() => table.value!);
const control = computed(() => host.value && t.value.Control);
function toggle(v: boolean) {
  if (v) void act("watchMode", { Value: true });
  else
    emit(
      "ask",
      "关闭观战并移除所有人？",
      "所有观战者将立即退出。重新开放后可凭房间密码加入。",
      "watchMode",
      { Value: false },
    );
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
            p.Name + ' 将退出观战，本局重新加入需房主解除限制。',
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
        在「加入房间」选择「上帝观战」，验证房间密码即可进入。{{
          t.DefaultPassword ? "本桌使用默认密码，请留意观战名单。" : ""
        }}
      </p>
    </template>
    <div v-for="(name, index) in t.BlockedWatch" :key="index" class="rowline">
      <b>{{ name }} · 本局已移除</b>
      <button
        class="textBtn"
        :disabled="busy || !connected"
        @click="act('allowSpectator', { Seat: index + 1, Name: name })"
      >
        解除限制
      </button>
    </div>
  </div>
  <p class="centered small">
    {{
      control
        ? "开局前、对局中、结算后均可管理观战。"
        : "只有房主可以管理观战。"
    }}
  </p>
</template>
