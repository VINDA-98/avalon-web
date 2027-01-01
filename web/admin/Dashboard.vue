<script setup lang="ts">
import { computed } from "vue";
import {
  Users,
  Castle,
  Radio,
  Swords,
  ArrowUpRight,
  TriangleAlert,
  ChevronRight,
  ShieldCheck,
} from "lucide-vue-next";
import { phase, time, api, actionName, type Stats, type Point } from "./api";
import { watch, ref } from "vue";
import Trends from "./Trends.vue";
const props = defineProps<{ stats: Stats; points: Point[] }>();
defineEmits<{ go: [n: number, id?: string] }>();
const counts = computed(() => {
  const s = props.stats,
    r = s.Rooms;
  return [
    ["注册用户", s.Users, "今日新增 " + s.New, Users, 1],
    [
      "在线用户",
      s.Online,
      "在线座位 " + r.reduce((n, x) => n + x.Online, 0),
      Radio,
      1,
    ],
    ["当前房间", r.length, "上限 " + s.Limit + " 间", Castle, 2],
    [
      "游戏中",
      r.filter((x) => x.Live).length,
      "今日完成 " + s.Games + " 局",
      Swords,
      3,
    ],
  ] as const;
});
const alerts = computed(() => props.stats.Rooms.filter((x) => x.Alerts.length));
const logs = ref<
  { created: string; action: string; actor: string; result: string }[]
>([]);
watch(
  () => props.stats,
  async () => {
    try {
      logs.value = (await api<typeof logs.value>("audit-logs")).slice(0, 4);
    } catch {
      logs.value = [];
    }
  },
  { immediate: true },
);
</script>
<template>
  <div class="split overview">
    <h2>实时概览</h2>
    <span class="status" :class="{ gold: !stats.Creation }">{{
      stats.Creation ? "开放建房" : "暂停建房"
    }}</span>
  </div>
  <section class="metrics">
    <button
      v-for="[name, count, tip, icon, i] in counts"
      @click="$emit('go', i)"
    >
      <span>{{ name }}<component :is="icon" /></span><strong>{{ count }}</strong
      ><small>{{ tip }}</small>
    </button>
  </section>
  <div class="columns">
    <Trends :points="points" />
    <section class="paper">
      <div class="split">
        <h2>
          需要关注 <small>{{ alerts.length }}</small>
        </h2>
        <button class="link" @click="$emit('go', 2)">
          房间管理<ArrowUpRight />
        </button>
      </div>
      <div v-if="!alerts.length" class="empty good">
        <ShieldCheck />当前没有异常房间
      </div>
      <button
        class="line"
        v-for="r in alerts.slice(0, 3)"
        @click="$emit('go', 2, r.ID)"
      >
        <TriangleAlert class="amber" /><span
          >{{ r.Title }}<small>{{ r.Alerts.join(" · ") }}</small></span
        ><ChevronRight />
      </button>
    </section>
  </div>
  <section class="paper">
    <div class="split">
      <h2>最近活动的房间</h2>
      <button class="link" @click="$emit('go', 2)">
        查看全部<ArrowUpRight />
      </button>
    </div>
    <div class="roomline heading desktop">
      <span>房间 / 房号</span><span>房主</span><span>当前阶段</span
      ><span>在线 / 入座</span><span>最近活动</span><span></span>
    </div>
    <button
      v-for="r in stats.Rooms.slice(0, 5)"
      class="roomline"
      @click="$emit('go', 2, r.ID)"
    >
      <span
        >{{ r.Title }}<small>{{ r.Code }}</small></span
      ><span class="desktop">{{ r.Owner }}</span
      ><span class="status" :class="{ gold: r.Paused }">{{ phase(r) }}</span
      ><span>{{ r.Online }} / {{ r.Occupied ?? r.Seats.length }}</span
      ><small class="desktop">{{ time(r.Changed, true) }}</small
      ><ChevronRight />
    </button>
    <div v-if="!stats.Rooms.length" class="empty">当前没有房间</div>
  </section>
  <div class="columns">
    <section class="paper">
      <div class="split">
        <h2>最近操作</h2>
        <button class="link" @click="$emit('go', 5)">
          审计记录<ArrowUpRight />
        </button>
      </div>
      <div v-for="x in logs" class="line">
        <span>{{ x.actor }} · {{ actionName(x.action) }}</span
        ><small>{{ time(x.created) }}</small>
      </div>
    </section>
    <section class="paper">
      <h2>服务状态</h2>
      <div class="line">
        <span>数据库连接</span>{{ stats.DB }} / {{ stats.MaxDB }}
      </div>
      <div class="line"><span>实时连接</span>{{ stats.Sockets }}</div>
      <div class="line"><span>近 24 小时完赛</span>{{ stats.Day }} 局</div>
      <div class="line">
        <span>活跃房间 / 等待开局</span
        >{{ stats.Rooms.filter((x) => x.Active).length }} /
        {{ stats.Rooms.filter((x) => x.Phase === "lobby").length }}
      </div>
    </section>
  </div>
</template>
