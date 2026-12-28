<script setup lang="ts">
import { ref, computed, watch } from "vue";
import {
  Check,
  X,
  History as Clock,
  Crown,
  Flower2,
  Ellipsis,
  ArrowRightLeft,
  Copy,
  Settings2,
  Plus,
  ContactRound,
  Link2,
  LockKeyhole,
  ChevronRight,
} from "lucide-vue-next";
import {
  table as t,
  host,
  busy,
  connected,
  show,
  act,
  name,
  list,
  peek,
  toast,
} from "./client";
import { primary, portrait, scene } from "./ui";
import Ballot from "./Ballot.vue";
const emit = defineEmits<{
  player: [seat: number];
  ask: [question: string, detail: string, kind: string, data?: object];
}>();
const selected = ref<number[]>([]);
const phase = computed(() => t.value?.Phase || ""),
  me = computed(() => t.value?.Me || 0);
const phaseTitle: Record<string, string> = {
  lobby: "围桌入座",
  deal: "领取身份",
  propose: "选择队员",
  vote: "表决队伍",
  mission: "执行任务",
  lady: "湖中女神",
  read: "女神查验",
  early: "回合确认",
  kill: "选择刺杀目标",
  result: "本局结算",
};
const actionTitle = computed(() => phaseTitle[phase.value]);
const num = (i: number) => "一二三四五"[i - 1];
const need = computed(() => t.value?.Sizes[t.value.Quest - 1] || 0);
const ready = computed(
  () => t.value?.Members.filter((p) => p.Ready && p.Online).length || 0,
);
const targetCount = computed(() =>
  phase.value === "propose" ? need.value : 1,
);
const picking = computed(() => {
  const r = t.value;
  if (!r || !r.Control || r.Paused || !connected.value) return false;
  return (
    (r.Phase === "propose" && r.Leader === me.value) ||
    (r.Phase === "lady" && r.Lady === me.value) ||
    (r.Phase === "kill" && r.Assailant === me.value)
  );
});
const team = computed(() => t.value?.Team || []);
const lastVote = computed(() => t.value?.History?.at(-1));
const caption = computed(() => {
  const r = t.value;
  if (!r) return "";
  const notes: Record<string, string> = {
    lobby:
      r.Members.length +
      " / " +
      r.Config.N +
      " 人入座" +
      (r.Locked ? " · 已锁房" : ""),
    deal: "看完身份后，请盖牌并确认",
    lady: name(r.Lady) + " 持有女神",
    read: "等待 " + name(r.Reader) + " 确认",
    early: "请每个人私下完成确认",
    kill: name(r.Assailant) + " 执行刺杀",
    result: (r.EarlyUsed ? "提前刺杀 · " : "") + r.Reason,
  };
  return (
    notes[r.Phase] || need.value + " 人出征 · " + r.Threshold + " 张失败即失败"
  );
});
function blocked(s: number) {
  return phase.value === "kill"
    ? s === me.value
    : phase.value === "lady"
      ? !!t.value?.Holders?.includes(s)
      : false;
}
function toggle(s: number) {
  if (!picking.value || blocked(s)) return;
  if (selected.value.includes(s))
    selected.value = selected.value.filter((v) => v !== s);
  else if (targetCount.value === 1) selected.value = [s];
  else if (selected.value.length < targetCount.value) selected.value.push(s);
  else toast("已选满，请先取消一位");
}
function lock() {
  const sel = selected.value.slice(),
    k = phase.value;
  if (k === "propose")
    emit("ask", "确认这支队伍？", list(sel) + "。提交后全员开始表决。", k, {
      Team: sel,
    });
  else
    emit(
      "ask",
      (k === "kill" ? "刺杀" : "查验") + name(sel[0]) + "？",
      k === "kill"
        ? "确认后立即判定胜负，无法重新选择。"
        : "你将看到此刻的阵营，女神将传给对方。",
      k,
      { Seat: sel[0] },
    );
}
async function copy(s: string) {
  try {
    await navigator.clipboard.writeText(s);
    toast("已复制");
  } catch {
    toast("请长按文字复制");
  }
}
watch(
  () =>
    [t.value?.ID, t.value?.Stage, t.value?.Control, t.value?.Done].join(":"),
  () => {
    selected.value = [];
  },
);
const lobby = computed(() => phase.value === "lobby");
const count = computed(() =>
  picking.value
    ? selected.value.length
    : lobby.value
      ? ready.value
      : t.value?.Count || 0,
);
const total = computed(() =>
  picking.value
    ? targetCount.value
    : phase.value === "mission"
      ? team.value.length
      : t.value?.Config.N || 1,
);
const progress = computed(() =>
  lobby.value
    ? "准备"
    : picking.value
      ? "已选"
      : ["vote", "mission"].includes(phase.value)
        ? "收票"
        : ["deal", "early"].includes(phase.value)
          ? "确认"
          : "",
);
const waiting = computed(() =>
  phase.value === "propose"
    ? "等待 " + name(t.value!.Leader) + " 组队"
    : phase.value === "kill"
      ? "等待刺杀结果"
      : phase.value === "mission"
        ? "等待队员出牌"
        : "等待女神查验完成",
);
const results = computed(() =>
  t.value?.Sizes.map(
    (_, i) =>
      t.value?.History?.find((h) => h.Quest === i + 1 && h.Result)?.Result,
  ),
);
const marked = (i: number) =>
  selected.value.includes(i) ||
  team.value.includes(i) ||
  (lobby.value && t.value?.Members[i - 1]?.Ready);
</script>
<template>
  <section v-if="t" class="relative flex flex-col flex-1">
    <div
      class="absolute inset-x-0 top-0 h-[clamp(212px,32svh,285px)] pointer-events-none dark:brightness-55"
      :style="scene"
      aria-hidden="true"
    />
    <div
      class="absolute inset-x-0 top-0 h-[clamp(212px,32svh,285px)] pointer-events-none flex items-end"
    >
      <div class="w-full h-22 bg-gradient-to-t from-mist dark:from-[#131c31]" />
    </div>
    <header
      class="relative flex items-center justify-between px-2 pt-[max(6px,env(safe-area-inset-top))]"
    >
      <button
        v-if="!lobby"
        class="icon-button gap-1 pl-1.5 pr-2 text-sm font-semibold disabled:opacity-50"
        aria-label="我的身份"
        :disabled="!t.Control || t.Paused || !connected"
        @click="peek()"
      >
        <ContactRound :size="21" />身份
      </button>
      <button
        v-else
        class="icon-button px-2 muted gap-1 text-sm"
        @click="show('rules')"
      >
        <Settings2 :size="18" />规则
      </button>
      <span
        class="absolute left-1/2 -translate-x-1/2 book-title text-[23px] tracking-[.11em]"
        >阿瓦隆</span
      >
      <div class="flex">
        <button
          class="icon-button"
          aria-label="投票记录"
          @click="show('history')"
        >
          <Clock :size="21" />
        </button>
        <button class="icon-button" aria-label="房间管理" @click="show('menu')">
          <Ellipsis :size="23" />
        </button>
      </div>
    </header>
    <section
      class="hero relative px-6 flex flex-col justify-center items-start h-[clamp(112px,18svh,168px)] gap-2"
    >
      <h1 class="book-title text-[32px]">
        {{
          phase === "result"
            ? t.Winner + "方胜利"
            : lobby || phase === "deal" || phase === "kill"
              ? actionTitle
              : "任务" + num(t.Quest)
        }}
      </h1>
      <p class="text-sm font-medium readable">{{ caption }}</p>
      <div v-if="t.Quest" class="row font-bold text-[16px]">
        <span class="ocean">蓝 {{ t.Blue }}</span
        ><span class="muted opacity-50">/</span
        ><span class="rose">红 {{ t.Red }}</span>
      </div>
      <button
        v-else
        class="plain row rounded-full bg-white/85 dark:bg-ink/85 ocean px-3 py-1.5 text-sm font-semibold tracking-wide press"
        @click="copy(t.Code)"
      >
        房号 {{ t.Code }} <Copy :size="14" />
      </button>
    </section>
    <div class="relative px-4 flex-1 flex flex-col gap-4">
      <div class="surface" v-if="lobby">
        <van-cell
          center
          is-link
          title-class="!flex-none"
          value-class="!flex-auto"
          @click="show(host && t.Control ? 'config' : 'rules')"
          :title="t.Config.N + ' 人局'"
          :value="
            [
              t.Config.Twins ? '双兰' : '',
              t.Config.Lady ? '女神' : '',
              t.Config.Early ? '提前刺杀' : '',
            ]
              .filter(Boolean)
              .join(' · ') || '标准局'
          "
        >
          <template #icon><Settings2 class="ocean mr-2" :size="19" /></template>
        </van-cell>
      </div>
      <button
        v-else
        class="surface grid grid-cols-5 py-3 px-1 relative press"
        aria-label="任务进度与规则"
        @click="show('rules')"
      >
        <span
          class="absolute top-[28px] inset-x-[10%] h-0.5 bg-[#d7e2f6] dark:bg-[#415579]"
        />
        <span
          v-for="(size, i) in t.Sizes"
          :key="i"
          class="relative flex flex-col gap-1 items-center text-xs font-medium"
        >
          <span
            class="w-8 h-8 grid place-items-center rounded-full text-[15px] font-semibold"
            :class="
              results?.[i]
                ? results[i] === '成功'
                  ? 'bg-blueberry text-white'
                  : 'bg-ruby text-white'
                : t.Quest === i + 1
                  ? 'bg-white text-blueberry border-[3px] border-blueberry'
                  : 'bg-[#e6ecf7] dark:bg-[#344561]'
            "
          >
            <component
              v-if="results?.[i]"
              :is="results[i] === '成功' ? Check : X"
              :size="17"
            /><template v-else>{{ i + 1 }}</template>
          </span>
          <span
            class="mt-1"
            :class="t.Quest === i + 1 ? 'ocean font-semibold' : ''"
            >{{ size }} 人</span
          >
          <span v-if="t.Plan" :class="t.Plan[i] ? 'ocean' : 'muted'">{{
            t.Plan[i] ? "转换" : "不变"
          }}</span>
        </span>
      </button>
      <section class="surface px-3 pt-4 pb-3">
        <div class="sectionHead apart px-1">
          <h2 class="font-bold text-[18px]">
            {{ lobby ? "玩家席位" : actionTitle }}
          </h2>
          <div v-if="progress" class="row small-text" aria-live="polite">
            {{ progress }} <b class="ocean">{{ count }} / {{ total }}</b>
            <van-progress
              class="w-14"
              :percentage="(count / total) * 100"
              :show-pivot="false"
            />
          </div>
          <span class="small-text" v-else-if="phase === 'propose'"
            >第 {{ t.Rejected + 1 }} 次组队</span
          >
        </div>
        <div
          class="seats grid gap-x-1 gap-y-3 mt-4"
          :class="t.Config.N > 8 ? 'grid-cols-5' : 'grid-cols-4'"
        >
          <template v-for="i in t.Config.N" :key="i">
            <button
              v-if="t.Members[i - 1]"
              class="seat min-w-0 flex flex-col items-center pt-1.5 enabled:active:scale-95 transition-transform"
              :aria-label="name(i)"
              :aria-pressed="picking ? selected.includes(i) : undefined"
              :disabled="picking && blocked(i)"
              :class="picking && blocked(i) ? 'opacity-45' : ''"
              @click="picking ? toggle(i) : emit('player', i)"
            >
              <span class="relative w-[86%] max-w-[69px] aspect-square">
                <span
                  class="block h-full rounded-full"
                  :class="
                    marked(i)
                      ? 'ring-[3px] ring-blueberry ring-offset-2 dark:ring-offset-[#202d46]'
                      : 'ring-1 ring-[#dce5f7]'
                  "
                  :style="portrait(t.Members[i - 1].Avatar)"
                />
                <span
                  class="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full h-5 min-w-5 bg-white shadow-sm text-ink text-xs font-bold leading-5"
                  >{{ i }}</span
                >
                <Crown
                  v-if="i === (lobby ? t.Host : t.Leader)"
                  :size="21"
                  class="absolute -top-2 -left-1 text-[#c98620] fill-[#ffd46c] -rotate-16"
                />
                <span
                  v-if="i === t.Lady && t.Quest <= 4"
                  class="absolute top-0 -right-1 bg-white rounded-full p-0.5 shadow"
                  ><Flower2 class="text-blueberry" :size="16"
                /></span>
                <span
                  v-if="marked(i)"
                  class="absolute bottom-0 -right-0.5 bg-blueberry text-white rounded-full ring-2 ring-white p-0.5"
                  ><Check :size="15" :stroke-width="3"
                /></span>
              </span>
              <span
                class="truncate w-full mt-2 text-sm font-medium"
                :class="i === me ? 'ocean' : ''"
                >{{ t.Members[i - 1].Name }}</span
              >
              <span
                v-if="phase === 'result'"
                class="text-xs mt-1"
                :class="t.Members[i - 1].Color === '红' ? 'rose' : 'ocean'"
                >{{ t.Members[i - 1].Role?.replace("兰斯洛特", "兰")
                }}<br />当前{{ t.Members[i - 1].Color }}方</span
              >
              <van-tag v-else-if="!t.Members[i - 1].Online" plain round
                >离线</van-tag
              >
            </button>
            <button
              v-else
              class="flex flex-col items-center pt-1.5 muted press"
              :disabled="!host || !t.Control"
              @click="show('invite')"
            >
              <span
                class="w-[86%] max-w-[69px] aspect-square grid place-items-center rounded-full bg-mist dark:bg-[#2b3b58] border border-dashed border-[#c7d4ea]"
                ><Plus :size="21" /></span
              ><span class="mt-2 text-sm">待入座</span>
            </button>
          </template>
        </div>
      </section>
      <div class="mt-auto stack" :inert="!connected || busy">
        <van-button
          v-if="t.Control && t.Offer === me"
          class="soft-button"
          block
          @click="act('accept')"
          >房主请求移交 · 点此接受</van-button
        >
        <van-button
          v-if="t.Control && t.CanInherit"
          class="soft-button"
          block
          @click="act('inherit')"
          >房主已离线 · 接管房间</van-button
        >
        <van-button
          v-if="!t.Control"
          :color="primary"
          block
          @click="act('claim')"
          >在此页面接管 · 其他页面将盖牌</van-button
        >
        <van-button
          v-else-if="t.Paused"
          :color="primary"
          block
          :disabled="!host"
          @click="act('pause', { Value: false })"
          >{{ host ? "恢复对局" : "房主已暂停对局" }}</van-button
        >
        <template v-else-if="lobby">
          <div
            v-if="host && t.Members.length < t.Config.N"
            class="grid grid-cols-2 gap-3"
          >
            <van-button
              class="soft-button"
              @click="t.Locked ? act('lock', { Value: false }) : show('invite')"
              ><span class="row"
                ><component :is="t.Locked ? LockKeyhole : Link2" :size="17" />{{
                  t.Locked ? "解除锁定" : "邀请玩家"
                }}</span
              ></van-button
            >
            <van-button @click="show('swap')" :disabled="t.Members.length < 2"
              ><span class="row"
                ><ArrowRightLeft :size="17" />调整座次</span
              ></van-button
            >
          </div>
          <van-button
            v-if="host && ready === t.Config.N"
            :color="primary"
            block
            class="commit"
            @click="
              emit('ask', '确认开始本局？', '发牌后座位和规则将锁定。', 'start')
            "
            >开始发牌</van-button
          >
          <van-button
            v-else
            :color="t.Members[me - 1].Ready ? undefined : primary"
            block
            class="commit"
            :loading="busy"
            @click="act('ready', { Value: !t.Members[me - 1].Ready })"
            >{{
              t.Members[me - 1].Ready ? "已准备 · 取消准备" : "准备"
            }}</van-button
          >
        </template>
        <template v-else-if="phase === 'result'">
          <div v-if="t.Target" class="surface p-3 text-center text-sm readable">
            {{ name(t.Assailant) }} 刺杀 {{ name(t.Target) }}
          </div>
          <van-button
            v-if="host"
            :color="primary"
            class="commit"
            block
            @click="
              emit(
                'ask',
                '再来一局？',
                '保留座次和规则，本局复盘将清空。',
                'again',
              )
            "
            >原房再来一局</van-button
          >
          <van-button
            v-else
            :color="primary"
            class="commit"
            block
            @click="show('history')"
            >查看本局记录</van-button
          >
        </template>
        <van-button
          v-else-if="t.Done"
          class="soft-button !opacity-100"
          block
          disabled
          >已确认 · 等待其他玩家</van-button
        >
        <van-button
          v-else-if="phase === 'deal'"
          :color="primary"
          class="commit"
          block
          @click="peek()"
          >查看身份并确认</van-button
        >
        <Ballot v-else-if="phase === 'vote'" :key="t.Stage" />
        <van-button
          v-else-if="phase === 'mission' && team.includes(me)"
          :color="primary"
          block
          class="commit"
          @click="peek('mission')"
          >秘密出牌</van-button
        >
        <van-button
          v-else-if="phase === 'early'"
          :color="primary"
          block
          class="commit"
          @click="peek('early')"
          >打开回合确认</van-button
        >
        <van-button
          v-else-if="phase === 'read' && t.Reader === me"
          :color="primary"
          block
          class="commit"
          @click="peek('read')"
          >私下查看查验结果</van-button
        >
        <template v-else>
          <van-button
            v-if="phase === 'propose' && t.Rejected"
            class="soft-button"
            block
            @click="show('history')"
            >已否决 {{ t.Rejected }} 次 · 第 5 次否决红方胜</van-button
          >
          <div v-else-if="phase === 'propose'" class="apart small-text px-1">
            <span class="row"
              ><Crown :size="16" class="text-gold" />队长
              {{ name(t.Leader) }}</span
            ><button
              v-if="t.Plan"
              class="row ocean py-1"
              @click="show('rules')"
            >
              {{ t.Plan[t.Quest - 1] ? "双兰已转换" : "本轮双兰不变"
              }}<ChevronRight :size="14" />
            </button>
          </div>
          <van-button
            v-if="picking"
            class="commit"
            :color="phase === 'kill' ? '#c9444e' : primary"
            block
            :disabled="selected.length !== targetCount"
            @click="lock"
            >{{
              phase === "propose"
                ? "确认队伍"
                : phase === "lady"
                  ? "确认查验"
                  : "确认刺杀"
            }}</van-button
          >
          <van-button
            v-else
            class="soft-button !opacity-100 !text-sm"
            disabled
            block
            >{{ waiting }}</van-button
          >
        </template>
      </div>
      <footer class="apart small-text bottom-pad -mt-1">
        <button class="shrink-0 py-2" @click="show('rules')">
          第 {{ t.Game || 1 }} 局 · 规则
        </button>
        <b class="truncate">{{ name(me) }} · 我</b>
        <button class="shrink-0 py-2 ocean" @click="show('history')">
          {{ lastVote?.Result ? "上次" + lastVote.Result : "查看记录" }}
        </button>
      </footer>
    </div>
  </section>
</template>
