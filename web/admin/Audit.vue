<script setup lang="ts">
import { ref, watch } from "vue";
import {
  api,
  revision,
  time,
  errorText,
  dates,
  exportRows,
  actionName,
  type Result,
} from "./api";
import { Search, Download } from "lucide-vue-next";
type Log = {
  created: string;
  actor: string;
  action: string;
  target: string;
  reason: string;
  result: string;
  op: string;
  total: number;
  summary?: Result;
};
const rows = ref<Log[]>([]),
  q = ref(""),
  filter = ref(""),
  from = ref(""),
  to = ref(""),
  page = ref(1),
  error = ref("");
watch([q, filter, from, to], () => (page.value = 1));
watch(
  [q, filter, from, to, page, revision],
  (_, __, cleanup) => {
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const res = await api<Log[]>(
          "audit-logs?" +
            new URLSearchParams({
              q: q.value,
              filter: filter.value,
              page: String(page.value),
              ...dates(from.value, to.value),
            }),
        );
        if (!stale) {
          rows.value = res;
          error.value = "";
        }
      } catch (e) {
        if (!stale) error.value = errorText(e);
      }
    }, 180);
    cleanup(() => {
      stale = true;
      clearTimeout(t);
    });
  },
  { immediate: true },
);
function download() {
  exportRows(
    [
      ["时间", "管理员", "操作", "对象尾号", "结果"],
      ...rows.value.map((x) => [
        time(x.created),
        x.actor.slice(0, 1) + "***",
        actionName(x.action),
        x.target.slice(-4),
        x.result,
      ]),
    ],
    "脱敏审计-当前页",
  );
}
</script>
<template>
  <section class="paper">
    <div class="filters">
      <label class="search"
        ><Search /><input v-model="q" placeholder="操作人、用户 ID、房号、原因"
      /></label>
      <select v-model="filter">
        <option value="">全部操作</option>
        <option value="login">登录记录</option>
        <option value="errors">异常记录</option>
        <option value="ok">成功记录</option>
      </select>
      <label>从<input type="date" v-model="from" /></label
      ><label>至<input type="date" v-model="to" /></label>
    </div>
    <div class="split">
      <h2>近 30 天 · {{ rows[0]?.total || 0 }} 条</h2>
      <button @click="download"><Download />脱敏导出</button>
    </div>
    <p role="alert" v-if="error">{{ error }}</p>
    <details v-for="x in rows">
      <summary class="line">
        <span
          >{{ actionName(x.action) }} · {{ x.actor
          }}<small>{{ time(x.created) }} {{ x.target }}</small></span
        ><span class="status" :class="{ gold: x.result !== 'ok' }">{{
          x.result === "ok"
            ? "成功"
            : x.result === "verification"
              ? "验证失败"
              : "未执行"
        }}</span>
      </summary>
      <div class="summary">
        {{ x.reason || "未填写原因" }}<small>操作编号 {{ x.op || "—" }}</small>
        <p v-for="r in x.summary?.Results">
          {{ r.Code }} · {{ r.OK ? "成功" : r.Error }}
        </p>
      </div>
    </details>
    <p v-if="!rows.length" class="empty">暂无匹配记录</p>
    <footer>
      <button @click="page--" :disabled="page === 1">上一页</button>{{ page
      }}<button @click="page++" :disabled="(rows[0]?.total || 0) <= page * 20">
        下一页
      </button>
    </footer>
  </section>
</template>
