<script setup lang="ts">
import { Volume2, Play, Pause } from "lucide-vue-next";
import {
  sound as audio,
  groups,
  announce,
  stop,
  mute,
  volume,
  recent,
} from "./audio";
import { less } from "./ux";
const samples = [
  ["开场与认牌", "night brothers hunt"],
  ["组队表决", "vote"],
  ["表决结果", "vote6 yes"],
  ["任务结果", "failure"],
  ["湖中女神", "lady"],
  ["兰斯洛特", "swap"],
  ["刺杀与终局", "assassinate"],
];
</script>
<template>
  <div class="box">
    <div class="between">
      <h3>全部声音</h3>
      <van-switch
        aria-label="全部声音"
        :model-value="audio.enabled"
        @update:model-value="mute"
        size="24px"
      />
    </div>
    <p class="small">仅本设备生效。关闭后保留字幕和动画。</p>
    <div class="rowline">
      <b>低沉声线与电子回声</b
      ><van-switch
        v-model="audio.deep"
        :disabled="!audio.enabled"
        size="23px"
      />
    </div>
    <div class="inline" style="display: flex; gap: 16px; padding: 10px 5px">
      <Volume2 :size="19" /><van-slider
        :model-value="audio.volume"
        @update:model-value="volume"
        :disabled="!audio.enabled"
        :button-size="20"
      />{{ audio.volume }}%
    </div>
    <div class="rowline">
      <span>减少动态效果</span><van-switch size="23px" v-model="less" />
    </div>
  </div>
  <div class="box">
    <h3>按阶段播放</h3>
    <div class="rowline" v-for="(a, i) in groups">
      {{ a
      }}<van-switch
        :aria-label="a"
        size="22px"
        :disabled="!audio.enabled"
        v-model="audio.groups[i]"
      />
    </div>
  </div>
  <div class="box">
    <h3>试听中文主持</h3>
    <div class="samples">
      <button
        v-for="[t, id] in samples"
        :disabled="!audio.enabled"
        @click="audio.playing ? stop() : announce(id.split(' '), true)"
      >
        <component :is="audio.playing ? Pause : Play" :size="13" />{{ t }}
      </button>
    </div>
    <p class="small">
      {{
        audio.failure
          ? "请使用支持 AAC 的浏览器打开"
          : audio.line || "选人不报号，投完只报票数和结果。"
      }}
    </p>
  </div>

  <div class="box" v-if="recent.length">
    <h3>最近播报</h3>
    <p v-for="line in recent" class="small">{{ line }}</p>
  </div>
</template>
