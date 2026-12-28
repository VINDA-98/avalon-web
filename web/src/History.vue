<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { table as t, list, name } from "./client";
import { ScrollText, ThumbsUp, ThumbsDown } from "lucide-vue-next";
import { portrait } from "./ui";
const tab = ref("quest"),
  opened = ref<number[]>([]),
  players = ref<number[]>([]);
const history = computed(() => t.value?.History || []);
watch(
  () => history.value.length,
  (n) => {
    opened.value = [n - 1];
  },
  { immediate: true },
);
</script>
<template>
  <div v-if="t" class="stack">
    <van-tabs
      v-model:active="tab"
      class="rounded-4 overflow-hidden shrink-0"
      :duration="0.2"
    >
      <van-tab title="按任务" name="quest" />
      <van-tab title="按玩家" name="player" />
    </van-tabs>
    <div v-if="!history.length" class="surface">
      <van-empty :image-size="72"
        ><template #image
          ><div
            class="grid place-items-center rounded-full bg-mist text-blueberry w-18 h-18"
          >
            <ScrollText :size="31" /></div></template
        ><template #description
          ><div class="text-center">
            <b class="text-base">等待首次表决</b>
            <p class="small-text mt-2">
              收齐后公开每位玩家的组队票。<br />任务牌只公布成功与失败总数。
            </p>
          </div></template
        ></van-empty
      >
    </div>
    <template v-else-if="tab === 'quest'">
      <van-collapse v-model="opened" :border="false" class="stack">
        <van-collapse-item
          v-for="(h, i) in history.slice().reverse()"
          :key="history.length - i"
          :name="history.length - 1 - i"
          :border="false"
          class="entry surface"
        >
          <template #title
            ><div class="row">
              <b>任务 {{ h.Quest }} · 第 {{ h.Try }} 队</b
              ><van-tag round plain :type="h.Pass ? 'primary' : 'danger'"
                >{{ h.Pass ? "通过" : "否决" }} {{ h.Yes?.length || 0 }}∶{{
                  h.No?.length || 0
                }}</van-tag
              >
            </div></template
          >
          <template #label
            ><p class="small-text mt-1">
              队长 {{ name(h.Leader)
              }}{{ h.Result ? " · 任务" + h.Result : "" }}
            </p></template
          >
          <div class="stack readable">
            <div>队伍　{{ list(h.Team) }}</div>
            <div
              v-for="yes in [true, false]"
              class="rounded-3 p-3"
              :class="
                yes
                  ? 'bg-[#eaf1ff] text-[#264ca8]'
                  : 'bg-[#fff0ee] text-[#a23c38]'
              "
            >
              <div class="row font-semibold">
                <component :is="yes ? ThumbsUp : ThumbsDown" :size="16" />{{
                  yes ? "赞成" : "反对"
                }}
              </div>
              <p class="mt-2">{{ list(yes ? h.Yes : h.No) }}</p>
            </div>
            <div v-if="h.Result" class="apart">
              <b>任务{{ h.Result }}</b
              ><span
                >成功 {{ h.Team.length - h.Fails }} 票 · 失败
                {{ h.Fails }} 票</span
              >
            </div>
          </div></van-collapse-item
        >
      </van-collapse></template
    >
    <van-collapse v-else v-model="players" :border="false" class="surface">
      <van-collapse-item v-for="(p, i) in t.Members" :key="i" :name="i">
        <template #title
          ><div class="row">
            <div
              class="rounded-full w-9 h-9 shrink-0"
              :style="portrait(p.Avatar)"
            />
            <span class="truncate">{{ name(i + 1) }}</span>
          </div></template
        >
        <template #value
          ><div class="flex justify-end items-center gap-1 h-full text-xs">
            <span class="ocean"
              >赞成
              {{ history.filter((h) => h.Yes?.includes(i + 1)).length }}</span
            >
            ·
            <span class="rose"
              >反对
              {{ history.filter((h) => h.No?.includes(i + 1)).length }}</span
            >
          </div></template
        >
        <div class="apart py-2" v-for="h in history">
          <span>任务 {{ h.Quest }} · 第 {{ h.Try }} 队</span
          ><b :class="h.Yes?.includes(i + 1) ? 'ocean' : 'rose'">{{
            h.Yes?.includes(i + 1) ? "赞成" : "反对"
          }}</b>
        </div>
      </van-collapse-item></van-collapse
    >
  </div>
</template>
