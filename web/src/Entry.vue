<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { FormInstance } from "vant";
import {
  Crown,
  UserRound,
  Hash,
  ShieldCheck,
  ArrowRight,
  SlidersHorizontal,
  RefreshCw,
  Link2,
  Copy,
  UsersRound,
} from "lucide-vue-next";
import {
  act,
  invite,
  recovery,
  until,
  show,
  busy,
  connected,
  toast,
  type Config,
} from "./client";
import { primary, scene } from "./ui";
import SecretField from "./SecretField.vue";
const props = defineProps<{ cfg: Config }>();
const mode = ref(invite.value ? "join" : "create");
const join = computed(() => mode.value === "join");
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
watch(mode, () => {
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
  const kind = recover ? "recover" : mode.value;
  const data = join.value
    ? { Code: invite.value || code.value }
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
  <section class="flex flex-col flex-1 relative">
    <div class="relative h-[clamp(194px,32svh,304px)] shrink-0">
      <div
        :style="scene"
        class="absolute inset-0 dark:brightness-55"
        aria-hidden="true"
      />
      <div
        class="absolute bottom-0 h-20 w-full bg-gradient-to-t from-mist dark:from-[#131c31]"
      />
      <div class="absolute left-7 top-[23%]">
        <div class="row text-[#ab7624] dark:text-amber-300">
          <span class="w-7 h-px bg-current opacity-65" /><Crown
            :size="21"
            :stroke-width="1.8"
          /><span class="w-7 h-px bg-current opacity-65" />
        </div>
        <h1 class="book-title text-[42px] tracking-[.09em] mt-1">阿瓦隆</h1>
        <p
          class="mt-1 tracking-[.38em] text-xs font-semibold text-[#657698] dark:text-[#dce8ff]"
        >
          AVALON
        </p>
      </div>
    </div>
    <div class="relative px-4 sm:px-6 mt-[-36px] flex-1 flex flex-col gap-4">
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
        <van-button block class="soft-button" @click="recovery = ''"
          >返回入房页</van-button
        >
      </section>
      <template v-else>
        <van-form
          ref="form"
          class="arrival flex flex-col gap-4"
          :show-error="false"
          label-width="5em"
          validate-trigger="onSubmit"
          scroll-to-error
          @submit="enter()"
        >
          <section class="surface">
            <van-tabs
              v-model:active="mode"
              :duration="0.22"
              class="segment"
              :border="true"
              ><van-tab title="创建房间" name="create" /><van-tab
                title="加入房间"
                name="join"
            /></van-tabs>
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
                  ><template #icon
                    ><Link2 class="ocean mr-2" :size="18" /></template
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
            </van-cell-group>
          </section>
          <div v-if="!join" class="surface">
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
                ><span
                  class="bg-[#eaf0ff] text-blueberry rounded-3 w-10 h-10 grid place-items-center mr-3"
                  ><SlidersHorizontal :size="20" /></span
              ></template>
              <template #title
                ><div class="label-text">
                  {{ cfg.N }} 人局 <span class="muted mx-1 font-normal">·</span>
                  {{
                    [cfg.Lady, cfg.Early, cfg.Twins].filter(Boolean).length
                  }}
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
          <p class="flex gap-2 small-text px-1">
            <ShieldCheck :size="16" class="shrink-0 mt-0.5" />{{
              join
                ? "换设备或清除浏览器数据后，可请房主帮你找回座位。"
                : "建房口令仅房主使用。邀请链接不含房间密码，请单独告诉朋友。"
            }}
          </p>
          <van-button
            block
            type="primary"
            :color="primary"
            native-type="submit"
            class="action commit mt-1"
            :loading="busy"
            :disabled="!connected"
            loading-text="正在验证"
            ><span class="row"
              >{{ join ? "加入房间" : "创建房间"
              }}<ArrowRight :size="18" /></span
          ></van-button>
          <van-button
            v-if="join"
            block
            plain
            type="primary"
            :disabled="busy || !connected"
            @click="enter(true)"
            ><span class="row"
              ><RefreshCw :size="16" />找回原座</span
            ></van-button
          >
        </van-form>
        <div
          class="mt-auto small-text flex justify-center items-center gap-2 py-4"
        >
          <UsersRound :size="16" />5–10 人同桌 <span>·</span> 无需注册
        </div>
      </template>
    </div>
  </section>
</template>
