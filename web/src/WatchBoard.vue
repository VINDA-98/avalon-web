<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from "vue";
import { Eye, EyeOff, Crown, Flower2, History, LogOut } from "lucide-vue-next";
import { table, connected, act, show, busy } from "./client";
import { scene } from "./ui";
import Action from "./Action.vue";
import Piece from "./Piece.vue";
const emit = defineEmits<{
  ask: [question: string, detail: string, kind: string];
}>();
const t = computed(() => table.value!);
const revealed = ref(false);
function cover() {
  revealed.value = false;
}
window.addEventListener("blur", cover);
onUnmounted(() => window.removeEventListener("blur", cover));
watch(
  [
    connected,
    () => table.value?.Control,
    () => table.value?.Game,
    () => table.value?.Paused,
    () => table.value?.Phase === "lobby",
  ],
  cover,
);
const phase = computed(() => {
  const r = t.value;
  if (!r.Control) return "另一页正在观战";
  if (!connected.value) return "等待同步";
  if (r.Paused) return "对局已暂停";
  const n = r.Config.N;

  const names: Record<string, string> = {
    lobby: "已入座 " + r.Members.length + " / " + n,
    deal: "领取身份 · " + r.Count + " / " + n,
    propose: r.Leader + " 号组队 · 第 " + (r.Rejected + 1) + " 队",
    vote: "全员表决 · " + r.Count + " / " + n,
    mission: "秘密出牌 · " + r.Count + " / " + (r.Team?.length || 0),
    lady: "湖中女神 · " + r.Lady + " 号查验",
    read: "女神传递 · " + r.Reader + " → " + r.Lady + " 号",
    early: "回合确认 · " + r.Count + " / " + n,
    kill: "刺杀阶段 · " + r.Assailant + " 号执行",
    result: r.Winner + "方胜利",
  };
  return names[r.Phase] || "等待同步";
});
const canReveal = computed(
  () =>
    t.value.Control &&
    connected.value &&
    !t.value.Paused &&
    !!t.value.Members[0]?.Role,
);
</script>
<template>
  <div
    class="relative isolate flex flex-col h-full bg-[#03273d] overflow-y-auto"
  >
    <div :style="scene" class="absolute inset-0 -z-1 pointer-events-none" />
    <header
      class="apart px-4 pt-[max(14px,env(safe-area-inset-top))] text-[#112942]"
    >
      <span class="row font-semibold"><Eye :size="18" />上帝 · 只读</span>
      <button class="tap !text-inherit" @click="show('history')">
        <History :size="18" />公开记录
      </button>
    </header>
    <section
      class="px-5 pt-[clamp(0px,calc(10dvh-64px),16px)] pb-3 text-[#112942] [text-shadow:0_1px_4px_#fff9]"
    >
      <h2 class="book-title text-2xl">{{ phase }}</h2>
      <div class="row mt-1 text-sm font-medium flex-wrap">
        <span v-if="t.Quest"
          >任务 {{ t.Quest }}　蓝 {{ t.Blue }} ∶ {{ t.Red }} 红</span
        >
        <span v-else
          >{{ t.Config.N }} 人局 · 上帝 {{ t.Spectators?.length }} / 2</span
        >
        <span v-if="!t.Winner && t.Quest && t.Plan?.[t.Quest - 1]"
          >本轮双兰已转换</span
        >
      </div>
    </section>
    <div class="relative mx-4 surface shrink-0 px-4 py-2" v-appear>
      <div class="apart">
        <b>圆桌席位</b>
        <button
          class="tap"
          v-if="canReveal"
          :aria-pressed="revealed"
          @click="revealed = !revealed"
        >
          <component :is="revealed ? EyeOff : Eye" :size="16" />{{
            revealed ? "盖上身份" : "查看全桌身份"
          }}
        </button>
        <span v-else class="small-text">{{
          t.Phase === "lobby" ? "发牌后可查看" : "身份已盖上"
        }}</span>
      </div>
      <div
        v-for="(m, i) in t.Members"
        :key="m.Avatar"
        class="apart border-t hair min-h-[clamp(37px,5.5dvh,44px)] py-0.5 text-sm"
      >
        <div class="row flex-1 min-w-0">
          <Piece :n="i + 1" size="30px" :selected="t.Team?.includes(i + 1)" />
          <span class="break-all">{{ m.Name }}</span><Crown
            v-if="t.Leader === i + 1"
            :size="15"
            class="text-gold shrink-0"
          /><Flower2
            v-if="t.Lady === i + 1"
            :size="15"
            class="ocean shrink-0"
          />
        </div>
        <span
          class="font-medium shrink-0"
          :class="m.Color === '红' ? 'rose' : 'ocean'"
          v-if="canReveal && revealed"
          >{{ m.Role
          }}{{ t.Flipped && m.Role?.endsWith("兰斯洛特") ? " → " : " · "
          }}{{ m.Color }}方</span
        >
        <span v-else class="small-text">{{
          t.Phase === "lobby"
            ? m.Ready
              ? "已准备"
              : "待准备"
            : t.Team?.includes(i + 1)
              ? "出征"
              : "—"
        }}</span>
      </div>
    </div>
    <div class="text-center mt-2 lake-label px-3 !text-[13px]">
      <p v-if="t.Winner">
        {{ t.Reason
        }}{{
          t.Target ? " · " + t.Assailant + " 号 → " + t.Target + " 号" : ""
        }}
      </p>
      <p v-if="t.Team?.length">出征座号　{{ t.Team.join("、") }}</p>
      <p v-if="t.History?.length">
        最近表决　{{ t.History.at(-1)?.Yes?.length || 0 }} 赞成 ·
        {{ t.History.at(-1)?.No?.length || 0 }} 反对
        {{
          t.History.at(-1)?.Result ? " · 任务" + t.History.at(-1)?.Result : ""
        }}
      </p>
      <p v-if="!t.Winner" class="my-1">请勿向玩家展示身份，切出页面自动盖上</p>
    </div>
    <footer
      class="row justify-center mt-auto pt-1 pb-[max(8px,env(safe-area-inset-bottom))]"
    >
      <Action
        v-if="!t.Control"
        :disabled="busy || !connected"
        @click="act('claim')"
        >在此页观战</Action
      >
      <button
        v-else
        class="lake-link"
        :disabled="busy || !connected"
        @click="
          cover();
          emit(
            'ask',
            '退出观战？',
            '重新加入需要房主提供新的观战码。',
            'leave',
          );
        "
      >
        <LogOut :size="17" />退出观战
      </button>
    </footer>
  </div>
</template>
