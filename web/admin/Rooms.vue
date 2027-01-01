<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  ArrowLeft,
  ChevronRight,
  TriangleAlert,
  Search,
  ShieldCheck,
} from "lucide-vue-next";
import {
  api,
  phase,
  roomPreview,
  time,
  age,
  operate,
  pending,
  revision,
  tell,
  errorText,
  type Point,
  type Room,
  type Result,
} from "./api";
import Trends from "./Trends.vue";
const props = defineProps<{
  rooms: Room[];
  initial: string;
  live: boolean;
  points: Point[];
}>();
const id = ref(props.initial),
  search = ref(""),
  filter = ref(""),
  draft = ref(""),
  lock = ref(false),
  marked = ref<string[]>([]),
  results = ref<Result["Results"]>(),
  order = ref("recent"),
  cutoff = ref("");
const history = ref<
  {
    code: string;
    kind: string;
    created: string;
    seats: number;
    watchers: number;
  }[]
>([]);
const r = computed(() => props.rooms.find((x) => x.ID === id.value));
const list = computed(() =>
  props.rooms
    .filter(
      (x) =>
        (!props.live || x.Live) &&
        [x.Title, x.Code, x.Owner]
          .join(" ")
          .toLowerCase()
          .includes(search.value.trim().toLowerCase()) &&
        (!filter.value ||
          filter.value === x.Phase ||
          (filter.value === "live" && x.Live) ||
          (filter.value === "alerts" && x.Alerts.length) ||
          (filter.value === "pause" && x.Paused) ||
          (filter.value === "offline" && !x.Online)) &&
        (filter.value !== "result" ||
          !cutoff.value ||
          +new Date(x.Changed) < +new Date(cutoff.value)),
    )
    .sort((a, b) =>
      order.value === "online"
        ? b.Online - a.Online
        : order.value === "old"
          ? +new Date(a.Changed) - +new Date(b.Changed)
          : 0,
    ),
);
// Resolve selections from the latest dashboard, then freeze the data displayed
// at confirmation time. A later change is rejected by the server's Rev check.
const selected = computed(() =>
  list.value.filter((x) => marked.value.includes(x.ID)),
);
watch([filter, search, cutoff], () => {
  marked.value = [];
  results.value = undefined;
});
watch([filter, revision], async () => {
  if (filter.value === "closed")
    try {
      history.value = await api("rooms/closed");
    } catch (e) {
      tell(errorText(e));
    }
});
watch(
  r,
  (x, old) => {
    if (!x && old) {
      id.value = "";
      tell("房间已关闭或已移除");
    }
    if (old?.ID !== x?.ID) {
      draft.value = x?.Title || "";
      lock.value = false;
      window.scrollTo(0, 0);
    }
  },
  { immediate: true },
);
function change(
  action: string,
  title: string,
  extra: Record<string, unknown>,
  danger: boolean,
  detail: string,
) {
  const x = r.value!;
  pending.value = {
    path: "rooms/" + x.ID + "/" + action,
    title,
    rooms: [roomPreview(x)],
    fields: { ...extra, Rev: x.Rev, Code: x.Code },
    danger,
    detail,
    secret: action === "reset-password" ? "新房间密码" : undefined,
  };
}
function closeRooms(single?: Room) {
  const rooms = single ? [single] : selected.value;
  if (!rooms.length) return;
  const previews = rooms.map(roomPreview);
  const live = rooms.filter((x) => x.Live).length;
  const total = previews.reduce((sum, x) => sum + x.players + x.watchers, 0);
  pending.value = {
    path: single ? "rooms/" + single.ID + "/close" : "rooms/batch-close",
    title: single ? "强制解散" : "批量解散",
    danger: true,
    rooms: previews,
    detail:
      (single ? "" : `共 ${rooms.length} 间房，${total} 人。`) +
      (live ? `将立即终止 ${live} 场对局。\n` : "") +
      "所有人将退出，房号作废，无法恢复。",
    fields: single
      ? { Code: single.Code, Rev: single.Rev, Value: single.Live }
      : {
          Rooms: rooms.map(({ ID, Code, Rev }) => ({ ID, Code, Rev })),
          Value: live > 0,
          Text: String(rooms.length),
        },
    after: (o) => {
      results.value = o.Results;
      marked.value = [];
    },
  };
}
const kinds: Record<string, string> = {
  idle: "离线回收",
  host: "房主解散",
  admin: "管理员解散",
};
</script>
<template>
  <template v-if="!r">
    <Trends v-if="live" :points="points" />
    <section class="paper">
      <div class="filters">
        <label class="search"
          ><Search /><input
            aria-label="搜索房间"
            v-model="search"
            placeholder="房间号、房名或房主"
        /></label>
        <select aria-label="房间状态" v-model="filter">
          <option value="">全部状态</option>
          <option v-if="!live" value="lobby">等待开始</option>
          <option v-if="!live" value="live">游戏中</option>
          <option value="pause">已暂停</option>
          <option value="alerts">异常房间</option>
          <option value="offline">全员离线</option>
          <option v-if="!live" value="result">已结算</option>
          <option v-if="!live" value="closed">关闭记录</option>
        </select>
        <select
          aria-label="房间排序"
          v-if="filter !== 'closed'"
          v-model="order"
        >
          <option value="recent">最近活动</option>
          <option value="old">最久未活动</option>
          <option value="online">在线人数</option>
        </select>
        <label v-if="filter === 'result'"
          >截止时间<input type="datetime-local" v-model="cutoff"
        /></label>
      </div>
      <template v-if="filter === 'closed'">
        <div
          v-for="x in history.filter((x) =>
            x.code.includes(search.toUpperCase()),
          )"
          class="line"
        >
          <span
            >{{ x.code }}<small>{{ time(x.created) }}</small></span
          >{{ kinds[x.kind] }} · {{ x.seats }} 玩家 / {{ x.watchers }} 观战
        </div>
        <p v-if="!history.length" class="empty">近 30 天没有关闭记录</p>
      </template>
      <template v-else>
        <div class="split wrap">
          <h2>
            房间列表 <small>{{ list.length }}</small>
          </h2>
          <div class="actions" v-if="operate">
            <button
              @click="
                marked = selected.length
                  ? []
                  : list.filter((x) => !x.Live).map((x) => x.ID)
              "
              :disabled="!selected.length && !list.some((x) => !x.Live)"
            >
              {{
                selected.length ? "取消选择" : "选择非游戏房间"
              }}</button><button
              class="red"
              :disabled="!selected.length"
              @click="closeRooms()"
            >
              批量解散 ({{ selected.length }})
            </button>
          </div>
        </div>
        <div v-if="results" class="summary">
          批量处理结果
          <p v-for="x in results">
            {{ x.Code }} · {{ x.OK ? "已解散" : x.Error }}
          </p>
        </div>
        <div class="roomline heading desktop">
          <span>房间 / 房号</span><span>房主</span><span>当前阶段</span
          ><span>在线 / 入座</span><span>最近活动</span><span />
        </div>
        <div class="selectrow" v-for="x in list" :key="x.ID">
          <input
            v-if="operate"
            type="checkbox"
            :aria-label="'选择 ' + x.Code"
            v-model="marked"
            :value="x.ID"
          />
          <button class="roomline" @click="id = x.ID">
            <span
              >{{ x.Title }}<small>{{ x.Code }}</small></span
            ><span class="desktop">{{ x.Owner }}</span
            ><span
              ><span class="status" :class="{ gold: x.Paused }">{{
                phase(x)
              }}</span
              ><small class="red" v-if="x.Alerts.length">{{
                x.Alerts[0]
              }}</small></span
            ><span
              >{{ x.Online }} / {{ x.Occupied ?? x.Seats.length
              }}<small>{{ x.Watch.length }} 观战</small></span
            ><small class="desktop">{{ age(x.Changed) }}</small
            ><ChevronRight />
          </button>
        </div>
        <p v-if="!list.length" class="empty">没有符合条件的房间</p>
      </template>
    </section></template
  >
  <template v-else>
    <button class="link" @click="id = ''"><ArrowLeft />返回列表</button>
    <section class="paper">
      <div class="split wrap">
        <h2>{{ r.Title }} · {{ r.Code }}</h2>
        <span class="status" :class="{ gold: r.Paused }">{{ phase(r) }}</span>
      </div>
      <div class="facts">
        <div>
          房主<b>{{ r.Owner }}</b>
        </div>
        <div>
          在线 / 入座 / 容量<b
            >{{ r.Online }} / {{ r.Occupied ?? r.Seats.length }} / {{ r.N }}</b
          >
        </div>
        <div>
          进度<b>{{ r.Game }} 局 · 任务 {{ r.Quest }}</b>
        </div>
        <div>
          入座状态<b>{{ r.Locked ? "已锁定" : "开放" }}</b>
        </div>
        <div>
          最近活动<b>{{ age(r.Changed) }}</b>
        </div>
        <div v-if="r.Paused">
          暂停时间<b>{{ age(r.PausedAt) }}</b>
        </div>
      </div>
      <div v-if="r.Alerts.length" class="summary warn">
        <TriangleAlert /> {{ r.Alerts.join(" · ") }}
      </div>
      <div class="actions" v-if="operate">
        <button
          v-if="r.Live"
          class="primary"
          @click="
            change(
              r.Paused ? 'resume' : 'pause',
              r.Paused ? '恢复对局' : '暂停对局',
              {},
              false,
              r.Paused
                ? '玩家将从当前阶段继续游戏。'
                : '保留当前进度，暂停后只能由管理员恢复。',
            )
          "
        >
          {{ r.Paused ? "恢复对局" : "暂停对局" }}
        </button>
        <button
          v-if="r.Phase === 'lobby'"
          @click="
            change(
              'lock',
              r.Locked ? '解除锁房' : '锁定房间',
              { Value: !r.Locked },
              false,
              r.Locked
                ? '新玩家可以加入空余席位。'
                : '阻止新玩家入座，已入座玩家不受影响。',
            )
          "
        >
          {{ r.Locked ? "解除锁房" : "锁定房间" }}
        </button>
        <button
          @click="
            change(
              'rotate',
              '更换房号',
              {},
              true,
              '原房号、旧邀请、观战码和未确认的换机请求将失效。保留当前席位和进度。',
            )
          "
        >
          更换房号
        </button>
        <button
          @click="
            change(
              'reset-password',
              '重置房间密码',
              { Value: lock },
              true,
              (lock ? '同时锁房并更换房号，旧邀请失效。' : '') +
                '保留原有席位，观战码和未确认的换机请求失效。',
            )
          "
        >
          重置房间密码
        </button>
        <label class="check"
          ><input type="checkbox" v-model="lock" />改密时锁房并换号</label
        >
      </div>
      <div class="inline" v-if="operate">
        <input
          v-model="draft"
          aria-label="房间名"
          placeholder="新房间名"
        /><button
          :disabled="draft === r.Title"
          @click="
            change(
              'title',
              '修改房名',
              { Text: draft },
              false,
              '新房名 · ' + draft,
            )
          "
        >
          修改房名
        </button>
      </div>
    </section>
    <div class="columns">
      <section class="paper">
        <h2>玩家席位</h2>
        <div class="line wrap" v-for="(s, i) in r.Seats" v-show="!s.Vacant">
          <span
            >{{ i + 1 }} 号 · {{ s.Name }}
            {{ i + 1 === r.Host ? "♛ 房主" : i + 1 === r.Deputy ? "副房主" : ""
            }}<small
              >{{ s.Left ? "已退出" : s.Online ? "在线" : "离线" }} ·
              {{ age(s.Seen) }}</small
            ></span
          >
          <template v-if="operate && i + 1 !== r.Host && !s.Left"
            ><button
              class="link"
              v-if="s.Online"
              @click="
                change(
                  'transfer',
                  '移交房主',
                  { Seat: i + 1 },
                  true,
                  '新房主 · ' +
                    (i + 1) +
                    ' 号 ' +
                    s.Name +
                    '。观战码和未确认的换机请求将失效。',
                )
              "
            >
              移交房主</button
            ><button
              class="link red"
              v-if="!r.Live"
              @click="
                change(
                  'kick',
                  '移除玩家',
                  { Seat: i + 1 },
                  true,
                  '将移除 ' + (i + 1) + ' 号玩家 · ' + s.Name,
                )
              "
            >
              移除
            </button></template
          >
        </div>
      </section>
      <section class="paper">
        <h2>观战管理 · {{ r.Watch.length }}</h2>
        <div class="line" v-for="(s, i) in r.Watch">
          <span
            >{{ s.Name }}<small>{{ s.Online ? "在线" : "离线" }}</small></span
          ><button
            v-if="operate"
            @click="
              change(
                'remove-spectator',
                '移除观战者',
                { Seat: i + 1 },
                true,
                '将移除观战者 · ' + s.Name + '，现有观战码将失效。',
              )
            "
          >
            移除
          </button>
        </div>
        <div class="actions" v-if="operate">
          <button
            @click="
              change(
                'watch',
                r.WatchEnabled ? '关闭观战' : '开启观战',
                { Value: !r.WatchEnabled },
                r.WatchEnabled,
                r.WatchEnabled
                  ? '将移除全部观战者，并作废观战码。'
                  : '房主可以生成观战码并邀请观战者。',
              )
            "
          >
            {{ r.WatchEnabled ? "关闭观战" : "开启观战" }}</button><button
            v-if="r.WatchEnabled"
            @click="
              change(
                'revoke-watch',
                '撤销观战码',
                {},
                false,
                '现有观战码将失效，已加入的观战者可以继续观战。',
              )
            "
          >
            撤销观战码
          </button>
        </div>
      </section>
    </div>
    <section class="paper dangerZone" v-if="operate">
      <h2><ShieldCheck />结束游戏</h2>
      <div class="actions">
        <button
          v-if="r.Paused"
          @click="
            change(
              'abort',
              '中止本局',
              {},
              true,
              '本局不计胜负，保留玩家并返回锁定等候室。',
            )
          "
        >
          中止本局
        </button>
        <button class="danger" @click="closeRooms(r)">强制解散房间</button>
      </div>
    </section>
  </template>
</template>
