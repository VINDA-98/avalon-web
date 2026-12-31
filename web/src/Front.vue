<script setup lang="ts">
import { computed, ref, watch, onUnmounted, nextTick } from "vue";
import { Castle, RefreshCw } from "lucide-vue-next";
import Entry from "./Entry.vue";
import {
  table,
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

const Room = delayed(() => import("./App.vue"));
const entry = ref<InstanceType<typeof Entry>>();
const atTable = computed(() => !!table.value && !parked.value);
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
  [atTable, () => entry.value?.modal, loaded],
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
  <Room v-if="atTable" />
  <main v-else class="court" :class="{ still: less }">
    <button v-if="offline" class="moon-reconnect" @click="sync()">
      连接中断 · 点此重新同步
    </button>
    <div id="screen">
      <div v-if="!loaded" class="loadingNight">
        <div class="returning" role="status">
          <Castle :size="40" />
          <h2>
            {{
              initialFailure
                ? "暂时连不上圆桌"
                : restoring
                  ? "圆桌仍在等待"
                  : "月下圆桌"
            }}
          </h2>
          <template v-if="initialFailure">
            <p>还未确认登录状态，网络恢复后会自动重试。</p>
            <button @click="sync()"><RefreshCw :size="16" />重新连接</button>
          </template>
          <p v-else>{{ restoring ? "正在恢复你的席位" : "正在同步圆桌" }}</p>
        </div>
      </div>
      <Entry v-else ref="entry" :cfg="preset" />
    </div>
  </main>
</template>
