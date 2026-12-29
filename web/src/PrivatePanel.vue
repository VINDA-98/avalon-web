<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  privateCard as card,
  table,
  panel,
  act,
  shield,
  peek,
  hide as close,
  busy,
} from "./client";
import Piece from "./Piece.vue";
import { primary, scene } from "./ui";
import dial from "./dial.webp";
import art from "./roles.webp";
import {
  EyeOff,
  Hand,
  Check,
  LockKeyhole,
  Flower2,
  ArrowRight,
} from "lucide-vue-next";
const t = computed(() => table.value!);
const me = computed(() => t.value.Me);
const phase = computed(() => t.value.Phase);
const id = computed(() => panel.value === "identity"),
  mission = computed(() => panel.value === "mission");
const task = ref<boolean | null>(null),
  action = ref(false);
const check = computed(() => card.value?.Checks?.at(-1));
const covered = computed(() => !card.value);
const duration = computed(() => (id.value ? 5000 : 14000));
const can = (success: boolean) =>
  success ? card.value?.Success : card.value?.Fail;
watch(
  card,
  () => {
    action.value = false;
    task.value = null;
  },
  { flush: "sync" },
);
const sprite = computed(() => {
  const i =
    (
      {
        梅林: 0,
        派西维尔: 1,
        忠臣: me.value % 2 ? 2 : 3,
        蓝兰斯洛特: 4,
        刺客: 5,
        爪牙: 5,
        红兰斯洛特: 6,
        莫甘娜: 7,
        莫德雷德: 5,
        奥伯伦: 6,
      } as Record<string, number>
    )[card.value?.Role || ""] ?? 2;
  return {
    backgroundImage: "url(" + art + ")",
    backgroundSize: "201% 403%",
    backgroundPosition:
      (i % 2 ? "100%" : "0%") + " " + (Math.floor(i / 2) * 100) / 3 + "%",
  };
});
function toggle() {
  if (covered.value) void peek(panel.value);
  else shield();
}
function press(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary || busy.value) return;
  if (!covered.value) {
    shield();
    return;
  }
  const start = performance.now();
  const btn = e.currentTarget as HTMLButtonElement;
  btn.setPointerCapture(e.pointerId);
  void peek(panel.value);
  const finish = (up: PointerEvent) => {
    if (up.pointerId !== e.pointerId) return;
    btn.removeEventListener("pointerup", finish);
    btn.removeEventListener("pointercancel", finish);
    if (up.type === "pointercancel" || performance.now() - start > 280)
      shield();
  };
  btn.addEventListener("pointerup", finish);
  btn.addEventListener("pointercancel", finish);
}
function submit() {
  if (mission.value) {
    if (task.value !== null && can(task.value))
      void act("mission", { Value: task.value });
  } else if (!t.value.Done && ["early", "deal"].includes(phase.value))
    void act(phase.value);
}
</script>
<template>
  <section
    data-private
    :inert="busy"
    class="flex flex-col h-[min(69dvh,548px)]"
  >
    <div class="apart small-text shrink-0 pb-2">
      <span class="row"><LockKeyhole :size="14" />仅本人可见</span
      ><span v-if="card" class="row"
        ><van-count-down :time="duration" format="ss 秒" />后盖上</span
      ><span v-else>已遮盖</span>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto relative rounded-5">
      <div
        v-if="!card"
        class="h-full grid place-content-center justify-items-center gap-3 text-white bg-[#011f36] isolate relative overflow-hidden"
      >
        <img
          :src="dial"
          class="absolute w-[115%] max-w-none -z-1 opacity-70 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
          alt=""
        />
        <LockKeyhole class="text-[#edcc8c]" :size="32" />
        <h3 class="book-title text-2xl">内容已盖上</h3>
        <p class="text-sm opacity-85">请在私密环境下查看</p>
      </div>
      <template v-else-if="id">
        <div
          v-appear
          class="card relative aspect-[2/1] rounded-5 overflow-hidden flex justify-end items-center text-white"
          :style="sprite"
        >
          <div class="w-[51%] text-center drop-shadow">
            <p class="text-xs opacity-85 tracking-widest">
              {{ me }} 号 · 身份牌
            </p>
            <b class="book-title block text-[clamp(21px,6vw,27px)] my-2">{{
              card.Role
            }}</b>
            <p class="text-sm">当前{{ card.Red ? "红" : "蓝" }}方</p>
          </div>
        </div>
        <div
          v-if="phase === 'early' && !t.Done"
          class="surface px-4 py-3 mt-2 flex flex-col gap-1.5 justify-center min-h-29"
        >
          <template v-if="card.Assassin">
            <template v-if="action === false">
              <div class="apart">
                <b>本轮特殊能力</b
                ><button class="tap" @click="action = true">
                  发动提前刺杀
                </button>
              </div>
              <p class="small-text">仅本轮一次。选择继续，仍保留终局刺杀。</p>
            </template>
            <template v-else
              ><b>确认发动提前刺杀？</b>
              <p class="small-text">
                发动后不可撤回。选定目标立即结算，刺错则蓝方胜。
              </p>
              <div class="row justify-end">
                <button class="tap" @click="action = false">返回</button
                ><van-button
                  round
                  class="subaction"
                  @click="act('early', { Value: true })"
                  >确认发动</van-button
                >
              </div></template
            >
          </template>
          <template v-else
            ><b>本轮确认</b>
            <p class="sidenote">查看完身份信息，请在下方确认继续。</p></template
          >
        </div>
        <van-cell-group inset class="mt-2" :border="false">
          <van-cell
            v-if="!card.Hints?.length"
            title="开局视野"
            value="无额外信息"
          />
          <van-cell
            v-for="hint in card.Hints"
            :key="hint.Seat"
            :title="hint.What"
            center
            title-class="!flex-none"
            value-class="!flex-auto"
            ><div class="row justify-end text-sm readable">
              <Piece :n="hint.Seat" size="27px" />{{
                t.Members[hint.Seat - 1].Name
              }}
            </div></van-cell
          >
          <van-cell
            title="湖中女神"
            :value="
              t.Lady === me
                ? t.Holders?.length === 4
                  ? '已用完'
                  : '当前持有'
                : card.Held
                  ? '曾经持有'
                  : '未担任过'
            "
          />
          <van-cell
            v-for="r in card.Checks"
            :title="'任务 ' + r.Quest + ' 后 · ' + r.To + ' 号'"
            :value="r.Red ? '当时红方' : '当时蓝方'"
          />
          <van-cell v-if="card.Assassin" title="刺杀职责" value="由你执行" />
        </van-cell-group>
      </template>
      <div
        v-else-if="mission || (panel === 'read' && t.Reader === me)"
        class="surface h-full flex flex-col text-center"
      >
        <div
          class="relative isolate h-[46%] shrink-0 flex flex-col justify-end items-center pb-4"
        >
          <div
            :style="{
              ...scene,
              backgroundSize: '100% auto',
              backgroundPosition: 'center 31%',
            }"
            class="absolute inset-0 -z-1"
          />
          <div
            class="absolute inset-0 -z-1 bg-gradient-to-t from-[#062744] via-transparent to-transparent"
          />
          <template v-if="mission">
            <div class="row justify-center pb-3">
              <Piece
                v-for="n in t.Team"
                :n="n"
                size="clamp(32px,4.9svh,41px)"
              />
            </div>
            <h3 class="headline text-white !text-[22px]">
              任务 {{ t.Quest }} · 匿名出牌
            </h3>
          </template>
          <template v-else-if="check">
            <div class="relative mb-2">
              <Piece :n="check.To" size="clamp(52px,8svh,70px)" /><Flower2
                :size="21"
                class="absolute top-0 -right-1 bg-white p-0.5 rounded-full text-[#17637e]"
              />
            </div>
            <h3 class="headline text-white !text-[22px] w-full truncate px-3">
              {{ t.Members[check.To - 1].Name }}
            </h3>
          </template>
        </div>
        <div class="flex flex-1 flex-col justify-evenly items-center py-2 px-2">
          <template v-if="mission">
            <b class="text-[15px]">{{
              !can(true)
                ? "你是当前红兰，只能出失败牌。"
                : !can(false)
                  ? "你是蓝方，只能出成功牌。"
                  : "你可以选择成功或失败。"
            }}</b>
            <div class="row justify-center">
              <van-button
                v-for="good in [true, false]"
                round
                class="choice subaction !w-24 !px-1"
                :disabled="!can(good)"
                :class="
                  task === good
                    ? '!ring-2 !ring-[#8494b0] !bg-white !text-ink'
                    : ''
                "
                :aria-pressed="task === good"
                @click="task = good"
                ><span class="row"
                  ><Check v-if="task === good" :size="15" />{{
                    good ? "任务成功" : "任务失败"
                  }}</span
                ></van-button
              >
            </div>
            <p class="small-text">
              {{
                t.Threshold === 2
                  ? "本轮需 2 张失败牌才失败"
                  : "本轮 1 张失败牌即失败"
              }}<br />确认后只公开总数
            </p>
          </template>
          <template v-else-if="check">
            <p class="row small-text">
              {{ me }} 号查验 <ArrowRight :size="15" />
              {{ check.To }} 号持有女神
            </p>
            <b class="book-title text-[24px]"
              >查验时为{{ check.Red ? "红" : "蓝" }}方</b
            >
            <p class="small-text">
              只代表任务
              {{ check.Quest }} 结束时的阵营<br />之后可在自己的身份页回看
            </p>
          </template>
        </div>
      </div>
    </div>
    <div class="row justify-center !gap-2 shrink-0 pt-2">
      <button
        class="tap !px-0 w-[138px] select-none touch-none"
        @pointerdown.prevent="press"
        @contextmenu.prevent
        @click.prevent="$event.detail === 0 && toggle()"
      >
        <template v-if="!card"><Hand :size="16" />按住或点击查看</template
        ><template v-else><EyeOff :size="17" />盖上</template>
      </button>
      <van-button
        v-if="id && !t.Done && ['deal', 'early'].includes(phase)"
        :disabled="action"
        class="subaction"
        :color="primary"
        @click="submit"
        >{{ phase === "deal" ? "盖牌并确认" : "确认继续" }}</van-button
      >
      <van-button
        v-else-if="id"
        class="subaction"
        :color="primary"
        @click="close"
        >返回桌面</van-button
      >
      <van-button
        v-else-if="mission"
        class="subaction"
        :color="primary"
        :disabled="task === null || covered"
        @click="submit"
        >确认出牌</van-button
      >
      <van-button
        v-else-if="panel === 'read'"
        class="subaction"
        :color="primary"
        @click="act('read')"
        >已读并盖上</van-button
      >
    </div>
  </section>
</template>
