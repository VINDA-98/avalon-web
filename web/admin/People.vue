<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ArrowLeft, ChevronRight, Search } from "lucide-vue-next";
import {
  api,
  time,
  age,
  root,
  pending,
  revision,
  tell,
  errorText,
  dates,
  phases,
  type User,
} from "./api";
const props = defineProps<{ initial: string }>();
defineEmits<{ room: [id: string] }>();
const selected = ref(props.initial),
  search = ref(""),
  filter = ref(""),
  page = ref(1),
  size = ref(20),
  from = ref(""),
  to = ref("");
const u = ref<User>(),
  users = ref<User[]>([]),
  draft = ref(""),
  sync = ref(false),
  scope = ref("banned"),
  duration = ref(24),
  until = ref(""),
  loading = ref(false),
  error = ref("");
const states: Record<string, string> = {
  normal: "正常",
  banned: "全面封禁",
  create: "禁止建房",
  watch: "禁止观战",
  join: "禁止加入",
  deleted: "已注销",
};
const current = (x: User) =>
  x.watching
    ? "观战中"
    : x.host
      ? "房主"
      : x.room
        ? phases[x.phase]
        : x.online
          ? "在大厅"
          : "离线";
const total = computed(() => users.value[0]?.total || 0);
let seq = 0;
async function load() {
  const n = ++seq;
  loading.value = true;
  error.value = "";
  try {
    if (selected.value) {
      const data = await api<User>("users/" + selected.value);
      if (n !== seq) return;
      u.value = data;
      draft.value = data.name;
      sync.value = false;
    } else {
      const items = await api<User[]>(
        "users?" +
          new URLSearchParams({
            q: search.value,
            filter: filter.value,
            page: String(page.value),
            size: String(size.value),
            ...dates(from.value, to.value),
          }),
      );
      if (n === seq) {
        users.value = items;
        if (!items.length && page.value > 1) page.value--;
      }
    }
  } catch (e) {
    if (n === seq) error.value = errorText(e);
  } finally {
    if (n === seq) loading.value = false;
  }
}
watch([filter, search, size, from, to], () => (page.value = 1));
watch(selected, () => {
  u.value = undefined;
  window.scrollTo(0, 0);
});
watch(
  [selected, search, filter, size, page, from, to, revision],
  (_, __, clean) => {
    const timer = setTimeout(load, 160);
    clean(() => clearTimeout(timer));
  },
  { immediate: true },
);
function change(
  action: string,
  title: string,
  fields: Record<string, unknown> = {},
  tip = "",
) {
  const x = u.value!,
    reset = action === "reset-password";
  pending.value = {
    path: "users/" + x.id + "/" + action,
    title,
    fields: { Rev: x.version, Room: x.room, RoomRev: x.room_rev, ...fields },
    detail:
      x.name +
      " · 登录名 " +
      x.login +
      "\n" +
      (x.code ? "房间 " + x.code + " · " + current(x) + "\n" : "") +
      tip,
    danger: action !== "nickname",
    secret: reset ? "新账号密码" : undefined,
    temporary: reset,
  };
}
function ban() {
  const end =
    duration.value < 0
      ? Math.floor(+new Date(until.value) / 1000)
      : duration.value
        ? Math.floor(Date.now() / 1000) + duration.value * 3600
        : 0;
  if (duration.value < 0 && (!end || end <= Date.now() / 1000)) {
    tell("请选择未来的解除时间");
    return;
  }
  change(
    "ban",
    "限制账号",
    { Scope: scope.value, End: end },
    states[scope.value] +
      " · " +
      (end ? new Date(end * 1000).toLocaleString() + " 到期" : "永久") +
      (scope.value === "banned" ? "。强制下线，正在参与的对局会暂停。" : ""),
  );
}
</script>
<template>
  <button v-if="selected" class="link" @click="selected = ''">
    <ArrowLeft />返回用户列表
  </button>
  <p v-if="error" role="alert">
    {{ error }} <button @click="load">重试</button>
  </p>
  <section class="paper" v-if="!selected">
    <div class="filters">
      <label class="search"
        ><Search /><input
          v-model="search"
          placeholder="登录名、昵称、用户 ID 或房号"
          aria-label="搜索用户"
      /></label>
      <select aria-label="用户筛选" v-model="filter">
        <option value="">全部用户</option>
        <option value="online">在线用户</option>
        <option value="offline">离线用户</option>
        <option value="game">游戏中</option>
        <option value="hall">大厅中</option>
        <option value="host">房主</option>
        <option value="watch">观战中</option>
        <option value="limited">已限制</option>
        <option value="banned">已封禁</option>
        <option value="deleted">已注销</option>
      </select>
      <label>注册日期<input v-model="from" type="date" /></label
      ><label>至<input v-model="to" type="date" /></label>
    </div>
    <div class="split">
      <h2>
        用户列表 <small>{{ total }}</small>
      </h2>
      <select v-model="size" aria-label="每页数量">
        <option v-for="n in [20, 50, 100]" :value="n">{{ n }} 条 / 页</option>
      </select>
    </div>
    <div class="roomline heading desktop">
      <span>昵称 / 登录名</span><span>当前状态</span><span>所在房间</span
      ><span>账号状态</span><span>最近活跃</span><span />
    </div>
    <button
      class="roomline"
      v-for="x in users"
      :key="x.id"
      @click="selected = x.id"
    >
      <span
        ><i class="dot" :class="{ on: x.online }"></i>{{ x.name
        }}<small>{{ x.login }}</small></span
      ><span class="desktop">{{ current(x) }}</span
      ><span
        >{{ x.code || "—" }}<small class="mobile">{{ current(x) }}</small></span
      ><span class="status" :class="{ gold: x.status !== 'normal' }">{{
        states[x.status]
      }}</span
      ><small class="desktop">{{ age(x.seen) }}</small
      ><ChevronRight />
    </button>
    <p v-if="!users.length" class="empty">
      {{ loading ? "正在查询…" : "没有符合条件的用户" }}
    </p>
    <footer>
      <button :disabled="page <= 1" @click="page--">上一页</button>{{ page }} /
      {{ Math.max(1, Math.ceil(total / size))
      }}<button :disabled="page * size >= total" @click="page++">下一页</button>
    </footer>
  </section>
  <template v-else-if="u">
    <section class="paper">
      <div class="split">
        <h2>{{ u.name }} · {{ u.login }}</h2>
        <span class="status" :class="{ gold: u.status !== 'normal' }">{{
          states[u.status]
        }}</span>
      </div>
      <small>ID · {{ u.id }}</small>
      <div class="facts">
        <div>
          注册时间<b>{{ time(u.created) }}</b>
        </div>
        <div>
          最近登录<b>{{ time(u.last_login_at) }}</b>
        </div>
        <div>
          最近活跃<b>{{ age(u.seen) }}</b>
        </div>
        <div>
          状态<b>{{ current(u) }} {{ u.seat ? u.seat + " 号" : "" }}</b>
        </div>
        <div>
          最后修改<b>{{ time(u.changed_at) }}</b>
        </div>
      </div>
      <button v-if="u.room" class="link" @click="$emit('room', u.room)">
        查看房间 {{ u.code }}<ChevronRight />
      </button>
      <div v-if="u.status !== 'normal' && u.ban_reason" class="summary warn">
        {{ u.ban_reason }} ·
        {{ u.ban_until ? time(u.ban_until) + " 解除" : "长期有效" }}
      </div>
      <button
        class="primary"
        v-if="root && u.status === 'deleted'"
        @click="change('restore', '恢复账号')"
      >
        恢复账号
      </button>
    </section>
    <template v-if="root && u.status !== 'deleted'">
      <div class="columns">
        <section class="paper stack">
          <h2>账号资料</h2>
          <label
            >显示昵称<input v-model="draft" placeholder="1–4 个字符"
          /></label>
          <label v-if="u.phase === 'lobby'" class="check"
            ><input
              type="checkbox"
              v-model="sync"
            />同步本桌昵称并取消准备</label
          >
          <small>登录名保持不变，进行中的游戏保留原桌昵称。</small>
          <div class="actions">
            <button
              class="primary"
              :disabled="!draft || (draft === u.name && !sync)"
              @click="
                change(
                  'nickname',
                  '修改昵称',
                  { Text: draft, Value: sync },
                  '新昵称 · ' + draft + (sync ? '，同步本桌' : '，仅更新账号'),
                )
              "
            >
              修改昵称
            </button>
            <button
              @click="
                change(
                  'reset-password',
                  '重置密码',
                  {},
                  '所有旧登录将立即失效，游戏席位和已投的票保留。',
                )
              "
            >
              重置密码
            </button>
          </div>
          <small v-if="u.must_change">下次登录时必须设置新密码</small>
        </section>
        <section class="paper">
          <div class="split">
            <h2>已登录设备 · {{ u.devices?.length }}</h2>
            <button
              class="link red"
              @click="
                change('logout', '全部下线', {}, '保留原游戏席位，需重新登录。')
              "
            >
              全部下线
            </button>
          </div>
          <div v-for="(d, i) in u.devices" class="line">
            <span
              >设备 {{ i + 1 }} {{ d.seated ? "· 已入座" : ""
              }}<small>最近活跃 {{ age(d.seen) }}</small></span
            ><button
              @click="
                change(
                  'logout',
                  '强制下线',
                  { Device: d.device_id },
                  '设备 ' + (i + 1) + ' · ' + time(d.seen),
                )
              "
            >
              下线
            </button>
          </div>
          <p v-if="!u.devices?.length" class="empty">没有有效登录</p>
        </section>
      </div>
      <section class="paper stack">
        <h2>账号限制</h2>
        <div class="actions">
          <select v-model="scope" aria-label="限制类型">
            <option
              v-for="s in ['banned', 'create', 'join', 'watch']"
              :value="s"
            >
              {{ states[s] }}
            </option>
          </select>
          <select v-model="duration" aria-label="有效期">
            <option :value="1">1 小时</option>
            <option :value="24">24 小时</option>
            <option :value="168">7 天</option>
            <option :value="720">30 天</option>
            <option :value="0">永久</option>
            <option :value="-1">自定义</option>
          </select>
          <input
            v-if="duration === -1"
            v-model="until"
            aria-label="解除时间"
            type="datetime-local"
          />
          <button @click="ban">设置限制</button
          ><button
            class="primary"
            v-if="u.status !== 'normal'"
            @click="change('unban', '解除限制')"
          >
            解除限制
          </button>
          <button
            class="red"
            :disabled="!!u.room"
            @click="
              change(
                'deactivate',
                '注销账号',
                {},
                '撤销现有登录，保留账号记录，可手动恢复。',
              )
            "
          >
            注销账号
          </button>
        </div>
        <small v-if="u.room">注销前需要先处理关联房间。</small>
      </section>
    </template></template
  >
</template>
