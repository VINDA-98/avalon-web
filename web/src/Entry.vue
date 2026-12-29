<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { FormInstance } from "vant";
import {
  Crown,
  UserRound,
  Hash,
  ShieldCheck,
  Volume2,
  VolumeX,
  Headphones,
  SlidersHorizontal,
  Link2,
  Copy,
} from "lucide-vue-next";
import {
  act,
  invite,
  invitationChange,
  recovery,
  until,
  show,
  busy,
  connected,
  toast,
  type Config,
} from "./client";
import Action from "./Action.vue";
import { announce, stop, sound, prepare, defaultVoice } from "./audio";
import { scene } from "./ui";
import SecretField from "./SecretField.vue";
const props = defineProps<{ cfg: Config }>();
const mode = ref(invite.value ? "join" : "create");
const join = computed(() => mode.value !== "create");
const watching = computed(() => mode.value === "watch");
const watchCode = ref("");
watch(join, (v) => defaultVoice(!v), { immediate: true });
const nick = ref(""),
  pass = ref(""),
  key = ref(""),
  code = ref(""),
  form = ref<FormInstance>();
const remaining = computed(() => until.value * 1000 - Date.now());
const normalize = (s: string) =>
  s
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
const requires = (message: string) => ({
  validator: (s: string) => !!s?.trim(),
  message,
});
const roomRules = computed(() => [
  requires(join.value ? "请输入房主提供的密码" : "请为这间房设置密码"),
  {
    validator: (s: string) => join.value || s !== key.value,
    message: "请使用与建房口令不同的密码",
  },
]);
watch(invitationChange, () => {
  mode.value = "join";
  code.value = pass.value = key.value = watchCode.value = "";
  form.value?.resetValidation();
});
watch(mode, () => {
  watchCode.value = "";
  pass.value = "";
  key.value = "";
  form.value?.resetValidation();
});
async function enter(recover = false) {
  if (recover) {
    try {
      await form.value?.validate();
    } catch {
      return;
    }
  }
  if (busy.value || !connected.value) return;
  if (sound.enabled) prepare();
  const kind = recover ? "recover" : mode.value;
  const data = join.value
    ? {
        Code: invite.value || code.value,
        Key: watching.value ? watchCode.value : "",
      }
    : { Key: key.value };
  const ok = await act(kind, {
    Name: nick.value.trim(),
    Pass: pass.value,
    Config: props.cfg,
    ...data,
  });
  if (ok) {
    pass.value = "";
    key.value = "";
  }
}
async function copyCode() {
  try {
    await navigator.clipboard.writeText(recovery.value);
    toast("已复制展示码");
  } catch {
    toast("请长按数字复制");
  }
}
</script>
<template>
  <div
    class="flex-1 flex flex-col relative overflow-y-auto [container-type:size] bg-[#072f45]"
  >
    <div
      :style="scene"
      aria-hidden="true"
      class="absolute inset-0 dark:brightness-75 pointer-events-none"
    />
    <div class="relative shrink-0 h-[32cqh]">
      <button
        aria-label="语音主持"
        class="icon-button absolute top-[max(14px,env(safe-area-inset-top))] right-4 bg-white/80 dark:bg-ink/80 shadow-sm"
        @click="show('audio')"
      >
        <component :is="sound.enabled ? Volume2 : VolumeX" :size="21" />
      </button>
      <div class="absolute left-6 top-[24%] text-ink">
        <div class="row text-[#b78539] dark:text-amber-200">
          <i class="w-7 h-px bg-current" /><Crown :size="20" /><i
            class="w-7 h-px bg-current"
          />
        </div>
        <h1
          class="book-title text-[clamp(34px,10cqw,46px)] tracking-[.09em] mt-1"
        >
          阿瓦隆
        </h1>
        <p class="text-[#49618c] text-[13px] font-medium tracking-[.39em] mt-1">
          AVALON
        </p>
      </div>
    </div>
    <div class="relative mx-5">
      <section
        v-if="recovery"
        class="surface text-center py-7 px-5 stack items-center"
      >
        <ShieldCheck class="ocean" :size="34" />
        <h2 class="book-title text-2xl">找回原座</h2>
        <p class="small-text">
          请让房主核对你的座号，并在房间管理中输入展示码。
        </p>
        <button
          class="font-bold tracking-[.17em] text-3xl ocean row py-2 select-all"
          @click="copyCode"
        >
          {{ recovery }}<Copy :size="18" />
        </button>
        <div class="small-text row">
          <van-count-down :time="remaining" format="mm:ss" /> 后失效
        </div>
        <van-button class="subaction" @click="recovery = ''"
          >返回入房页</van-button
        >
      </section>
    </div>
    <van-form
      v-if="!recovery"
      ref="form"
      :show-error="false"
      scroll-to-error
      label-width="5em"
      validate-trigger="onSubmit"
      class="arrival relative px-5 mt-[-1.5cqh] flex flex-col items-center gap-[clamp(10px,2.4cqh,20px)]"
      @submit="enter()"
    >
      <section class="surface w-full opacity-95">
        <van-cell-group :border="false" class="py-1">
          <van-field
            v-model="nick"
            center
            class="!text-base"
            clearable
            label="我的昵称"
            name="昵称"
            placeholder="怎么称呼你"
            maxlength="12"
            autocomplete="off"
            :rules="[requires('请输入昵称')]"
            ><template #left-icon
              ><UserRound :size="18" class="ocean mr-1" /></template
          ></van-field>
          <template v-if="join">
            <van-cell
              v-if="invite"
              center
              title="已载入邀请"
              title-class="ocean"
              class="!text-base"
              ><template #icon><Link2 class="ocean mr-2" :size="18" /></template
              ><button type="button" class="ocean" @click="invite = ''">
                改用房号
              </button></van-cell
            >
            <van-field
              v-else
              v-model="code"
              center
              class="!text-base"
              clearable
              label="房间号"
              name="房间号"
              placeholder="8 位房间号"
              autocapitalize="characters"
              :formatter="normalize"
              autocomplete="off"
              :rules="[
                { pattern: /^[A-Z0-9]{8}$/, message: '请填写 8 位房号' },
              ]"
              ><template #left-icon
                ><Hash :size="18" class="ocean mr-1" /></template
            ></van-field>
          </template>
          <SecretField
            v-else
            v-model="key"
            label="建房口令"
            master
            placeholder="输入建房口令"
            :rules="[requires('请输入建房口令')]"
          />
          <SecretField
            :key="mode"
            v-model="pass"
            label="房间密码"
            :placeholder="join ? '由房主提供' : '单独设置密码'"
            :rules="roomRules"
          />
          <van-field
            v-if="watching"
            v-model="watchCode"
            label="观战码"
            name="观战码"
            maxlength="6"
            type="digit"
            placeholder="6 位观战码"
            autocomplete="off"
            class="!text-base"
            :rules="[{ pattern: /^[0-9]{6}$/, message: '请填写 6 位观战码' }]"
          >
            <template #left-icon
              ><ShieldCheck :size="18" class="ocean mr-1"
            /></template>
          </van-field>
        </van-cell-group>
      </section>
      <div v-if="!join" class="surface w-full opacity-95">
        <van-cell
          title-class="!flex-auto min-w-0"
          value-class="!flex-none"
          is-link
          center
          :border="false"
          @click="show('config')"
          aria-label="调整人数与角色"
        >
          <template #icon
            ><span class="ocean mr-3"><SlidersHorizontal :size="20" /></span
          ></template>
          <template #title
            ><div class="label-text">
              {{ cfg.N }} 人局 <span class="muted mx-1 font-normal">·</span>
              {{ [cfg.Lady, cfg.Early, cfg.Twins].filter(Boolean).length }}
              项扩展
            </div></template
          >
          <template #label>{{
            [
              cfg.Twins ? "双兰" : "",
              cfg.Lady ? "湖中女神" : "",
              cfg.Early ? "提前刺杀" : "",
            ]
              .filter(Boolean)
              .join(" · ") || "标准任务与终局刺杀"
          }}</template>
        </van-cell>
      </div>

      <div class="row justify-center !gap-4 mt-[1cqh]">
        <button
          class="lake-link"
          type="button"
          :disabled="busy"
          @click="mode = watching ? 'join' : join ? 'create' : 'join'"
        >
          <Link2 :size="16" />{{
            watching ? "玩家入座" : join ? "创建房间" : "加入房间"
          }}
        </button>
        <i class="h-4 w-px bg-white/60" /><Action
          native-type="submit"
          :disabled="!connected || busy"
          >{{
            busy
              ? "正在验证"
              : watching
                ? "进入观战"
                : join
                  ? "加入房间"
                  : "创建房间"
          }}</Action
        >
      </div>
    </van-form>
    <div v-if="!recovery" class="row !gap-3 justify-center relative mt-1">
      <button
        v-if="join && !watching"
        class="lake-link !text-[13px]"
        :disabled="busy"
        @click="enter(true)"
      >
        找回原座
      </button>
      <button
        v-if="join && !watching"
        type="button"
        class="lake-link !text-[13px]"
        :disabled="busy"
        @click="mode = 'watch'"
      >
        上帝观战
      </button>
      <button
        v-else-if="!join"
        class="lake-link !text-[13px]"
        @click="show('audio')"
      >
        <Volume2 :size="15" />主持设置</button
      ><span v-if="!watching" class="text-[#ffe4b9]">·</span>
      <button
        class="lake-link !text-[13px]"
        @click="
          sound.playing ? stop() : announce(['night', 'brothers', 'hunt'], true)
        "
      >
        <Headphones :size="17" />{{ sound.playing ? "停止试听" : "试听主持" }}
      </button>
    </div>
    <p
      class="relative lake-label !text-[12px] mt-auto text-center pt-2 px-5 pb-[max(5cqh,env(safe-area-inset-bottom))]"
    >
      {{
        watching
          ? "上帝可查看全桌身份与公开进度，不占玩家席位"
          : join
            ? "房间密码由房主提供 · 换机请找回原座"
            : "房间密码请单独告知朋友，邀请链接不含密码"
      }}
    </p>
  </div>
</template>
