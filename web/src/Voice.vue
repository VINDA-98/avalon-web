<script setup lang="ts">
import { onBeforeUnmount } from "vue";
import { AudioLines, Mic, Feather, Play, Square } from "lucide-vue-next";
import {
  sound,
  groups,
  announce,
  stop,
  mute,
  recent,
  audible,
  retryAudio,
} from "./audio";
import { less } from "./ux";
const tracks = [
  { label: "中文主持", icon: Mic, toggle: "voice", level: "volume" },
  { label: "场景音效", icon: AudioLines, toggle: "effects", level: "fxVolume" },
] as const;
const samples: [string, string, number][] = [
  ["开场", "wind night", 0],
  ["组队投票", "vote", 1],
  ["表决通过", "cnt6", 2],
  ["平票重组", "cnt4 ask", 2],
  ["任务成功", "success", 3],
  ["任务失败", "failure", 3],
  ["湖中女神", "lake send", 4],
  ["双兰换阵", "swap", 5],
  ["提前刺杀", "assassinate bluff", 6],
  ["最终刺杀", "final bluff", 6],
  ["蓝方获胜", "bluewin", 7],
  ["红方获胜", "redwin", 7],
];
function sample(ids: string) {
  if (sound.sample === ids) stop();
  else announce(ids.split(" "), true);
}
onBeforeUnmount(() => {
  if (sound.sample) stop();
});
</script>
<template>
  <div class="box">
    <div class="between">
      <h3>逐风 · 圆桌主持</h3>
      <van-switch
        aria-label="全部声音"
        :model-value="sound.enabled"
        @update:model-value="mute"
        size="24px"
      />
    </div>
    <p class="small">仅本设备生效。静音时保留字幕和动画。</p>
    <div class="rowline !gap-3" v-for="t in tracks" :key="t.toggle">
      <span class="row shrink-0 text-[14px]"
        ><component :is="t.icon" :size="16" />{{ t.label }}</span
      >
      <van-slider
        class="!flex-1 mx-1"
        :aria-label="t.label + '音量'"
        :button-size="18"
        :disabled="!sound.enabled || !sound[t.toggle]"
        v-model="sound[t.level]"
      />
      <span class="small w-9 text-right tabular-nums"
        >{{ sound[t.level] }}%</span
      >
      <van-switch
        :aria-label="t.label"
        v-model="sound[t.toggle]"
        :disabled="!sound.enabled"
        size="21px"
      />
    </div>
    <div class="rowline">
      <span class="row text-[14px]"><Feather :size="16" />角色台词</span
      ><van-switch
        aria-label="角色台词"
        size="21px"
        v-model="sound.asides"
        :disabled="!sound.enabled"
      />
    </div>
    <p class="small">开场、首次平票重组和刺杀讨论时各说一句。</p>
    <div class="rowline">
      <span>减少动态效果</span
      ><van-switch aria-label="减少动态效果" size="21px" v-model="less" />
    </div>
  </div>
  <div class="box">
    <h3>分段试听</h3>
    <van-button
      v-if="sound.failure && audible"
      size="small"
      round
      @click="retryAudio"
      >重试加载</van-button
    >
    <div class="samples">
      <button
        v-for="[label, ids, i] in samples"
        :key="ids"
        :disabled="!audible || sound.failure || !sound.groups[i]"
        :aria-pressed="sound.sample === ids"
        @click="sample(ids)"
      >
        <van-loading
          v-if="sound.sample === ids && sound.buffering"
          size="13px"
          color="currentColor"
          aria-hidden="true"
        />
        <component
          v-else
          :is="sound.sample === ids ? Square : Play"
          :size="13"
        />
        {{ label }}
      </button>
    </div>
    <p class="small" role="status">
      {{
        sound.buffering && sound.sample
          ? "正在加载，完成后自动播放。再次点选可取消。"
          : sound.failure
            ? "声音暂不可用，请检查网络后重试。"
            : !audible
              ? "打开声音并调高音量后可试听。"
              : "选人不报号，收齐选票后播报票数和结果。"
      }}
    </p>
  </div>
  <div class="box">
    <h3>按阶段播放</h3>
    <div class="rowline" v-for="(label, i) in groups" :key="label">
      {{ label
      }}<van-switch
        :aria-label="label"
        size="22px"
        :disabled="!sound.enabled"
        v-model="sound.groups[i]"
      />
    </div>
  </div>
  <div class="box" v-if="recent.length">
    <h3>最近播报</h3>
    <p v-for="(line, i) in recent" :key="i" class="small">{{ line }}</p>
  </div>
</template>
