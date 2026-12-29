<script setup lang="ts">
import { ref } from "vue";
import { sound, announce, mute, stop, volume, replay, recent } from "./audio";
import {
  Volume2,
  VolumeX,
  Play,
  Pause,
  Headphones,
  Mic2,
} from "lucide-vue-next";
const samples = [
  ["开始发牌", ["welcome"]],
  ["队长组队", ["q1", "lead1"]],
  ["表决队伍", ["roster", "seat1", "seat3", "seat4", "ballot"]],
  ["公布票数", ["vote4", "reject"]],
  ["任务结果", ["t5_1", "success"]],
  ["湖中女神", ["lady", "lady8"]],
  ["双兰转换", ["swap"]],
  ["回合确认", ["early"]],
  ["刺杀阶段", ["assassinate"]],
  ["结算", ["bluewin"]],
];
const tab = ref("声音");
</script>
<template>
  <div class="stack">
    <div class="surface p-4 stack">
      <div class="apart">
        <b class="row"><Mic2 :size="18" class="ocean" />普通话主持</b
        ><van-switch
          :model-value="sound.enabled"
          aria-label="语音主持"
          size="25"
          @update:model-value="mute"
        />
      </div>
      <div class="row px-1 gap-4">
        <VolumeX :size="19" class="muted" /><van-slider
          :model-value="sound.volume"
          @update:model-value="(v) => volume(Number(v))"
          aria-label="音量"
          button-size="20px"
        /><Volume2 :size="19" class="ocean" />
      </div>
      <div class="row justify-center pt-1">
        <button
          v-for="mode in ['精简', '标准', '新手']"
          class="tap flex-1 rounded-3"
          :aria-pressed="sound.mode === mode"
          :class="sound.mode === mode ? 'bg-mist !text-blueberry' : ''"
          @click="sound.mode = mode"
        >
          {{ mode }}
        </button>
      </div>
      <p class="small-text">
        {{
          sound.mode === "新手"
            ? "关键节点和简明规则提醒"
            : sound.mode === "精简"
              ? "仅简短节点提示，不逐位念队员"
              : "包含队长、队伍名单、票数与任务结果"
        }}。默认由房主设备播报，开关只影响本机。
      </p>
    </div>
    <div class="surface p-4 text-center">
      <p class="text-[15px] leading-6">
        {{ sound.line || "欢迎来到阿瓦隆。我将为各位主持本场游戏。" }}
      </p>
      <button class="tap mt-1" @click="sound.playing ? stop() : replay()">
        <component :is="sound.playing ? Pause : Play" :size="17" />{{
          sound.playing ? "停止播放" : "试听 / 重播"
        }}
      </button>
      <p class="small-text" v-if="sound.failure">
        音频解码不可用，已尝试使用设备的普通话朗读。
      </p>
    </div>
    <van-tabs
      v-model:active="tab"
      class="rounded-4 overflow-hidden"
      :duration="0"
      ><van-tab title="节点试听" name="声音" /><van-tab
        title="近期播报"
        name="记录"
    /></van-tabs>
    <div v-if="tab === '声音'" class="grid grid-cols-2 gap-2 max-w-72 mx-auto">
      <van-button
        v-for="item in samples"
        class="subaction !min-w-29 !px-3 justify-self-center"
        @click="announce(item[1] as string[], true)"
        ><span class="row"
          ><Headphones :size="15" />{{ item[0] }}</span
        ></van-button
      >
    </div>
    <div v-else class="surface p-4 stack">
      <p class="sidenote" v-for="line in recent">{{ line }}</p>
      <p v-if="!recent.length" class="sidenote">发牌后显示本局播报。</p>
    </div>
  </div>
</template>
