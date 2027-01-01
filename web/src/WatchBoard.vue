<script setup lang="ts">
import { computed } from "vue";
import { table, connected, hide } from "./client";
import { usePrivateCover } from "./privacy";
import Piece from "./Piece.vue";
const { remaining, held, handlers } = usePrivateCover("roster", 10);
const t = computed(() => table.value!);
const revealed = computed(
  () =>
    connected.value &&
    t.value.Spectating &&
    t.value.Control &&
    !t.value.Paused &&
    t.value.Phase !== "lobby",
);
</script>
<template>
  <p class="small centered pad">
    只读观战 · 无法组队或投票<template v-if="t.Config.Lady"
      >，也无法查看私密查验</template
    >
  </p>
  <p v-if="revealed" class="small centered">
    {{ held ? "松开后继续计时" : remaining + " 秒后盖上 · 按住名单暂停" }}
  </p>
  <div class="box pair" data-private v-on="handlers">
    <template v-for="(m, i) in t.Members" :key="i"
      ><div v-if="!m.Vacant" class="inline">
        <Piece :n="i + 1" size="35px" />
        <span class="readable"
          >{{ m.Name
          }}<small v-if="revealed && m.Role" :class="{ loss: m.Color === '红' }"
            >{{ m.Role }} · {{ m.Color }}</small
          ><small v-else>身份未显示</small></span
        >
      </div></template
    >
  </div>
  <p class="small centered" v-if="t.Quest">
    任务 {{ t.Quest }} · 蓝 {{ t.Blue }} / 红 {{ t.Red }} · 队长
    {{ t.Leader }} 号
  </p>
  <div class="actions">
    <button class="primary" @click="hide">盖上身份</button>
  </div>
</template>
