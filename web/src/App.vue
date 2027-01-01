<script setup lang="ts">
import {
  Button as VanButton,
  ConfigProvider as VanConfigProvider,
  Dialog as VanDialog,
  Loading as VanLoading,
  Popup as VanPopup,
  Progress as VanProgress,
  Switch as VanSwitch,
} from "vant";
import "vant/es/button/style/index.mjs";
import "vant/es/config-provider/style/index.mjs";
import "vant/es/dialog/style/index.mjs";
import "vant/es/loading/style/index.mjs";
import "vant/es/popup/style/index.mjs";
import "vant/es/progress/style/index.mjs";
import "vant/es/switch/style/index.mjs";
import { computed, ref, shallowRef, watch, nextTick, onUnmounted } from "vue";
import { X, Eye, ChevronLeft, WifiOff } from "lucide-vue-next";
import "./night.css";
import "./oaths.css";
import "./moon-table.css";
import Ornament from "./Ornament.vue";
import { delayed } from "./lazy";
import "virtual:uno.css";
import Board from "./Board.vue";
const WatchBoard = delayed(() => import("./WatchBoard.vue"));
import { protectArrival } from "./timing";
import { portraits, previewPortraits, roundArt } from "./artwork";
const Rules = delayed(() => import("./Rules.vue"));
import Manage from "./Manage.vue";
const History = delayed(() => import("./History.vue"));
const Player = delayed(() => import("./Player.vue"));
import PrivatePanel from "./PrivatePanel.vue";
import {
  table as t,
  connected,
  verifying,
  operationHint,
  confirmingLeave,
  parked,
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
const Voice = delayed(() => import("./Voice.vue"));
import { lakeTable, less, dark as night } from "./ux";
import { hostRound } from "./round";
import {
  sound,
  canListen,
  startReady,
  preparingOpening,
  audioStatus,
  retryAudio,
  mute,
} from "./audio";

const Spectators = delayed(() => import("./Spectators.vue"));
hostRound();
const cfg = ref<Config>({ ...preset });
const desktop = media("(min-width: 730px)");
const title: Record<string, string> = {
  roster: "身份与阵营",
  vote: "组队表决",
  line: "核对组队名单",
  earlyConfirm: "发动提前刺杀",
  confirmKill: "确认刺杀",
  confirmLady: "传递湖中女神",
  spectators: "上帝观战",
  audio: "声音与动效",
  player: "玩家详情",
  menu: "房间管理",
  identity: "我的身份",
  history: "投票与任务",
  latest: "上次表决",
  rules: "圆桌手册",
  config: "房间设置",
  invite: "邀请玩家",
  depart: "返回大厅？",
  mission: "秘密出牌",

  read: "查验结果",
  abort: "中止本局",
  close: "永久解散房间",
  pass: "修改房间密码",
  transfer: "移交管理权",
  deputy: "设置副房主",
  kick: "移除成员",
  swap: "调整座次",
};
const decisions = [
  "identity",
  "mission",
  "read",
  "vote",
  "line",
  "confirmKill",
  "confirmLady",
  "earlyConfirm",
];
// Keep the same transition while Vant retires a full-screen sheet.
const immersive = computed<boolean>((last) =>
  panel.value && panel.value !== "confirm"
    ? decisions.includes(panel.value)
    : !!last,
);
const moonPanel = computed(
  () => !lakeTable.value && (immersive.value || panel.value === "spectators"),
);
const styled = [
  ...decisions,
  "roster",
  "spectators",
  "audio",
  "rules",
  "history",
  "latest",
];
const offline = ref(0);
const leftCount = computed(
  () => t.value?.Members.filter((m) => m.Left).length || 0,
);
const releaseLeft = ref(true),
  keepLocked = ref(true);
const visible = ref(!document.hidden);
function visibility() {
  visible.value = !document.hidden;
}
document.addEventListener("visibilitychange", visibility);
onUnmounted(() => document.removeEventListener("visibilitychange", visibility));
watch(
  [connected, loaded, visible],
  ([ok, ready, active], _, cleanup) => {
    if (ok || !active) {
      if (ok && active && offline.value && t.value && !panel.value)
        toast("连接已恢复");
      offline.value = 0;
      return;
    }
    if (ready) {
      const id = setTimeout(() => (offline.value = 1), 3000);
      const retry = setTimeout(() => (offline.value = 2), 10000);
      cleanup(() => {
        clearTimeout(id);
        clearTimeout(retry);
      });
    }
  },
  { immediate: true },
);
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
const confirmLabel = computed(() => {
  const { kind, data } = pending.value ?? { kind: "", data: {} };
  const clear = "Seat" in data && data.Seat === 0;
  const labels: Record<string, string> = {
    start: "开始发牌",
    kick: "确认移除",
    move: "确认换座",
    swap: "确认换座",
    inviteSwap: "发送邀请",
    deputy: clear ? "撤销任命" : "确认任命",
    offer: clear ? "撤回移交" : "发起移交",
    rotate: "确认更换",
    watchMode: "关闭观战",
    removeSpectator: "确认移除",
    leave: "返回大厅",
    claim: "在此页继续",
    propose: "提交队伍",
    lady: "确认查验",
    kill: "确认刺杀",
    again: "再来一局",
  };
  return labels[kind] || "确认";
});
const destructive = new Set([
  "kill",
  "early",
  "kick",
  "leave",
  "rotate",
  "watchMode",
  "removeSpectator",
]);
function ask(
  question: string,
  detail: string,
  kind: string,
  data: object = {},
) {
  const state = t.value;
  if (!state || busy.value) return;
  releaseLeft.value = true;
  keepLocked.value = true;
  confirmingLeave.value = kind === "leave" && state.Phase === "lobby";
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
watch(
  () => t.value?.Members.every((m) => m.Ready && m.Online),
  (allReady) => {
    if (
      allReady === false &&
      panel.value === "confirm" &&
      pending.value?.kind === "start"
    ) {
      hide();
      toast("准备状态已变化，请等待全员就绪");
    }
  },
);
async function submit() {
  const action = pending.value;
  if (!action || panel.value !== "confirm" || !connected.value || busy.value)
    return;
  if (
    action.id !== t.value?.ID ||
    (action.stage !== t.value.Stage &&
      !(confirmingLeave.value && t.value.Phase === "lobby"))
  ) {
    hide();
    toast("桌面已变化，请重新选择");
    return;
  }
  if (action.kind === "start" && !startReady.value) return;
  const ok = await act(
    action.kind,
    action.kind === "again"
      ? { ReleaseLeft: releaseLeft.value, Unlock: !keepLocked.value }
      : action.data,
  );
  if (
    ok &&
    t.value?.ID === action.id &&
    ["watchMode", "removeSpectator"].includes(action.kind) &&
    t.value.Host === t.value.Me
  )
    show("spectators");
}
const suspended = ref<
  Partial<Pick<Config, "Twins" | "Lady" | "Mordred" | "Oberon">>
>({});
async function saveConfig(config: Config, pending: typeof suspended.value) {
  if (t.value) {
    const room = t.value.ID;
    if (!(await act("config", { Config: config })) || room !== t.value?.ID)
      return;
  } else {
    cfg.value = config;
    hide();
  }
  suspended.value = pending;
}
function dismiss() {
  if (panel.value && !busy.value) hide();
}

const atTable = computed(() => !!t.value && !parked.value);
function leaveTable() {
  const r = t.value;
  if (!r || busy.value || !connected.value || r.Parked) return;
  if (!r.Control) return toast("此页仅供查看，请在操作页返回大厅");
  if (r.Spectating)
    return ask("退出观战？", "重返本桌需要新的观战码。", "leave");
  if (!["lobby", "result"].includes(r.Phase))
    return toast("对局进行中，席位已保留，结算后可返回大厅");
  if (r.Me === r.Host) show("depart");
  else
    ask(
      "离开这张圆桌？",
      r.Phase === "lobby"
        ? "你的座位将释放，其他玩家需要重新准备。再次入座需验证房间密码。"
        : "离开后无法继续查看本局复盘。",
      "leave",
    );
}
function back() {
  if (busy.value) return;
  if (panel.value) {
    if (previous.value && panel.value !== "confirm") show(previous.value);
    else dismiss();
  } else if (atTable.value) leaveTable();
}
function esc(e: KeyboardEvent) {
  if (e.key === "Escape" && !e.defaultPrevented) back();
}
// One history step, with no room identifiers or private choices.
const guarded = computed(() => atTable.value || !!panel.value);
function armBack() {
  if (guarded.value && !history.state?.avalonGuard && !location.hash)
    history.pushState({ avalonGuard: true }, "", location.href);
}
function pop(e: PopStateEvent) {
  if (location.hash || e.state?.avalonGuard || !guarded.value) return;
  // Never pin a read-only page in the browser, or loop on a network failure.
  if (!panel.value && (!t.value?.Control || !connected.value)) return;
  back();
  void nextTick(armBack);
}
watch(
  guarded,
  (enabled) => {
    if (enabled) armBack();
    else if (loaded.value && history.state?.avalonGuard) history.back();
  },
  { flush: "post", immediate: true },
);
window.addEventListener("popstate", pop);
onUnmounted(() => window.removeEventListener("popstate", pop));
window.addEventListener("keydown", esc);
onUnmounted(() => window.removeEventListener("keydown", esc));
let opener: HTMLElement | null = null;
watch(panel, async (key, old) => {
  if (old && old !== key) {
    // A closing vnode can outlive the data for the duration of the transition.
    const exiting = document.querySelector<HTMLElement>(
      ".van-popup .sheet:not([inert])",
    );
    if (exiting) exiting.inert = true;
  }
  if (!old && key) opener = document.activeElement as HTMLElement;
  previous.value =
    (old === "menu" && key !== "confirm") ||
    (old === "depart" && ["transfer", "close"].includes(key))
      ? old
      : "";
  if (key !== "confirm") {
    pending.value = undefined;
    confirmingLeave.value = false;
  }
  await nextTick();
  if (panel.value !== key) return;
  const sheet = document.querySelector<HTMLElement>(".sheet:not([inert])");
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
  (id, previous) => {
    if (
      !id ||
      previous ||
      !t.value ||
      t.value.Me !== t.value.Host ||
      t.value.Config.N !== cfg.value.N
    )
      suspended.value = {};
    cfg.value = { ...preset };
  },
  { immediate: true },
);
// The uplink is shared by the whole room. Show the tiny embedded table
// immediately and stagger cold guest transfers, even on separate devices.
watch(
  [
    () => t.value?.ID,
    () => t.value?.Phase === "lobby",
    preparingOpening,
    parked,
  ],
  ([room, lobby, preparing], _, cleanup) => {
    const seat = t.value;
    if (!room || !seat || seat.Spectating || seat.Parked) return;
    const guest = seat.Me !== seat.Host;
    const stagger = guest ? seat.Me * 220 : 0;
    const slow = protectArrival();
    const wait = lobby
      ? guest
        ? 14500
        : preparing
          ? 8500
          : slow
            ? 9600
            : 0
      : 0;
    const timers = [portraits, roundArt].map((art, i) => {
      const delay = art.seen()
        ? 0
        : wait + stagger + i * (slow ? 9200 : guest ? 3600 : 1800);
      return setTimeout(() => void art.load(), delay);
    });
    // Warm the same anonymous atlas before the first look on every device.
    // Give a cached original time to win without starting a second download.
    timers.push(
      setTimeout(
        previewPortraits,
        lobby ? 600 + stagger : portraits.seen() ? 180 : 0,
      ),
    );
    cleanup(() => timers.forEach(clearTimeout));
  },
  { immediate: true, flush: "post" },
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
    <main class="court" :class="{ still: less }">
      <div :inert="!!panel">
        <van-button
          v-if="offline === 2"
          class="!absolute !z-10 !top-14 !left-1/2 !-translate-x-1/2 !w-auto"
          type="warning"
          block
          @click="sync()"
          ><span class="row"
            ><WifiOff :size="18" />连接中断 · 点此重新同步</span
          ></van-button
        >
        <div
          v-else-if="offline || verifying || operationHint"
          role="status"
          class="absolute z-10 top-14 left-1/2 -translate-x-1/2 bg-[#152442] text-white rounded-full text-xs py-1 px-3 whitespace-nowrap pointer-events-none"
        >
          {{
            offline
              ? "正在恢复连接…"
              : verifying
                ? "正在核对你的选择…"
                : operationHint
          }}
        </div>
        <div id="screen">
          <Board
            v-if="t && !parked"
            :key="t.ID"
            @ask="ask"
            @player="showPlayer"
            @leave="leaveTable"
          />
        </div>
      </div>
      <van-popup
        :overlay-class="styled.includes(panel) ? 'night-overlay' : ''"
        :show="!!panel && panel !== 'confirm'"
        :class="{ oathPopup: immersive || moonPanel, moonPopup: moonPanel }"
        :position="immersive || moonPanel || desktop ? 'center' : 'bottom'"
        :style="{
          width:
            immersive || moonPanel
              ? '100%'
              : desktop
                ? 'min(490px,94vw)'
                : '100%',
          maxHeight: immersive || moonPanel ? '100dvh' : '94dvh',
        }"
        :round="!immersive && !moonPanel"
        destroy-on-close
        :duration="less ? 0 : 0.19"
        :aria-label="title[panel]"
        @update:show="
          (v: boolean) => {
            if (!v && panel !== 'confirm') dismiss();
          }
        "
      >
        <section
          v-if="styled.includes(panel)"
          class="nw sheet nightSheet"
          :data-panel="panel"
          :class="{
            still: less,
            oathSheet: immersive || moonPanel,
            moonSheet: moonPanel,
          }"
          :key="panel"
          tabindex="-1"
        >
          <div v-if="moonPanel" class="moon-trim" aria-hidden="true">
            <Ornament v-for="n in 4" :key="n" kind="corner" />
          </div>
          <div
            class="panel"
            :class="{
              'secret-panel': ['identity', 'mission', 'read'].includes(panel),
            }"
          >
            <div class="handle"></div>
            <div class="bar">
              <h2
                v-if="
                  !immersive ||
                  ['confirmKill', 'confirmLady', 'earlyConfirm'].includes(panel)
                "
              >
                {{ title[panel] }}
              </h2>
              <button
                v-if="
                  t &&
                  (panel === 'vote' ||
                    panel === 'mission' ||
                    panel === 'identity')
                "
                class="observer-count"
                :aria-label="'观战名单，' + (t.Spectators?.length || 0) + ' 人'"
                @click="show('spectators')"
              >
                <Eye :size="17" />{{ t.Spectators?.length || 0 }}
              </button>
              <button aria-label="关闭" @click="dismiss">
                <X :size="19" />
              </button>
            </div>
            <div class="content">
              <Voice v-if="panel === 'audio' && canListen" />
              <template v-else-if="t">
                <History
                  v-if="['history', 'latest', 'rules'].includes(panel)"
                  :manual="panel === 'rules'"
                  :latest="panel === 'latest'"
                />
                <WatchBoard v-else-if="panel === 'roster' && t.Spectating" />
                <Spectators v-else-if="panel === 'spectators'" @ask="ask" />
                <PrivatePanel v-else />
              </template>
            </div>
          </div>
        </section>
        <section
          v-else-if="panel && panel !== 'confirm'"
          :key="panel"
          tabindex="-1"
          class="sheet outline-none overflow-y-auto overscroll-contain max-h-[94dvh] text-ink dark:text-[#edf4ff]"
        >
          <header class="sheet-head text-center">
            <button
              v-if="previous"
              class="icon-button ocean"
              :aria-label="previous === 'menu' ? '返回房间管理' : '返回上一步'"
              @click="back"
            >
              <ChevronLeft /></button
            ><span v-else />
            <h2 class="text-[17px] book-title">{{ title[panel] }}</h2>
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
          <div class="px-4" :class="panel === 'config' ? '' : 'bottom-pad'">
            <Rules
              v-if="panel === 'config'"
              :initial="t?.Config || cfg"
              :pending="suspended"
              :seated="t?.Members.length || 0"
              :has-vacancies="t?.Members.some((m) => m.Vacant)"
              @save="saveConfig"
            />
            <Player v-else-if="panel === 'player'" :seat="seat" @ask="ask" />
            <Manage v-else @ask="ask" @leave="leaveTable" />
          </div>
        </section>
      </van-popup>
      <van-dialog
        :show="panel === 'confirm'"
        :title="pending?.question"
        :message="pending?.detail"
        show-cancel-button
        width="min(310px,88vw)"
        :confirm-button-text="confirmLabel"
        :class-name="
          destructive.has(pending?.kind || '') ? 'confirm-danger' : ''
        "
        :confirm-button-disabled="
          busy || !connected || (pending?.kind === 'start' && !startReady)
        "
        :cancel-button-disabled="busy"
        @confirm="submit"
        @cancel="dismiss"
      >
        <template v-if="pending?.kind === 'again'" #default>
          <div class="px-5 py-4 text-sm">
            <p class="text-center mb-2">
              保留
              {{ (t?.Members.length || 0) - (releaseLeft ? leftCount : 0) }}
              名玩家 · 观战 {{ t?.Spectators?.length || 0 }} 人
            </p>
            <p class="text-center mb-3 opacity-75">
              保留相对座次与规则，清空本局记录。
            </p>
            <div v-if="leftCount" class="apart py-2">
              释放 {{ leftCount }} 个主动退出的座位<van-switch
                size="21px"
                v-model="releaseLeft"
                aria-label="释放已退出座位"
              />
            </div>
            <div class="apart py-2">
              保持房间锁定<van-switch
                size="21px"
                v-model="keepLocked"
                aria-label="保持房间锁定"
              />
            </div>
          </div>
        </template>
        <template v-else-if="pending?.kind === 'start' && !startReady" #default>
          <div class="px-4 py-3 text-center">
            <p class="text-sm" role="status">{{ audioStatus }}</p>
            <van-progress
              v-if="sound.buffering && sound.percent"
              :percentage="sound.percent"
              :show-pivot="false"
              class="my-3 mx-5"
            />
            <div class="row justify-center my-2">
              <van-loading v-if="sound.buffering" size="18px" />
              <van-button
                v-else
                size="small"
                round
                type="primary"
                @click="retryAudio"
              >
                {{ sound.failure ? "重试加载" : "启用声音" }}
              </van-button>
              <van-button size="small" round @click="mute">改为静音</van-button>
            </div>
            <p class="text-xs opacity-75">
              声音就绪或切换静音后，点「开始发牌」。
            </p>
          </div>
        </template>
      </van-dialog>
    </main>
  </van-config-provider>
</template>
