<script setup lang="ts">
import {
  Cell as VanCell,
  CellGroup as VanCellGroup,
  Tag as VanTag,
} from "vant";
import "vant/es/cell/style/index.mjs";
import "vant/es/cell-group/style/index.mjs";
import "vant/es/tag/style/index.mjs";
import { computed } from "vue";
import { table as t, name } from "./client";
import Piece from "./Piece.vue";
const props = defineProps<{ seat: number }>();
const member = computed(() => t.value?.Members[props.seat - 1]);
const votes = computed(() => t.value?.History || []);
const missions = computed(
  () => votes.value.filter((v) => v.Pass && v.Team.includes(props.seat)).length,
);
</script>
<template>
  <div v-if="t && member" class="stack">
    <div class="surface p-4 row">
      <Piece :n="seat" size="54px" />
      <div class="flex-1 min-w-0">
        <h3 class="text-lg font-semibold readable">
          {{ name(seat) }}{{ seat === t.Me ? " · 我" : "" }}
        </h3>
        <div class="flex items-center flex-wrap mt-2 gap-1.5">
          <van-tag round plain :type="member.Online ? 'primary' : 'default'">{{
            member.Online ? "在线" : "离线"
          }}</van-tag>
          <van-tag v-if="seat === t.Host" round type="warning">房主</van-tag>
          <van-tag v-if="seat === t.Deputy" round type="warning"
            >副房主</van-tag
          >
          <van-tag v-if="t.Phase === 'lobby'" round type="primary" plain>{{
            member.Ready ? "已准备" : "待准备"
          }}</van-tag>
          <van-tag v-if="seat === t.Leader" round type="primary">队长</van-tag>
          <van-tag
            v-if="t.Holders?.includes(seat)"
            round
            type="primary"
            plain
            >{{ seat === t.Lady ? "持有女神" : "曾任女神" }}</van-tag
          >
        </div>
      </div>
    </div>
    <van-cell-group inset v-if="t.Phase === 'result'">
      <van-cell
        title="最终身份"
        :value="member.Role + ' · 当前' + member.Color + '方'"
        :value-class="member.Color === '红' ? 'rose' : 'ocean'"
      />
    </van-cell-group>
    <template v-if="t.Phase !== 'lobby'">
      <div class="apart px-1 mt-1">
        <h3 class="label-text">公开组队票</h3>
        <span class="small-text"
          >带队 {{ votes.filter((v) => v.Leader === seat).length }} 次 · 出征
          {{ missions }} 次</span
        >
      </div>
      <van-cell-group inset>
        <van-cell
          v-for="v in votes.slice().reverse()"
          :key="v.Quest + '-' + v.Try"
          :title="'任务 ' + v.Quest + ' · 第 ' + v.Try + ' 队'"
          :label="
            v.Team.includes(seat)
              ? v.Pass
                ? '已出征'
                : '入选提案 · 未出征'
              : '未入选'
          "
          :value="v.Yes?.includes(seat) ? '赞成' : '反对'"
          :value-class="v.Yes?.includes(seat) ? 'ocean' : 'rose'"
        />
        <van-cell v-if="!votes.length" title="暂无已公开的组队票" />
      </van-cell-group>
      <p class="small-text px-1">任务牌匿名，仅显示玩家的公开组队票。</p>
    </template>
  </div>
</template>
