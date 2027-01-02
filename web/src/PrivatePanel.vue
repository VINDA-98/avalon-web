<script setup lang="ts">
import { lakeTable } from "./ux";
import { usePrivateCover } from "./privacy";
import Portrait from "./Portrait.vue";
import ConfirmationProgress from "./ConfirmationProgress.vue";
import Piece from "./Piece.vue";
import { computed, ref, watch, onUnmounted } from "vue";
import {
  Check,
  Crown,
  UsersRound,
  LockKeyhole,
  Clock3,
  EyeOff,
  Swords,
  Shield,
} from "lucide-vue-next";
import {
  table,
  panel,
  privateCard as card,
  identitySeconds,
  extendedIdentitySeconds,
  voteSeconds,
  missionSeconds,
  draft,
  act,
  peek,
  hide,
  shield,
  holdCard,
  show,
  busy,
  connected,
  name as label,
} from "./client";
import { roleGuide, roles, zh } from "./guide";
import Relic from "./Relic.vue";
import Ornament from "./Ornament.vue";
const { remaining, held, handlers } = usePrivateCover("earlyConfirm", 5);
const t = computed(() => table.value!);
const now = computed(() => t.value.Phase);
const me = computed(() => t.value.Me);
const pick = computed(() =>
  panel.value === "line" ||
  panel.value === "confirmLady" ||
  panel.value === "confirmKill"
    ? draft.value
    : t.value.Team || [],
);
const lead = computed(() => t.value.Leader);
const names = computed(() => ["", ...t.value.Members.map((m) => m.Name)]);
const need = computed(() => t.value.Sizes[t.value.Quest - 1]);
const choice = ref(""),
  counter = ref(0);
const mission = computed(() => panel.value === "mission");
const identity = computed(() => panel.value === "identity");
const decision = computed(
  () => !t.value.Done && (now.value === "deal" || now.value === "early"),
);
const namesOfChoice: Record<string, string> = {
  yes: "赞成",
  no: "反对",
  ok: "成功",
  bad: "失败",
};
const submitText: Record<string, string> = {
  yes: "确认赞成",
  no: "确认反对",
  ok: "提交成功牌",
  bad: "提交失败牌",
};
// Fixed positions keep a forced failure from replacing the success button.
const slots = computed(() => (mission.value ? ["ok", "bad"] : ["yes", "no"]));
function legal(v: string) {
  if (!slots.value.includes(v)) return false;
  if (!mission.value) return true;
  return !!(v === "ok" ? card.value?.Success : card.value?.Fail);
}
const hint = computed(() => {
  if (!mission.value)
    return choice.value
      ? "已选「" + namesOfChoice[choice.value] + "」，确认前可以改选"
      : "只评这支队伍，不决定任务成败";
  if (card.value?.Success && card.value.Fail) return "当前红方 · 两张任选一张";
  if (card.value?.Fail) return "当前红兰 · 只能出失败牌";
  return "当前蓝方 · 只能出成功牌";
});
const idx = computed(() => roles.findIndex((r) => r[0] === card.value?.Role));
const mine = computed(() => roleGuide(t.value.Config, idx.value));
const killerSight = computed(() => card.value?.Role === "刺客");
const swaps = computed(
  () => t.value.Plan?.slice(0, t.value.Quest).filter(Boolean).length || 0,
);
// Never derive a secret from deck composition, public seats or future swaps.
const seesTwin = computed(
  () =>
    killerSight.value && card.value?.Hints?.some((h) => h.What === "初始红兰"),
);
const twin = computed(() => card.value?.Role.endsWith("兰斯洛特"));
const check = computed(() => card.value?.Checks?.at(-1));
const memories = computed(() => {
  const c = card.value;
  if (c?.LastCheck) return [c.LastCheck];
  return (
    c?.Checks?.map((item) => ({
      ...item,
      Name: names.value[item.To],
      Swapped:
        t.value.Config.Twins &&
        t.value.Plan?.slice(item.Quest, t.value.Quest).some(Boolean),
    })) ?? []
  );
});
const submitting = ref(false);
const settling = ref(
  ["vote", "confirmLady", "earlyConfirm", "confirmKill", "read"].includes(
    panel.value,
  ),
);
const readyTimer = window.setTimeout(() => (settling.value = false), 300);
onUnmounted(() => clearTimeout(readyTimer));
const canChoose = computed(
  () =>
    t.value.Control &&
    !t.value.Paused &&
    !t.value.Done &&
    !settling.value &&
    !submitting.value &&
    connected.value,
);
const available = computed(() => canChoose.value && !busy.value);
let clock = 0,
  deadline = 0;
function restart(seconds: number) {
  clearInterval(clock);
  counter.value = seconds;
  deadline = Date.now() + 1000 * seconds;
  clock = window.setInterval(() => {
    counter.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (counter.value === 0) {
      clearInterval(clock);
      // The client owns the identity timeout, including when the view unmounts.
      if (identity.value) return;
      if (mission.value || panel.value === "vote") hide();
      else shield();
    }
  }, 150);
}
watch(
  card,
  (c) => {
    if (c) {
      restart(mission.value ? missionSeconds : identitySeconds);
    } else {
      choice.value = "";
      clearInterval(clock);
      if (mission.value) hide();
    }
  },
  { immediate: true },
);
if (panel.value === "vote") restart(voteSeconds);
function extendReading() {
  if ((!identity.value && panel.value !== "read") || !card.value) return;
  holdCard(extendedIdentitySeconds * 1000);
  restart(extendedIdentitySeconds);
}
onUnmounted(() => clearInterval(clock));
function select(v: string) {
  if (!canChoose.value || !legal(v)) return;
  choice.value = v;
  restart(mission.value ? missionSeconds : voteSeconds);
  if (mission.value) holdCard(missionSeconds * 1000);
}
async function submit() {
  if (!available.value || !legal(choice.value) || panel.value !== now.value)
    return;
  submitting.value = true;
  try {
    await act(panel.value, { Value: ["yes", "ok"].includes(choice.value) });
  } finally {
    submitting.value = false;
  }
}
function endPeek() {
  if (
    card.value &&
    available.value &&
    ["deal", "early", "read"].includes(now.value) &&
    (panel.value === "read" || now.value !== "read")
  )
    void act(now.value);
  else hide();
}
</script>
<template>
  <template v-if="panel === 'line' || panel === 'vote' || mission">
    <div class="phaseTag">
      <component
        :is="panel === 'line' ? Crown : mission ? LockKeyhole : UsersRound"
        :size="16"
      />
      {{
        panel === "line"
          ? "仅队长 · 核对出征名单"
          : mission
            ? "仅出征队员 · 只公布合计"
            : "全员表决 · 每人一票"
      }}
    </div>
    <p v-if="!lakeTable" class="oath-stage">
      任务{{ zh[t.Quest] }}　·　
      {{
        panel === "vote" ? lead + " 号队长 " + names[lead] : need + " 人出征"
      }}
    </p>
    <h3 class="centered oathTitle">
      {{
        panel === "line"
          ? "由这 " + need + " 人出征？"
          : mission
            ? "秘密出牌"
            : "同意这支队伍吗？"
      }}
    </h3>
    <p class="proposal-context centered">
      <template v-if="lakeTable || panel === 'line'">
        <template v-if="lakeTable">任务{{ zh[t.Quest] }} · </template
        >{{ lead }} 号队长 {{ names[lead] }} ·
      </template>
      {{
        panel === "line"
          ? "第 " + (t.Rejected + 1) + " 次提案"
          : mission
            ? t.Threshold === 2
              ? "2 张失败才判失败"
              : "1 张失败即判失败"
            : "至少 " +
              (Math.floor(t.Config.N / 2) + 1) +
              " 票通过" +
              (t.Config.N % 2 === 0 ? " · 平票否决" : "")
      }}
      <strong v-if="!mission && t.Rejected === 4" role="alert"
        >最后一次提案，再次否决，红方获胜</strong
      >
    </p>
    <p
      v-if="panel === 'vote' && t.Plan?.[t.Quest - 1] && !t.Rejected"
      class="small centered pad"
    >
      本轮双兰已换阵，请先确认当前阵营
    </p>
    <div class="strip">
      <div v-for="n in pick" :key="n" :class="{ marked: mission && me === n }">
        <b
          >{{ n
          }}<Relic v-if="lead === n" kind="crown" :size="20" class="topper"
        /></b>
        <p>{{ names[n] }}</p>
      </div>
    </div>
    <template v-if="panel === 'line'">
      <p class="centered small">提交后全员表决，队长也要投票。</p>
      <div class="actions">
        <button class="withdraw" @click="hide">返回换人</button>
        <button
          class="cta"
          :disabled="!available"
          @click="act('propose', { Team: pick })"
        >
          <span>提交名单</span>
        </button>
      </div>
    </template>
    <template v-else>
      <ConfirmationProgress
        v-if="t.PendingActions && connected && !t.Paused"
        :table="t"
        compact
      />
      <div class="options" :class="{ cards: mission }">
        <template v-for="v in slots" :key="v">
          <component
            :is="legal(v) ? 'button' : 'span'"
            :class="[v, { 'sealed-slot': !legal(v), chosen: choice === v }]"
            :aria-label="legal(v) ? namesOfChoice[v] : undefined"
            :aria-hidden="!legal(v) || undefined"
            :disabled="!canChoose || !legal(v)"
            :aria-pressed="legal(v) ? choice === v : undefined"
            @click="select(v)"
          >
            <Relic :kind="v === 'bad' ? 'blade' : v" :size="67" />
            <span>{{ namesOfChoice[v] }}</span>
            <small v-if="!legal(v)"><LockKeyhole :size="14" />不可出</small>
            <small v-else-if="!mission">{{
              v === "yes" ? "派这队出征" : "换队长重组"
            }}</small>
            <small v-else>{{ choice === v ? "已选定" : "点选此牌" }}</small>
            <Check
              v-if="choice === v"
              class="tick"
              :size="18"
              :stroke-width="3"
            />
          </component>
        </template>
      </div>
      <p
        class="centered held"
        aria-live="polite"
        :data-private="mission ? '' : undefined"
      >
        {{ hint }}
      </p>
      <div class="actions">
        <button class="withdraw" @click="hide">
          稍后再{{ panel === "vote" ? "投" : "出" }}</button
        ><button
          class="cta"
          :class="{ decline: choice === 'no' }"
          :disabled="!choice || !available"
          @click="submit"
        >
          <span>{{
            choice
              ? submitText[choice]
              : panel === "vote"
                ? "确认投票"
                : "确认出牌"
          }}</span>
        </button>
      </div>
      <p class="centered timer">
        <Clock3 :size="14" />{{ counter }} 秒后收起 · 可随时重开，不会自动提交
      </p>
    </template>
  </template>

  <template v-if="identity || panel === 'read'">
    <div class="phaseTag">
      <EyeOff :size="16" />仅你可见 ·
      {{
        !card
          ? "请避开旁人视线"
          : identity
            ? counter + " 秒后回到圆桌"
            : counter + " 秒后隐藏"
      }}
      <button
        v-if="card && (lakeTable || !identity)"
        class="extend-read"
        :aria-label="'延长阅读至 ' + extendedIdentitySeconds + ' 秒'"
        @click="extendReading"
      >
        延长
      </button>
    </div>
    <div v-if="identity && !card" class="await-identity" role="status">
      <Relic kind="mask" :size="56" />
      正在查看身份…
    </div>
    <template v-else-if="!card">
      <button class="cardBack centerCard" @click="peek('read')">
        <div class="constellation">
          <Ornament kind="dial" /><Relic kind="lady" :size="72" />
        </div>
        <span>翻开查验结果</span>
      </button>
      <p class="small centered">翻开后 10 秒自动隐藏，可重复查看。</p>
    </template>
    <template v-else-if="identity">
      <article v-if="!card.LastCheck" class="persona card" data-private>
        <div class="self-portrait">
          <Portrait :index="idx" />
          <strong class="my-number" aria-hidden="true">{{ me }}</strong>
        </div>
        <div class="self-info">
          <h2>
            <b>{{ card.Role }}</b>
          </h2>
          <p class="my-seat">{{ me }} 号 · {{ names[me] }}</p>
          <span class="state" :class="{ loss: card.Red }">
            当前{{ card.Red ? "红" : "蓝" }}方
          </span>
          <span
            v-if="card.Assassin && card.Role !== '刺客'"
            class="blade-owner"
          >
            · 兼任刺客
          </span>
          <p v-if="twin">
            初始{{ card.Role.slice(0, 1) }}方 · 已换阵 {{ swaps }} 次
          </p>
        </div>
        <button
          class="face-return"
          aria-label="点按身份牌回到圆桌"
          @click="hide"
        />
      </article>
      <section
        v-if="!card.LastCheck"
        class="sight"
        data-private
        aria-label="开局所见"
      >
        <h3>{{ killerSight ? "开局认出的队友" : "开局所见" }}</h3>
        <ul
          v-if="card.Hints?.length"
          class="sight-list"
          :class="{ recognition: killerSight }"
        >
          <li v-for="h in card.Hints" :key="h.Seat">
            <Piece
              :n="h.Seat"
              :moon="!lakeTable"
              size="var(--sight-size, clamp(38px, 12cqw, 54px))"
              aria-hidden="true"
            >
              <Relic
                v-if="h.Seat === lead"
                kind="crown"
                class="sight-leader"
                :size="21"
              />
              <Relic
                v-if="h.Seat === t.Lady"
                kind="lady"
                class="sight-lady"
                :size="19"
              />
            </Piece>
            <strong
              ><span class="sr-only">{{ h.Seat }} 号 · </span>{{ names[h.Seat]
              }}<span v-if="h.Seat === lead" class="sr-only"> · 队长</span
              ><span v-if="h.Seat === t.Lady" class="sr-only">
                · 持有湖中女神</span
              ><small v-if="killerSight" aria-hidden="true"
                >{{ h.Seat }} 号</small
              ></strong
            >
            <span v-if="killerSight" class="sight-kind">
              {{ h.What === "初始红兰" ? "初始红兰斯洛特" : h.What }}
              <small v-if="h.What === '初始红兰' && t.Flipped" class="changed"
                >已转蓝 · 当前是对手</small
              >
              <small v-else>{{
                h.What === "初始红兰" && swaps ? "已转回红方" : "当前红方"
              }}</small>
            </span>
            <span
              v-else
              class="sight-kind"
              :class="{ known: h.What === '初始红兰' || h.What === '初始红方' }"
              >{{ h.What }}</span
            >
          </li>
        </ul>
        <p v-else>只知道自己的身份</p>
      </section>
      <section
        v-if="t.Config.Lady || card.LastCheck"
        data-private
        class="lake-memory"
      >
        <h3><Relic kind="lady" :size="24" />湖中女神经历</h3>
        <p v-if="!memories.length">
          {{
            t.Lady === me && now !== "result"
              ? "当前持有 · 尚未查验"
              : card.Held
                ? "曾持有 · 本局未进行查验"
                : "未持有湖中女神"
          }}
        </p>
        <template v-else>
          <p>{{ card.LastCheck ? "上一局" : "曾持有" }} · 我的查验记录</p>
          <div v-for="item in memories" :key="item.Quest" class="reading-row">
            <span
              >任务{{ zh[item.Quest] }}后 · {{ item.To }} 号
              {{ item.Name }}</span
            >
            <strong :class="item.Red ? 'lake-red' : 'lake-blue'">
              <component :is="item.Red ? Swords : Shield" :size="19" />当时为{{
                item.Red ? "红方 · 邪恶阵营" : "蓝方 · 正义阵营"
              }}
            </strong>
            <small v-if="item.Swapped"
              >此后发生过双兰换阵，仅代表查验时的阵营。</small
            >
          </div>
        </template>
      </section>
      <div v-if="!card.LastCheck" class="darkBox knowledge" data-private>
        <p v-if="seesTwin">
          {{
            swaps
              ? "双兰已换阵 " + swaps + " 次，另一位兰斯洛特身份仍未知。"
              : "开局身份保留不变，兰斯洛特的当前阵营另列。"
          }}
        </p>
        <p v-else>{{ mine?.[1] }}</p>
        <p v-if="twin">
          {{ card.Red ? "本轮只能出失败牌" : "本轮只能出成功牌" }}
        </p>
        <details>
          <summary>本轮建议</summary>
          <p>{{ mine?.[2] }}</p>
        </details>
      </div>
      <button
        v-if="now === 'early' && card.Assassin && !t.Done"
        class="cta danger blade-call"
        data-private
        @click="show('earlyConfirm')"
      >
        <span><Relic kind="blade" :size="26" />发动提前刺杀</span>
      </button>
    </template>
    <article v-else-if="check" data-private class="lake-verdict">
      <h3><Relic kind="lady" :size="24" />湖中女神查验</h3>
      <p class="lake-target">{{ check.To }} 号 · {{ names[check.To] }}</p>
      <div class="lake-side" :class="check.Red ? 'lake-red' : 'lake-blue'">
        <component
          :is="check.Red ? Swords : Shield"
          :size="46"
          :stroke-width="1.7"
        />
        <strong
          ><span class="sr-only">当时为</span
          >{{ check.Red ? "红方" : "蓝方" }}</strong
        >
        <b>{{ check.Red ? "邪恶阵营" : "正义阵营" }}</b>
      </div>
      <p>任务{{ zh[check.Quest] }}结束时的阵营</p>
      <small v-if="t.Config.Twins">之后若有双兰换阵，本次记录保持不变。</small>
    </article>
    <p
      v-if="card && card.Assassin && now === 'early' && !t.Done"
      data-private
      class="small centered"
    >
      本次不出手，仍保留终局刺杀。
    </p>
    <div v-if="card" class="actions" :data-private="identity ? '' : undefined">
      <button v-if="!identity" class="withdraw" @click="shield">隐藏</button>
      <button v-else-if="decision" class="withdraw" @click="hide">
        回到圆桌
      </button>
      <button
        class="cta"
        :disabled="settling || busy || !connected"
        @click="endPeek"
      >
        <span>
          {{
            panel === "read"
              ? "我已看清，继续"
              : now === "deal" && decision
                ? "确认身份"
                : now === "early" && decision
                  ? card.Assassin
                    ? "本次不刺杀"
                    : "确认继续"
                  : "回到圆桌"
          }}</span
        >
      </button>
    </div>
    <div v-else class="actions">
      <button class="withdraw" @click="hide">回到圆桌</button>
    </div>
    <button
      v-if="identity && card && !lakeTable"
      class="extend-read"
      :aria-label="'延长阅读至 ' + extendedIdentitySeconds + ' 秒'"
      @click="extendReading"
    >
      <Clock3 :size="14" /> 延长至 {{ extendedIdentitySeconds }} 秒
    </button>
  </template>
  <template
    v-if="['confirmLady', 'confirmKill', 'earlyConfirm'].includes(panel)"
  >
    <p
      v-if="panel === 'earlyConfirm'"
      data-private
      class="phaseTag"
      v-on="handlers"
    >
      <EyeOff :size="16" />{{
        held ? "松开后继续计时" : remaining + " 秒后收起 · 按住这里暂停"
      }}
    </p>
    <div class="focusMark">
      <Relic :kind="panel === 'confirmLady' ? 'lady' : 'blade'" :size="64" />
    </div>
    <h3 class="centered">
      {{
        panel === "earlyConfirm"
          ? "结束后续任务，进入刺杀？"
          : (panel === "confirmLady" ? "查验 " : "刺杀 ") +
            label(pick[0]) +
            "？"
      }}
    </h3>
    <p class="centered small pad">
      {{
        panel === "earlyConfirm"
          ? "全局仅一次。确认后无法返回，选定目标后立即结算。"
          : panel === "confirmLady"
            ? "查验当时阵营，并将女神传给对方。"
            : "落刀即终局。刺中梅林红方胜，否则蓝方胜。"
      }}
    </p>
    <div class="actions">
      <button class="withdraw" @click="hide">取消</button
      ><button
        v-if="panel === 'confirmLady'"
        class="cta"
        :disabled="!available"
        @click="act('lady', { Seat: pick[0] })"
      >
        <span>确认查验并传递</span></button
      ><button
        v-else
        class="cta danger"
        :disabled="!available"
        @click="
          panel === 'earlyConfirm'
            ? act('early', { Value: true })
            : act('kill', { Seat: pick[0] })
        "
      >
        <span>{{
          panel === "earlyConfirm" ? "确认发动" : "刺杀！梅林！"
        }}</span>
      </button>
    </div>
  </template>
</template>
