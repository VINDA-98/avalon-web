<script setup lang="ts">
import { ref, watch, computed } from "vue";
import {
  api,
  me,
  root,
  pending,
  revision,
  roles,
  roomPreview,
  time,
  errorText,
  tell,
  type Stats,
} from "./api";
const props = defineProps<{ personal: boolean; stats: Stats }>();
defineEmits<{ exit: [] }>();
type Manager = {
  login: string;
  role: string;
  enabled: boolean;
  version: number;
};
type Note = {
  id: string;
  message: string;
  scope: string;
  code: string;
  pinned: boolean;
  starts: string;
  ends: string;
  enabled: boolean;
  version: number;
};
const numbers = {
  Limit: ["同时存在的房间上限", 1, 100],
  Watchers: ["每房观战上限", 0, 2],
  Recycle: ["离线回收（分钟）", 5, 1440],
  Offline: ["离线判定（秒）", 40, 120],
  Inherit: ["房主接管（秒）", 40, 900],
  Hours: ["玩家会话（小时）", 1, 168],
  Minutes: ["管理会话（分钟）", 2, 60],
  Recovery: ["换机确认有效期（秒）", 30, 300],
} as const;
type Options = Record<keyof typeof numbers, number> & {
  Registration: boolean;
  Creation: boolean;
};
const options = ref<Options>(),
  version = ref(0),
  override = ref(false),
  admins = ref<Manager[]>([]),
  notes = ref<Note[]>([]);
const newName = ref(""),
  role = ref("viewer");
const date = (d: Date) =>
  new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
function blank() {
  return {
    id: "",
    version: 0,
    message: "",
    scope: "all",
    code: "",
    pinned: false,
    starts: date(new Date()),
    ends: date(new Date(Date.now() + 86400000)),
  };
}
const note = ref(blank());
watch(
  revision,
  async () => {
    try {
      if (props.personal) {
        if (root.value) admins.value = await api("admins");
        return;
      }
      const c = await api<{ Options: Options; Rev: number; Paused: boolean }>(
        "system/config",
      );
      options.value = c.Options;
      version.value = c.Rev;
      override.value = c.Paused;
      notes.value = await api("announcements");
    } catch (e) {
      tell(errorText(e));
    }
  },
  { immediate: true },
);
function save() {
  if (!options.value) return;
  if (options.value.Inherit < options.value.Offline) {
    tell("接管时间不能短于离线判定时间");
    return;
  }
  pending.value = {
    path: "system/config",
    title: "保存配置",
    fields: { Options: options.value, Rev: version.value },
    detail:
      "注册" +
      (options.value.Registration ? "开放" : "暂停") +
      "，建房" +
      (options.value.Creation ? "开放" : "暂停") +
      "，上限 " +
      options.value.Limit +
      " 间。已有房间不会被关闭。",
  };
}
function publish() {
  const n = note.value;
  const room =
    n.scope === "room"
      ? props.stats.Rooms.find((x) => x.Code === n.code)
      : undefined;
  if (n.scope === "room" && !room) {
    tell("请选择当前可用的房间");
    return;
  }
  pending.value = {
    rooms: room ? [roomPreview(room)] : undefined,
    path: "announcements/save",
    title: "发布公告",
    fields: {
      ID: n.id,
      Rev: n.version,
      Text: n.message,
      Scope: n.scope,
      Code: room?.Code ?? "",
      Value: n.pinned,
      Start: +new Date(n.starts) / 1000,
      End: +new Date(n.ends) / 1000,
    },
    detail:
      (room ? "指定房间" : n.scope === "hall" ? "大厅" : "全服") +
      " · " +
      n.message,
    after: () => (note.value = blank()),
  };
}
function edit(n: Note) {
  note.value = {
    ...n,
    starts: date(new Date(n.starts)),
    ends: date(new Date(n.ends)),
  };
  document.querySelector("#announce")?.scrollIntoView();
}
function addAdmin() {
  pending.value = {
    path: "admins/add",
    title: "添加管理员",
    detail: newName.value + " · " + roles[role.value],
    fields: { Login: newName.value, Scope: role.value },
    secret: "新管理员密码",
    after: () => {
      newName.value = "";
      role.value = "viewer";
    },
  };
}
const ratio = computed(() =>
  props.stats.Requests
    ? ((100 * props.stats.Failures) / props.stats.Requests).toFixed(2)
    : "—",
);
</script>
<template>
  <template v-if="personal && me">
    <section class="paper stack">
      <h2>{{ me.Login }} · {{ roles[me.Role] }}</h2>
      <small>当前登录有效至 {{ time(me.Until) }}，敏感操作需二次确认。</small>
      <div class="actions">
        <button
          class="primary"
          @click="
            pending = {
              path: 'auth/password',
              title: '修改管理密码',
              detail: '修改后请重新登录',
              secret: '新的管理密码',
            }
          "
        >
          修改管理密码</button
        ><button @click="$emit('exit')">退出登录</button>
      </div>
    </section>
    <section class="paper" v-if="root">
      <h2>管理员账号</h2>
      <div v-for="x in admins" class="line">
        <span
          >{{ x.login }} · {{ roles[x.role]
          }}<small>{{ x.enabled ? "已启用" : "停用中" }}</small></span
        >
        <button
          v-if="x.role !== 'root'"
          @click="
            pending = {
              path: 'admins/toggle',
              title: x.enabled ? '停用管理员' : '启用管理员',
              fields: { Login: x.login, Rev: x.version, Value: !x.enabled },
              detail: x.login,
            }
          "
        >
          {{ x.enabled ? "停用" : "启用" }}
        </button>
      </div>
      <form class="actions" @submit.prevent="addAdmin">
        <input
          required
          pattern="[A-Za-z][A-Za-z0-9_\-]{2,31}"
          v-model="newName"
          placeholder="账号，字母开头 3–32 位"
        />
        <select v-model="role">
          <option value="viewer">只读管理员</option>
          <option value="operator">房间管理员</option></select
        ><button>添加管理员</button>
      </form>
    </section>
  </template>
  <template v-else>
    <section class="paper">
      <div class="split">
        <h2>服务监控</h2>
        <span class="status">{{ stats.Version }}</span>
      </div>
      <div class="facts">
        <div>
          启动时间<b>{{ time(stats.Since) }}</b>
        </div>
        <div>
          数据库连接<b>{{ stats.DB }} / {{ stats.MaxDB }}</b>
        </div>
        <div>
          实时连接<b>{{ stats.Sockets }}</b>
        </div>
        <div>
          玩家请求<b>{{ stats.Requests }}</b>
        </div>
        <div>
          服务错误比例<b>{{ ratio }}%</b>
        </div>
      </div>
    </section>
    <form class="paper stack" v-if="options" @submit.prevent="save">
      <h2>注册与建房</h2>
      <div class="actions">
        <label class="check"
          ><input
            type="checkbox"
            v-model="options.Registration"
            :disabled="!root || override"
          />允许注册</label
        ><label class="check"
          ><input
            type="checkbox"
            v-model="options.Creation"
            :disabled="!root"
          />允许建房</label
        >
      </div>
      <small v-if="override">运维环境已暂停注册，优先于后台设置。</small>
      <div class="pair">
        <label v-for="([title, min, max], key) in numbers"
          >{{ title }} · {{ min }}–{{ max
          }}<input
            type="number"
            :min="min"
            :max="max"
            v-model.number="options[key]"
            required
            :disabled="!root"
        /></label>
      </div>
      <div v-if="root" class="actions">
        <button class="primary">保存配置</button>
        <button
          type="button"
          v-for="(name, key) in { invite: '注册邀请码', create: '建房口令' }"
          @click="
            pending = {
              path: 'system/' + key,
              title: '更换' + name,
              fields: { Rev: version },
              secret: '新' + name,
              detail: '旧口令失效，原有账号和房间不受影响。',
            }
          "
        >
          更换{{ name }}
        </button>
      </div>
    </form>
    <section class="paper stack" id="announce">
      <h2>系统公告</h2>
      <form v-if="root" class="stack" @submit.prevent="publish">
        <textarea
          v-model="note.message"
          required
          maxlength="240"
          rows="3"
          placeholder="输入要向玩家展示的内容，最多 240 字"
        ></textarea>
        <div class="actions">
          <select aria-label="公告范围" v-model="note.scope">
            <option value="all">全服</option>
            <option value="hall">大厅</option>
            <option value="room">指定房间</option></select
          ><select
            v-if="note.scope === 'room'"
            v-model="note.code"
            aria-label="公告目标房间"
            required
          >
            <option disabled value="">
              {{ stats.Rooms.length ? "请选择房间" : "暂无可选房间" }}
            </option>
            <option
              v-for="room in stats.Rooms"
              :key="room.ID"
              :value="room.Code"
            >
              {{ room.Code }} · {{ room.Title }}
            </option></select
          ><label class="check"
            ><input v-model="note.pinned" type="checkbox" />置顶</label
          >
        </div>
        <div class="pair">
          <label
            >生效时间<input
              type="datetime-local"
              required
              v-model="note.starts" /></label
          ><label
            >结束时间<input type="datetime-local" required v-model="note.ends"
          /></label>
        </div>
        <div class="actions">
          <button class="primary">
            {{ note.id ? "保存修改" : "发布公告" }}</button><button
            type="button"
            v-if="note.id"
            @click="note = blank()"
          >
            取消编辑
          </button>
        </div>
      </form>
      <div v-for="n in notes" class="line wrap">
        <span
          >{{ n.message
          }}<small
            >{{ n.enabled ? time(n.starts) + " – " + time(n.ends) : "已下架" }}
            ·
            {{
              n.code ||
              (n.scope === "hall"
                ? "大厅"
                : n.scope === "all"
                  ? "全服"
                  : "已关闭房间")
            }}</small
          ></span
        >
        <template v-if="root"
          ><button @click="edit(n)">编辑</button
          ><button
            v-if="n.enabled"
            @click="
              pending = {
                path: 'announcements/remove',
                title: '下架公告',
                fields: { ID: n.id, Rev: n.version },
                detail: n.message,
              }
            "
          >
            下架
          </button></template
        >
      </div>
    </section></template
  >
</template>
