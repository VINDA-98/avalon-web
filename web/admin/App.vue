<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import {
  ChessKnight,
  LayoutDashboard,
  Users,
  Castle,
  Swords,
  SlidersHorizontal,
  ScrollText,
  ShieldCheck,
  LogOut,
  RefreshCw,
  Menu,
  X,
  ArrowRight,
  Clock3,
} from "lucide-vue-next";
import {
  api,
  me,
  message,
  pending,
  revision,
  roles,
  now,
  time,
  errorText,
  tell,
  type Admin,
  type Stats,
  type Point,
} from "./api";
import Confirm from "./Confirm.vue";
import Dashboard from "./Dashboard.vue";
import Rooms from "./Rooms.vue";
import People from "./People.vue";
import Settings from "./Settings.vue";
import Audit from "./Audit.vue";
const nav = [
  ["工作台", LayoutDashboard],
  ["用户管理", Users],
  ["房间管理", Castle],
  ["对局管理", Swords],
  ["系统管理", SlidersHorizontal],
  ["操作审计", ScrollText],
  ["管理设置", ShieldCheck],
] as const;
const page = ref(0),
  menu = ref(false),
  login = ref(""),
  pass = ref(""),
  otp = ref(""),
  loading = ref(true),
  error = ref(""),
  stats = ref<Stats>(),
  points = ref<Point[]>([]),
  updated = ref(0),
  room = ref(""),
  user = ref(""),
  refreshing = ref(false);
const ttl = computed(() =>
  Math.max(0, (me.value?.Until || 0) - Math.floor(now.value / 1000)),
);
function go(i: number, id = "") {
  page.value = i;
  menu.value = false;
  room.value = i === 2 ? id : "";
  user.value = i === 1 ? id : "";
  window.scrollTo(0, 0);
}
async function enter(restore = false) {
  error.value = "";
  loading.value = true;
  try {
    if (!restore)
      await api("auth/login", {
        Login: login.value.trim(),
        Pass: pass.value,
        OTP: otp.value,
      });
    me.value = await api<Admin>("auth/me");
    if (!me.value) return;
    go(0);
    await refresh();
  } catch (e) {
    if (!restore) error.value = errorText(e);
  } finally {
    pass.value = "";
    otp.value = "";
    loading.value = false;
  }
}
async function exit() {
  try {
    await api("auth/logout", {});
    me.value = undefined;
  } catch (e) {
    tell(errorText(e));
  }
}
let request = 0;
async function refresh() {
  if (!me.value) return;
  const seq = ++request;
  refreshing.value = true;
  try {
    const [s, p] = await Promise.all([
      api<Stats>("dashboard"),
      api<Point[]>("statistics"),
    ]);
    if (seq !== request) return;
    stats.value = s;
    points.value = p;
    updated.value = Date.now();
    error.value = "";
  } catch (e) {
    if (seq === request) error.value = errorText(e);
  } finally {
    if (seq === request) refreshing.value = false;
  }
}
watch(me, (m) => {
  if (!m) {
    request++;
    stats.value = undefined;
    points.value = [];
    pending.value = undefined;
    menu.value = false;
    error.value = "";
  }
});
watch(revision, refresh);
let tick = 0;
onMounted(() => {
  void enter(true);
  tick = window.setInterval(() => {
    now.value = Date.now();
    if (!me.value) return;
    if (!ttl.value) {
      me.value = undefined;
      error.value = "管理会话已过期，请重新登录";
      return;
    }
    if (
      !document.hidden &&
      !refreshing.value &&
      !pending.value &&
      now.value - updated.value > 15000
    )
      void refresh();
  }, 1000);
});
onUnmounted(() => clearInterval(tick));
</script>
<template>
  <main class="signin" v-if="!me">
    <form class="auth stack" @submit.prevent="enter()">
      <div class="crest"><ChessKnight :size="36" /></div>
      <h1>阿瓦隆管理中心</h1>
      <p class="muted">使用独立管理账号登录月下圆桌</p>
      <label
        >管理员账号<input
          autocomplete="username"
          placeholder="输入账号"
          v-model="login"
          required
      /></label>
      <label
        >管理密码<input
          autocomplete="current-password"
          type="password"
          v-model="pass"
          placeholder="输入管理密码"
          required
      /></label>
      <label
        >验证器动态码<input
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          pattern="[0-9]{6}"
          v-model="otp"
          placeholder="6 位动态码"
          required
      /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <button class="primary" :disabled="loading">
        {{ loading ? "正在验证…" : "登录管理中心" }}<ArrowRight />
      </button>
    </form>
  </main>
  <template v-else>
    <div v-if="menu" class="shade" @click="menu = false"></div>
    <aside :class="{ expanded: menu }">
      <div class="brand">
        <ChessKnight /><strong>月下圆桌</strong
        ><button
          aria-label="关闭导航"
          class="icon mobile"
          @click="menu = false"
        >
          <X />
        </button>
      </div>
      <small class="navTitle">阿瓦隆管理中心</small>
      <nav>
        <button
          v-for="([name, icon], i) in nav"
          :key="name"
          :class="{ chosen: i === page }"
          @click="go(i)"
        >
          <component :is="icon" />{{ name }}
        </button>
      </nav>
      <section class="identity">
        <ShieldCheck />
        <div>
          <b>{{ me.Login }}</b><small>{{ roles[me.Role] }}</small>
        </div>
        <button class="icon" aria-label="退出登录" @click="exit">
          <LogOut />
        </button>
      </section>
    </aside>
    <main class="workspace">
      <header class="toolbar">
        <button class="icon mobile" aria-label="打开导航" @click="menu = true">
          <Menu />
        </button>
        <h1>{{ nav[page][0] }}</h1>
        <small class="desktop">{{
          updated ? "更新于 " + time(updated / 1000, true) : "正在同步"
        }}</small>
        <button
          aria-label="刷新"
          class="icon"
          :disabled="refreshing"
          @click="revision++"
        >
          <RefreshCw :class="{ spin: refreshing }" />
        </button>
        <button class="timer" @click="go(6)" :class="{ red: ttl < 90 }">
          <Clock3 />{{ Math.floor(ttl / 60) }}:{{
            String(ttl % 60).padStart(2, "0")
          }}
        </button>
      </header>
      <p v-if="error" role="alert">
        同步失败 · {{ error }} <button @click="refresh">重试</button>
      </p>
      <template v-if="stats">
        <Dashboard v-if="page === 0" :stats="stats" :points="points" @go="go" />
        <People
          v-else-if="page === 1"
          :initial="user"
          @room="(id) => go(2, id)"
        />
        <Rooms
          v-else-if="page === 2 || page === 3"
          :key="page"
          :initial="room"
          :rooms="stats.Rooms"
          :live="page === 3"
          :points="points"
        />
        <Audit v-else-if="page === 5" />
        <Settings
          v-else
          :key="'settings-' + page"
          :personal="page === 6"
          :stats="stats"
          @exit="exit"
        />
      </template>
      <p v-else-if="!error" class="empty">正在读取最新状态…</p>
    </main>
    <div class="dock">
      <button
        v-for="([name, icon], i) in nav.slice(0, 4)"
        :class="{ active: i === page }"
        @click="go(i)"
      >
        <component :is="icon" />{{ name.slice(0, i === 0 ? 3 : 2) }}</button
      ><button @click="menu = true"><Menu />更多</button>
    </div>
    <Confirm v-if="pending" />
  </template>
  <div class="toast" role="status" v-if="message">{{ message }}</div>
</template>
