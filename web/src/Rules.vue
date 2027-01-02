<script setup lang="ts">
import {
  Button as VanButton,
  Cell as VanCell,
  CellGroup as VanCellGroup,
  Stepper as VanStepper,
  Switch as VanSwitch,
} from "vant";
import "vant/es/button/style/index.mjs";
import "vant/es/cell/style/index.mjs";
import "vant/es/cell-group/style/index.mjs";
import "vant/es/stepper/style/index.mjs";
import "vant/es/switch/style/index.mjs";
import "virtual:uno.css";
import { computed, ref } from "vue";
import {
  Crown,
  UsersRound,
  Swords,
  Flower2,
  ShieldHalf,
  Shuffle,
} from "lucide-vue-next";
import { options, preset, type Config, busy } from "./client";
import { primary } from "./ui";
type Preferences = Pick<Config, "Twins" | "Lady" | "Mordred" | "Oberon">;
const props = defineProps<{
  initial: Config;
  compact?: boolean;
  message?: string;
  unavailable?: boolean;
  seated: number;
  hasVacancies?: boolean;
  pending?: Partial<Preferences>;
}>();
const emit = defineEmits<{
  save: [cfg: Config, pending: Partial<Preferences>];
}>();
import HuntMode from "./HuntMode.vue";
const cfg = ref({ RoleVariety: false, ...props.initial });
const varietyHint = "减少连抽同角色或红方的机会，仍可能重复。";
// Remember only choices suspended by a resize. A cancelled draft never commits them.
const pending = ref<Partial<Preferences>>({ ...props.pending });
const small = computed(() => cfg.value.N < 7);
const locked = (k: string) => small.value && (k === "Lady" || k === "Twins");
const note = ref("");
function resize(n: number) {
  const c = cfg.value;
  if (n === c.N || n < Math.max(5, props.seated) || n > 10) return;
  c.N = n;
  const changes: string[] = [];
  if (c.First > n) {
    c.First = 0;
    changes.push("首任队长改为随机");
  }
  const before = { ...pending.value };
  Object.assign(c, before);
  pending.value = {};
  function suspend(k: keyof Preferences) {
    if (!c[k]) return;
    pending.value[k] = true;
    c[k] = false;
  }
  if (small.value) {
    suspend("Twins");
    suspend("Lady");
  }
  for (const k of ["Oberon", "Mordred"] as const)
    if (count.value > red.value) suspend(k);
  for (const k of ["Twins", "Lady", "Mordred", "Oberon"] as const) {
    if (small.value && (k === "Twins" || k === "Lady")) continue;
    if (before[k] !== pending.value[k])
      changes.push(options[k] + (pending.value[k] ? "暂关" : "已恢复"));
  }
  note.value = changes.join(" · ");
}
function toggle(k: keyof typeof options) {
  if (locked(k)) return;
  if (k === "Mordred" || k === "Oberon") delete pending.value[k];
  cfg.value[k] = !cfg.value[k];
  note.value = "";
}
const recommendation = computed(() => {
  const { N, First } = cfg.value;
  return {
    ...preset,
    N,
    First,
    Twins: N >= 8,
    Lady: N >= 7,
    Early: N === 8 || N === 10,
    Mordred: N === 10,
  };
});
const recommendedName = computed(
  () =>
    [
      "标准局",
      "标准局",
      "湖中女神",
      "三扩展",
      "双兰与女神",
      "三扩展＋莫德雷德",
    ][cfg.value.N - 5],
);
function applyPreset(standard = false) {
  const { N, First, Hunt, RoleVariety } = cfg.value;
  const lineup = standard
    ? { ...preset, N, First, Twins: false, Lady: false, Early: false }
    : recommendation.value;
  cfg.value = { ...lineup, Hunt, RoleVariety };
  pending.value = {};
  note.value = "";
}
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
const lineup = computed(() => {
  const c = cfg.value;
  const extras = (n: number, role: string) =>
    n > 1 ? role + " × " + n : n === 1 ? role : "";
  const blue = ["梅林", c.Percy ? "派西维尔" : "", c.Twins ? "蓝兰" : ""];
  const reds = [
    c.Morgana ? "莫甘娜" : "",
    c.Assassin ? "刺客" : "",
    c.Twins ? "红兰" : "",
    c.Mordred ? "莫德雷德" : "",
    c.Oberon ? "奥伯伦" : "",
  ];
  blue.push(extras(c.N - red.value - blue.filter(Boolean).length, "忠臣"));
  reds.push(extras(red.value - count.value, "爪牙"));
  return [blue, reds].map((list) => list.filter(Boolean).join("、"));
});
const choosing = ref(false);
function setFirst(i: number) {
  cfg.value.First = i;
  choosing.value = false;
}
</script>
<template>
  <div v-if="compact">
    <div class="row between line">
      <b>玩家人数</b>
      <div class="stepper">
        <button
          :disabled="cfg.N <= 5"
          aria-label="减少人数"
          @click="resize(cfg.N - 1)"
        >
          −</button
        ><b>{{ cfg.N }}</b
        ><button
          :disabled="cfg.N === 10"
          aria-label="增加人数"
          @click="resize(cfg.N + 1)"
        >
          +
        </button>
      </div>
    </div>
    <div class="row between presets">
      <button class="text" @click="applyPreset(true)">标准局</button
      ><button class="text" @click="applyPreset()" aria-label="恢复推荐">
        恢复推荐 · {{ cfg.N }} 人
      </button>
    </div>
    <button
      v-for="(k, i) in groups[0].keys"
      :key="k"
      class="line"
      :disabled="locked(k)"
      :aria-pressed="cfg[k]"
      @click="toggle(k)"
    >
      <span
        ><component :is="[Swords, Flower2, ShieldHalf][i]" />{{
          options[k]
        }}</span
      ><i class="toggle" :aria-checked="cfg[k]"></i>
    </button>
    <button
      class="line"
      type="button"
      role="switch"
      aria-label="增强角色随机率"
      aria-describedby="variety-hint"
      :aria-checked="!!cfg.RoleVariety"
      @click="cfg.RoleVariety = !cfg.RoleVariety"
    >
      <span><Shuffle />增强角色随机率</span
      ><i class="toggle" :aria-checked="!!cfg.RoleVariety"></i>
    </button>
    <p class="small" id="variety-hint">{{ varietyHint }}</p>
    <HuntMode v-model="cfg.Hunt" /><slot />
    <small v-if="small">双兰和湖中女神需 7 人以上</small>
    <details>
      <summary>首任队长与角色 · 蓝 {{ cfg.N - red }} / 红 {{ red }}</summary>
      <label
        >首任队长<select v-model.number="cfg.First">
          <option :value="0">随机</option>
          <option v-for="i in cfg.N" :value="i">{{ i }} 号</option>
        </select></label
      >
      <div class="pills">
        <button
          v-for="k in groups[1].keys"
          :class="{ on: cfg[k] }"
          @click="toggle(k)"
        >
          {{ options[k] }}
        </button>
      </div>
      <p v-for="row in lineup" class="small">{{ row }}</p>
    </details>
    <p class="small" v-if="note">{{ note }}</p>
    <p class="config-summary" role="status">
      {{ cfg.N }} 人 · {{ cfg.N - red }} 蓝 {{ red }} 红 ·
      {{
        groups[0].keys
          .filter((k) => cfg[k])
          .map((k) => options[k])
          .join(" / ") || "标准局"
      }}
    </p>
    <p class="error" role="alert" v-if="issue || message">
      {{ issue || message }}
    </p>
    <div class="end">
      <button
        class="cta primary"
        aria-label="创建房间"
        :disabled="busy || !!issue || unavailable"
        @click="emit('save', { ...cfg }, { ...pending })"
      >
        <span><Crown />召集圆桌</span>
      </button>
    </div>
  </div>
  <div v-else class="stack">
    <p class="small-text" v-if="hasVacancies && seated > 5">
      当前 {{ seated }} 号已有玩家。要减少人数，请先将高号位玩家移至前面的空位。
    </p>
    <div class="surface p-4">
      <div class="apart mb-3 small-text">
        <b class="text-ink dark:text-white text-base"
          >{{ cfg.N }} 人局 · 随机发牌</b
        ><b>{{ cfg.N - red }} 蓝 · {{ red }} 红</b>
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
          >{{ v }}人<small class="block mt-0.5 font-normal">{{
            i === 3 && cfg.N >= 7 ? "两败" : "一败"
          }}</small></span
        >
      </div>
      <p v-for="row in lineup" :key="row" class="sidenote mt-1.5">{{ row }}</p>
    </div>
    <div class="row justify-center flex-wrap gap-2">
      <van-button class="soft-button subaction !px-2" @click="applyPreset()">
        {{ cfg.N }} 人推荐 · {{ recommendedName }}
      </van-button>
      <van-button
        v-if="!small"
        class="subaction !px-2"
        @click="applyPreset(true)"
        >标准局</van-button
      >
    </div>
    <van-cell-group inset>
      <van-cell center title="房间人数"
        ><template #icon><UsersRound class="ocean mr-2" :size="18" /></template
        ><van-stepper
          :model-value="cfg.N"
          @update:model-value="resize(Number($event))"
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
    </van-cell-group>
    <p v-if="note || small" class="sidenote px-1" role="status">
      {{ note ? note + "。" : ""
      }}{{ small ? "双兰和湖中女神需 7 人起，当前已关闭。" : "" }}
    </p>
    <van-cell-group inset>
      <van-cell
        title="增强角色随机率"
        :label="varietyHint"
        center
        clickable
        title-class="!flex-auto"
        value-class="!flex-none"
        @click="cfg.RoleVariety = !cfg.RoleVariety"
      >
        <van-switch
          v-model="cfg.RoleVariety"
          aria-label="增强角色随机率"
          size="25"
          @click.stop
        />
      </van-cell>
    </van-cell-group>
    <HuntMode v-model="cfg.Hunt" />
    <div v-for="g in groups" :key="g.label">
      <div class="apart mb-2 px-1">
        <b>{{ g.label }}</b><small class="muted" v-if="g.label === '角色配置'"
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
          :clickable="!locked(k)"
          @click="toggle(k)"
        >
          <van-switch
            :model-value="cfg[k]"
            :disabled="locked(k)"
            :aria-disabled="locked(k)"
            @update:model-value="toggle(k)"
            :aria-label="options[k]"
            size="25"
            @click.stop
          /> </van-cell
      ></van-cell-group>
    </div>
    <p class="small-text px-1">梅林固定在场。其余席位补充忠臣和爪牙。</p>
    <div
      class="sticky bottom-0 text-center bg-mist dark:bg-[#131c31] pt-2 bottom-pad z-3"
    >
      <p v-if="issue" role="alert" class="rose text-sm font-medium pb-3">
        {{ issue }}
      </p>
      <van-button
        class="action"
        :color="primary"
        :loading="busy"
        loading-text="保存中"
        :disabled="!!issue"
        @click="emit('save', { ...cfg }, { ...pending })"
        >{{ seated ? "保存并重新准备" : "使用此设置" }}</van-button
      >
    </div>
  </div>
</template>
