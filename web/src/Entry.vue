<script setup lang="ts">
import { limits } from "./client";
import { computed, ref, watch, nextTick, onUnmounted } from "vue";
import {
  account,
  needsPassword,
  table,
  parked,
  toast,
  hall,
  invite,
  invitationChange,
  forgetInvite,
  act,
  connected,
  busy as working,
  rejection,
  retrySeconds as accountCool,
  recovery,
  until,
  sync,
  type Config,
  type HallRoom,
} from "./client";
import { less as quiet, dark } from "./ux";
import Emblem from "./Emblem.vue";
import Secret from "./PassInput.vue";
import { delayed } from "./lazy";
import { useDuel } from "./duel";
const Rules = delayed(() => import("./Rules.vue"));
const Guide = delayed(() => import("./GuidePanel.vue"));
import {
  Castle,
  Crown,
  BookOpen,
  ChevronRight,
  ChevronDown,
  Clock3,
  ArrowRight,
  Sparkle,
  Plus,
  Hash,
  Search,
  X,
  LockKeyhole,
  Users,
  Eye,
  LogOut,
  RefreshCw,
  MonitorSmartphone,
} from "lucide-vue-next";
defineProps<{ cfg: Config }>();
const replacement = ref(""),
  repeated = ref("");
function resetPasswordForm() {
  needsPassword.value = false;
  replacement.value = "";
  repeated.value = "";
}
const me = computed(() => account.value?.Name || "");
const people = computed(() => hall.value.People.map((x) => [x.Name, x.Status]));
const screen = computed(() => (me.value ? "hall" : "auth"));
const duel = useDuel(screen);
const rooms = computed(() =>
  hall.value.Rooms.map((x: HallRoom) => {
    const spec = [
      x.Twins ? "双兰" : "",
      x.Lady ? "湖中女神" : "",
      x.Early ? "提前刺杀" : "",
    ].filter(Boolean);
    return {
      id: x.Code,
      owner: x.Owner,
      name: x.Title || x.Owner + "的圆桌",
      seats: x.Seats,
      n: x.N,
      mark: parseInt(x.Code.slice(0, 3), 36) % 7,
      mode: ["标准局", "单扩展", "双扩展", "三扩展"][spec.length],
      spec: spec.join(" · ") || "经典阵容",
      eye: x.WatchEnabled ? x.Spectators : null,
      phase: x.Phase,
      locked: x.Locked,
      mine: x.Mine,
      watching: x.Watching,
      invited: x.Invited,
      seat: x.MySeat,
    };
  }),
);
type Room = (typeof rooms.value)[number];
const myRoom = computed(() => rooms.value.find((r) => r.mine));
const invited = computed(() =>
  invite.value ? rooms.value.find((r) => r.invited)?.id : "",
);
const modal = ref(""),
  titles: Record<string, string> = {
    guide: "圆桌手册",
    people: "在线玩家",
    create: "创建房间",
    number: "输入房号",
    join: "加入房间",
    user: "我的账号",
    recover: "当面找回原座",
  };
const signal = ref(""),
  saying = ref("谁是盟友，谁在说谎？"),
  authTab = ref("登录"),
  unlocking = ref(false);
const form = ref({ name: "", pass: "", code: "" }),
  draft = ref({ name: "", key: "", pass: "" }),
  err = ref("");
const filter = ref("全部"),
  query = ref(""),
  person = ref(""),
  number = ref(""),
  door = ref(""),
  watchCode = ref(""),
  mode = ref("join"),
  selected = ref("");
const chosen = computed(() => rooms.value.find((r) => r.id === selected.value));
const alias = ref("");
const rename = ref(false);
const watchingElsewhere = computed(() => chosen.value?.watching);
const blockedReason = computed(() => {
  const r = chosen.value;
  if (!r) return "房间已解散或更换房号";
  if (watchingElsewhere.value)
    return "你正在其他设备观战。请在原设备退出，或请房主移除后重新索取观战码。";
  if (mode.value === "watch") {
    if (r.eye === null) return "房主已关闭观战";
    if (r.eye >= limits.value.Watchers) return "观战位已满";
    if (r.mine) return "已有玩家座位";
  }
  if (mode.value === "join" && (!available(r) || r.mine))
    return state(r) + " · 暂不能加入";
  return "";
});
watch([mode, selected], () => {
  alias.value = "";
  rename.value = false;
  err.value = "";
  watchCode.value = "";
});
watch(blockedReason, (reason) => {
  if (reason) {
    watchCode.value = "";
    door.value = "";
    err.value = "";
  }
});
const sheet = ref<HTMLElement>();
const now = ref(Date.now());
const timer = window.setInterval(() => {
  if (modal.value === "recover") now.value = Date.now();
}, 1000);
onUnmounted(() => clearInterval(timer));
const expiryText = computed(() =>
  account.value
    ? new Date(account.value.Until * 1000).toLocaleString("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }) + " 到期"
    : "",
);
const available = (r: Room) =>
  r.phase === "lobby" && !r.locked && r.seats < r.n;
const state = (r: Room) =>
  r.mine
    ? parked.value
      ? "回到圆桌"
      : r.watching
        ? "观战中"
        : "已入座"
    : r.phase === "result"
      ? "已结算"
      : r.phase !== "lobby"
        ? "游戏中"
        : r.locked
          ? "已锁定"
          : r.seats >= r.n
            ? "已满员"
            : "可加入";
const matches = computed(() =>
  rooms.value
    .slice()
    .sort((a, b) => Number(b.mine) - Number(a.mine))
    .filter(
      (r) =>
        (filter.value === "全部" ||
          (filter.value === "可加入" ? available(r) : state(r) === "游戏中")) &&
        [r.name, r.id, r.owner].some((x) =>
          x.toLowerCase().includes(query.value.toLowerCase()),
        ),
    ),
);
function revealSide(side: string) {
  signal.value = side;
  saying.value =
    side === "knight"
      ? "让三次任务成功，守住梅林。"
      : "看穿梅林，一剑逆转胜负。";
}
function limitName(event: Event) {
  const input = event.target as HTMLInputElement;
  if ((event as InputEvent).isComposing) return;
  if (form.value.name !== input.value) resetPasswordForm();
  form.value.name = input.value;
}
function authMode(tab: string) {
  if (working.value) return;
  resetPasswordForm();
  authTab.value = tab;
  form.value.pass = "";
  form.value.code = "";
  signal.value = "";
  err.value = "";
}
function home() {
  query.value = "";
  filter.value = "全部";
  window.scrollTo(0, 0);
  void sync();
}
async function auth() {
  if (working.value || accountCool.value) return;
  if (!connected.value) {
    await sync();
    if (!connected.value) {
      err.value = "网络未连接，请稍后重试";
      return;
    }
  }
  const name = form.value.name.trim().normalize("NFKC"),
    { pass, code } = form.value,
    reg = authTab.value === "注册";
  if ([...name].length > 4) {
    err.value = "玩家名限 1–4 个字符，请修改后继续";
    return;
  }
  if (!name || !pass || (reg && !code.trim())) {
    err.value =
      "请填写" + (!name ? "玩家名" : !pass ? "账号密码" : "注册邀请码");
    return;
  }
  err.value = "";
  if (
    needsPassword.value &&
    (!replacement.value || replacement.value !== repeated.value)
  ) {
    err.value = "请填写两次一致的新密码";
    return;
  }
  const ok = await act(
    reg ? "register" : "login",
    {
      Name: name,
      Pass: pass,
      Key: reg ? code : "",
      ...(needsPassword.value ? { NewPass: replacement.value } : {}),
    },
    async () => {
      form.value = { name: "", pass: "", code: "" };
      resetPasswordForm();
      unlocking.value = true;
      if (!quiet.value)
        await new Promise((resolve) => setTimeout(resolve, 620));
    },
  );
  unlocking.value = false;
  if (!ok) err.value = rejection.value;
}
function show(v: string) {
  now.value = Date.now();
  err.value = "";
  modal.value = v;
  if (v === "number") number.value = "";
  if (v === "people") person.value = "";
}
function dismiss() {
  if (working.value) return;
  modal.value = "";
  forgetInvite();
  recovery.value = "";
}
let fromNumber = false;
function back() {
  if (working.value) return;
  if (modal.value === "join" && fromNumber) {
    fromNumber = false;
    modal.value = "number";
    err.value = "";
  } else dismiss();
}
defineExpose({ modal, back });
const handoff = ref(false);
async function returnSeat() {
  if (!table.value || !connected.value || working.value) return;
  if (!table.value.Control) {
    if (!handoff.value) {
      handoff.value = true;
      return;
    }
    if (!(await act("claim"))) return;
  }
  if (table.value?.Parked && table.value.Control) await act("return");
}
function openRoom(r?: Room) {
  if (parked.value) {
    if (r?.mine) void returnSeat();
    else toast("已保留一张圆桌，请先回桌移交或解散房间");
    return;
  }
  fromNumber = modal.value === "number";
  if (!r?.invited) forgetInvite();
  selected.value = r?.id || "";
  mode.value = r?.mine
    ? "recover"
    : r && !available(r) && r.eye !== null && r.eye < limits.value.Watchers
      ? "watch"
      : "join";
  show("join");
}
function normalizeCode(event: Event) {
  const input = event.target as HTMLInputElement;
  input.value = number.value = input.value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}
function byNumber() {
  const r = rooms.value.find((x) => x.id === number.value.toUpperCase());
  if (r) openRoom(r);
  else err.value = "房间不存在或房号已更换";
}
function startCreate() {
  draft.value = { name: "", key: "", pass: "" };
  show("create");
}
async function create(Config: Config) {
  const { name, key, pass } = draft.value;
  if (!key || !pass.trim()) {
    err.value = "请输入建房口令，并单独设置房间密码";
    return;
  }
  if (pass === key) {
    err.value = "请使用与建房口令不同的密码";
    return;
  }
  if (!(await act("create", { Key: key, Pass: pass, Title: name, Config })))
    err.value = rejection.value;
}
async function join() {
  if (blockedReason.value || working.value || !connected.value) return;
  const nickname = alias.value.trim().normalize("NFKC");
  if (rename.value && (!nickname || [...nickname].length > 4)) {
    err.value = "本桌称呼限 1–4 个字符";
    return;
  }
  if (!door.value.trim()) {
    err.value = "请输入房间密码";
    return;
  }
  if (mode.value === "watch" && !/^\d{6}$/.test(watchCode.value)) {
    err.value = "请输入六位观战码";
    return;
  }
  const ok = await act(mode.value, {
    Code: invite.value || selected.value,
    ...(rename.value && mode.value !== "recover" ? { Name: nickname } : {}),
    Pass: door.value,
    Key: mode.value === "watch" ? watchCode.value : "",
  });
  if (!ok) {
    err.value = rejection.value;
    if (mode.value !== "recover" && rejection.value.includes("昵称"))
      rename.value = true;
  } else if (recovery.value) show("recover");
}
async function logout() {
  if (await act("logout")) {
    modal.value = "";
    forgetInvite();
    authMode("登录");
    home();
  } else err.value = rejection.value;
}
watch(
  [me, invitationChange, invited],
  () => {
    door.value = "";
    watchCode.value = "";
    modal.value = "";
    if (me.value && invited.value)
      openRoom(rooms.value.find((r) => r.id === invited.value));
    if (!me.value) {
      query.value = "";
      person.value = "";
      draft.value = { name: "", pass: "", key: "" };
    }
  },
  { immediate: true },
);
watch(modal, async (v) => {
  door.value = "";
  watchCode.value = "";
  if (v !== "create") draft.value = { name: "", pass: "", key: "" };
  await nextTick();
  sheet.value?.focus();
});
</script>
<template>
  <div
    id="citadel"
    :class="[
      screen,
      signal,
      {
        still: quiet,
        day: !dark,
        unlocking: unlocking,
        signing: authTab === '注册',
      },
    ]"
    @keydown.esc.prevent="back"
  >
    <header :inert="!!modal">
      <div class="wrap bar">
        <button class="brand" @click="home" aria-label="阿瓦隆首页">
          <svg
            viewBox="0 0 54 58"
            class="logo"
            fill="none"
            stroke="currentColor"
            stroke-linejoin="round"
          >
            <path
              d="M27 2 32 13 48 8 46 24 40 41 27 54 14 41 8 24 6 8 22 13Z"
              stroke-width="1.5"
            />
            <path d="M12 15 19 19 27 10 35 19 42 15 40 24 27 45 14 24Z" />
            <path d="M17 34 27 12 37 34 27 27Z" fill="currentColor" />
            <path d="m24 34 3 7 3-7-3-3Z" fill="currentColor" /></svg
          ><span>阿瓦隆<small>AVALON</small></span>
        </button>
        <div class="links" v-if="screen === 'hall'">
          <button class="selected" @click="home">
            <Castle
              class="ico"
              :size="19"
              :stroke-width="1.7"
            />圆桌大厅</button
          ><button @click="show('guide')">
            <BookOpen class="ico" :size="19" :stroke-width="1.7" />圆桌手册
          </button>
        </div>
        <span class="spacer"></span>
        <template v-if="screen === 'hall'"
          ><button class="user" @click="show('user')">
            <emblem :k="0" round /><span>{{ me }}</span
            ><ChevronDown class="ico" :size="15" :stroke-width="1.7" /></button
        ></template>
        <button class="tool" aria-label="圆桌手册" @click="show('guide')">
          <BookOpen :size="19" />
        </button>
      </div>
    </header>
    <section
      class="duel"
      :style="duel ? { '--duel': duel } : undefined"
      v-if="screen === 'auth'"
      :inert="!!modal"
      aria-label="阵营对弈"
    >
      <div class="aurora"></div>
      <svg class="route" viewBox="0 0 1000 1000" fill="none" stroke-width="2">
        <g class="way azure">
          <path d="M0 817 H303 L370 738 H500" />
          <path d="M84 682 L304 682 421 731 H500" />
          <path d="M166 899 L256 817 H375 L438 740 H500" />
          <circle r="5" cx="303" cy="817" />
          <circle r="4" cx="370" cy="738" />
        </g>
        <g class="way ruby">
          <path d="M1000 817 H697 L630 738 H500" />
          <path d="M916 682 L696 682 579 731 H500" />
          <path d="M834 899 L744 817 H625 L562 740 H500" />
          <circle r="5" cx="697" cy="817" />
          <circle r="4" cx="630" cy="738" />
        </g>
        <path
          class="clash"
          d="m500 701 8 27 32 10-32 8-8 27-8-27-32-8 32-10Z"
          fill="#fff7d3"
        />
      </svg>
      <i class="gleam blueeye"></i><i class="gleam rubyeye"></i>
      <div aria-hidden="true" class="sparks">
        <i
          v-for="n in 32"
          :class="n % 2 ? 'cold' : 'warm'"
          :style="{
            left: (n % 2 ? 1 + ((17 * n) % 38) : 62 + ((13 * n) % 36)) + '%',
            top: 20 + ((n * 7) % 53) + '%',
            animationDelay: -n * 0.26 + 's',
            animationDuration: 2.5 + (n % 7) * 0.46 + 's',
          }"
        ></i>
      </div>
      <button
        class="chess left"
        aria-label="蓝方骑士"
        @click="revealSide('knight')"
      ></button>
      <button
        class="chess right"
        aria-label="红方王棋"
        @click="revealSide('king')"
      ></button>
    </section>
    <main :inert="!!modal" v-if="screen === 'auth'" class="wrap authwrap enter">
      <div class="fireflies nightdust" aria-hidden="true">
        <i
          v-for="n in 21"
          :style="{
            '--i': n,
            left: ((n * 37) % 97) + '%',
            top: ((n * 19) % 50) + 12 + '%',
          }"
        ></i>
      </div>
      <div class="authpic">
        <div class="eyebrow">A V A L O N</div>
        <h1>阿瓦隆</h1>
        <div class="filigree"></div>
        <p>
          <span :key="saying" class="motto" aria-live="polite">{{
            saying
          }}</span>
        </p>
      </div>
      <form
        class="panel authpanel"
        :class="{ invalid: err }"
        @submit.prevent="auth"
        @input="err = ''"
        novalidate
      >
        <div class="tabs">
          <button
            type="button"
            v-for="x in ['登录', '注册']"
            :class="{ on: authTab === x }"
            @click="authMode(x)"
          >
            {{ x }}
          </button>
        </div>
        <label
          >玩家名 · 1–4 个字符<input
            @focus="signal = 'knight'"
            :value="form.name"
            @compositionend="limitName"
            placeholder="输入你的玩家名"
            autocomplete="username"
            autocapitalize="none"
            :spellcheck="false"
            @input="limitName"
            required
        /></label>
        <label @focusin="signal = 'king'"
          >账号密码<secret
            :key="authTab"
            :fill="authTab === '注册' ? 'new-password' : 'current-password'"
            v-model="form.pass"
            :hint="authTab === '注册' ? '至少 8 位' : '输入账号密码'"
        /></label>
        <label
          v-if="authTab === '注册'"
          @focusin="signal = 'duo'"
          class="invitation"
          >注册邀请码<secret v-model="form.code" hint="请输入朋友分享的邀请码"
        /></label>
        <template v-else-if="needsPassword">
          <label
            >设置新密码<secret
              v-model="replacement"
              hint="请设置自己的新密码"
              fill="new-password"
          /></label>
          <label
            >确认密码<secret
              v-model="repeated"
              hint="再次输入新密码"
              fill="new-password"
          /></label>
        </template>
        <div class="sessionline" v-else>
          <Clock3 class="ico" :size="15" :stroke-width="1.7" />登录保留
          {{ limits.Hours }}
          小时，每次回来自动续期
        </div>
        <p class="error" role="alert" v-if="accountCool || err">
          {{ accountCool ? "请稍后再试，剩余 " + accountCool + " 秒" : err }}
        </p>
        <div class="row between">
          <button
            type="button"
            class="text"
            @click="authMode('注册')"
            v-if="authTab === '登录'"
          >
            受邀注册</button
          ><span class="muted small" v-else>仅首次注册需要邀请码</span>
          <button
            class="primary"
            type="submit"
            :disabled="working || accountCool > 0"
          >
            {{
              unlocking
                ? "开启圆桌"
                : authTab === "登录"
                  ? "进入大厅"
                  : "注册并进入"
            }}<ArrowRight class="ico" :size="19" :stroke-width="1.7" />
          </button>
        </div>
        <p class="notice">
          {{
            invite
              ? "已收到房间邀请，登录后验证房间密码"
              : "仅限受邀玩家 · 进入房间另需房间密码"
          }}
        </p>
      </form>
    </main>
    <main :inert="!!modal" v-if="screen === 'hall'" class="enter">
      <section class="panorama">
        <div class="wrap welcome">
          <div class="eyebrow">
            <Sparkle class="ico" :size="13" :stroke-width="1.7" /> HALL OF
            AVALON
          </div>
          <h1>圆桌大厅</h1>
          <div class="stats">
            <button @click="show('people')">
              <b class="dot"></b
              ><strong>{{ people.length }}</strong> 人在线<ChevronRight
                class="ico"
                :size="15"
                :stroke-width="1.7"
              /></button
            ><span class="vline"></span><span>{{ rooms.length }} 个房间</span>
          </div>
          <div v-if="parked && table" class="reserved">
            <Crown :size="21" />
            <div>
              <strong>{{ table.Title }}</strong><small
                >我的房间 · {{ table.Members.length }} / {{ table.Config.N }} 人
                · {{ table.Phase === "lobby" ? "等待开局" : "已结算" }}</small
              >
            </div>
            <button
              class="primary"
              :disabled="working || !connected"
              @click="returnSeat"
            >
              {{
                table.Control ? "回到圆桌" : handoff ? "确认接管" : "在此页继续"
              }}
            </button>
            <small v-if="!table.Control && handoff"
              >接管后原页面将停止操作</small
            >
          </div>
          <div class="row" v-else>
            <button class="primary" @click="startCreate">
              <Plus
                class="ico"
                :size="19"
                :stroke-width="1.7"
              />创建房间</button
            ><button class="outline" @click="show('number')">
              <Hash class="ico" :size="19" :stroke-width="1.7" />输入房号
            </button>
          </div>
        </div>
        <div class="fireflies" aria-hidden="true">
          <i
            v-for="n in 18"
            :style="{
              '--i': n,
              left: ((n * 37) % 97) + '%',
              top: ((n * 19) % 73) + 20 + '%',
            }"
          ></i>
        </div>
      </section>
      <div class="wrap hallbody">
        <section class="listing">
          <div class="searchbar">
            <button class="tool refresh" @click="sync()" aria-label="刷新房间">
              <RefreshCw :size="17" />
            </button>
            <div class="filters">
              <button
                v-for="s in ['全部', '可加入', '游戏中']"
                :class="{ on: filter === s }"
                @click="filter = s"
              >
                {{ s }}
              </button>
            </div>
            <div class="search">
              <Search class="ico" :size="17" :stroke-width="1.7" /><input
                placeholder="房名、房号或房主"
                aria-label="搜索房间"
                v-model.trim="query"
              /><button v-if="query" aria-label="清空搜索" @click="query = ''">
                <X class="ico" :size="19" :stroke-width="1.7" />
              </button>
            </div>
          </div>
          <button
            v-if="!parked && myRoom"
            class="text"
            @click="openRoom(myRoom)"
          >
            <MonitorSmartphone :size="17" />
            {{
              myRoom.watching
                ? "正在其他设备观战 · 查看说明"
                : "已在其他设备入座 · 找回 " + myRoom.seat + " 号位"
            }}
          </button>
          <div class="rooms">
            <button
              class="room"
              v-for="(r, j) in matches"
              :style="{ '--i': j }"
              :key="r.id"
              @click="openRoom(r)"
            >
              <emblem :k="r.mark" />
              <div class="desc">
                <div class="row">
                  <b>{{ r.name }}</b><LockKeyhole
                    class="ico"
                    :size="14"
                    :stroke-width="1.7"
                  />
                </div>
                <div class="sub">
                  #{{ r.id }} <span>·</span> <span>{{ r.owner }}</span>
                </div>
                <div class="mobile roomstate">
                  {{ r.mode
                  }}<span v-if="r.eye !== null">
                    ·
                    {{
                      !available(r) && r.eye < limits.Watchers && !r.mine
                        ? "可观战"
                        : "观战"
                    }}
                    {{ r.eye }}/{{ limits.Watchers }}</span
                  >
                </div>
              </div>
              <div class="rmodes">
                <span>{{ r.mode }}</span><small>{{ r.spec }}</small>
              </div>
              <div class="seats">
                <span
                  ><Users class="ico" :size="15" :stroke-width="1.7" />
                  {{ r.seats }}<small> / {{ r.n }}</small></span
                ><small v-if="r.eye !== null"
                  ><Eye class="ico" :size="13" :stroke-width="1.7" />
                  {{ r.eye }} / {{ limits.Watchers }}</small
                >
              </div>
              <div
                class="rstate"
                :data-size="r.seats + ' / ' + r.n + ' 人'"
                :class="{ locked: !available(r) }"
              >
                <b></b>{{ state(r) }}
              </div>
              <ChevronRight class="ico" :size="18" :stroke-width="1.7" />
            </button>
            <div v-if="!matches.length" class="empty">
              <Search class="ico" :size="28" :stroke-width="1.7" />
              <h3>
                {{
                  rooms.length ? "没找到相符的房间" : "今晚的第一桌，等你开启"
                }}
              </h3>
              <p>
                {{
                  rooms.length
                    ? "可以换个关键词，或核对八位房号。"
                    : "开一张圆桌，邀请朋友们入座。"
                }}
              </p>
              <button
                v-if="rooms.length"
                class="outline"
                @click="
                  filter = '全部';
                  query = '';
                "
              >
                查看全部
              </button>
            </div>
          </div>
          <div class="footnote">
            <LockKeyhole
              class="ico"
              :size="14"
              :stroke-width="1.7"
            />加入任一房间均需房间密码
          </div>
          <button class="mobile text" @click="show('guide')">
            <BookOpen class="ico" :size="19" :stroke-width="1.7" />圆桌手册
          </button>
        </section>
        <aside class="side panel">
          <div class="row between">
            <h3>
              在线玩家 <small>{{ people.length }}</small>
            </h3>
            <button class="text" @click="show('people')">
              全部<ChevronRight class="ico" :size="14" :stroke-width="1.7" />
            </button>
          </div>
          <div class="player" v-for="(x, i) in people.slice(0, 6)">
            <emblem round :k="i" /><span
              >{{ x[0] }}<small v-if="i === 0">（我）</small></span
            ><small class="pstat" :class="{ free: x[1] === '在大厅' }">{{
              x[1]
            }}</small>
          </div>
        </aside>
      </div>
    </main>
    <div v-if="modal" class="backdrop" @click.self="dismiss">
      <section
        ref="sheet"
        class="sheet panel"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        :aria-label="titles[modal]"
        :key="modal"
      >
        <div class="row between shtitle">
          <h3>{{ titles[modal] }}</h3>
          <button @click="dismiss" class="tool" aria-label="关闭">
            <X :size="19" />
          </button>
        </div>
        <div class="sbody" @input="err = ''">
          <template v-if="modal === 'people'"
            ><div class="search">
              <Search class="ico" :size="19" :stroke-width="1.7" /><input
                v-model.trim="person"
                placeholder="搜索在线玩家"
                aria-label="搜索在线玩家"
              />
            </div>
            <div
              class="player"
              v-for="(x, i) in people.filter((a) => a[0].includes(person))"
            >
              <emblem
                :k="people.findIndex((a) => a[0] === x[0])"
                round
              /><span>{{ x[0] }}</span
              ><small class="pstat" :class="{ free: x[1] === '在大厅' }">{{
                x[1]
              }}</small>
            </div>
            <p v-if="!people.some((a) => a[0].includes(person))">
              没有匹配的在线玩家
            </p></template
          >
          <form v-if="modal === 'number'" @submit.prevent="byNumber">
            <label
              >八位房号<input
                :value="number"
                @input="normalizeCode"
                placeholder="输入八位房号"
                maxlength="24"
                autocapitalize="characters"
            /></label>
            <p class="error" v-if="err">{{ err }}</p>
            <div class="end"><button class="primary">查找房间</button></div>
          </form>
          <form v-if="modal === 'join'" class="arrival" @submit.prevent="join">
            <template v-if="chosen">
              <template v-if="chosen"
                ><div class="joinhead">
                  <emblem :k="chosen.mark" />
                  <div>
                    <h3>{{ chosen.name }}</h3>
                    <p>
                      #{{ chosen.id }} · {{ chosen.seats }} / {{ chosen.n }} 人
                    </p>
                  </div>
                </div>
                <p>{{ chosen.mode }} · {{ chosen.spec }}</p>
              </template>
              <div v-if="!watchingElsewhere" class="tabs">
                <button
                  type="button"
                  :disabled="chosen && (!available(chosen) || chosen.mine)"
                  :class="{ on: mode === 'join' }"
                  @click="mode = 'join'"
                >
                  玩家入座
                </button>
                <button
                  type="button"
                  :disabled="
                    chosen &&
                    (chosen.mine ||
                      chosen.eye === null ||
                      chosen.eye >= limits.Watchers)
                  "
                  :class="{ on: mode === 'watch' }"
                  @click="mode = 'watch'"
                >
                  上帝观战
                </button>
                <button
                  type="button"
                  :class="{ on: mode === 'recover' }"
                  @click="mode = 'recover'"
                >
                  找回原座
                </button>
              </div>
              <template v-if="!blockedReason">
                <label v-if="rename"
                  >本桌称呼 · 不修改账号名<input
                    v-model="alias"
                    placeholder="换个 1–4 字的称呼"
                    autocomplete="off"
                /></label>
                <label
                  >房间密码<secret v-model="door" hint="由房主私下告知"
                /></label>
                <label v-if="mode === 'watch'"
                  >一次性观战码<input
                    v-model="watchCode"
                    inputmode="numeric"
                    placeholder="向房主索取六位码"
                    maxlength="6"
                /></label>
                <p class="small">
                  {{
                    mode === "watch"
                      ? "上帝可看全桌身份，不能参与操作。全桌可见观战人数。"
                      : mode === "recover"
                        ? "同账号换机须由房主当面核对，旧设备将失去席位。"
                        : "以「" + (alias || me) + "」入座 · 不保存房间密码"
                  }}
                </p>
                <p v-if="err" class="error" role="alert">{{ err }}</p>
                <button
                  v-if="err && invite"
                  type="button"
                  class="text"
                  @click="dismiss"
                >
                  返回大厅重新选择
                </button>
                <div class="end">
                  <button
                    class="primary"
                    type="submit"
                    :disabled="working || !connected"
                  >
                    {{
                      mode === "recover"
                        ? "申请换机"
                        : mode === "watch"
                          ? "只读观战"
                          : "验证并入座"
                    }}<ArrowRight :size="18" />
                  </button>
                </div>
              </template>
              <div v-else>
                <p role="status">{{ blockedReason }}</p>
                <button type="button" class="outline" @click="dismiss">
                  返回大厅
                </button>
              </div>
            </template>
            <div v-else>
              <p>该房间已解散或更换房号。</p>
              <button type="button" class="outline" @click="dismiss">
                返回大厅
              </button>
            </div>
          </form>
          <template v-if="modal === 'recover'"
            ><p>
              请房主在「房间管理 →
              当面找回原座」选择你的座位，输入展示码。房主换机请在原设备上确认。原机丢失时，副房主可在房主离线约
              {{ limits.Inherit }} 秒后接任。未指定副手请联系管理员协助移交。
            </p>
            <h2>{{ recovery || "申请已失效" }}</h2>
            <button v-if="!recovery" class="outline" @click="dismiss">
              回到大厅重新申请
            </button>
            <p v-else>
              {{ Math.max(0, Math.ceil(until - now / 1000)) }} 秒内有效
            </p></template
          >
          <section v-if="modal === 'create'">
            <label
              >房间名称<input
                v-model.trim="draft.name"
                placeholder="给今晚的圆桌起个名字"
                maxlength="12"
            /></label>
            <div class="twocol">
              <label
                >建房口令<secret v-model="draft.key" hint="房主专用" /></label
              ><label
                >房间密码<secret v-model="draft.pass" hint="单独设置"
              /></label>
            </div>
            <Rules
              :initial="cfg"
              :seated="0"
              compact
              :message="err"
              @save="create"
            />
          </section>
          <template v-if="modal === 'user'"
            ><div class="joinhead">
              <emblem :k="0" round />
              <h3>{{ me }}</h3>
            </div>
            <button class="line" @click="show('guide')">
              圆桌手册<BookOpen :size="16" />
            </button>
            <button
              class="line"
              role="switch"
              :aria-checked="quiet"
              @click="quiet = !quiet"
            >
              减少动态效果<span class="switch"></span>
            </button>
            <button
              class="line"
              role="switch"
              :aria-checked="dark"
              @click="dark = !dark"
            >
              深色面板<span class="switch"></span>
            </button>
            <div class="line">
              登录有效期<small>{{ expiryText }}</small>
            </div>
            <p v-if="parked" class="small">
              已保留房主座位，移交并退房或解散后可退出登录。
            </p>
            <button v-else class="line" @click="logout" :disabled="working">
              退出登录<LogOut :size="17" />
            </button>
            <p class="error" v-if="err">{{ err }}</p></template
          >
          <Guide v-if="modal === 'guide'" />
        </div>
      </section>
    </div>
  </div>
</template>
