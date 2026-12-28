<script setup lang="ts">
import { ref, computed, watch, nextTick } from "vue";
import {
  Check,
  X,
  History as Clock,
  Crown,
  Flower2,
  Ellipsis,
  UsersRound,
  ArrowRightLeft,
  Link2,
  Copy,
  ChevronRight,
  Settings2,
  LockKeyhole,
  ScrollText,
} from "lucide-vue-next";
import QRCode from "qrcode";
import History from "./History.vue";
import Rules from "./Rules.vue";
import {
  table as t,
  privateCard as card,
  host,
  connected,
  loaded,
  busy,
  msg,
  invite,
  panel,
  recovery,
  show,
  hide,
  toast,
  peek,
  act,
  name,
  list,
  sync,
  preset,
  type Config,
} from "./client";
const join = ref(!!invite.value),
  nick = ref(""),
  key = ref(""),
  pass = ref(""),
  code = ref(invite.value);
const cfg = ref<Config>({ ...preset }),
  selected = ref<number[]>([]),
  seat = ref(0),
  other = ref(0),
  input = ref(""),
  qr = ref("");
const prompt = ref(""),
  detail = ref(""),
  confirmAction = ref<() => void>(() => {});
const title: Record<string, string> = {
  menu: "房间管理",
  identity: "我的身份",
  history: "桌面记录",
  rules: "本桌规则",
  config: "房间设置",
  invite: "邀请玩家",
  confirm: "请确认",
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
const phase = computed(() => t.value?.Phase || ""),
  me = computed(() => t.value?.Me || 0);
const phaseTitle: Record<string, string> = {
  lobby: "围桌入座",
  deal: "领取身份",
  propose: "选择队员",
  vote: "表决队伍",
  mission: "执行任务",
  lady: "湖中女神",
  read: "女神查验",
  early: "回合确认",
  kill: "选择刺杀目标",
  result: "本局结算",
};
const actionTitle = computed(() => phaseTitle[phase.value]);
const num = (i: number) => "一二三四五"[i - 1];
const need = computed(() => t.value?.Sizes[t.value.Quest - 1] || 0);
const ready = computed(
  () => t.value?.Members.filter((p) => p.Ready && p.Online).length || 0,
);
const targetCount = computed(() =>
  phase.value === "propose" ? need.value : 1,
);
const picking = computed(() => {
  const r = t.value;
  if (!r || !r.Control || r.Paused || !connected.value) return false;
  return (
    (r.Phase === "propose" && r.Leader === me.value) ||
    (r.Phase === "lady" && r.Lady === me.value) ||
    (r.Phase === "kill" && r.Assailant === me.value)
  );
});
const url = computed(
  () => location.origin + "/#join=" + (t.value?.Invite || ""),
);
const team = computed(() => t.value?.Team || []);
const lastVote = computed(() => t.value?.History?.at(-1));
const caption = computed(() => {
  const r = t.value;
  if (!r) return "";
  const notes: Record<string, string> = {
    lobby:
      r.Members.length +
      " / " +
      r.Config.N +
      " 人入座" +
      (r.Locked ? " · 已锁房" : ""),
    deal: "看完身份后，请盖牌并确认",
    lady: name(r.Lady) + " 持有女神",
    read: "等待 " + name(r.Reader) + " 确认",
    early: "请每个人私下完成确认",
    kill: name(r.Assailant) + " 执行刺杀",
    result: r.Reason,
  };
  return (
    notes[r.Phase] || need.value + " 人出征 · " + r.Threshold + " 张失败即失败"
  );
});
function open(k: string) {
  const r = t.value;
  input.value = "";
  other.value = 0;
  seat.value = 0;
  if (k === "config" && r) cfg.value = { ...r.Config };
  if (k === "invite")
    QRCode.toDataURL(url.value, {
      width: 240,
      margin: 2,
      color: { dark: "#17264b" },
    }).then((s) => (qr.value = s));
  show(k);
}
function ask(
  message: string,
  explain: string,
  kind: string,
  args: object = {},
) {
  const state = t.value;
  prompt.value = message;
  detail.value = explain;
  confirmAction.value = () => {
    if (!t.value || t.value.Stage !== state?.Stage || t.value.ID !== state.ID) {
      hide();
      toast("桌面已变化");
      return;
    }
    void act(kind, args);
  };
  show("confirm");
}
function blocked(s: number) {
  return phase.value === "kill"
    ? s === me.value
    : phase.value === "lady"
      ? !!t.value?.Holders?.includes(s)
      : false;
}
function toggle(s: number) {
  if (!picking.value || blocked(s)) return;
  if (selected.value.includes(s))
    selected.value = selected.value.filter((v) => v !== s);
  else if (targetCount.value === 1) selected.value = [s];
  else if (selected.value.length < targetCount.value) selected.value.push(s);
  else toast("已选满，请先取消一位");
}
function lock() {
  const sel = selected.value.slice(),
    k = phase.value;
  if (k === "propose")
    ask("确认这支队伍？", list(sel) + "。提交后全员开始表决。", k, {
      Team: sel,
    });
  else
    ask(
      (k === "kill" ? "刺杀" : "查验") + name(sel[0]) + "？",
      k === "kill"
        ? "确认后立即判定胜负，无法重新选择。"
        : "你将看到此刻的阵营，女神将传给对方。",
      k,
      { Seat: sel[0] },
    );
}
const choices = ref<boolean | null>(null);
function decide(value: boolean) {
  choices.value = value;
}
function sendChoice(kind: string) {
  if (choices.value !== null) void act(kind, { Value: choices.value });
}
function avatar(av: number) {
  return {
    "--x": (((av - 1) % 4) * 100) / 3 + "%",
    "--y": av <= 4 ? "40%" : "60%",
  };
}
function resetEntry() {
  key.value = "";
  pass.value = "";
  nick.value = "";
  code.value = "";
  cfg.value = { ...preset };
  join.value = true;
}
async function enter(kind: string) {
  const ok = await act(kind, {
    Code: code.value.trim(),
    Name: nick.value.trim(),
    Key: key.value,
    Pass: pass.value,
    Config: cfg.value,
  });
  if (ok) {
    key.value = "";
    pass.value = "";
  }
}
function manage(k: string) {
  const target = seat.value;
  const label =
    k === "swap"
      ? "互换 " + name(target) + " 和 " + name(other.value)
      : title[k] + " · " + (target ? name(target) : "取消");
  ask(
    label + "？",
    k === "approve"
      ? "确认眼前是原玩家。批准后，旧设备立即失去权限。"
      : k === "transfer"
        ? "对方接受后生效。"
        : "确认后全桌同步更新。",
    k === "transfer" ? "offer" : k,
    { Seat: target, Other: other.value, Code: input.value },
  );
}
async function copy(s: string) {
  try {
    await navigator.clipboard.writeText(s);
    toast("已复制");
  } catch {
    toast("请长按文字复制");
  }
}
watch(
  () =>
    [t.value?.ID, t.value?.Stage, t.value?.Control, t.value?.Done].join(":"),
  () => {
    selected.value = [];
    choices.value = null;
  },
);
watch(
  () => t.value?.ID,
  (id, old) => {
    if (!id && old) resetEntry();
    if (id) {
      key.value = "";
      pass.value = "";
      nick.value = "";
      code.value = "";
    }
  },
);
watch(panel, (k) => {
  choices.value = null;
  if (!k) {
    input.value = "";
    qr.value = "";
  }
  nextTick(() => {
    document.querySelector(".sheet")?.scrollTo(0, 0);
  });
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") hide();
});
</script>

<template>
  <main class="shell" :class="{ solo: !t }">
    <section class="phone">
      <div id="screen" :inert="!!panel">
        <div class="screen">
          <header class="top">
            <button
              v-if="t && phase !== 'lobby'"
              class="identity"
              :disabled="!t.Control || t.Paused || !connected"
              @click="peek()"
            >
              <span class="back">✦</span>身份
            </button>
            <button v-else-if="t" class="identity" @click="open('rules')">
              <ScrollText :size="21" />规则
            </button>
            <span v-else></span>
            <h1 class="btitle">阿瓦隆</h1>
            <div class="navbuttons" v-if="t">
              <button
                aria-label="投票记录"
                class="icon"
                @click="show('history')"
              >
                <Clock /></button
              ><button aria-label="房间管理" class="icon" @click="open('menu')">
                <Ellipsis />
              </button>
            </div>
          </header>
          <div v-if="!loaded" class="content center"><p>正在同步桌面…</p></div>
          <template v-else-if="!t">
            <section class="hero welcome">
              <h1>
                {{ recovery ? "找回原座" : join ? "加入房间" : "创建房间" }}
              </h1>
              <p>
                {{
                  recovery
                    ? "请向房主当面展示此码"
                    : join
                      ? "和朋友们在圆桌相聚"
                      : "设好座次，邀请朋友入座"
                }}
              </p>
            </section>
            <div v-if="recovery" class="group center recover">
              <h2>{{ recovery }}</h2>
              <p>两分钟内有效，等待房主确认</p>
              <button class="plain" @click="recovery = ''">返回</button>
            </div>
            <form
              v-else
              class="arrival list"
              @submit.prevent="enter(join ? 'join' : 'create')"
            >
              <div class="segment" role="group" aria-label="房间">
                <button
                  type="button"
                  :class="{ sel: join }"
                  @click="join = true"
                >
                  加入房间</button
                ><button
                  type="button"
                  :class="{ sel: !join }"
                  @click="
                    join = false;
                    key = '';
                    pass = '';
                  "
                >
                  创建房间
                </button>
              </div>
              <div class="group">
                <label class="line"
                  ><span>我的昵称</span
                  ><input
                    v-model="nick"
                    placeholder="怎么称呼你"
                    maxlength="12"
                    autocomplete="off"
                    required
                /></label>
                <label v-if="join" class="line"
                  ><span>房间号</span
                  ><input
                    v-if="code.length <= 8"
                    v-model="code"
                    maxlength="8"
                    required
                    placeholder="输入 8 位房间号"
                    autocapitalize="characters"
                    autocomplete="off"
                  /><button
                    type="button"
                    v-else
                    class="blue"
                    @click="code = ''"
                  >
                    已载入邀请 · 更换
                  </button></label
                >
                <label v-else class="line"
                  ><span>建房口令</span
                  ><input
                    v-model="key"
                    type="password"
                    required
                    placeholder="输入系统建房口令"
                    autocomplete="off"
                /></label>
                <label class="line"
                  ><span>房间密码</span
                  ><input
                    type="password"
                    v-model="pass"
                    required
                    :placeholder="join ? '由房主提供' : '另设密码，私下分享'"
                    autocomplete="new-password"
                /></label>
              </div>
              <button
                v-if="!join"
                type="button"
                class="group line setting"
                @click="open('config')"
              >
                <Settings2 :size="20" /><strong>{{ cfg.N }} 人局</strong
                ><span class="space"
                  >{{
                    [cfg.Twins, cfg.Lady, cfg.Early].filter(Boolean).length
                  }}
                  项扩展</span
                ><ChevronRight :size="17" />
              </button>
              <small>{{
                join
                  ? "同一浏览器刷新可继续游戏。换设备请找回原座。"
                  : "邀请链接不会携带房间密码。"
              }}</small>
              <div class="space"></div>
              <button class="action" :disabled="busy || !connected">
                {{ join ? "加入房间" : "创建房间" }}
              </button>
              <button
                type="button"
                v-if="join"
                class="plain"
                :disabled="busy || !connected || !nick || !pass || !code"
                @click="enter('recover')"
              >
                换了设备？找回原座
              </button>
            </form>
            <div class="footnote">阿瓦隆 · 手机同桌助手</div>
          </template>

          <template v-else>
            <section class="hero">
              <h1>
                {{
                  phase === "result"
                    ? t.Winner + "方胜利"
                    : phase === "lobby" || phase === "deal" || phase === "kill"
                      ? actionTitle
                      : "任务" + num(t.Quest)
                }}
              </h1>
              <p>{{ caption }}</p>
              <div class="team-score" v-if="t.Quest">
                <b class="blue">蓝 {{ t.Blue }}</b
                ><i>/</i><b class="red">红 {{ t.Red }}</b>
              </div>
              <button class="plain" v-else @click="copy(t.Code)">
                房号 {{ t.Code }} <Copy :size="15" />
              </button>
            </section>
            <div class="path" v-if="phase !== 'lobby'">
              <div
                v-for="(count, i) in t.Sizes"
                class="milestone"
                :class="{
                  current:
                    i + 1 === t.Quest &&
                    !t.History?.some((h) => h.Quest === i + 1 && h.Result),
                  done: i + 1 < t.Quest,
                }"
              >
                <span
                  class="stepNum success"
                  v-if="
                    t.History?.some(
                      (h) => h.Quest === i + 1 && h.Result === '成功',
                    )
                  "
                  ><Check
                /></span>
                <span
                  class="stepNum failure"
                  v-else-if="
                    t.History?.some(
                      (h) => h.Quest === i + 1 && h.Result === '失败',
                    )
                  "
                  ><X
                /></span>
                <span class="stepNum" v-else>{{ i + 1 }}</span>{{ count }}人
                <small v-if="t.Plan" :class="{ blue: t.Plan[i] }">{{
                  t.Plan[i] ? "转换" : "不变"
                }}</small>
              </div>
            </div>
            <div v-else class="group">
              <button class="line" @click="open(host ? 'config' : 'rules')">
                <span><Settings2 :size="19" />{{ t.Config.N }} 人局</span
                ><span
                  >{{
                    [
                      t.Config.Twins ? "双兰" : "",
                      t.Config.Lady ? "女神" : "",
                      t.Config.Early ? "提前刺杀" : "",
                    ]
                      .filter(Boolean)
                      .join(" · ") || "标准局"
                  }}
                  ›</span
                >
              </button>
            </div>
            <section class="content">
              <div class="between sectionHead">
                <h2>{{ phase === "lobby" ? "玩家席位" : actionTitle }}</h2>
                <span v-if="picking"
                  >已选 <b>{{ selected.length }}</b> / {{ targetCount }}</span
                >
                <span v-else-if="phase === 'lobby'"
                  >准备 {{ ready }} / {{ t.Config.N }}</span
                >
                <span
                  v-else-if="
                    ['vote', 'deal', 'early', 'mission'].includes(phase)
                  "
                  >{{ phase === "deal" || phase === "early" ? "确认" : "收票" }}
                  {{ t.Count }} /
                  {{ phase === "mission" ? team.length : t.Config.N }}</span
                >
                <small v-else-if="phase === 'propose'"
                  >第 {{ t.Rejected + 1 }} 次组队</small
                >
              </div>
              <div class="grid" :class="{ ten: t.Config.N > 8 }">
                <template v-for="i in t.Config.N" :key="i">
                  <button
                    v-if="t.Members[i - 1]"
                    class="seat"
                    :aria-label="name(i)"
                    :aria-pressed="selected.includes(i)"
                    :class="{
                      on: selected.includes(i) || team.includes(i),
                      off: blocked(i),
                    }"
                    :disabled="!picking || blocked(i)"
                    @click="toggle(i)"
                  >
                    <span
                      class="avatar"
                      :style="avatar(t.Members[i - 1].Avatar)"
                      ><span class="num">{{ i }}</span>
                      <span
                        class="mark"
                        v-if="
                          selected.includes(i) ||
                          team.includes(i) ||
                          (phase === 'lobby' && t.Members[i - 1].Ready)
                        "
                        ><Check :size="16"
                      /></span>
                      <span
                        class="crown"
                        v-if="i === (phase === 'lobby' ? t.Host : t.Leader)"
                        ><Crown :size="22"
                      /></span>
                      <span v-if="t.Lady === i && t.Quest <= 4" class="lady"
                        ><Flower2 :size="17"
                      /></span>
                    </span>
                    <span class="name">{{ t.Members[i - 1].Name }}</span>
                    <small
                      v-if="phase === 'result'"
                      :class="t.Members[i - 1].Color === '红' ? 'red' : 'blue'"
                      >{{ t.Members[i - 1].Role }} ·
                      {{ t.Members[i - 1].Color }}</small
                    >
                    <small v-else-if="!t.Members[i - 1].Online">离线</small>
                  </button>
                  <button
                    v-else
                    class="seat empty"
                    :disabled="!host"
                    @click="open('invite')"
                  >
                    <span class="avatar">＋</span><small>待入座</small>
                  </button>
                </template>
              </div>
            </section>
            <section class="actions">
              <button
                class="chip info"
                v-if="t.Offer === me"
                @click="act('accept')"
              >
                房主请求移交 · 点此接受
              </button>
              <button
                class="chip info"
                v-if="t.CanInherit"
                @click="act('inherit')"
              >
                房主已离线 · 接管房间
              </button>
              <button v-if="!t.Control" class="action" @click="act('claim')">
                在此页面接管 · 其他页面将盖牌
              </button>
              <button
                v-else-if="t.Paused"
                class="action"
                :disabled="!host"
                @click="act('pause', { Value: false })"
              >
                {{ host ? "恢复对局" : "房主已暂停对局" }}
              </button>
              <template v-else-if="phase === 'lobby'">
                <button
                  v-if="host && t.Members.length < t.Config.N"
                  class="chip"
                  @click="
                    t.Locked ? act('lock', { Value: false }) : open('invite')
                  "
                >
                  <Link2 :size="17" />{{
                    t.Locked ? "已锁房 · 解除锁定" : "邀请玩家"
                  }}
                </button>
                <button
                  v-if="host && ready === t.Config.N"
                  class="action"
                  @click="
                    ask('确认开始本局？', '发牌后座位和规则将锁定。', 'start')
                  "
                >
                  开始发牌
                </button>
                <button
                  v-else
                  class="action"
                  :class="{ alt: t.Members[me - 1].Ready }"
                  @click="act('ready', { Value: !t.Members[me - 1].Ready })"
                >
                  {{ t.Members[me - 1].Ready ? "已准备 · 取消准备" : "准备" }}
                </button>
              </template>
              <template v-else-if="phase === 'result'">
                <div class="chip">
                  {{
                    t.Target
                      ? name(t.Assailant) + " 刺杀 " + name(t.Target) + " · "
                      : ""
                  }}{{ t.Reason }}
                </div>
                <button
                  class="action"
                  v-if="host"
                  @click="
                    ask(
                      '再来一局？',
                      '保留座次和规则，本局复盘将清空。',
                      'again',
                    )
                  "
                >
                  原房再来一局
                </button>
                <button v-else class="action" @click="show('history')">
                  查看本局记录
                </button>
              </template>
              <template v-else-if="t.Done"
                ><button class="action alt" disabled>
                  已确认 · 等待其他玩家
                </button></template
              >
              <button
                v-else-if="phase === 'deal'"
                class="action"
                @click="peek()"
              >
                查看身份并确认
              </button>
              <template v-else-if="phase === 'vote'">
                <div class="two">
                  <button
                    class="choice no"
                    :class="{ sel: choices === false }"
                    @click="decide(false)"
                  >
                    反对</button
                  ><button
                    class="choice"
                    :class="{ sel: choices === true }"
                    @click="decide(true)"
                  >
                    赞成
                  </button>
                </div>
                <button
                  class="action"
                  :disabled="choices === null"
                  @click="sendChoice('vote')"
                >
                  确认表决
                </button></template
              >
              <button
                v-else-if="phase === 'mission' && team.includes(me)"
                class="action"
                @click="peek('mission')"
              >
                秘密出牌
              </button>
              <button
                v-else-if="phase === 'early'"
                class="action"
                @click="peek('early')"
              >
                打开回合确认
              </button>
              <button
                v-else-if="phase === 'read' && t.Reader === me"
                class="action"
                @click="peek('read')"
              >
                私下查看查验结果
              </button>
              <template v-else>
                <button
                  v-if="phase === 'propose' && t.Rejected"
                  class="chip info"
                  @click="show('history')"
                >
                  已否决 {{ t.Rejected }} 次 · 第 5 次否决红方胜
                </button>
                <button
                  v-else-if="phase === 'propose' && t.Plan"
                  class="chip"
                  @click="show('rules')"
                >
                  <ArrowRightLeft :size="17" />{{
                    t.Plan[t.Quest - 1] ? "双兰已转换" : "本轮双兰不变"
                  }}
                </button>
                <button
                  v-if="picking"
                  class="action"
                  :disabled="selected.length !== targetCount"
                  @click="lock"
                >
                  {{
                    phase === "propose"
                      ? "确认队伍"
                      : phase === "lady"
                        ? "确认查验"
                        : "确认刺杀"
                  }}
                </button>
                <button v-else class="action alt" disabled>
                  {{
                    phase === "propose"
                      ? "等待 " + name(t.Leader) + " 组队"
                      : phase === "kill"
                        ? "等待刺杀结果"
                        : phase === "mission"
                          ? "等待队员出牌"
                          : "等待女神查验完成"
                  }}
                </button>
              </template>
            </section>
            <footer class="footnote between">
              <button @click="show('rules')">
                第 {{ t.Game || 1 }} 局 · 规则</button
              ><b>{{ name(me) }} · 我</b
              ><button @click="show('history')">
                {{ lastVote?.Result ? "上次" + lastVote.Result : "投票记录" }}
              </button>
            </footer>
          </template>
        </div>
      </div>
      <div v-if="loaded && !connected" class="reconnect">
        <button class="action alt" @click="sync()">
          连接中断 · 点击重新同步
        </button>
      </div>
      <div id="toast" role="status">{{ msg }}</div>
      <div id="popup" v-if="panel" class="veil" @click.self="hide()">
        <section
          class="sheet"
          role="dialog"
          aria-modal="true"
          :aria-label="title[panel]"
        >
          <header class="sheetTop">
            <h2>{{ title[panel] }}</h2>
            <button class="icon" aria-label="关闭" @click="hide()">
              <X />
            </button>
          </header>
          <div class="list">
            <template v-if="panel === 'config'">
              <div class="two">
                <button class="chip" @click="cfg = { ...preset }">
                  八人 · 三扩展</button
                ><button
                  class="chip"
                  @click="
                    cfg = {
                      ...preset,
                      N: cfg.N,
                      Twins: false,
                      Lady: false,
                      Early: false,
                    }
                  "
                >
                  标准局
                </button>
              </div>
              <Rules v-model="cfg" />
              <button
                class="action"
                @click="t ? act('config', { Config: cfg }) : hide()"
              >
                {{ t ? "保存设置 · 全员重新准备" : "使用此设置" }}
              </button>
            </template>
            <template v-else-if="panel === 'confirm'">
              <h2>{{ prompt }}</h2>
              <p>{{ detail }}</p>
              <button
                class="action"
                :disabled="busy || !connected"
                @click="confirmAction()"
              >
                确认</button
              ><button class="plain" @click="hide">取消</button></template
            >
            <template v-else-if="t">
              <History v-if="panel === 'history'" />
              <template v-if="panel === 'identity' && card">
                <div class="card">
                  <h2>{{ card.Role }}</h2>
                  <div class="stamp">
                    {{ name(me) }} · 当前{{ card.Red ? "红" : "蓝" }}方
                  </div>
                </div>
                <div class="group">
                  <div class="line" v-for="h in card.Hints">
                    <b>{{ h.What }}</b
                    >{{ name(h.Seat) }}
                  </div>
                  <div v-if="!card.Hints?.length" class="line">
                    开局未获得额外视野
                  </div>
                  <div class="line" v-if="t.Config.Lady">
                    湖中女神<b>{{
                      t.Lady === me
                        ? "当前持有"
                        : card.Held
                          ? "曾经持有"
                          : "未担任过"
                    }}</b>
                  </div>
                  <div v-for="h in card.Checks" class="line">
                    任务 {{ h.Quest }} 后 · {{ name(h.To) }}
                    <b :class="h.Red ? 'red' : 'blue'"
                      >当时{{ h.Red ? "红" : "蓝" }}方</b
                    >
                  </div>
                  <div v-if="card.Assassin" class="line">你负责本局刺杀</div>
                </div>
                <small>5 秒后自动盖牌，开局视野不会随双兰变化。</small>
                <button
                  v-if="phase === 'deal' && !t.Done"
                  class="action"
                  @click="act('deal')"
                >
                  盖牌并确认</button
                ><button v-else class="action" @click="hide">盖上身份牌</button>
              </template>
              <template v-if="panel === 'mission' && card">
                <p>仅你能看见可出的牌。提交后不可更改。</p>
                <div class="two">
                  <button
                    class="choice"
                    :disabled="!card.Success"
                    :class="{ sel: choices === true }"
                    @click="decide(true)"
                  >
                    任务成功</button
                  ><button
                    class="choice no"
                    :disabled="!card.Fail"
                    :class="{ sel: choices === false }"
                    @click="decide(false)"
                  >
                    任务失败
                  </button>
                </div>
                <button
                  class="action"
                  :disabled="choices === null || busy"
                  @click="sendChoice('mission')"
                >
                  确认出牌
                </button></template
              >
              <template v-if="panel === 'early' && card">
                <p>
                  {{
                    card.Assassin
                      ? "仅此一次提前机会。继续后仍保留终局刺杀。"
                      : "确认后等待其他人完成本轮操作。"
                  }}
                </p>
                <button class="action" @click="act('early')">继续游戏</button>
                <button
                  v-if="card.Assassin"
                  class="action danger"
                  @click="
                    ask(
                      '发动提前刺杀？',
                      '确认发动后必须选择目标，刺杀完成立即结算。',
                      'early',
                      { Value: true },
                    )
                  "
                >
                  发动提前刺杀
                </button></template
              >
              <template v-if="panel === 'read' && card">
                <h2>
                  {{ name(t.Lady) }} ·
                  {{ card.Checks?.at(-1)?.Red ? "红" : "蓝" }}方
                </h2>
                <p>本次查验结果只代表当前时点，令牌已经传递。</p>
                <button class="action" @click="act('read')">
                  已读并盖上
                </button></template
              >
              <template v-if="panel === 'rules'"
                ><div class="group">
                  <div class="line">
                    房间 {{ t.Code }}<span>房主 {{ name(t.Host) }}</span>
                  </div>
                  <div class="line">
                    任务人数 <b>{{ t.Sizes.join(" · ") }}</b>
                  </div>
                  <div class="line">
                    首任队长
                    <b>{{
                      t.Config.First ? t.Config.First + " 号" : "随机"
                    }}</b>
                  </div>
                </div>
                <p>{{ t.Roles.join(" · ") }}</p>
                <p>
                  全员表决，严格过半才通过。连续五次否决，红方胜。{{
                    t.Config.N >= 7 ? "第四次任务需要两张失败牌才算失败。" : ""
                  }}其他任务一张失败即失败。蓝方三分后由{{
                    t.Config.Assassin ? "刺客" : "莫甘娜"
                  }}刺杀，刺中梅林则红方胜。
                </p>
                <p v-if="t.Config.Twins">
                  每次任务开始前执行公开转换格。当前红兰只可出失败，蓝方只可出成功。
                </p>
                <p v-if="t.Config.Lady">
                  第二至第四次任务后，未决胜时先查验当时阵营，不能回验历任女神。<br />传递顺序
                  {{ t.Holders?.join(" → ") || "待发牌" }}
                </p>
                <p v-if="t.Config.Early">
                  第二次任务后有一次提前刺杀机会，发动后选择目标立即结算。
                </p></template
              >
              <template v-if="panel === 'invite' && host">
                <img v-if="qr" :src="qr" class="qr" alt="房间邀请二维码" />
                <h2 class="center">{{ t.Code }}</h2>
                <p class="center">房间密码请私下告知，扫码后由玩家自行填写。</p>
                <p class="url">{{ url }}</p>
                <button class="action" @click="copy(url)">
                  <Copy :size="18" />复制邀请链接
                </button>
                <button
                  class="plain"
                  @click="
                    ask(
                      '更换房号与邀请？',
                      '原房号和全部旧链接将失效，已入座玩家保留。',
                      'rotate',
                    )
                  "
                >
                  更换邀请
                </button></template
              >
              <template v-if="panel === 'menu'">
                <div class="group">
                  <button class="line" @click="copy(t.Code)">
                    房号 {{ t.Code }} <Copy :size="17" />
                  </button>
                  <button class="line" @click="open('rules')">
                    本桌规则 <ChevronRight :size="18" />
                  </button>
                  <button
                    class="line"
                    v-if="phase === 'lobby'"
                    @click="open('rename')"
                  >
                    修改昵称 <ChevronRight :size="18" />
                  </button>
                  <div class="line">
                    房主<b>{{ name(t.Host) }}</b>
                  </div>
                  <div class="line" v-if="t.Deputy">
                    副房主<b>{{ name(t.Deputy) }}</b>
                  </div>
                </div>
                <p v-if="t.Notice">{{ t.Notice }}</p>
                <template v-if="host">
                  <div class="group">
                    <button class="line" @click="open('invite')">
                      房间邀请与二维码 <Link2 :size="18" />
                    </button>
                    <template v-if="phase === 'lobby'">
                      <button class="line" @click="open('config')">
                        人数与角色 <Settings2 :size="18" />
                      </button>
                      <button class="line" @click="open('swap')">
                        调整座次 <ArrowRightLeft :size="18" />
                      </button>
                      <button
                        class="line"
                        @click="act('lock', { Value: !t.Locked })"
                      >
                        {{ t.Locked ? "解除锁定" : "锁定房间" }}
                        <LockKeyhole :size="18" />
                      </button>
                      <button class="line red" @click="open('kick')">
                        移除成员
                      </button>
                    </template>
                    <template v-else-if="phase !== 'result'">
                      <button
                        class="line"
                        @click="act('pause', { Value: !t.Paused })"
                      >
                        {{ t.Paused ? "恢复对局" : "暂停对局" }}
                      </button>
                      <button
                        class="line red"
                        @click="
                          ask(
                            '中止本局？',
                            '本局不计胜负、不亮牌，将回到已锁定的等候室。',
                            'abort',
                          )
                        "
                      >
                        中止本局
                      </button>
                    </template>
                  </div>
                  <div class="group">
                    <button
                      class="line"
                      v-for="s in ['pass', 'approve', 'transfer', 'deputy']"
                      @click="open(s)"
                    >
                      {{ title[s] }} <ChevronRight :size="17" />
                    </button>
                  </div>
                  <button class="action danger" @click="open('close')">
                    永久解散房间
                  </button></template
                >
                <button
                  v-else
                  class="action danger"
                  @click="
                    ask(
                      '确认退出房间？',
                      '重进须填写昵称和房间密码。局中原席冻结，须由房主核对身份找回。',
                      'leave',
                    )
                  "
                >
                  退出房间
                </button>
              </template>
              <template
                v-if="
                  ['kick', 'transfer', 'deputy', 'swap', 'approve'].includes(
                    panel,
                  )
                "
              >
                <div class="group">
                  <label class="line"
                    >选择成员<select
                      aria-label="选择成员"
                      v-model.number="seat"
                    >
                      <option :value="0">
                        {{
                          panel === "deputy" || panel === "transfer"
                            ? "取消指定"
                            : "请选择"
                        }}
                      </option>
                      <option
                        v-for="(_, i) in t.Members"
                        :value="i + 1"
                        :disabled="panel !== 'swap' && i + 1 === me"
                      >
                        {{ name(i + 1) }}
                      </option>
                    </select></label
                  >
                  <label class="line" v-if="panel === 'swap'"
                    >交换到<select aria-label="交换到" v-model.number="other">
                      <option :value="0">请选择</option>
                      <option
                        v-for="(_, i) in t.Members"
                        :value="i + 1"
                        :disabled="seat === i + 1"
                      >
                        {{ name(i + 1) }}
                      </option>
                    </select></label
                  >
                  <label class="line" v-if="panel === 'approve'"
                    >展示码<input
                      v-model="input"
                      inputmode="numeric"
                      maxlength="6"
                      placeholder="新设备的 6 位数字"
                  /></label>
                </div>
                <button
                  class="action"
                  :disabled="
                    (!seat && !['deputy', 'transfer'].includes(panel)) ||
                    (panel === 'swap' && (!other || seat === other))
                  "
                  @click="manage(panel)"
                >
                  {{ title[panel] }}
                </button>
              </template>
              <template v-if="['rename', 'pass', 'close'].includes(panel)">
                <p v-if="panel === 'close'">
                  房间 {{ t.Code }} 和所有邀请将永久失效。请输入房号末两位。
                </p>
                <div class="group">
                  <label class="line"
                    >{{
                      panel === "close"
                        ? "房号末两位"
                        : panel === "pass"
                          ? "新密码"
                          : "新昵称"
                    }}<input
                      v-model="input"
                      :type="panel === 'pass' ? 'pass' + 'word' : 'text'"
                      :maxlength="
                        panel === 'close' ? 2 : panel === 'rename' ? 12 : 64
                      "
                      autocomplete="off"
                  /></label>
                </div>
                <button
                  class="action"
                  :class="{ danger: panel === 'close' }"
                  :disabled="!input"
                  @click="
                    act(panel, {
                      Code: panel === 'close' ? input : '',
                      Pass: panel === 'pass' ? input : '',
                      Name: panel === 'rename' ? input : '',
                    })
                  "
                >
                  {{ title[panel] }}
                </button>
              </template></template
            >
          </div>
        </section>
      </div>
    </section>
    <aside class="side" v-if="t">
      <div class="sideTop">
        <div class="between">
          <strong><UsersRound :size="18" /> {{ name(me) }} · 我</strong
          ><small>房号 {{ t.Code }}</small>
        </div>
        <div class="between">
          <small>房主 {{ name(t.Host) }}</small
          ><button class="plain" @click="open('rules')">本桌规则</button>
        </div>
      </div>
      <History />
      <div class="sideFoot">
        <small
          >{{ connected ? "桌面已同步" : "重新连接中" }} · 第
          {{ t.Game || 1 }} 局</small
        ><button class="plain" @click="open('menu')">房间管理</button>
      </div>
    </aside>
  </main>
</template>
