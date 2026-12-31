<script setup lang="ts">
import { ref, watch, computed } from "vue";
import QRCode from "qrcode";
import {
  api,
  me,
  root,
  pending,
  revision,
  roles,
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
  Recovery: ["换机申请（秒）", 30, 300],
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
  role = ref("viewer"),
  secret = ref(""),
  qr = ref(""),
  form = ref<"add" | "otp">();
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
  pending.value = {
    path: "announcements/save",
    title: "发布公告",
    fields: {
      ID: n.id,
      Rev: n.version,
      Text: n.message,
      Scope: n.scope,
      Code: n.code.trim().toUpperCase(),
      Value: n.pinned,
      Start: +new Date(n.starts) / 1000,
      End: +new Date(n.ends) / 1000,
    },
    detail:
      (n.scope === "room" ? n.code : n.scope === "hall" ? "大厅" : "全服") +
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
async function pair(mode: "add" | "otp") {
  form.value = mode;
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  secret.value = Array.from(
    crypto.getRandomValues(new Uint8Array(32)),
    (n) => chars[n % 32],
  ).join("");
  qr.value = await QRCode.toDataURL(
    "otpauth://totp/Avalon:" +
      encodeURIComponent(mode === "otp" ? me.value!.Login : newName.value) +
      "?issuer=Avalon&secret=" +
      secret.value,
  );
}
function clear() {
  form.value = undefined;
  qr.value = "";
  secret.value = "";
  newName.value = "";
}
function authorize() {
  const add = form.value === "add";
  pending.value = {
    path: add ? "admins/add" : "auth/otp",
    title: add ? "添加管理员" : "更换验证器",
    detail: add
      ? newName.value + " · " + roles[role.value]
      : "原验证器和登录将失效，请保存新验证器。",
    fields: {
      NewOTP: secret.value,
      Login: add ? newName.value : me.value!.Login,
      Scope: role.value,
    },
    otp: true,
    secret: add ? "新管理员密码" : undefined,
    after: clear,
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
      <small
        >当前登录有效至
        {{ time(me.Until) }}，每次敏感操作需使用新的动态码。</small
      >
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
        ><button @click="pair('otp')">重新绑定验证器</button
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
      <form class="actions" @submit.prevent="pair('add')">
        <input
          required
          pattern="[A-Za-z][A-Za-z0-9_\-]{2,31}"
          v-model="newName"
          placeholder="账号，字母开头 3–32 位"
          :disabled="!!form"
        />
        <select v-model="role">
          <option value="viewer">只读管理员</option>
          <option value="operator">房间管理员</option></select
        ><button :disabled="!!form">添加管理员</button>
      </form>
    </section>
    <section v-if="form" class="paper stack">
      <h2>用新验证器扫描</h2>
      <img width="190" v-if="qr" :src="qr" alt="新验证器二维码" />
      <small>请在受信设备上完成绑定，勿分享或截图。手动密钥</small
      ><code>{{ secret }}</code>
      <div class="actions">
        <button @click="clear">取消</button
        ><button class="primary" @click="authorize">继续验证</button>
      </div>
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
          <select v-model="note.scope">
            <option value="all">全服</option>
            <option value="hall">大厅</option>
            <option value="room">指定房间</option></select
          ><input
            v-if="note.scope === 'room'"
            v-model="note.code"
            required
            placeholder="完整房号"
          /><label class="check"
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
