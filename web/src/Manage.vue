<script setup lang="ts">
import { ref, computed, watch } from "vue";
import {
  Eye,
  Copy,
  UserRound,
  ScrollText,
  Crown,
  Link2,
  ArrowRightLeft,
  UsersRound,
  LockKeyhole,
  UserRoundMinus,
  Pause,
  Play,
  ShieldCheck,
  KeyRound,
  Smartphone,
  UserRoundCog,
  Check,
  ArrowLeftRight,
} from "lucide-vue-next";
import QRCode from "qrcode";
import {
  act,
  table as t,
  host,
  busy,
  show,
  panel,
  name,
  toast,
} from "./client";
import Piece from "./Piece.vue";
import { dark, less } from "./ux";
import { sound } from "./audio";
import { primary } from "./ui";
import SecretField from "./SecretField.vue";
const emit = defineEmits<{
  ask: [question: string, detail: string, kind: string, data?: object];
}>();
const text = ref(""),
  seats = ref<number[]>([]),
  qr = ref("");
const url = computed(
  () => location.origin + "/#join=" + (t.value?.Invite || ""),
);
watch(
  [panel, url],
  async ([p, link]) => {
    if (p === "invite" && t.value?.Invite) {
      const img = await QRCode.toDataURL(link, {
        width: 360,
        margin: 2,
        color: { dark: "#18294d" },
      });
      if (link === url.value && panel.value === p) qr.value = img;
    }
  },
  { immediate: true },
);
const watchExpired = ref(false);
watch(
  () => t.value?.WatchCode,
  () => {
    watchExpired.value = false;
  },
);
const lobby = computed(() => t.value?.Phase === "lobby");
const keys = {
  pass: "修改房间密码",
  approve: "当面找回原座",
  transfer: "移交管理权",
  deputy: "设置副房主",
  swap: "调整座次",
  kick: "移除成员",
};
const instructions: Record<string, string> = {
  swap: "点选两名玩家。交换后所有人需要重新准备。",
  transfer: "选择一名在线玩家，对方接受后成为新房主。",
  deputy: "房主离线满两分钟后，副房主可以接管房间。",
  kick: "选中要移除的玩家。其他人需要重新准备。",
  approve: "当面核对玩家身份与座号，再输入新设备上的展示码。",
};
const canSubmit = computed(
  () =>
    seats.value.length === (panel.value === "swap" ? 2 : 1) &&
    (panel.value !== "approve" || text.value.length === 6),
);
function inactive(i: number) {
  if (!t.value) return true;
  if (panel.value === "swap") return false;
  return (
    t.value.Me === i ||
    (["transfer", "deputy"].includes(panel.value) &&
      !t.value.Members[i - 1].Online)
  );
}
function pick(n: number) {
  if (seats.value.includes(n)) seats.value = seats.value.filter((v) => v !== n);
  else if (panel.value === "swap") seats.value = [...seats.value.slice(-1), n];
  else seats.value = [n];
}
function confirmSeat(clear = false) {
  const [seat, other] = clear ? [0] : seats.value;
  const p = panel.value as keyof typeof keys;
  const title = clear
    ? "取消指定"
    : p === "swap"
      ? "互换 " + name(seat) + " 和 " + name(other)
      : keys[p] + " · " + name(seat);
  emit(
    "ask",
    title + "？",
    p === "approve"
      ? "原设备将立即退出，已投的票随席位保留。"
      : instructions[p],
    p === "transfer" ? "offer" : p,
    { Seat: seat, Other: other, Code: text.value },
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
</script>
<template>
  <div class="stack" v-if="t">
    <template v-if="panel === 'menu'">
      <van-cell-group inset>
        <van-cell
          title="语音主持"
          is-link
          :value="sound.enabled ? sound.mode : '静音'"
          @click="show('audio')"
        />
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
          v-if="lobby && t.Control"
          title="修改昵称"
          :value="t.Members[t.Me - 1].Name"
          is-link
          @click="show('rename')"
          ><template #icon><UserRound class="ocean mr-3" :size="19" /></template
        ></van-cell>
        <van-cell
          v-if="host && t.Control"
          title="上帝观战"
          :value="(t.Spectators?.length || 0) + ' / 2'"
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
      </van-cell-group>
      <p class="small-text px-2" v-if="t.Notice">{{ t.Notice }}</p>
      <p v-if="!t.Control" class="small-text">
        请先在桌面接管本页，再进行管理。
      </p>
      <template v-else-if="host">
        <van-cell-group inset>
          <van-cell title="邀请与二维码" is-link @click="show('invite')"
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
            <van-cell title="调整座次" is-link @click="show('swap')"
              ><template #icon
                ><ArrowRightLeft :size="19" class="ocean mr-3" /></template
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
              title="中止本局"
              is-link
              @click="
                emit(
                  'ask',
                  '中止本局？',
                  '本局不计胜负、不亮牌，返回已锁定的等候室。',
                  'abort',
                )
              "
            /> </template
        ></van-cell-group>
        <van-cell-group inset>
          <van-cell
            v-for="(icon, k) in {
              pass: KeyRound,
              approve: Smartphone,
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
          type="danger"
          plain
          class="subaction self-center"
          @click="show('close')"
          >永久解散房间</van-button
        >
      </template>
      <van-button
        v-else
        type="danger"
        plain
        class="subaction self-center"
        @click="
          emit(
            'ask',
            '确认退出房间？',
            '重进要填写昵称和密码。局中原席冻结，须请房主核对身份后找回。',
            'leave',
          )
        "
        >退出房间</van-button
      >
    </template>
    <template v-else-if="panel === 'spectators' && host && t.Control">
      <div class="surface p-4 stack">
        <div class="apart">
          <b class="row"><Eye class="ocean" :size="18" />只读观战</b
          ><span class="small-text">{{ t.Spectators?.length || 0 }} / 2</span>
        </div>
        <p class="sidenote">
          上帝可查看全部身份、当前阵营和公开进度，不占玩家席位，不能参与游戏。请只邀请身边的朋友。
        </p>
        <div
          v-for="p in t.Spectators"
          :key="p.Name"
          class="apart border-t hair pt-2"
        >
          <div class="min-w-0 readable">
            {{ p.Name }}
            <span class="small-text">{{ p.Online ? "在线" : "离线" }}</span>
          </div>
          <button
            class="tap rose shrink-0"
            @click="
              emit(
                'ask',
                '移除观战者？',
                p.Name + ' 将立即退出观战。',
                'removeSpectator',
                { Name: p.Name },
              )
            "
          >
            移除
          </button>
        </div>
      </div>
      <div
        v-if="(t.Spectators?.length || 0) < 2"
        class="surface p-4 stack text-center"
      >
        <b>房号 {{ t.Code }}</b>
        <p class="sidenote">
          朋友在「加入房间」页点「上帝观战」，输入昵称、房号、房间密码和观战码。每个码限一人，两分钟有效。
        </p>
        <template v-if="t.WatchCode && !watchExpired">
          <button
            class="row mx-auto ocean font-bold text-2xl tracking-[.14em]"
            @click="copy(t.WatchCode)"
          >
            {{ t.WatchCode }}<Copy :size="17" />
          </button>
          <van-count-down
            :time="Math.max(0, (t.WatchUntil || 0) * 1000 - Date.now())"
            format="mm:ss 后失效"
            @finish="watchExpired = true"
          />
          <button
            class="tap mx-auto"
            @click="act('watchCode', { Value: false })"
          >
            撤销观战码
          </button>
        </template>
        <van-button
          v-else
          class="subaction self-center"
          :color="primary"
          :loading="busy"
          @click="act('watchCode', { Value: true })"
          >生成观战码</van-button
        >
      </div>
    </template>
    <template v-else-if="panel === 'invite' && host && t.Control">
      <div class="surface py-5 text-center">
        <div
          v-if="lobby"
          class="ocean text-sm font-medium mb-2"
          aria-live="polite"
        >
          已入座 {{ t.Members.length }} / {{ t.Config.N }}
        </div>
        <img
          v-if="qr"
          class="mx-auto w-52 rounded-xl"
          :src="qr"
          alt="房间邀请二维码"
        />
        <van-loading v-else class="py-18" />
        <button
          class="row mx-auto text-xl font-bold tracking-wide py-2 select-all"
          @click="copy(t.Code)"
        >
          {{ t.Code }}<Copy :size="17" class="ocean" />
        </button>
        <p class="small-text">
          {{
            t.Locked
              ? "房间已锁定，仅支持原座找回"
              : t.Members.length === t.Config.N
                ? "全员已入座，请关闭二维码并准备"
                : "扫码后填写昵称和房间密码"
          }}
        </p>
      </div>
      <div class="surface p-4">
        <p class="text-sm">房间密码请单独告知。</p>
        <p class="small-text mt-2 readable select-all">{{ url }}</p>
      </div>
      <van-button :color="primary" class="commit" @click="copy(url)"
        >复制邀请链接</van-button
      >
      <van-button
        class="subaction self-center"
        @click="
          emit(
            'ask',
            '更换房号与邀请？',
            '旧链接和房号立即失效，已入座玩家保留。',
            'rotate',
          )
        "
        >更换邀请</van-button
      >
    </template>
    <template v-else-if="panel in instructions">
      <p class="small-text">{{ instructions[panel] }}</p>
      <div class="surface p-3">
        <div class="grid grid-cols-4 gap-x-2 gap-y-3">
          <button
            v-for="(_, i) in t.Members"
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
                size="48px"
                :selected="seats.includes(i + 1)" /><Check
                v-if="seats.includes(i + 1)"
                :size="18"
                class="absolute bottom-0 -right-1 bg-blueberry text-white rounded-full p-0.5"
            /></span>
            <span class="truncate w-full">{{ name(i + 1) }}</span>
          </button>
        </div>
      </div>
      <div
        v-if="panel === 'swap'"
        class="row justify-center text-sm font-semibold readable"
      >
        <span>{{
          seats[0] ? name(seats[0]) : "选择第一位"
        }}</span><ArrowLeftRight class="ocean" :size="18" /><span>{{
          seats[1] ? name(seats[1]) : "选择第二位"
        }}</span>
      </div>
      <van-cell-group inset v-if="panel === 'approve'"
        ><van-field
          v-model="text"
          type="digit"
          label="展示码"
          maxlength="6"
          placeholder="新设备的 6 位数字"
      /></van-cell-group>
      <van-button
        :color="primary"
        class="commit"
        :disabled="!canSubmit"
        @click="confirmSeat()"
        >{{ keys[panel as keyof typeof keys] }}</van-button
      >
      <van-button
        v-if="
          (panel === 'deputy' && t.Deputy) || (panel === 'transfer' && t.Offer)
        "
        plain
        class="subaction self-center"
        @click="confirmSeat(true)"
        >取消指定</van-button
      >
    </template>
    <template v-else-if="panel === 'close'">
      <van-notice-bar
        wrapable
        :scrollable="false"
        text="解散后，所有席位和旧邀请永久失效，无法恢复。"
      />
      <van-cell-group inset
        ><van-field
          v-model="text"
          :label="'房号 ' + t.Code"
          label-width="8em"
          maxlength="2"
          placeholder="输入房号末两位"
          :formatter="(s: string) => s.toUpperCase()"
          autocomplete="off"
      /></van-cell-group>
      <van-button
        type="danger"
        class="action self-center"
        :disabled="text.length !== 2 || !t.Code.endsWith(text)"
        :loading="busy"
        @click="act('close', { Code: text })"
        >永久解散房间</van-button
      >
    </template>
    <template v-else-if="panel === 'pass' || panel === 'rename'">
      <van-cell-group inset>
        <SecretField
          v-if="panel === 'pass'"
          label="新密码"
          placeholder="输入新的房间密码"
          v-model="text"
        />
        <van-field
          v-else
          v-model="text"
          label="新昵称"
          maxlength="12"
          show-word-limit
          placeholder="输入昵称"
        />
      </van-cell-group>
      <van-button
        class="commit"
        :color="primary"
        :loading="busy"
        :disabled="!text.trim()"
        @click="act(panel, panel === 'pass' ? { Pass: text } : { Name: text })"
        >保存</van-button
      >
    </template>
  </div>
</template>
