<script setup lang="ts">
import { limits } from "./client";
import {
  Button as VanButton,
  Cell as VanCell,
  CellGroup as VanCellGroup,
  Loading as VanLoading,
  Switch as VanSwitch,
} from "vant";
import "vant/es/button/style/index.mjs";
import "vant/es/cell/style/index.mjs";
import "vant/es/cell-group/style/index.mjs";
import "vant/es/loading/style/index.mjs";
import "vant/es/switch/style/index.mjs";
import { ref, computed, watch } from "vue";
import {
  Eye,
  Share2,
  Castle,
  RefreshCw,
  Copy,
  ScrollText,
  Crown,
  Link2,
  ArrowRightLeft,
  UsersRound,
  LockKeyhole,
  UserRoundMinus,
  Pause,
  CircleStop,
  Play,
  ShieldCheck,
  KeyRound,
  UserRoundCog,
  Check,
  ArrowLeftRight,
} from "lucide-vue-next";

import {
  act,
  canInvite,
  occupied,
  vacant,
  seatRequest,
  connected,
  hide,
  table as t,
  host,
  busy,
  show,
  panel,
  name,
  toast,
} from "./client";
import Piece from "./Piece.vue";
import { dark, less, lakeTable } from "./ux";
import { sound, canListen } from "./audio";
import { primary } from "./ui";
import SecretField from "./SecretField.vue";
const emit = defineEmits<{
  leave: [];
  ask: [question: string, detail: string, kind: string, data?: object];
}>();
const text = ref(""),
  seats = ref<number[]>([]),
  qr = ref("");
const url = computed(
  () => location.origin + "/#join=" + (t.value?.Invite || ""),
);
const lobby = computed(() => t.value?.Phase === "lobby");
const canClose = computed(() => {
  const room = t.value;
  return (
    !!room &&
    host.value &&
    room.Control &&
    !room.Parked &&
    !room.Spectating &&
    !room.AdminPaused
  );
});
const canAbort = computed(
  () => canClose.value && !lobby.value && t.value?.Phase !== "result",
);
const roomStatus = computed(() => {
  const room = t.value;
  if (!room) return "";
  if (lobby.value) return room.Locked ? "等待开始 · 已锁房" : "等待开始";
  if (room.Phase === "result") return "已结算";
  const phases: Record<string, string> = {
    deal: "身份确认",
    propose: "队长组队",
    vote: "组队表决",
    mission: "任务执行",
    lady: "女神查验",
    read: "查验确认",
    early: "回合确认",
    kill: room.EarlyUsed ? "提前刺杀" : "终局刺杀",
  };
  const status = room.Paused ? "已暂停" : "游戏中";
  return phases[room.Phase] ? status + " · " + phases[room.Phase] : status;
});
// The server checks the room revision. Never silently confirm a newer snapshot.
watch(
  () => t.value?.Rev,
  () => {
    if (panel.value === "close" || panel.value === "abort") {
      const action = panel.value === "abort" ? "中止" : "解散";
      hide();
      if (!busy.value) toast("房间已更新，请重新确认" + action);
    }
  },
);
function confirmRoomAction() {
  const room = t.value;
  if (!room || busy.value || !connected.value) return;
  if (panel.value === "abort" && canAbort.value) {
    void act("abort");
  } else if (panel.value === "close" && canClose.value) {
    void act("close", { Code: room.Code.slice(-2) });
  }
}
const canJoin = computed(
  () =>
    lobby.value &&
    canInvite.value &&
    !t.value?.Locked &&
    occupied.value < (t.value?.Config.N ?? 0),
);
const failed = ref(false),
  retry = ref(0),
  copied = ref("");
const shareAvailable = typeof navigator.share === "function";
async function share() {
  if (!canJoin.value) return;
  try {
    await navigator.share({
      title: "阿瓦隆 · " + t.value!.Title,
      url: url.value,
    });
  } catch (e) {
    if ((e as Error).name !== "AbortError") await copy(url.value);
  }
}
watch(
  [panel, url, canJoin, retry],
  async ([p, link, allowed], _, cleanup) => {
    qr.value = "";
    failed.value = false;
    copied.value = "";
    if (p !== "invite" || !allowed) return;
    let valid = true;
    const timeout = setTimeout(() => {
      if (valid) failed.value = true;
    }, 4800);
    cleanup(() => {
      valid = false;
      clearTimeout(timeout);
    });
    try {
      const { default: QRCode } = await import("qrcode");
      const img = await QRCode.toDataURL(link, {
        width: 400,
        margin: 4,
        color: { dark: "#0d213b" },
      });
      if (valid) {
        failed.value = false;
        qr.value = img;
      }
    } catch {
      if (valid) failed.value = true;
    } finally {
      clearTimeout(timeout);
    }
  },
  { immediate: true },
);
const keys = {
  pass: "修改房间密码",
  transfer: "移交管理权",
  deputy: "设置副房主",
  swap: "调整座次",
  kick: "移除成员",
};
const instructions: Record<string, string> = {
  swap: "先选玩家，再选空位或另一名玩家。调整后全桌重新准备。",
  transfer: "选择一名在线玩家。对方接受后，你可从左上角返回大厅。",
  deputy: "房主持续离线达到接管时间后，副房主可以接管房间。",
  kick: "选中要移除的玩家。其他人需要重新准备。",
};
const ownMove = computed(() => panel.value === "swap" && !host.value);
const canSubmit = computed(
  () =>
    seats.value.length === (panel.value === "swap" && !ownMove.value ? 2 : 1) &&
    seats.value.every((n) => !inactive(n)),
);
function inactive(i: number) {
  const r = t.value;
  if (!r) return true;
  if (panel.value === "swap") {
    if (ownMove.value)
      return (
        i === r.Me ||
        (!vacant(i) && (!r.Members[i - 1].Online || !!seatRequest.value))
      );
    return (vacant(i) && !seats.value.length) || !!r.Members[i - 1]?.Left;
  }
  return (
    vacant(i) ||
    r.Me === i ||
    (["transfer", "deputy"].includes(panel.value) && !r.Members[i - 1].Online)
  );
}
function pick(n: number) {
  if (inactive(n)) return;
  if (panel.value === "swap" && !ownMove.value) {
    if (n === seats.value[0]) seats.value = [];
    else
      seats.value = seats.value.includes(n)
        ? seats.value.slice(0, 1)
        : [...seats.value.slice(0, 1), n];
  } else seats.value = seats.value.includes(n) ? [] : [n];
}
function confirmSeat(clear = false) {
  const [seat, other] = clear ? [0] : seats.value;
  const p = panel.value as keyof typeof keys;
  if (!clear && !canSubmit.value) return;
  if (ownMove.value) {
    if (vacant(seat)) void act("move", { Seat: seat });
    else void act("inviteSwap", { Seat: seat });
    return;
  }
  if (p === "swap" && vacant(other)) {
    emit(
      "ask",
      "将 " + name(seat) + " 移至 " + other + " 号空位？",
      "其余座次不变，全桌需要重新准备。",
      "swap",
      { Seat: seat, Other: other },
    );
    return;
  }
  const title = clear
    ? p === "transfer"
      ? "撤回房主移交"
      : "取消副房主"
    : p === "swap"
      ? "互换 " + name(seat) + " 和 " + name(other)
      : keys[p] + " · " + name(seat);
  const details: Record<string, string> = {
    swap: "互换后，全桌需要重新准备。",
    kick: "这名玩家将返回大厅，其他人需要重新准备。",
    transfer: clear
      ? "对方将无法再接受这次移交。"
      : "对方接受后才会移交房主权限。",
    deputy: clear ? "原副房主将无法再接管房间。" : instructions.deputy,
  };
  emit("ask", title + "？", details[p], p === "transfer" ? "offer" : p, {
    Seat: seat,
    Other: other,
  });
}
async function copy(s: string) {
  try {
    await navigator.clipboard.writeText(s);
    copied.value = s;
    toast("已复制");
  } catch {
    toast("请长按文字复制");
  }
}
</script>
<template>
  <div class="stack" v-if="t">
    <section v-if="panel === 'depart' && host && t.Control" class="departure">
      <Crown :size="30" />
      <h3>{{ t.Title }} · {{ occupied }} / {{ t.Config.N }} 人</h3>
      <p>
        {{
          lobby
            ? t.Locked
              ? "房间保持锁定，回桌后可解锁。"
              : occupied === t.Config.N
                ? "座位已满，回桌后可发牌。"
                : "朋友仍可凭密码入座，回桌后才能发牌。"
            : "座位暂留。所有玩家离线约 " +
              limits.Recycle +
              " 分钟后，房间和复盘可能被清理。"
        }}
      </p>
      <p v-if="t.Offer">离开将取消待接受的房主移交。</p>
      <div class="moon-actions">
        <button class="moon-plain" @click="hide">留在圆桌</button>
        <button
          class="moon-gold"
          :disabled="busy || !connected"
          @click="act('park')"
        >
          <Castle :size="16" />保留房间并返回
        </button>
      </div>
      <div class="moon-actions alternatives">
        <button v-if="occupied > 1" @click="show('transfer')">移交房主</button>
        <button class="rose" @click="show('close')">解散房间</button>
      </div>
    </section>
    <template v-else-if="panel === 'menu'">
      <van-cell-group inset>
        <van-cell
          v-if="canListen"
          title="语音主持"
          is-link
          :value="sound.enabled ? '已开启' : '静音'"
          @click="show('audio')"
        />
        <van-cell
          v-if="lobby && t.Control"
          title="调整座次"
          is-link
          @click="show('swap')"
        >
          <template #icon
            ><ArrowRightLeft class="ocean mr-3" :size="19"
          /></template>
        </van-cell>
        <van-cell
          title="湖光圆桌"
          label="关闭后使用月夜桌面，仅影响本机"
          center
        >
          <van-switch v-model="lakeTable" aria-label="湖光圆桌" size="25" />
        </van-cell>
        <van-cell title="深色模式" center
          ><van-switch v-model="dark" aria-label="深色模式" size="25"
        /></van-cell>
        <van-cell title="减少动态效果" center
          ><van-switch v-model="less" aria-label="减少动态效果" size="25"
        /></van-cell>
      </van-cell-group>
      <van-cell-group inset>
        <van-cell
          title="房间号"
          center
          :value="t.Code"
          clickable
          @click="copy(t.Code)"
          ><template #right-icon
            ><Copy :size="16" class="ocean ml-2" /></template
        ></van-cell>
        <van-cell title="本桌规则" is-link @click="show('rules')"
          ><template #icon
            ><ScrollText class="ocean mr-3" :size="19" /></template
        ></van-cell>
        <van-cell
          v-if="host && t.Control"
          title="上帝观战"
          :value="(t.Spectators?.length || 0) + ' / ' + limits.Watchers"
          is-link
          @click="show('spectators')"
          ><template #icon><Eye :size="19" class="ocean mr-3" /></template
        ></van-cell>
        <van-cell
          v-else-if="t.Spectators?.length"
          title="上帝观战"
          :value="t.Spectators.map((p) => p.Name).join('、')"
          value-class="readable"
        />
        <van-cell title="房主" :value="name(t.Host)"
          ><template #icon><Crown class="text-gold mr-3" :size="19" /></template
        ></van-cell>
        <van-cell v-if="t.Deputy" title="副房主" :value="name(t.Deputy)" />
        <van-cell
          v-else-if="host && lobby && occupied > 1"
          title="指定副房主"
          :label="'房主离线约 ' + limits.Inherit + ' 秒后，副手可接任管理'"
          is-link
          @click="show('deputy')"
        />
      </van-cell-group>
      <p class="small-text px-2" v-if="t.Notice">{{ t.Notice }}</p>
      <p v-if="!t.Control" class="small-text">
        请先在此页接管圆桌，再进行管理。
      </p>
      <template v-else-if="host">
        <van-cell-group inset>
          <van-cell
            v-if="canInvite"
            title="邀请与二维码"
            is-link
            @click="show('invite')"
            ><template #icon><Link2 :size="19" class="ocean mr-3" /></template
          ></van-cell>
          <template v-if="lobby">
            <van-cell
              title="人数与角色"
              :value="t.Config.N + ' 人局'"
              is-link
              @click="show('config')"
              ><template #icon
                ><UsersRound :size="19" class="ocean mr-3" /></template
            ></van-cell>
            <van-cell title="锁定房间" center
              ><template #icon
                ><LockKeyhole :size="19" class="ocean mr-3" /></template
              ><van-switch
                :model-value="t.Locked"
                size="25"
                aria-label="锁定房间"
                :loading="busy"
                @update:model-value="(v: boolean) => act('lock', { Value: v })"
            /></van-cell>
            <van-cell title="移除成员" is-link @click="show('kick')"
              ><template #icon
                ><UserRoundMinus :size="19" class="rose mr-3" /></template
            ></van-cell>
          </template>
          <template v-else-if="t.Phase !== 'result'">
            <van-cell
              v-if="!t.AdminPaused"
              :title="t.Paused ? '恢复对局' : '暂停对局'"
              is-link
              @click="act('pause', { Value: !t.Paused })"
              ><template #icon
                ><component
                  :is="t.Paused ? Play : Pause"
                  class="ocean mr-3"
                  :size="19" /></template
            ></van-cell>
            <van-cell
              v-if="canAbort"
              title="中止本局"
              label="保留房间，返回等候室"
              aria-label="中止本局"
              is-link
              @click="show('abort')"
              ><template #icon
                ><CircleStop :size="19" class="rose mr-3" /></template
            ></van-cell> </template
        ></van-cell-group>
        <van-cell-group inset>
          <van-cell
            v-for="(icon, k) in {
              pass: KeyRound,
              transfer: UserRoundCog,
              deputy: ShieldCheck,
            }"
            :key="k"
            :title="keys[k]"
            is-link
            @click="show(k)"
            ><template #icon
              ><component :is="icon" :size="19" class="ocean mr-3" /></template
          ></van-cell>
        </van-cell-group>
        <van-button
          v-if="t.Phase === 'result'"
          plain
          class="subaction self-center"
          @click="emit('leave')"
          >离开或移交</van-button
        >
        <van-button
          v-if="canClose"
          type="danger"
          plain
          class="subaction self-center"
          @click="show('close')"
          >永久解散房间</van-button
        >
      </template>
      <van-button
        v-else-if="lobby || t.Phase === 'result'"
        plain
        class="subaction self-center"
        @click="emit('leave')"
        >离开房间</van-button
      >
    </template>
    <section v-else-if="panel === 'invite'" class="invitation-card">
      <template v-if="canInvite">
        <h3>{{ t.Title }}</h3>
        <p v-if="lobby" aria-live="polite">
          已入座 {{ occupied }} / {{ t.Config.N }}
        </p>
        <template v-if="canJoin">
          <div class="qrMedallion">
            <img
              v-if="qr && !failed"
              :src="qr"
              alt="房间邀请二维码"
              @error="failed = true"
            />
            <button v-else-if="failed" @click="retry++">
              <RefreshCw :size="18" />重试二维码
            </button>
            <van-loading v-else color="#183251">正在制卡</van-loading>
          </div>
          <button class="codeCopy" @click="copy(t.Code)">
            房号 {{ t.Code }}
            <component :is="copied === t.Code ? Check : Copy" :size="16" />
          </button>
          <p>
            {{
              t.DefaultPassword
                ? "扫码后可用默认密码入座。"
                : "扫码后验证房间密码，密码请单独告知。"
            }}
          </p>
          <div class="moon-actions">
            <button class="moon-gold" @click="copy(url)">
              <component :is="copied === url ? Check : Link2" :size="16" />{{
                copied === url ? "链接已复制" : "复制邀请链接"
              }}
            </button>
            <button class="moon-plain" v-if="shareAvailable" @click="share">
              <Share2 :size="16" />分享
            </button>
          </div>
          <details>
            <summary>查看链接 · 可长按复制</summary>
            <p class="readable select-all">{{ url }}</p>
          </details>
        </template>
        <template v-else>
          <LockKeyhole :size="32" class="mx-auto" />
          <h3>
            {{
              !lobby
                ? t.Phase === "result"
                  ? "本局已结算"
                  : "对局进行中"
                : t.Locked
                  ? "房间已锁定"
                  : "座位已满"
            }}
          </h3>
          <p>当前不能加入新玩家，原玩家可在大厅确认换机。</p>
          <div class="moon-actions">
            <button
              v-if="lobby && t.Locked"
              class="moon-gold"
              :disabled="busy"
              @click="act('lock', { Value: false })"
            >
              解除锁定
            </button>
            <button class="moon-plain" @click="show('spectators')">
              <Eye :size="16" />上帝观战
            </button>
          </div>
        </template>
        <button
          class="changeInvite"
          @click="
            emit(
              'ask',
              '更换房号与邀请？',
              '旧链接和房号立即失效，已入座玩家保留。',
              'rotate',
            )
          "
        >
          更换邀请
        </button>
      </template>
      <template v-else>
        <p>房间权限已变化，请返回圆桌核对。</p>
        <button class="moon-plain" @click="hide">回到圆桌</button>
      </template>
    </section>
    <template v-else-if="panel in instructions">
      <div class="stack surface p-3" v-if="panel === 'swap' && seatRequest">
        <p class="readable">
          {{
            seatRequest.To === t.Me
              ? name(seatRequest.From) + " 想与你换座"
              : "等待 " + name(seatRequest.To) + " 回应"
          }}
        </p>
        <p class="small-text">邀请有效期 60 秒。双方同意后全桌重新准备。</p>
        <div class="row justify-center gap-3">
          <van-button
            round
            size="normal"
            :disabled="busy"
            @click="act('replySwap', { Key: seatRequest.ID, Value: false })"
            >{{ seatRequest.To === t.Me ? "婉拒" : "撤回邀请" }}</van-button
          >
          <van-button
            round
            size="normal"
            :color="primary"
            v-if="seatRequest.To === t.Me"
            :disabled="busy"
            @click="act('replySwap', { Key: seatRequest.ID, Value: true })"
            >同意换座</van-button
          >
        </div>
      </div>
      <p class="small-text" v-if="ownMove">
        你在 {{ t.Me }} 号。换到空位只需你重新准备，选择在线玩家可邀请互换。
      </p>
      <p class="small-text" v-else>{{ instructions[panel] }}</p>
      <div class="surface p-3">
        <div class="grid grid-cols-4 gap-x-2 gap-y-3">
          <button
            v-for="(_, i) in panel === 'swap' ? t.Config.N : t.Members.length"
            :key="i"
            :disabled="inactive(i + 1)"
            :aria-pressed="seats.includes(i + 1)"
            :aria-label="name(i + 1)"
            @click="pick(i + 1)"
            class="press min-w-0 text-sm py-3 px-1 grid justify-items-center gap-2 rounded-4 disabled:opacity-40"
            :class="
              seats.includes(i + 1)
                ? 'bg-[#e7efff] text-blueberry ring-2 ring-blueberry'
                : ''
            "
          >
            <span class="relative w-12 h-12 rounded-full"
              ><Piece
                :n="i + 1"
                :empty="vacant(i + 1)"
                size="48px"
                :selected="seats.includes(i + 1)" /><Check
                v-if="seats.includes(i + 1)"
                :size="18"
                class="absolute bottom-0 -right-1 bg-blueberry text-white rounded-full p-0.5"
            /></span>
            <span class="truncate w-full">{{
              vacant(i + 1) ? "空位" : i + 1 === t.Me ? "我" : t.Members[i].Name
            }}</span>
          </button>
        </div>
      </div>
      <div
        v-if="panel === 'swap' && !ownMove"
        class="row justify-center text-sm font-semibold readable"
      >
        <span>{{
          seats[0] ? name(seats[0]) : "选择第一位"
        }}</span><ArrowLeftRight class="ocean" :size="18" /><span>{{
          seats[1] ? name(seats[1]) : "选择第二位"
        }}</span>
      </div>
      <van-button
        :color="primary"
        class="commit"
        :disabled="!canSubmit"
        @click="confirmSeat()"
        >{{
          ownMove
            ? seats.length
              ? vacant(seats[0])
                ? "移至 " + seats[0] + " 号"
                : "邀请 " + seats[0] + " 号换座"
              : "选择座位"
            : keys[panel as keyof typeof keys]
        }}</van-button
      >
      <van-button
        v-if="
          (panel === 'deputy' && t.Deputy) || (panel === 'transfer' && t.Offer)
        "
        plain
        class="subaction self-center"
        @click="confirmSeat(true)"
        >{{ panel === "transfer" ? "撤回移交" : "取消副房主" }}</van-button
      >
    </template>
    <template
      v-else-if="
        (panel === 'abort' && canAbort) || (panel === 'close' && canClose)
      "
    >
      <section
        class="surface p-4 stack"
        :aria-label="panel === 'abort' ? '待中止对局' : '待解散房间'"
      >
        <h3 class="book-title text-lg readable">{{ t.Title }}</h3>
        <dl class="stack text-sm">
          <div class="apart">
            <dt class="muted">房号</dt>
            <dd class="font-mono text-base font-bold tracking-wider">
              {{ t.Code }}
            </dd>
          </div>
          <div class="apart">
            <dt class="muted">房间人数</dt>
            <dd>
              {{ t.Members.filter((m) => !m.Left && !m.Vacant).length }} 名玩家
              · {{ t.Spectators?.length ?? 0 }} 名观战者
            </dd>
          </div>
          <div class="apart">
            <dt class="muted">游戏状态</dt>
            <dd class="ocean font-semibold">
              {{ roomStatus }}
            </dd>
          </div>
        </dl>
      </section>
      <p v-if="panel === 'abort'" class="text-sm leading-6 px-1">
        <strong class="rose">本局将立即中止，不亮牌、不计胜负。</strong>
        全员返回锁定的等候室，保留房号、座位和设置。重新准备后即可开局。
      </p>
      <p v-else class="rose text-sm leading-6 px-1">
        <strong v-if="!lobby && t.Phase !== 'result'"
          >本局将立即结束，不计胜负。</strong
        >
        所有人将返回大厅，房号和邀请永久失效。解散后无法恢复。
      </p>
      <div class="grid grid-cols-2 gap-3">
        <van-button round :disabled="busy" @click="hide">取消</van-button>
        <van-button
          round
          type="danger"
          :disabled="!connected || busy"
          :loading="busy"
          :loading-text="panel === 'abort' ? '中止中' : '解散中'"
          @click="confirmRoomAction"
          >{{ panel === "abort" ? "确认中止" : "确认解散" }}</van-button
        >
      </div>
    </template>
    <template v-else-if="panel === 'pass'">
      <van-cell-group inset>
        <SecretField
          label="新密码"
          placeholder="输入新的房间密码"
          v-model="text"
        />
      </van-cell-group>
      <van-button
        class="commit"
        :color="primary"
        :loading="busy"
        loading-text="保存中"
        :disabled="!text.trim()"
        @click="act('pass', { Pass: text })"
        >保存</van-button
      >
    </template>
  </div>
</template>
