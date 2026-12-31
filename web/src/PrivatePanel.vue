<script setup lang="ts">
import { usePrivateCover } from "./privacy";
import Portrait from "./Portrait.vue";
import { computed, ref, watch, onUnmounted } from "vue";
import {
  Check,
  Crown,
  UsersRound,
  LockKeyhole,
  Clock3,
  EyeOff,
} from "lucide-vue-next";
import {
  table,
  panel,
  privateCard as card,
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
import Piece from "./Piece.vue";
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
  counter = ref(15),
  readHold = ref(false);
const mission = computed(() => panel.value === "mission");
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
const options = computed(() =>
  mission.value
    ? [
        ...(card.value?.Success ? ["ok"] : []),
        ...(card.value?.Fail ? ["bad"] : []),
      ]
    : ["yes", "no"],
);
const idx = computed(() => roles.findIndex((r) => r[0] === card.value?.Role));
const mine = computed(() => roleGuide(t.value.Config, idx.value));
const twin = computed(() => card.value?.Role.endsWith("兰斯洛特"));
const check = computed(() => card.value?.Checks?.at(-1));
const submitting = ref(false);
const canChoose = computed(
  () =>
    t.value.Control &&
    !t.value.Paused &&
    !t.value.Done &&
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
    if (readHold.value) return;
    counter.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (counter.value === 0) {
      clearInterval(clock);
      if (mission.value || panel.value === "vote") hide();
      else shield();
    }
  }, 150);
}
watch(
  card,
  (c) => {
    if (c) {
      restart(mission.value ? 15 : 5);
    } else {
      choice.value = "";
      readHold.value = false;
      clearInterval(clock);
      if (mission.value) hide();
    }
  },
  { immediate: true },
);
if (panel.value === "vote") restart(15);
onUnmounted(() => clearInterval(clock));
function hold(e: PointerEvent) {
  if (!card.value || !e.isPrimary) return;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  readHold.value = true;
  holdCard(30000);
}
function release() {
  if (!readHold.value || !card.value) return;
  readHold.value = false;
  holdCard(counter.value * 1000);
  restart(counter.value);
}
function select(v: string) {
  if (!canChoose.value || !options.value.includes(v)) return;
  choice.value = v;
  restart(15);
  if (mission.value) holdCard(15500);
}
async function submit() {
  if (
    !available.value ||
    !options.value.includes(choice.value) ||
    panel.value !== now.value
  )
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
        :is="
          panel === 'line' ? Crown : panel === 'vote' ? UsersRound : LockKeyhole
        "
        :size="15"
      />{{
        panel === "line"
          ? "仅队长 · 第一步"
          : panel === "vote"
            ? "全员参与 · 第二步"
            : "仅队员 · 第三步"
      }}
    </div>
    <p v-if="!mission" class="proposal-context centered">
      任务{{ zh[t.Quest] }} · {{ lead }} 号队长 · 第 {{ t.Rejected + 1 }} 次提案
      <strong v-if="t.Rejected === 4" role="alert"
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
      <span class="stripline"></span>
      <div v-for="n in pick">
        <Piece :n="n" selected size="min(12cqw,48px)"
          ><Relic v-if="lead === n" kind="crown" :size="23" class="topper"
        /></Piece>
        <p>{{ names[n] }}</p>
      </div>
    </div>
    <template v-if="panel === 'line'">
      <h3 class="centered">由这 {{ need }} 人出征？</h3>
      <p class="centered small">提交后全员表决，队长也要投票。</p>
      <div class="actions">
        <button class="plain" @click="hide">返回换人</button
        ><button class="primary" @click="act('propose', { Team: pick })">
          提交名单
        </button>
      </div>
    </template>
    <template v-else>
      <h3 class="centered">
        {{ panel === "vote" ? "你赞成这支队伍吗？" : "秘密选择你的任务牌" }}
      </h3>
      <p class="centered small">
        {{
          panel === "vote"
            ? "至少 " +
              (Math.floor(t.Config.N / 2) + 1) +
              " 票通过" +
              (t.Config.N % 2 === 0 ? " · 平票否决" : "") +
              " · 收齐后公开票向"
            : (t.Threshold === 2 ? "2 张失败才判失败" : "1 张失败即判失败") +
              " · 永不公开个人出牌"
        }}
      </p>
      <div class="options" :class="{ cards: mission }">
        <button
          v-for="v in options"
          :aria-label="namesOfChoice[v]"
          :class="[mission ? 'sealed-choice' : v, { chosen: choice === v }]"
          :disabled="!canChoose"
          @click="select(v)"
          :aria-pressed="choice === v"
        >
          <Relic
            :kind="mission ? 'mask' : v"
            :size="mission ? 48 : 51"
          /><span>{{ namesOfChoice[v] }}</span
          ><Check
            class="tick"
            v-if="choice === v"
            :size="18"
            :stroke-width="3"
          />
        </button>
        <span
          v-if="mission && options.length === 1"
          aria-hidden="true"
          class="sealed-slot"
          ><Relic kind="mask" :size="48" /><span>封存</span></span
        >
      </div>
      <p class="centered held" v-if="mission">依当前阵营出牌 · 仅你可见</p>
      <div class="actions">
        <button class="plain" @click="hide">
          稍后再{{ panel === "vote" ? "投" : "出" }}</button
        ><button
          class="primary"
          :disabled="!choice || !available"
          @click="submit"
        >
          {{
            choice
              ? submitText[choice]
              : panel === "vote"
                ? "确认投票"
                : "确认出牌"
          }}
        </button>
      </div>
      <p class="centered timer">
        <Clock3 :size="14" />{{ counter }} 秒后收起 · 可随时重开，不会自动提交
      </p>
    </template>
  </template>

  <template v-if="panel === 'identity' || panel === 'read'">
    <div class="phaseTag">
      <EyeOff :size="16" />仅自己可见 ·
      {{
        card
          ? readHold
            ? "松开后继续计时"
            : counter + " 秒后盖上 · 按住说明暂停"
          : "请避开旁人视线"
      }}
    </div>
    <template v-if="!card"
      ><button class="cardBack centerCard" @click="peek(panel)">
        <b aria-hidden="true">✦</b
        ><Relic
          :kind="panel === 'identity' ? 'mask' : 'lady'"
          :size="62"
        /><span>{{ panel === "identity" ? "轻点翻牌" : "查看查验" }}</span
        ><b aria-hidden="true">✦</b>
      </button>
      <p class="small centered">翻开 5 秒后自动盖上，可重复查看。</p></template
    >
    <template v-else-if="panel === 'identity'">
      <article class="persona card" data-private>
        <Portrait :index="idx" />
        <div>
          <span class="state" :class="{ loss: card.Red }"
            >当前{{ card.Red ? "红" : "蓝" }}方</span
          >
          <h2>
            <b>{{ card.Role }}</b>
          </h2>
          <p v-if="twin">
            初始{{ card.Role.slice(0, 1) }}方 · 已换阵
            {{ t.Plan?.slice(0, t.Quest).filter(Boolean).length || 0 }} 次
          </p>
          <p>
            {{ me }} 号<template v-if="t.Config.Lady">
              · {{ card.Held ? "持有过女神" : "未持有过女神" }}</template
            >
          </p>
        </div>
      </article>
      <button
        v-if="now === 'early' && card.Assassin && !t.Done"
        class="assassin"
        @click="show('earlyConfirm')"
      >
        <Relic kind="blade" :size="28" />发动提前刺杀
      </button>
      <div
        class="darkBox"
        data-private
        @pointerdown="hold"
        @pointerup="release"
        @pointercancel="release"
        @lostpointercapture="release"
        @contextmenu.prevent
      >
        <b>开局所见</b>
        <p v-if="!card.Hints?.length">只知道自己的身份</p>
        <p v-for="h in card.Hints" :key="h.Seat">
          {{ label(h.Seat) }}　<span>{{ h.What }}</span>
        </p>
        <b>我的能力</b>
        <p>{{ mine?.[1] }}</p>
        <p v-if="twin">
          {{ card.Red ? "本轮只能出失败牌" : "本轮只能出成功牌" }}
        </p>
        <details>
          <summary>本轮建议</summary>
          <p>{{ mine?.[2] }}</p>
        </details>
        <p v-for="r in card.Checks" :key="r.Quest">
          任务{{ zh[r.Quest] }}后 · {{ r.To }} 号当时为{{
            r.Red ? "红" : "蓝"
          }}方
        </p>
      </div>
    </template>
    <article
      v-else-if="check"
      data-private
      class="darkBox centered"
      @pointerdown="hold"
      @pointerup="release"
      @pointercancel="release"
      @lostpointercapture="release"
    >
      <Relic kind="lady" :size="54" />
      <h3>任务{{ zh[check.Quest] }}后 · {{ label(check.To) }}</h3>
      <h2>当时为{{ check.Red ? "红" : "蓝" }}方</h2>
      <p v-if="t.Config.Twins">后续阵营变化不会改写这次查验。</p>
    </article>
    <p
      v-if="card && card.Assassin && now === 'early' && !t.Done"
      data-private
      class="small centered"
    >
      本次不出手，仍保留终局刺杀。
    </p>
    <div v-if="card" class="actions">
      <button class="plain" @click="shield">盖上</button
      ><button class="goldBtn" :disabled="busy || !connected" @click="endPeek">
        {{
          panel === "read"
            ? "查验已读"
            : now === "deal" && !t.Done
              ? "确认身份"
              : now === "early" && !t.Done
                ? card.Assassin
                  ? "本次不刺杀"
                  : "确认继续"
                : "回到圆桌"
        }}
      </button>
    </div>
    <div v-else class="actions">
      <button class="plain" @click="hide">回到圆桌</button>
    </div>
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
      <button
        class="plain"
        @click="panel === 'earlyConfirm' ? show('identity') : hide()"
      >
        取消</button
      ><button
        v-if="panel === 'confirmLady'"
        class="primary"
        @click="act('lady', { Seat: pick[0] })"
      >
        确认传递</button
      ><button
        v-else
        class="primary danger"
        @click="
          panel === 'earlyConfirm'
            ? act('early', { Value: true })
            : act('kill', { Seat: pick[0] })
        "
      >
        {{ panel === "earlyConfirm" ? "确认发动" : "刺杀！梅林！" }}
      </button>
    </div>
  </template>
</template>
