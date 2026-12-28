<script setup lang="ts">
import { ref, shallowRef, watch, nextTick, onUnmounted } from "vue";
import { X, History as Clock, ChevronLeft, WifiOff } from "lucide-vue-next";
import Entry from "./Entry.vue";
import Board from "./Board.vue";
import Rules from "./Rules.vue";
import Manage from "./Manage.vue";
import History from "./History.vue";
import Player from "./Player.vue";
import PrivatePanel from "./PrivatePanel.vue";
import {
  table as t,
  privateCard as card,
  connected,
  loaded,
  busy,
  panel,
  show,
  hide,
  toast,
  act,
  sync,
  preset,
  type Config,
} from "./client";
import { theme, light, dark, media } from "./ui";
const cfg = ref<Config>({ ...preset });
const wide = media("(min-width: 900px)"),
  desktop = media("(min-width: 768px)"),
  night = media("(prefers-color-scheme: dark)");
const title: Record<string, string> = {
  player: "玩家详情",
  menu: "房间管理",
  identity: "我的身份",
  history: "投票记录",
  rules: "本桌规则",
  config: "房间设置",
  invite: "邀请玩家",
  mission: "秘密出牌",
  early: "回合确认",
  read: "查验结果",
  close: "永久解散房间",
  pass: "修改房间密码",
  rename: "修改昵称",
  transfer: "移交管理权",
  deputy: "设置副房主",
  kick: "移除成员",
  swap: "调整座次",
  approve: "当面找回原座",
};
const seat = ref(0);
function showPlayer(n: number) {
  seat.value = n;
  show("player");
}
const previous = ref(""),
  pending = shallowRef<{
    question: string;
    detail: string;
    kind: string;
    data: object;
    stage: number;
    id: string;
  }>();
function ask(
  question: string,
  detail: string,
  kind: string,
  data: object = {},
) {
  const state = t.value;
  if (!state || busy.value) return;
  pending.value = {
    question,
    detail,
    kind,
    data,
    stage: state.Stage,
    id: state.ID,
  };
  show("confirm");
}
async function submit() {
  const action = pending.value;
  if (!action || panel.value !== "confirm" || !connected.value || busy.value)
    return;
  if (action.id !== t.value?.ID || action.stage !== t.value.Stage) {
    hide();
    toast("桌面已变化，请重新选择");
    return;
  }
  await act(action.kind, action.data);
}
function saveConfig(config: Config) {
  if (t.value) void act("config", { Config: config });
  else {
    cfg.value = config;
    hide();
  }
}
function dismiss() {
  if (panel.value && !busy.value) hide();
}
function esc(e: KeyboardEvent) {
  if (e.key === "Escape") dismiss();
}
window.addEventListener("keydown", esc);
onUnmounted(() => window.removeEventListener("keydown", esc));
let opener: HTMLElement | null = null;
watch(panel, async (key, old) => {
  if (!old && key) opener = document.activeElement as HTMLElement;
  previous.value = old === "menu" && key !== "confirm" ? old : "";
  if (key !== "confirm") pending.value = undefined;
  await nextTick();
  const sheet = document.querySelector<HTMLElement>(".sheet");
  if (key) {
    sheet?.scrollTo(0, 0);
    if (key !== "confirm") sheet?.focus({ preventScroll: true });
  } else {
    opener?.focus({ preventScroll: true });
    opener = null;
  }
});
watch(
  () => t.value?.ID,
  () => {
    cfg.value = { ...preset };
  },
);
</script>
<template>
  <van-config-provider
    :theme="night ? 'dark' : 'light'"
    :theme-vars="theme"
    :theme-vars-light="light"
    :theme-vars-dark="dark"
    theme-vars-scope="global"
  >
    <main class="page-shell text-ink dark:text-[#edf4ff]">
      <div
        class="flex items-stretch w-full min-w-0 justify-center md:px-5 gap-5"
        :inert="!!panel"
      >
        <section
          class="page-panel md:max-w-[452px] md:h-[min(880px,calc(100dvh-40px))] h-[100dvh]"
        >
          <van-button
            v-if="loaded && !connected"
            class="!rounded-0 shrink-0"
            type="warning"
            block
            @click="sync()"
            ><span class="row"
              ><WifiOff :size="18" />连接中断 · 点此重新同步</span
            ></van-button
          >
          <div
            id="screen"
            class="flex flex-col overflow-y-auto flex-1 overscroll-contain"
          >
            <div v-if="!loaded" class="m-auto">
              <van-loading vertical>正在同步桌面</van-loading>
            </div>
            <Entry v-else-if="!t" :cfg="cfg" />
            <Board v-else :key="t.ID" @ask="ask" @player="showPlayer" />
          </div>
        </section>
        <aside
          v-if="wide && t"
          class="page-panel max-w-[398px] h-[min(880px,calc(100dvh-40px))] p-5"
        >
          <h2 class="row book-title text-[22px] mb-5">
            <Clock :size="23" class="ocean" />投票记录
          </h2>
          <section class="overflow-y-auto rounded-4"><History /></section>
        </aside>
      </div>
      <van-popup
        :show="!!panel && panel !== 'confirm'"
        :position="desktop ? 'center' : 'bottom'"
        :style="{
          width: desktop ? 'min(520px,92vw)' : '100%',
          maxHeight: '90dvh',
        }"
        round
        destroy-on-close
        :duration="0.22"
        :aria-label="title[panel]"
        @update:show="
          (v: boolean) => {
            if (!v && panel !== 'confirm') dismiss();
          }
        "
      >
        <section
          v-if="panel && panel !== 'confirm'"
          :key="panel"
          tabindex="-1"
          class="sheet outline-none overflow-y-auto overscroll-contain max-h-[90dvh] text-ink dark:text-[#edf4ff]"
        >
          <header
            class="sticky top-0 bg-mist dark:bg-[#131c31] z-4 px-2 h-15 grid grid-cols-[44px_1fr_44px] items-center text-center"
          >
            <button
              v-if="previous"
              class="icon-button ocean"
              aria-label="返回房间管理"
              @click="show('menu')"
            >
              <ChevronLeft /></button
            ><span v-else />
            <h2 class="text-[18px] font-semibold">{{ title[panel] }}</h2>
            <button
              aria-label="关闭"
              class="icon-button muted"
              @click="dismiss"
            >
              <span class="rounded-full bg-[#e2e9f5] dark:bg-[#2c3e5c] p-1.5"
                ><X :size="18"
              /></span>
            </button>
          </header>
          <div class="px-4 bottom-pad">
            <Rules
              v-if="panel === 'config'"
              :initial="t?.Config || cfg"
              :seated="t?.Members.length || 0"
              @save="saveConfig"
            />
            <History v-else-if="panel === 'history'" />
            <Player v-else-if="panel === 'player'" :seat="seat" />
            <PrivatePanel v-else-if="card" @ask="ask" />
            <div class="stack pb-2" v-else-if="t && panel === 'rules'">
              <van-cell-group inset
                ><van-cell title="房间号" :value="t.Code" /><van-cell
                  title="房主"
                  :value="t.Members[t.Host - 1].Name" /><van-cell
                  title="首任队长"
                  :value="
                    t.Config.First ? t.Config.First + ' 号' : '随机'
                  " /><van-cell title="任务人数" :value="t.Sizes.join(' · ')"
              /></van-cell-group>
              <div class="surface p-4">
                <h3 class="label-text mb-3">本局身份</h3>
                <div class="flex flex-wrap gap-2">
                  <van-tag
                    v-for="(role, i) in t.Roles"
                    :key="i"
                    round
                    size="large"
                    plain
                    type="primary"
                    >{{ role }}</van-tag
                  >
                </div>
              </div>
              <div class="surface px-4 py-4 text-[15px] leading-6 stack">
                <p>
                  组队需全员表决，赞成严格过半才通过。连续五次否决，红方胜。
                </p>
                <p>
                  {{
                    t.Config.N >= 7
                      ? "第四次任务需要两张失败牌才算失败，其他任务一张即失败。"
                      : "每次任务只需一张失败牌就会失败。"
                  }}红方先得三分获胜。蓝方三分后由{{
                    t.Config.Assassin ? "刺客" : "莫甘娜"
                  }}刺杀，刺中梅林则红方胜。
                </p>
                <p v-if="t.Config.Twins">
                  每次任务开始前按预告决定双兰是否转换。当前红兰只能出失败，蓝方只能出成功。
                </p>
                <p v-if="t.Config.Lady">
                  第 2 至 4
                  次任务后若未决胜，女神可查验一人当时的阵营，不可回验历任女神。<br />传递顺序　{{
                    t.Holders?.join(" → ") || "待发牌"
                  }}
                </p>
                <p v-if="t.Config.Early">
                  第二次任务后有一次提前刺杀机会，发动后选定目标立即结算。
                </p>
              </div>
            </div>
            <Manage v-else @ask="ask" />
          </div>
        </section>
      </van-popup>
      <van-dialog
        :show="panel === 'confirm'"
        :title="pending?.question"
        :message="pending?.detail"
        show-cancel-button
        confirm-button-text="确认"
        :confirm-button-color="
          ['kill', 'early', 'abort', 'kick', 'leave'].includes(
            pending?.kind || '',
          )
            ? 'var(--van-danger-color)'
            : 'var(--van-primary-color)'
        "
        :confirm-button-disabled="busy || !connected"
        :cancel-button-disabled="busy"
        @confirm="submit"
        @cancel="dismiss"
      />
    </main>
  </van-config-provider>
</template>
