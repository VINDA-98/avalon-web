<script setup lang="ts">
import { ref } from "vue";
import { table as t, list, name } from "./client";
import { Check, X, ChevronDown } from "lucide-vue-next";
const player = ref(false);
</script>
<template>
  <div v-if="t" class="recordPane">
    <div class="between">
      <h2>投票记录</h2>
      <small>{{ t.History?.length || 0 }} 次提案</small>
    </div>
    <div class="segment">
      <button :class="{ sel: !player }" @click="player = false">按任务</button
      ><button :class="{ sel: player }" @click="player = true">按玩家</button>
    </div>
    <div class="recordBody">
      <div v-if="!t.History?.length" class="quiet">
        <h3>等待首次表决</h3>
        <p>收齐后公开每位玩家的组队票。<br />任务牌只显示成功与失败总数。</p>
      </div>
      <template v-else-if="player">
        <details class="recordBox" v-for="(p, i) in t.Members" :key="i">
          <summary>
            {{ i + 1 }} {{ p.Name }}　<span class="blue"
              >赞成
              {{ t.History.filter((h) => h.Yes?.includes(i + 1)).length }}</span
            ><span class="red"
              >反对
              {{ t.History.filter((h) => h.No?.includes(i + 1)).length }}</span
            >
          </summary>
          <div class="votes">
            <div class="line" v-for="h in t.History">
              任务 {{ h.Quest }} · 第 {{ h.Try }} 队<b
                :class="h.Yes?.includes(i + 1) ? 'blue' : 'red'"
                >{{ h.Yes?.includes(i + 1) ? "赞成" : "反对" }}</b
              >
            </div>
          </div>
        </details></template
      >
      <div class="timeline" v-else>
        <div
          class="entry"
          v-for="(h, i) in t.History.slice().reverse()"
          :key="h.Quest + '-' + h.Try"
        >
          <span
            class="dot"
            :class="
              !h.Result
                ? 'neutral'
                : h.Result === '成功'
                  ? 'success'
                  : 'failure'
            "
            ><Check v-if="h.Pass" :size="16" /><X v-else :size="16"
          /></span>
          <div class="recordTitle">
            任务 {{ h.Quest }} · 第 {{ h.Try }} 队
            <small
              >{{ h.Pass ? "通过" : "否决" }} {{ h.Yes?.length || 0 }}∶{{
                h.No?.length || 0
              }}</small
            >
          </div>
          <details class="recordBox" :open="!i">
            <summary>
              <b>队长 {{ name(h.Leader) }} <ChevronDown :size="16" /></b
              ><small>出征 {{ list(h.Team) }}</small>
            </summary>
            <div class="votes tight">
              <div class="voteStripe">赞成　{{ list(h.Yes) }}</div>
              <div class="voteStripe no">反对　{{ list(h.No) }}</div>
            </div>
          </details>
          <small v-if="h.Result"
            >任务{{ h.Result }} · 成功 {{ h.Team.length - h.Fails }} 票，失败
            {{ h.Fails }} 票</small
          >
        </div>
      </div>
    </div>
  </div>
</template>
