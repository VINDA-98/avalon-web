<script setup lang="ts">
import { computed, ref } from "vue";
import { Crown, UsersRound } from "lucide-vue-next";
import { options, preset, type Config, busy } from "./client";
import { primary } from "./ui";
const props = defineProps<{ initial: Config; seated: number }>();
const emit = defineEmits<{ save: [cfg: Config] }>();
const cfg = ref({ ...props.initial });
const tasks = [
  [2, 3, 2, 3, 3],
  [2, 3, 4, 3, 4],
  [2, 3, 3, 4, 4],
  [3, 4, 4, 5, 5],
];
const red = computed(() => [2, 2, 3, 3, 3, 4][cfg.value.N - 5]);
const count = computed(() => {
  const c = cfg.value;
  return [c.Twins, c.Assassin, c.Morgana, c.Mordred, c.Oberon].filter(Boolean)
    .length;
});
const issue = computed(() => {
  const c = cfg.value;
  if (c.N < props.seated) return "已入座人数超过设置，请先移除多余成员。";
  if (c.First > c.N) return "请重新选择首任队长。";
  if (c.N < 7 && (c.Twins || c.Lady)) return "5–6 人局请关闭双兰和湖中女神。";
  if (!c.Assassin && !c.Morgana) return "请保留刺客或莫甘娜来执行刺杀。";
  if (c.Percy && !c.Morgana) return "派西维尔需要莫甘娜在场。";
  if (count.value > red.value)
    return "红方超出 " + (count.value - red.value) + " 席，请减少红方角色。";
  return "";
});
const descriptions = {
  Twins: "每次任务前按预告决定是否换色",
  Lady: "第 2、3、4 次任务后查验阵营",
  Early: "第 2 次任务后有一次提前机会",
  Assassin: "关闭后由莫甘娜兼任",
  Morgana: "与梅林同为派西维尔的候选",
  Percy: "知道两位梅林候选人",
  Mordred: "对梅林隐藏身份",
  Oberon: "与其余红方互不可见",
};
const groups: { label: string; keys: (keyof typeof options)[] }[] = [
  { label: "扩展玩法", keys: ["Twins", "Lady", "Early"] },
  {
    label: "角色配置",
    keys: ["Assassin", "Morgana", "Percy", "Mordred", "Oberon"],
  },
];
const choosing = ref(false);
function setFirst(i: number) {
  cfg.value.First = i;
  choosing.value = false;
}
</script>
<template>
  <div class="stack">
    <div class="grid grid-cols-2 gap-3">
      <van-button
        class="soft-button"
        :disabled="seated > 8"
        @click="cfg = { ...preset }"
        >八人 · 三扩展</van-button
      >
      <van-button
        @click="
          cfg = { ...preset, N: cfg.N, Lady: false, Twins: false, Early: false }
        "
        >标准局</van-button
      >
    </div>
    <van-cell-group inset>
      <van-cell center title="房间人数"
        ><template #icon><UsersRound class="ocean mr-2" :size="18" /></template
        ><van-stepper
          v-model="cfg.N"
          :min="Math.max(5, seated)"
          max="10"
          disable-input
          button-size="32"
          aria-label="房间人数"
      /></van-cell>
      <van-cell
        center
        title="首任队长"
        :value="cfg.First ? cfg.First + ' 号' : '随机'"
        is-link
        :arrow-direction="choosing ? 'up' : 'down'"
        @click="choosing = !choosing"
        ><template #icon><Crown class="text-gold mr-2" :size="18" /></template
      ></van-cell>
      <div v-if="choosing" class="grid grid-cols-4 gap-2 px-4 pb-3">
        <van-button
          v-for="i in cfg.N + 1"
          :key="i"
          :type="cfg.First === i - 1 ? 'primary' : 'default'"
          @click="setFirst(i - 1)"
          >{{ i === 1 ? "随机" : i - 1 + " 号" }}</van-button
        >
      </div>
      <div class="px-4 pb-4">
        <div class="apart mb-3 small-text">
          <span>五次任务人数</span><b>{{ cfg.N - red }} 蓝 · {{ red }} 红</b>
        </div>
        <div class="row">
          <span
            v-for="(v, i) in tasks[Math.min(cfg.N - 5, 3)]"
            class="flex-1 rounded-3 py-2 text-center font-bold"
            :class="
              i === 3 && cfg.N > 6
                ? 'bg-[#fff1dc] text-[#956127]'
                : 'bg-[#eef3ff] text-[#3758b2]'
            "
            >{{ v }}</span
          >
        </div>
        <p class="small-text mt-2" v-if="cfg.N > 6">
          第四次任务需 2 张失败牌才会失败。
        </p>
      </div>
    </van-cell-group>
    <div v-for="g in groups" :key="g.label">
      <div class="apart mb-2 px-1">
        <b>{{ g.label }}</b
        ><small class="muted" v-if="g.label === '角色配置'"
          >红方已选 {{ count }} / {{ red }}</small
        >
      </div>
      <van-cell-group inset>
        <van-cell
          v-for="k in g.keys"
          :title="options[k]"
          :key="k"
          center
          :label="descriptions[k]"
          title-class="!flex-auto"
          value-class="!flex-none"
          clickable
          @click="cfg[k] = !cfg[k]"
        >
          <van-switch
            v-model="cfg[k]"
            :aria-label="options[k]"
            size="25"
            @click.stop
          /> </van-cell
      ></van-cell-group>
    </div>
    <p class="small-text px-1">梅林固定在场。其余席位补充忠臣和爪牙。</p>
    <div class="sticky bottom-0 bg-mist dark:bg-[#131c31] pt-2 bottom-pad z-3">
      <p v-if="issue" role="alert" class="rose text-sm font-medium pb-3">
        {{ issue }}
      </p>
      <van-button
        class="commit"
        :color="primary"
        block
        :loading="busy"
        :disabled="!!issue"
        @click="emit('save', { ...cfg })"
        >{{ seated ? "保存并让全员重新准备" : "使用此设置" }}</van-button
      >
    </div>
  </div>
</template>
