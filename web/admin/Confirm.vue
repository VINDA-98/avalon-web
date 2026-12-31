<script setup lang="ts">
import { onMounted, ref, computed, onUnmounted } from "vue";
import { ShieldCheck, TriangleAlert, X } from "lucide-vue-next";
import {
  api,
  ApiError,
  errorText,
  pending,
  revision,
  me,
  tell,
  now,
  type Result,
} from "./api";
const p = pending.value!;
const dialog = ref<HTMLDialogElement>(),
  pass = ref(""),
  otp = ref(""),
  secret = ref(""),
  again = ref(""),
  proof = ref(""),
  code = ref(""),
  error = ref(""),
  reason = ref(p.reason || ""),
  mandatory = ref(true),
  saving = ref(false),
  unknown = ref(false),
  op = crypto.randomUUID(),
  generated = ref(false);
const remaining = computed(() => 30 - (Math.floor(now.value / 1000) % 30));
function cancel() {
  if (!saving.value) pending.value = undefined;
}
onMounted(() => dialog.value?.showModal());
onUnmounted(() => dialog.value?.close());
function generate() {
  secret.value = again.value = crypto
    .randomUUID()
    .replaceAll("-", "")
    .slice(0, 18);
  mandatory.value = true;
  generated.value = true;
}
function success(out: Result) {
  if (out.Action !== p.path) throw Error("操作编号冲突，请核查审计");
  pending.value = undefined;
  revision.value++;
  p.after?.(out);
  if (p.path.startsWith("auth/")) me.value = undefined;
  tell(out.NewCode ? "已更新，新房号 " + out.NewCode : p.title + "已完成");
}
async function submit() {
  if (saving.value) return;
  error.value = "";
  if (p.secret && (!secret.value || secret.value !== again.value)) {
    error.value = "两次密码输入不一致";
    return;
  }
  if (
    (p.code || p.check) &&
    code.value.trim().toUpperCase() !== (p.code || p.check)
  ) {
    error.value = "确认内容不一致";
    return;
  }
  saving.value = true;
  try {
    if (unknown.value) {
      success(await api<Result>("operations/" + op));
      return;
    }
    const body = {
      ...p.fields,
      Op: op,
      Reason: reason.value.trim(),
      Pass: pass.value,
      OTP: otp.value,
      Secret: secret.value,
      Proof: proof.value,
      ...(p.temporary ? { Value: mandatory.value } : {}),
    };
    success(
      await api<Result>(
        p.path,
        body,
        p.path.endsWith("nickname") || p.path === "system/config"
          ? "PATCH"
          : p.path === "auth/password"
            ? "PUT"
            : "POST",
      ),
    );
  } catch (e) {
    if (
      e instanceof ApiError &&
      (e.status === 0 || e.status >= 500 || unknown.value)
    ) {
      unknown.value = true;
      error.value = "操作结果待核实，请查询回执或核对审计记录，勿重复提交。";
    } else if (e instanceof ApiError && [409, 404].includes(e.status)) {
      pending.value = undefined;
      revision.value++;
      tell(errorText(e));
    } else error.value = errorText(e);
  } finally {
    saving.value = false;
    pass.value = "";
    otp.value = "";
  }
}
</script>
<template>
  <dialog ref="dialog" @cancel.prevent="cancel" aria-labelledby="conf-title">
    <form @submit.prevent="submit" class="stack">
      <div class="split">
        <h2 id="conf-title">
          <TriangleAlert v-if="p.danger" class="red" /><ShieldCheck v-else />{{
            p.title
          }}
        </h2>
        <button
          class="icon"
          aria-label="取消操作"
          type="button"
          @click="cancel"
        >
          <X />
        </button>
      </div>
      <div class="summary" :class="{ warn: p.danger }">{{ p.detail }}</div>
      <template v-if="!unknown">
        <template v-if="p.secret">
          <label
            >{{ p.secret
            }}<input
              v-model="secret"
              @input="generated = false"
              type="password"
              autocomplete="new-password"
              required
              placeholder="至少 8 个字符"
          /></label>
          <label
            >再次输入<input
              v-model="again"
              type="password"
              autocomplete="new-password"
              required
          /></label>
          <template v-if="p.temporary">
            <button type="button" @click="generate">生成临时密码</button>
            <output v-if="generated" class="summary"
              >{{ secret }} · 仅本次可见</output
            >
            <label class="check"
              ><input
                v-model="mandatory"
                type="checkbox"
                :disabled="generated"
              />下次登录必须改密</label
            >
          </template></template
        >
        <label v-if="p.otp"
          >新验证器动态码<input
            v-model="proof"
            required
            maxlength="6"
            inputmode="numeric"
            pattern="[0-9]{6}"
        /></label>
        <label v-if="p.code || p.check"
          >{{ p.code ? "输入完整房号确认" : "输入选中数量确认"
          }}<input v-model="code" autocomplete="off" required
        /></label>
        <label
          >操作原因<input
            v-model="reason"
            required
            minlength="2"
            maxlength="90"
            placeholder="请勿填写口令或个人隐私"
            list="reasons"
        /></label>
        <datalist id="reasons">
          <option
            v-for="s in [
              '房间已废弃',
              '房主失联',
              '游戏异常',
              '用户申请',
              '系统维护',
              '测试清理',
            ]"
          >
            {{ s }}
          </option>
        </datalist>
        <div class="pair">
          <label
            >管理密码<input
              v-model="pass"
              type="password"
              autocomplete="current-password"
              required
          /></label>
          <label
            >新动态码 · {{ remaining }} 秒<input
              v-model="otp"
              required
              inputmode="numeric"
              maxlength="6"
              pattern="[0-9]{6}"
              autocomplete="off"
          /></label>
        </div>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer>
        <button type="button" @click="cancel">取消</button
        ><button :class="p.danger ? 'danger' : 'primary'" :disabled="saving">
          {{ saving ? "核对中…" : unknown ? "查询操作结果" : "确认" + p.title }}
        </button>
      </footer>
    </form>
  </dialog>
</template>
