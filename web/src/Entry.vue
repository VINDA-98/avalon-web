<script setup lang="ts">
import { limits } from "./client";
import { computed, ref, watch, nextTick, onUnmounted } from "vue";
import {
  account,
  occupied,
  authenticate,
  lookupRoom,
  operationHint,
  sessionCheck,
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
  sync,
  type Config,
  type HallRoom,
} from "./client";
import { less as quiet, dark } from "./ux";
import Scenery from "./Scenery.vue";
import Ornament from "./Ornament.vue";
import HouseMark from "./HouseMark.vue";
import Emblem from "./Emblem.vue";
import Secret from "./PassInput.vue";
import { delayed } from "./lazy";
import { duelArt as duel } from "./duel";
const Rules = delayed(() => import("./Rules.vue"));
const Guide = delayed(() => import("./GuidePanel.vue"));
import {
  Castle,
  Crown,
  BookOpen,
  ChevronRight,
  UserRound,
  PencilLine,
  KeyRound,
  Shield,
  SlidersHorizontal,
  Clock3,
  ArrowRight,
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
const watchOnCreate = ref(false);
const filtersOpen = ref(false);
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

const rooms = computed(() =>
  hall.value.Rooms.map((x: HallRoom) => {
    const spec = [
      x.Twins ? "双兰" : "",
      x.Lady ? "湖中女神" : "",
      x.Early ? "提前刺杀" : "",
    ].filter(Boolean);
    return {
      id: x.Code,
      quick: !!x.DefaultPassword,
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
      transfer: x.Transfer,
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
    profile: "修改昵称",
    switchDevice: "换到当前设备？",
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
  useDefault = ref(true),
  mode = ref("join"),
  selected = ref("");
const chosen = computed(() => rooms.value.find((r) => r.id === selected.value));
watch(
  () => chosen.value?.quick,
  (quick) => {
    if (!quick && modal.value === "join") useDefault.value = false;
  },
);
const displayName = ref("");
const profileVersion = ref(0);
const inRoom = computed(() => !!myRoom.value || !!table.value);
const editingTitle = ref(false);
const invalidField = ref("");
function editProfile() {
  if (inRoom.value || !account.value) return;
  displayName.value = me.value;
  profileVersion.value = account.value.Version;
  show("profile");
}
async function saveProfile() {
  if (working.value || !connected.value || inRoom.value) return;
  const name = displayName.value.normalize("NFKC").trim();
  if (!name || [...name].length > 4) {
    err.value = "昵称限 1–4 个可见字符";
    return;
  }
  if (name === me.value) {
    show("user");
    return;
  }
  const ok = await act("profile", { Name: name, Rev: profileVersion.value });
  if (me.value === name) {
    modal.value = "";
    toast("昵称已更新，登录名不变");
    return;
  }
  if (modal.value === "profile")
    err.value = ok ? "已提交，请刷新大厅核对昵称" : rejection.value;
}
const switching = ref<Room>();
const blockedReason = computed(() => {
  const r = chosen.value;
  if (!r) return "房间已解散或更换房号";
  if (r.mine) return "你已有席位，请回到大厅确认换机。";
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
  err.value = "";
});
watch(blockedReason, (reason) => {
  if (reason) {
    door.value = "";
    err.value = "";
  }
});
const sheet = ref<HTMLElement>();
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
// A user-initiated refresh takes precedence over the lobby artwork. Keep
// background presence checks independent so they never starve the artwork.
const refreshing = ref(false);
async function refreshRooms() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await sync();
  } finally {
    refreshing.value = false;
  }
}
function home() {
  query.value = "";
  filter.value = "全部";
  window.scrollTo(0, 0);
  void refreshRooms();
}
async function auth() {
  if (working.value || accountCool.value) return;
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
  const ok = await authenticate(
    reg ? "register" : "login",
    {
      Name: name,
      Pass: pass,
      Key: reg ? code : "",
      ...(needsPassword.value ? { NewPass: replacement.value } : {}),
    },
    async () => {
      form.value.pass = "";
      form.value.code = "";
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
  err.value = "";
  modal.value = v;
  if (v === "number") number.value = "";
  if (v === "people") person.value = "";
}
function dismiss() {
  if (working.value) return;
  modal.value = "";
  forgetInvite();
  switching.value = undefined;
}
let fromNumber = false;
function back() {
  if (working.value) return;
  if (modal.value === "profile") {
    show("user");
    return;
  }
  if (["join", "switchDevice"].includes(modal.value) && fromNumber) {
    fromNumber = false;
    modal.value = "number";
    err.value = "";
  } else dismiss();
}
const locating = ref(false);
const entering = ref(false);
watch([query, modal, refreshing], ([q, m, refresh], _, clean) => {
  entering.value = !!refresh || !!q || ["create", "join", "number"].includes(m);
  if (!entering.value) return;
  const idle = setTimeout(() => (entering.value = false), 4500);
  clean(() => clearTimeout(idle));
});
defineExpose({ modal, back, entering });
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
  if (myRoom.value && !r?.mine) {
    toast("已有席位，请先回到原房间或换机");
    return;
  }
  fromNumber = modal.value === "number";
  if (!r?.invited) forgetInvite();
  selected.value = r?.id || "";
  useDefault.value = !!r?.quick;
  if (r?.mine) {
    // Freeze the confirmation shown to this device. A hall refresh must
    // never retarget a pending confirmation to another binding.
    switching.value = r;
    show("switchDevice");
    return;
  }
  mode.value =
    r && !available(r) && r.eye !== null && r.eye < limits.value.Watchers
      ? "watch"
      : "join";
  show("join");
}
async function confirmSwitch() {
  const r = switching.value;
  if (!r?.transfer || working.value || !connected.value) return;
  const ok = await act("switchDevice", {
    Code: r.id,
    Seat: r.seat,
    Key: r.transfer,
  });
  if (!ok && !table.value) {
    err.value = rejection.value || "暂时无法确认席位，请刷新大厅";
  }
}
function normalizeCode(event: Event) {
  const input = event.target as HTMLInputElement;
  input.value = number.value = input.value
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}
let lookup: AbortController | undefined;
function cancelLookup() {
  lookup?.abort();
  lookup = undefined;
  locating.value = false;
}
onUnmounted(cancelLookup);
async function locate(code: string, open: boolean) {
  cancelLookup();
  const controller = (lookup = new AbortController());
  locating.value = true;
  try {
    if (!rooms.value.some((r) => r.id === code))
      await lookupRoom(code, controller.signal);
    if (
      controller.signal.aborted ||
      !open ||
      modal.value !== "number" ||
      code !== number.value
    )
      return;
    const r = rooms.value.find((x) => x.id === code);
    if (r) openRoom(r);
    else err.value = "房间不存在或房号已更换";
  } catch (e) {
    if (!controller.signal.aborted) {
      const msg =
        e instanceof Error && e.name === "Error"
          ? e.message
          : "查询超时，请重新查找";
      if (open) err.value = msg;
      else toast(msg);
    }
  } finally {
    if (lookup === controller) cancelLookup();
  }
}
watch([query, modal, me, number], ([q, m, user], _, clean) => {
  cancelLookup();
  if (m || !user || parked.value || !/^[a-z0-9]{8}$/i.test(q)) return;
  const timer = setTimeout(() => void locate(q.toUpperCase(), false), 100);
  clean(() => clearTimeout(timer));
});
function byNumber() {
  if (locating.value) return;
  if (number.value.length !== 8) {
    err.value = "请输入八位房号";
    return;
  }
  err.value = "";
  void locate(number.value, true);
}
function fieldError(field: string, message: string) {
  invalidField.value = field;
  err.value = message;
  const input = sheet.value?.querySelector<HTMLInputElement>(
    '[data-create="' + field + '"] input',
  );
  input?.focus();
  input?.scrollIntoView({ block: "center" });
}
function startCreate() {
  if (inRoom.value) return;
  useDefault.value = true;
  editingTitle.value = false;
  invalidField.value = "";
  watchOnCreate.value = false;
  draft.value = { name: "", key: "", pass: "" };
  show("create");
}
async function create(Config: Config) {
  if (working.value || !connected.value || inRoom.value) return;
  const { key, pass } = draft.value;
  const name = draft.value.name.normalize("NFKC").trim();
  if ([...name].length > 12)
    return fieldError("title", "房间名最多 12 个可见字符");
  if (!key.trim()) return fieldError("key", "请填写建房口令");
  if (new TextEncoder().encode(key).length > 128)
    return fieldError("key", "建房口令过长，请检查后重试");
  if (!useDefault.value && !pass.trim())
    return fieldError("pass", "请设置房间密码，再私下告诉朋友");
  if (!useDefault.value && pass === key)
    return fieldError("pass", "请设置与建房口令不同的房间密码");
  if (!useDefault.value && new TextEncoder().encode(pass).length > 128)
    return fieldError("pass", "房间密码过长，请缩短至 128 字节以内");
  invalidField.value = "";
  const watchRequested = watchOnCreate.value && limits.value.Watchers > 0;
  if (
    !(await act("create", {
      Key: key,
      DefaultPassword: useDefault.value,
      Pass: useDefault.value ? "" : pass,
      Title: name,
      Config,
    }))
  ) {
    const reason = rejection.value;
    if (reason.includes("建房口令")) fieldError("key", reason);
    else if (reason.includes("房间名")) fieldError("title", reason);
    else err.value = reason;
    return;
  }
  if (watchRequested) {
    const room = table.value;
    if (
      !room ||
      room.Me !== room.Host ||
      room.Parked ||
      !room.Control ||
      room.Phase !== "lobby" ||
      !(await act("watchMode", { Value: true }))
    )
      toast("房间已建好，请在观战设置中确认是否开启");
  }
}
async function join() {
  if (blockedReason.value || working.value || !connected.value) return;
  if (!useDefault.value && !door.value.trim()) {
    err.value = "请输入房间密码";
    return;
  }
  const ok = await act(mode.value, {
    Code: invite.value || selected.value,
    Pass: useDefault.value ? "" : door.value,
    DefaultPassword: useDefault.value,
  });
  if (!ok) {
    err.value = rejection.value;
  }
}
async function logout() {
  if (await authenticate("logout")) {
    modal.value = "";
    forgetInvite();
    authMode("登录");
    filter.value = "全部";
    window.scrollTo(0, 0);
  } else err.value = rejection.value;
}
watch(
  [me, invitationChange, invited],
  () => {
    door.value = "";

    modal.value = "";
    if (me.value) form.value = { name: "", pass: "", code: "" };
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

  if (v !== "create") draft.value = { name: "", pass: "", key: "" };
  await nextTick();
  sheet.value?.focus();
});
</script>
<template>
  <div
    id="citadel"
    class="world"
    :class="[
      screen === 'auth' ? 'entry' : 'hall',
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
    <Scenery />
    <header :inert="!!modal">
      <HouseMark @click="home" aria-label="阿瓦隆首页" />
      <nav>
        <button aria-label="圆桌手册" @click="show('guide')">
          <BookOpen /><span>玩法手册</span>
        </button>
        <button v-if="me" class="user" @click="show('user')">
          <UserRound />{{ me }}
        </button>
      </nav>
    </header>
    <main v-if="screen === 'auth'" :inert="!!modal">
      <section
        class="duel"
        :style="duel ? { '--duel': duel } : undefined"
        aria-label="阵营对弈"
      >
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
      <div class="auth">
        <div class="mark">
          <Ornament kind="sword" />
          <h1>阿瓦隆</h1>
          <div class="latin">AVALON</div>
        </div>
        <form
          class="authpanel"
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
          <label class="fieldline"
            ><UserRound /><input
              :aria-label="
                authTab === '登录'
                  ? '登录名 · 注册时的玩家名'
                  : '玩家名 · 1–4 个字符'
              "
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
          <label class="fieldline"
            ><LockKeyhole /><secret
              :key="authTab"
              :fill="authTab === '注册' ? 'new-password' : 'current-password'"
              v-model="form.pass"
              :hint="authTab === '注册' ? '至少 8 位' : '输入账号密码'"
          /></label>
          <label
            v-if="authTab === '注册'"
            @focusin="signal = 'duo'"
            class="fieldline invitation"
            ><KeyRound /><secret
              v-model="form.code"
              hint="请输入朋友分享的邀请码"
          /></label>
          <template v-else-if="needsPassword">
            <label class="fieldline"
              ><KeyRound />设置新密码<secret
                v-model="replacement"
                hint="请设置自己的新密码"
                fill="new-password"
            /></label>
            <label class="fieldline"
              ><KeyRound />确认密码<secret
                v-model="repeated"
                hint="再次输入新密码"
                fill="new-password"
            /></label>
          </template>
          <div class="minor" v-else>
            <Clock3 class="ico" :size="15" :stroke-width="1.7" />登录保留
            {{ limits.Hours }}
            小时，每次回来自动续期
          </div>
          <p class="error" role="alert" v-if="accountCool || err">
            {{ accountCool ? "请稍后再试，剩余 " + accountCool + " 秒" : err }}
          </p>
          <button
            class="cta primary"
            type="submit"
            :disabled="working || !!sessionCheck || accountCool > 0"
          >
            <Ornament kind="trim" /><span>{{
              operationHint ||
              (sessionCheck
                ? "正在核对登录状态…"
                : unlocking
                  ? "开启圆桌"
                  : authTab === "登录"
                    ? "进入大厅"
                    : "注册并进入")
            }}</span
            ><Ornament kind="trim" />
          </button>
          <button
            type="button"
            v-if="authTab === '登录'"
            class="invite-register"
            @click="authMode('注册')"
          >
            <KeyRound />受邀注册
          </button>
          <small class="motto" aria-live="polite">{{
            invite
              ? "已收到房间邀请，登录后验证房间密码"
              : authTab === "注册"
                ? "仅首次注册需要邀请码"
                : saying
          }}</small>
        </form>
      </div>
    </main>
    <main :inert="!!modal" v-else class="hallbody">
      <div class="spread">
        <Ornament kind="sword" />
        <h1>圆桌大厅</h1>
        <button class="minor" @click="show('people')">
          <i class="lit"></i>{{ people.length }} 人在线 <ChevronRight />
        </button>
        <div class="fieldline">
          <Search /><input
            placeholder="房名、房号或房主"
            aria-label="搜索房间"
            v-model.trim="query"
          />
          <button v-if="query" aria-label="清空搜索" @click="query = ''">
            <X />
          </button>
          <button
            aria-label="筛选房间"
            :aria-expanded="filtersOpen"
            @click="filtersOpen = !filtersOpen"
          >
            <SlidersHorizontal />
          </button>
          <button
            aria-label="刷新房间"
            :aria-busy="refreshing"
            @click="refreshRooms"
          >
            <RefreshCw />
          </button>
        </div>
        <div v-if="filtersOpen || filter !== '全部'" class="tabs">
          <button
            v-for="s in ['全部', '可加入', '游戏中']"
            :key="s"
            :class="{ on: filter === s }"
            @click="filter = s"
          >
            {{ s }}
          </button>
        </div>
        <div v-if="parked && table" class="reserved">
          <p>
            <Crown /> {{ table.Title }} · 保留 {{ occupied }} /
            {{ table.Config.N }} 席
          </p>
          <button
            class="textaction"
            :disabled="working || !connected"
            @click="returnSeat"
          >
            {{
              table.Control ? "回到圆桌" : handoff ? "确认接管" : "在此页继续"
            }}
          </button>
          <small v-if="!table.Control && handoff">接管后原页面将停止操作</small>
        </div>
        <button v-else-if="myRoom" class="textaction" @click="openRoom(myRoom)">
          <MonitorSmartphone />{{
            myRoom.watching
              ? "继续观战 · 换到此设备"
              : "回到 " + myRoom.seat + " 号位 · 换到此设备"
          }}
        </button>
        <div class="rooms">
          <button
            v-for="r in matches"
            class="room"
            :key="r.id"
            @click="openRoom(r)"
          >
            <emblem class="glyph" :k="r.mark" />
            <span class="desc"
              ><b>{{ r.name }}</b
              ><small><LockKeyhole />{{ r.id }} · {{ r.owner }}</small>
              <small
                >{{ r.mode }}
                {{
                  r.eye !== null
                    ? " · 观战 " + r.eye + "/" + limits.Watchers
                    : ""
                }}</small
              >
            </span>
            <span
              ><b>{{ r.seats }} / {{ r.n }}</b
              ><small :class="{ gold: available(r) }">{{
                state(r)
              }}</small></span
            >
            <ChevronRight />
          </button>
          <div v-if="!matches.length" class="empty">
            <h3>
              {{
                locating
                  ? "正在查找圆桌…"
                  : rooms.length
                    ? "没找到相符的房间"
                    : "今晚的第一桌，等你开启"
              }}
            </h3>
            <button
              v-if="rooms.length"
              @click="
                filter = '全部';
                query = '';
              "
            >
              查看全部
            </button>
            <p v-else class="sub">开一张圆桌，邀请朋友们入座。</p>
          </div>
        </div>
        <template v-if="!inRoom">
          <button class="cta primary" @click="startCreate">
            <Ornament kind="trim" /><span><Plus />创建房间</span
            ><Ornament kind="trim" />
          </button>
          <div>
            <button class="textaction" @click="show('number')">
              <Hash />输入房号
            </button>
          </div>
        </template>
      </div>
    </main>
    <div
      v-if="modal"
      class="backdrop"
      :class="{ building: modal === 'create' }"
      @click.self="dismiss"
    >
      <section
        ref="sheet"
        class="sheet panel"
        :class="{ setup: modal === 'create' }"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        :aria-label="titles[modal]"
        :key="modal"
      >
        <Ornament kind="sword" v-if="modal === 'create'" />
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
            <div class="end">
              <button class="primary cta" :disabled="locating">
                <span>{{ locating ? "查找中…" : "查找房间" }}</span>
              </button>
            </div>
          </form>
          <form v-if="modal === 'join'" class="arrival" @submit.prevent="join">
            <template v-if="chosen">
              <div class="joinhead">
                <div>
                  <h3>{{ chosen.name }}</h3>
                  <p>
                    #{{ chosen.id }} · {{ chosen.seats }} / {{ chosen.n }} 人
                  </p>
                </div>
              </div>
              <p>{{ chosen.mode }} · {{ chosen.spec }}</p>
              <div class="tabs">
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
              </div>
              <template v-if="!blockedReason">
                <button
                  v-if="chosen?.quick"
                  type="button"
                  class="line"
                  role="switch"
                  aria-label="使用默认密码"
                  :aria-checked="useDefault"
                  @click="
                    useDefault = !useDefault;
                    err = '';
                  "
                >
                  <span><LockKeyhole />使用默认密码</span
                  ><i class="toggle" :aria-checked="useDefault"></i>
                </button>
                <label v-if="!useDefault"
                  >房间密码<secret v-model="door" hint="由房主私下告知"
                /></label>
                <p class="small">
                  {{
                    mode === "watch"
                      ? "上帝可看全桌身份，不能参与操作。全桌可见观战人数。"
                      : "以「" + me + "」入座 · 不保存房间密码"
                  }}
                </p>
                <p v-if="err" class="error" role="alert">{{ err }}</p>
                <button
                  v-if="err && (invite || err.includes('昵称'))"
                  type="button"
                  class="text"
                  @click="dismiss"
                >
                  返回大厅重新选择
                </button>
                <div class="end">
                  <button
                    class="primary cta"
                    type="submit"
                    :disabled="working || !connected"
                  >
                    <span
                      >{{ mode === "watch" ? "只读观战" : "验证并入座"
                      }}<ArrowRight :size="18"
                    /></span>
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
          <section
            v-if="modal === 'switchDevice' && switching"
            class="arrival switch-device"
          >
            <div class="joinhead">
              <div>
                <MonitorSmartphone :size="26" />
                <h3>{{ switching.name }}</h3>
                <p>
                  #{{ switching.id }} ·
                  {{
                    switching.watching ? "只读观战" : switching.seat + " 号位"
                  }}
                </p>
              </div>
            </div>
            <p>
              {{
                switching.watching
                  ? "在这台设备继续观战，仍然只能查看身份和进度。"
                  : "保留原座位、准备状态和已提交的选择。"
              }}原设备将自动退出登录。
            </p>
            <p class="error" role="alert" v-if="err || !switching.transfer">
              {{ err || "席位已变化，请刷新大厅。" }}
            </p>
            <div class="end">
              <button class="textaction" :disabled="working" @click="dismiss">
                暂不换机
              </button>
              <button
                class="primary cta"
                :disabled="working || !connected || !switching.transfer"
                @click="confirmSwitch"
              >
                <span
                  >{{ working ? "正在换机…" : "确认换机"
                  }}<ArrowRight :size="18"
                /></span>
              </button>
            </div>
          </section>
          <section v-if="modal === 'create'" @input="invalidField = ''">
            <label
              class="fieldline"
              data-create="title"
              :class="{ invalid: invalidField === 'title' }"
            >
              <Castle /><span class="field-label"
                >房间名<small>选填</small></span
              >
              <input
                v-model="draft.name"
                aria-label="房间名"
                :aria-invalid="invalidField === 'title'"
                autocomplete="off"
                @focus="editingTitle = true"
                @blur="editingTitle = false"
                :placeholder="editingTitle ? '' : '默认 · ' + me + '的圆桌'"
              />
            </label>
            <label
              class="fieldline"
              data-create="key"
              :class="{ invalid: invalidField === 'key' }"
            >
              <KeyRound /><span class="field-label"
                >建房口令<small>必填</small></span
              ><secret
                v-model="draft.key"
                hint="房主专用"
                label="建房口令"
                :invalid="invalidField === 'key'"
              />
            </label>
            <button
              type="button"
              class="line"
              role="switch"
              aria-label="使用默认密码"
              :aria-checked="useDefault"
              @click="
                useDefault = !useDefault;
                invalidField = '';
                err = '';
              "
            >
              <span><LockKeyhole />使用默认密码 · 123456</span
              ><i class="toggle" :aria-checked="useDefault"></i>
            </button>
            <p v-if="useDefault" class="small">
              已注册玩家可快捷入座。仅限好友时请关闭并自设密码。
            </p>
            <label
              v-else
              class="fieldline"
              data-create="pass"
              :class="{ invalid: invalidField === 'pass' }"
            >
              <LockKeyhole /><span class="field-label"
                >房间密码<small>必填</small></span
              ><secret
                v-model="draft.pass"
                hint="单独设置"
                label="房间密码"
                :invalid="invalidField === 'pass'"
              />
            </label>
            <p v-if="invalidField && err" role="alert" class="error">
              {{ err }}
            </p>
            <Rules
              :initial="cfg"
              :seated="0"
              compact
              :message="
                inRoom
                  ? '已在其他设备入座，请返回大厅换机'
                  : invalidField
                    ? ''
                    : err
              "
              :unavailable="!connected || inRoom"
              @save="create"
            >
              <button
                v-if="limits.Watchers"
                class="line"
                role="switch"
                :aria-checked="watchOnCreate"
                @click="watchOnCreate = !watchOnCreate"
              >
                <span><Eye />上帝观战 · 最多 {{ limits.Watchers }} 席</span
                ><i class="toggle" :aria-checked="watchOnCreate"></i>
              </button>
              <div class="line">
                <span><Clock3 />全员离线后保留</span
                ><small>{{
                  limits.Recycle % 60 === 0
                    ? limits.Recycle / 60 + " 小时"
                    : limits.Recycle + " 分钟"
                }}</small>
              </div>
            </Rules>
          </section>
          <form
            v-if="modal === 'profile'"
            class="arrival"
            @submit.prevent="saveProfile"
          >
            <p>
              昵称限 1–4 个字符，大厅和所有房间通用。登录仍用「{{
                account?.Login || me
              }}」。
            </p>
            <label class="fieldline"
              >新昵称<input
                v-model="displayName"
                autocomplete="off"
                aria-label="新昵称"
                placeholder="1–4 个字符"
                :disabled="inRoom || working"
            /></label>
            <p v-if="inRoom" role="status">
              已有房间席位，请先离开房间或退出观战。
            </p>
            <p v-if="err" class="error" role="alert">{{ err }}</p>
            <div class="end">
              <button
                type="button"
                class="textaction"
                @click="show('user')"
                :disabled="working"
              >
                取消
              </button>
              <button
                class="primary cta"
                type="submit"
                :disabled="
                  inRoom || working || !connected || displayName.trim() === me
                "
              >
                <span>保存昵称</span>
              </button>
            </div>
          </form>
          <template v-if="modal === 'user'"
            ><div class="joinhead">
              <emblem :k="0" round />
              <h3>{{ me }}</h3>
            </div>
            <div class="line">
              登录名<small>{{ account?.Login || me }}</small>
            </div>
            <button class="line" :disabled="inRoom" @click="editProfile">
              修改昵称<PencilLine :size="16" />
            </button>
            <p class="small" v-if="inRoom">
              保留席位期间不能改名。离开房间或退出观战后即可修改。
            </p>
            <button class="line" @click="show('guide')">
              圆桌手册<BookOpen :size="16" />
            </button>
            <button
              class="line"
              role="switch"
              :aria-checked="quiet"
              @click="quiet = !quiet"
            >
              减少动态效果<i class="toggle" :aria-checked="quiet"></i>
            </button>
            <button
              class="line"
              role="switch"
              :aria-checked="dark"
              @click="dark = !dark"
            >
              深色面板<i class="toggle" :aria-checked="dark"></i>
            </button>
            <div class="line">
              登录有效期<small>{{ expiryText }}</small>
            </div>
            <p v-if="parked" class="small">
              已保留房主座位，移交并退房或解散后可退出登录。
            </p>
            <button v-else class="line" @click="logout" :disabled="working">
              {{ operationHint || "退出登录" }}<LogOut :size="17" />
            </button>
            <p class="error" v-if="err">{{ err }}</p></template
          >
          <Guide v-if="modal === 'guide'" />
        </div>
      </section>
    </div>
  </div>
</template>
