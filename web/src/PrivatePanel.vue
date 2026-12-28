<script setup lang="ts">
import { EyeOff, ShieldCheck, Swords } from "lucide-vue-next";
import {
  table as t,
  privateCard as card,
  panel,
  act,
  hide,
  name,
  busy,
} from "./client";
import { primary, cardArt } from "./ui";
import Ballot from "./Ballot.vue";
const emit = defineEmits<{
  ask: [question: string, detail: string, kind: string, data?: object];
}>();
</script>
<template>
  <div v-if="t && card" class="stack">
    <div class="row justify-center small-text">
      <EyeOff :size="16" />仅自己可见 <span>·</span>
      <van-count-down
        :time="panel === 'identity' ? 5000 : 14000"
        format="ss 秒"
      />后自动盖上
    </div>
    <template v-if="panel === 'identity'">
      <div
        class="card rounded-5 min-h-34 flex justify-end items-center p-3 text-ink"
        :style="cardArt"
      >
        <div
          class="w-[58%] bg-white/90 backdrop-blur-sm shadow-sm rounded-4 py-4 px-2 text-center"
        >
          <h2 class="book-title text-[25px]">{{ card.Role }}</h2>
          <div class="mt-2 text-sm font-medium readable">
            {{ name(t.Me) }} ·
            <b :class="card.Red ? 'text-ruby' : 'text-blueberry'"
              >当前{{ card.Red ? "红" : "蓝" }}方</b
            >
          </div>
        </div>
      </div>
      <van-cell-group inset>
        <van-cell v-if="card.Assassin" title="你负责本局刺杀" title-class="rose"
          ><template #icon><Swords :size="18" class="rose mr-2" /></template
        ></van-cell>
        <van-cell
          v-for="h in card.Hints"
          :key="h.Seat"
          :title="h.What"
          :value="name(h.Seat)"
          value-class="!font-semibold"
        />
        <van-cell v-if="!card.Hints?.length" title="开局未获得额外视野" />
        <van-cell
          v-if="t.Config.Lady"
          title="湖中女神"
          :value="
            t.Lady === t.Me ? '当前持有' : card.Held ? '曾经持有' : '未担任过'
          "
        />
        <van-cell
          v-for="h in card.Checks"
          :key="h.Quest"
          :title="'任务 ' + h.Quest + ' 后 · ' + name(h.To)"
          :value="'当时' + (h.Red ? '红' : '蓝') + '方'"
          :value-class="h.Red ? 'rose' : 'ocean'"
        />
      </van-cell-group>
      <p class="small-text text-center">开局视野不会随双兰转换而改变。</p>
      <div class="sticky bottom-0 bg-mist dark:bg-[#131c31] py-1">
        <van-button
          v-if="t.Phase === 'deal' && !t.Done"
          :color="primary"
          block
          class="commit"
          :loading="busy"
          @click="act('deal')"
          >盖牌并确认</van-button
        >
        <van-button v-else :color="primary" block class="commit" @click="hide"
          >盖上身份牌</van-button
        >
      </div>
    </template>
    <template v-else-if="panel === 'mission'">
      <div class="surface p-4 stack">
        <b class="row"><ShieldCheck :size="20" class="ocean" />匿名任务牌</b>
        <p class="text-sm">
          {{
            !card.Success
              ? "当前红兰只能出失败牌。"
              : !card.Fail
                ? "蓝方只能出成功牌。"
                : "你可选择成功或失败。"
          }}出牌后无法更改，仅公开总数。
        </p>
      </div>
      <Ballot mission :success="card.Success" :fail="card.Fail" />
    </template>
    <template v-else-if="panel === 'early'">
      <p class="surface p-5">
        {{
          card.Assassin
            ? "这是唯一一次提前刺杀机会。继续游戏仍保留终局刺杀。"
            : "请确认继续游戏，并等待其他人完成本轮操作。"
        }}
      </p>
      <van-button
        :color="primary"
        class="commit"
        block
        :loading="busy"
        @click="act('early')"
        >继续游戏</van-button
      >
      <van-button
        v-if="card.Assassin"
        block
        plain
        type="danger"
        @click="
          emit(
            'ask',
            '发动提前刺杀？',
            '确认发动后必须选择目标，刺杀完成立即结算。',
            'early',
            { Value: true },
          )
        "
        >发动提前刺杀</van-button
      >
    </template>
    <template v-else-if="panel === 'read'">
      <div class="surface p-6 text-center">
        <h2 class="book-title text-2xl">
          {{ name(t.Lady) }} ·
          <span :class="card.Checks?.at(-1)?.Red ? 'rose' : 'ocean'"
            >{{ card.Checks?.at(-1)?.Red ? "红" : "蓝" }}方</span
          >
        </h2>
        <p class="small-text mt-3">仅代表查验时的阵营，女神已传给对方。</p>
      </div>
      <van-button
        :color="primary"
        class="commit"
        block
        :loading="busy"
        @click="act('read')"
        >已读并盖上</van-button
      >
    </template>
  </div>
</template>
