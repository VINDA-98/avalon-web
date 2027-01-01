<script setup lang="ts">
import { computed, ref, watch, onUnmounted, nextTick } from "vue";
import { Castle, RefreshCw } from "lucide-vue-next";
import Entry from "./Entry.vue";
import {
  table,
  account,
  changingSession,
  sessionCheck,
  bulletins,
  parked,
  initialFailure,
  restoring,
  loaded,
  connected,
  busy,
  preset,
  sync,
} from "./client";
import { delayed } from "./lazy";
import { less } from "./ux";
import { measure } from "./timing";

import { useScenes } from "./duel";
const entry = ref<InstanceType<typeof Entry>>();
const atTable = computed(() => !!table.value && !parked.value);
const castle = useScenes(
  computed(() =>
    !loaded.value ||
    changingSession.value ||
    sessionCheck.value === "logout" ||
    (!atTable.value && (busy.value || entry.value?.entering))
      ? ""
      : account.value || table.value
        ? "hall"
        : sessionCheck.value
          ? ""
          : "auth",
  ),
);
watch(castle, (value) => {
  if (value) document.documentElement.style.setProperty("--castle", value);
});
const dismissed = ref("");
const loadRoom = () => import("./App.vue");
const Room = delayed(loadRoom);
// Start the public room bundle when the signed-in player opens a room form.
// Only mounting a confirmed seat starts gameplay and seat-specific requests.
watch(
  () => entry.value?.modal,
  (modal, _, cleanup) => {
    if (!account.value || (modal !== "join" && modal !== "create")) return;
    const timer = setTimeout(() => {
      if (!document.hidden && navigator.onLine) void loadRoom().catch(() => {});
    }, 250);
    cleanup(() => clearTimeout(timer));
  },
);
const offline = ref(false);
watch(
  [connected, loaded],
  ([ok, ready], _, clean) => {
    offline.value = false;
    if (ok || !ready) return;
    const timer = setTimeout(() => (offline.value = true), 3000);
    clean(() => clearTimeout(timer));
  },
  { immediate: true },
);

// The room has its own guard. Hand over the single history entry on transition.
function arm() {
  if (!history.state?.avalonGuard && !location.hash)
    history.pushState({ avalonGuard: true }, "", location.href);
}
function pop(e: PopStateEvent) {
  if (
    atTable.value ||
    location.hash ||
    e.state?.avalonGuard ||
    !entry.value?.modal
  )
    return;
  if (!busy.value) entry.value.back();
  void nextTick(() => {
    if (entry.value?.modal) arm();
  });
}
watch(
  [atTable, () => !!entry.value?.modal, loaded],
  ([room, modal, ready]) => {
    if (room) return;
    if (modal) arm();
    else if (ready && history.state?.avalonGuard) history.back();
  },
  { flush: "post", immediate: true },
);
window.addEventListener("popstate", pop);
onUnmounted(() => window.removeEventListener("popstate", pop));
watch(
  loaded,
  (ready) => {
    if (ready) measure("sync", 0, {});
  },
  { immediate: true },
);
</script>
<template>
  <aside
    v-if="bulletins.length && dismissed !== bulletins.join()"
    class="broadcast"
    role="status"
  >
    <div>
      <p v-for="m in bulletins">{{ m }}</p>
    </div>
    <button aria-label="收起公告" @click="dismissed = bulletins.join()">
      知道了
    </button>
  </aside>
  <Room v-if="atTable" />
  <main v-else class="court" :class="{ still: less }">
    <button v-if="offline" class="moon-reconnect" @click="sync()">
      连接中断 · 点此重新同步
    </button>
    <div id="screen">
      <div v-if="!loaded || sessionCheck === 'logout'" class="loadingNight">
        <div class="returning" role="status">
          <Castle :size="40" />
          <h2>
            {{
              sessionCheck === "logout"
                ? "正在确认退出…"
                : initialFailure
                  ? "暂时连不上圆桌"
                  : restoring
                    ? "圆桌仍在等待"
                    : "月下圆桌"
            }}
          </h2>
          <template v-if="sessionCheck === 'logout'"
            ><p>正在核对会话，稍后自动恢复。</p></template
          >
          <template v-else-if="initialFailure">
            <p>还未确认登录状态，网络恢复后会自动重试。</p>
            <button @click="sync()"><RefreshCw :size="16" />重新连接</button>
          </template>
          <p v-else>{{ restoring ? "正在恢复你的席位" : "正在同步圆桌" }}</p>
        </div>
      </div>
      <Entry
        v-if="loaded"
        v-show="sessionCheck !== 'logout'"
        ref="entry"
        :cfg="preset"
      />
    </div>
  </main>
</template>

<style scoped>
.broadcast {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  top: max(10px, env(safe-area-inset-top));
  width: min(540px, 94vw);
  border-radius: 14px;
  padding: 12px 16px;
  background: #102344;
  color: #fff8e2;
  box-shadow: 0 5px 28px #00153538;
  z-index: 2400;
  display: flex;
  align-items: center;
  gap: 16px;
}
.broadcast > div {
  max-height: 26vh;
  overflow: auto;
  flex: 1;
  overflow-wrap: anywhere;
}
.broadcast button {
  color: #ffe2a6;
  font-weight: 600;
  min-height: 40px;
}
</style>
