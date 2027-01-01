<script setup lang="ts">
import {
  Button as VanButton,
  Loading as VanLoading,
  Slider as VanSlider,
  Switch as VanSwitch,
} from "vant";
import "vant/es/button/style/index.mjs";
import "vant/es/loading/style/index.mjs";
import "vant/es/slider/style/index.mjs";
import "vant/es/switch/style/index.mjs";
import { showConfirmDialog, showToast } from "vant";
import { table, act, busy, host } from "./client";
import { cacheState, clearCache } from "./recordings";
import { refreshAudio } from "./audio";
import { computed, onBeforeUnmount } from "vue";
import { ballotID } from "./cues";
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
import { less, haptic, supportsHaptic } from "./ux";
async function clearLocal() {
  try {
    await showConfirmDialog({
      title: "清除本机音频？",
      message:
        "本局已加载的声音可继续播放。断线恢复后可能按需下载，本次留在房间期间不再自动缓存。",
      confirmButtonText: "清除",
      className: "confirm-danger",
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
type Sample = [label: string, ids: string, group: number];
const config = computed(() => table.value!.Config);
const even = computed(() => config.value.N % 2 === 0);
const samples = computed<Sample[]>(() => {
  const { N } = config.value,
    half = Math.floor(N / 2);
  return [
    ["开场", "wind night", 0],
    ["组队投票", "vote", 1],
    ["表决通过", ballotID(N, N === 8 ? 6 : half + 1), 2],
    [
      even.value ? "平票重组" : "表决未通过",
      ballotID(N, half) + (even.value ? " ask" : ""),
      2,
    ],
    ["任务成功", "success", 3],
    ["任务失败", "failure", 3],
    ["湖中女神", "lake send", 4],
    ["双兰换阵", "swap", 5],
    ["提前刺杀", "assassinate bluff", 6],
    ["最终刺杀", "final bluff", 6],
    ["蓝方获胜", "bluewin", 7],
    ["红方获胜", "redwin", 7],
  ];
});
function enabledSample([, ids, i]: Sample) {
  const c = config.value;
  if (i === 4) return c.Lady;
  if (i === 5) return c.Twins;
  return !ids.startsWith("assassinate") || c.Early;
}
const currentSamples = computed(() => samples.value.filter(enabledSample));
const extras = computed(() => samples.value.filter((s) => !enabledSample(s)));
const stages = computed(() =>
  groups
    .map((label, i) => ({ label, i }))
    .filter(({ i }) => currentSamples.value.some((s) => s[2] === i)),
);
const speaker = computed(() => table.value?.Speaker || table.value?.Host);
async function takeSpeaker() {
  if (!table.value || busy.value) return;
  if (
    (await act("speaker", { Value: true })) &&
    table.value?.Speaker === table.value?.Me &&
    !sound.enabled
  )
    mute();
}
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
    <div class="rowline" v-if="table">
      <span
        >本桌外放 · {{ speaker }} 号{{
          speaker === table.Me ? "（我）" : ""
        }}</span
      >
      <button
        class="textBtn"
        v-if="
          speaker !== table.Me &&
          (!table.Speaker || host || !table.Members[speaker! - 1]?.Online)
        "
        :disabled="busy"
        @click="takeSpeaker"
      >
        由我外放
      </button>
      <button
        class="textBtn"
        v-else-if="table.Speaker === table.Me"
        :disabled="busy"
        @click="act('speaker', { Value: false })"
      >
        跟随房主
      </button>
    </div>
    <p class="small">更换外放时其他设备自动静音，仍可手动开启个人声音。</p>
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
      <span class="row text-[14px]"><AudioLines :size="16" />低沉赛博音色</span>
      <van-switch aria-label="低沉赛博音色" v-model="sound.cyber" size="21px" />
    </div>
    <p class="small">加强低频，加入短回声。下一条播报或试听时生效。</p>
    <div class="rowline">
      <span class="row text-[14px]"><Feather :size="16" />角色台词</span
      ><van-switch
        aria-label="角色台词"
        size="21px"
        v-model="sound.asides"
        :disabled="!sound.enabled"
      />
    </div>
    <p class="small">
      {{
        even
          ? "开场、首次平票重组和刺杀讨论时各说一句。"
          : "开场和刺杀讨论时各说一句。"
      }}
    </p>
    <div class="rowline" v-if="supportsHaptic">
      <span>轮到我当队长时轻震</span>
      <van-switch
        aria-label="轮到我当队长时轻震"
        size="21px"
        v-model="haptic"
      />
    </div>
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
    <template v-for="(list, index) in [currentSamples, extras]" :key="index">
      <component
        v-if="list.length"
        :is="index ? 'details' : 'div'"
        :class="{ pad: index }"
      >
        <summary v-if="index" class="small">更多扩展音效 · 本局未启用</summary>
        <div class="samples">
          <button
            v-for="[label, ids, i] in list"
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
        <template v-if="index">
          <div
            v-for="[, , i] in list.filter((s) => s[2] !== 6)"
            :key="i"
            class="rowline"
          >
            {{ groups[i]
            }}<van-switch
              :aria-label="groups[i]"
              size="22px"
              :disabled="!sound.enabled"
              v-model="sound.groups[i]"
            />
          </div>
        </template>
      </component>
    </template>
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
    <div class="rowline" v-for="{ label, i } in stages" :key="i">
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
        loading-text="加载中"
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
