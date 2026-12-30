<script setup lang="ts">
import { showConfirmDialog, showToast } from "vant";
import { table } from "./client";
import { cacheState, clearCache } from "./recordings";
import { refreshAudio } from "./audio";
import { onBeforeUnmount } from "vue";
import { AudioLines, Mic, Feather, Play, Square } from "lucide-vue-next";
import {
  sound,
  groups,
  announce,
  stop,
  mute,
  recent,
  describe,
  audioStatus,
  audible,
  retryAudio,
} from "./audio";
import { less } from "./ux";
async function clearLocal() {
  try {
    await showConfirmDialog({
      title: "清除本机音频？",
      message:
        "本局已加载的声音可继续播放。断线恢复后可能按需下载，本次留在房间期间不再自动缓存。",
      confirmButtonText: "清除",
      confirmButtonColor: "var(--van-danger-color)",
      width: "min(310px,88vw)",
    });
  } catch {
    return;
  }
  try {
    await clearCache();
    showToast("已清除本机音频");
  } catch {
    showToast("无法清除，请稍后重试");
  }
}
async function reload() {
  try {
    const refreshed = await refreshAudio();
    if (refreshed && table.value?.Phase === "lobby")
      showToast("逐风主持已重新加载");
  } catch {
    if (table.value) showToast("加载中断，已保留可用资源");
  }
}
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
    <p class="small" v-if="audioStatus">{{ audioStatus }}</p>
    <van-button
      v-if="
        (sound.failure || cacheState.failed) && audible && !cacheState.retrying
      "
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
          v-if="sound.sample === ids && (sound.waiting || sound.buffering)"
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
        (sound.waiting || sound.buffering) && sound.sample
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
    <div v-for="(entry, i) in recent" :key="i" class="rowline">
      <span class="small">{{
        describe([entry.id === "handoff" ? "send" : entry.id])
      }}</span>
      <button
        class="textBtn shrink-0"
        :disabled="!audible || (sound.playing && !sound.sample)"
        @click="sample(entry.id === 'handoff' ? 'send' : entry.id)"
      >
        {{ entry.status
        }}{{
          ["已播放", "仅音效", "未播放", "已中断", "已过时"].includes(
            entry.status,
          )
            ? " · 重播"
            : ""
        }}
      </button>
    </div>
  </div>

  <div class="box">
    <h3>本机音频资源</h3>
    <p class="small">
      {{
        !cacheState.available
          ? "当前浏览器仅在本局保留声音"
          : cacheState.cleared
            ? "本机缓存已清除 · 仅按需加载"
            : cacheState.failed
              ? "部分资源未就绪，将在使用时重试"
              : cacheState.count === 5
                ? "已缓存 · " + (cacheState.bytes / 1048576).toFixed(2) + " MiB"
                : sound.buffering || audible
                  ? "正在准备分段音频…"
                  : cacheState.count
                    ? "已缓存 " + cacheState.count + " / 5 组"
                    : "尚未缓存"
      }}
    </p>
    <p class="small">仅在有效房间内可使用，离房后保留加密文件。</p>
    <div class="row mt-3">
      <van-button
        v-if="table?.Phase === 'lobby'"
        size="small"
        round
        :loading="cacheState.refreshing"
        :disabled="!audible || sound.buffering || sound.playing"
        @click="reload"
        >重新加载</van-button
      >
      <van-button
        size="small"
        round
        :disabled="!cacheState.count || cacheState.refreshing"
        @click="clearLocal"
        >清除缓存</van-button
      >
    </div>
  </div>
</template>
