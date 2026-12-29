<script setup lang="ts">
import { table, name as label } from "./client";
import { publicBoard } from "./round";
const s = computed(() => publicBoard(table.value!));
const list = (ns: number[]) => ns.join("、") + " 号";
import { computed, ref, watch } from "vue";
import { ScrollText, Crown, Check, X } from "lucide-vue-next";
import Piece from "./Piece.vue";
import { less } from "./ux";
const props = defineProps<{ latest?: boolean }>();
const tab = ref(props.latest ? "逐轮" : "矩阵"),
  opened = ref<number[]>([]);
watch(
  () => s.value.history.length,
  (n) => {
    if (tab.value !== "按玩家") opened.value = [n - 1];
  },
  { immediate: true },
);
const lastFirst = computed(() => s.value.history.slice().reverse());
</script>
<template>
  <div class="stack">
    <van-tabs
      v-model:active="tab"
      :duration="less ? 0 : 0.2"
      class="rounded-4 overflow-hidden shrink-0"
    >
      <van-tab
        v-for="k in ['矩阵', '逐轮', '按玩家']"
        :key="k"
        :name="k"
        :title="k"
      />
    </van-tabs>
    <div v-if="!s.history.length" class="surface p-5 text-center">
      <ScrollText class="mx-auto ocean my-4" :size="31" /><b>等待首次表决</b>
      <p class="small-text mt-2 mb-3">
        组队票收齐后逐人公开<br />任务牌只显示成功与失败总数
      </p>
    </div>
    <template v-else-if="tab === '矩阵'">
      <div class="surface">
        <div class="overflow-x-auto">
          <table
            class="text-sm text-center w-full tabular-nums border-collapse"
          >
            <thead>
              <tr class="border-b hair">
                <th
                  class="sticky left-0 bg-white dark:bg-[#202d46] z-1 min-w-24 text-left pl-2"
                >
                  座位
                </th>
                <th v-for="(h, i) in lastFirst" :key="i" class="min-w-[43px]">
                  <button
                    class="py-2 ocean press w-full"
                    @click="
                      opened = [s.history.length - i - 1];
                      tab = '逐轮';
                    "
                  >
                    {{ h.quest }}-{{ h.attempt }}<br /><small
                      >{{ h.yes.length }}∶{{ h.no.length }}</small
                    >
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(member, i) in s.people"
                :key="i"
                class="border-b hair"
              >
                <td
                  class="sticky left-0 bg-white dark:bg-[#202d46] py-1.5 pl-2"
                >
                  <div
                    class="flex items-center w-[86px] text-left text-[13px] leading-tight gap-1.5"
                  >
                    <b class="w-4 shrink-0 text-center">{{ i + 1 }}</b>
                    <span class="break-all">{{ member.name }}</span>
                  </div>
                </td>
                <td v-for="(h, j) in lastFirst" :key="j">
                  <div class="flex items-center justify-center gap-0.5">
                    <div
                      :class="
                        h.team.includes(i + 1) ? 'ring-1 ring-[#98aeca]' : ''
                      "
                      class="w-6 h-6 rounded-2 grid place-items-center"
                    >
                      <component
                        :is="h.yes.includes(i + 1) ? Check : X"
                        :size="16"
                        :class="h.yes.includes(i + 1) ? 'ocean' : 'rose'"
                      />
                    </div>
                    <Crown
                      v-if="i + 1 === h.leader"
                      class="text-gold"
                      :size="14"
                    />
                  </div>
                </td>
              </tr>
              <tr>
                <td
                  class="sticky left-0 bg-white dark:bg-[#202d46] text-left pl-3 py-3"
                >
                  组队
                </td>
                <td v-for="h in lastFirst" :class="h.pass ? 'ocean' : 'rose'">
                  {{ h.pass ? "通过" : "否决" }}
                </td>
              </tr>
              <tr>
                <td
                  class="sticky left-0 bg-white dark:bg-[#202d46] text-left pl-3 pb-2"
                >
                  任务
                </td>
                <td class="pb-2" v-for="h in lastFirst">
                  {{
                    h.success === undefined ? "—" : h.success ? "成功" : "失败"
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="small-text px-3 py-3 border-t hair">
          列为任务号与提案次序，最新在左。点列头看详情。<br />✓ 赞成　×
          反对　方框为队员　皇冠为队长
        </div>
      </div></template
    >
    <van-collapse
      v-else-if="tab === '逐轮'"
      v-model="opened"
      class="stack"
      :border="false"
    >
      <van-collapse-item
        v-for="(h, i) in lastFirst"
        :key="s.history.length - i"
        :name="s.history.length - i - 1"
        class="surface"
        :border="false"
        :title="'任务 ' + h.quest + ' · 第 ' + h.attempt + ' 队'"
        :value="(h.pass ? '通过 ' : '否决 ') + h.yes.length + '∶' + h.no.length"
      >
        <div class="stack text-sm readable">
          <b>队长 {{ label(h.leader) }}　·　队伍 {{ list(h.team) }}</b>
          <p class="ocean">赞成　{{ h.yes.map(label).join("、") || "无" }}</p>
          <p class="rose">反对　{{ h.no.map(label).join("、") || "无" }}</p>
          <b v-if="h.fails !== undefined"
            >任务{{ h.success ? "成功" : "失败" }}　成功
            {{ h.team.length - h.fails }} 张 · 失败 {{ h.fails }} 张</b
          >
        </div>
      </van-collapse-item></van-collapse
    >
    <van-collapse v-else v-model="opened" class="surface">
      <van-collapse-item v-for="(m, i) in s.people" :name="20 + i" :key="i"
        ><template #title
          ><div class="row">
            <Piece :n="i + 1" size="29px" /><span class="break-all">{{
              m.name
            }}</span>
          </div></template
        ><template #value
          >赞成 {{ s.history.filter((h) => h.yes.includes(i + 1)).length }} ·
          反对
          {{ s.history.filter((h) => h.no.includes(i + 1)).length }}</template
        >
        <div class="apart py-1" v-for="h in lastFirst">
          <span
            >任务 {{ h.quest }} · 第 {{ h.attempt }} 队
            {{ h.team.includes(i + 1) ? "· 入选" : "" }}</span
          ><b :class="h.yes.includes(i + 1) ? 'ocean' : 'rose'">{{
            h.yes.includes(i + 1) ? "赞成" : "反对"
          }}</b>
        </div>
      </van-collapse-item></van-collapse
    >
    <div v-if="s.diary.length" class="surface p-4 stack">
      <b>公开事件</b>
      <p class="sidenote" v-for="v in s.diary">{{ v }}</p>
    </div>
  </div>
</template>
