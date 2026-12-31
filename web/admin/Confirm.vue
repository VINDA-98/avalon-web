<script setup lang="ts">
import { onMounted, ref, onUnmounted } from "vue";
import { ShieldCheck, TriangleAlert, X } from "lucide-vue-next";
import {
  api,
  ApiError,
  errorText,
  pending,
  revision,
  me,
  tell,
  type Result,
} from "./api";
const p = pending.value!;
const dialog = ref<HTMLDialogElement>(),
  pass = ref(""),
  secret = ref(""),
  again = ref(""),
  code = ref(""),
  error = ref(""),
  reason = ref(p.reason || ""),
  mandatory = ref(true),
  saving = ref(false),
  unknown = ref(false),
  op = crypto.randomUUID(),
  generated = ref(false);
const changingPassword = p.path === "auth/password";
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
  if (out.Results) {
    const failed = out.Results.filter((row) => !row.OK).length;
    tell(`已解散 ${out.Results.length - failed} 间，未解散 ${failed} 间`);
    return;
  }
  tell(out.NewCode ? "已更新，新房号 " + out.NewCode : p.title + "已完成");
}
async function submit() {
  if (saving.value) return;
  error.value = "";
  if (p.secret && (!secret.value || secret.value !== again.value)) {
    error.value = "两次密码输入不一致";
    return;
  }
  if (p.code && code.value.trim().toUpperCase() !== p.code) {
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
      Confirm: p.path,
      ...(changingPassword ? { Pass: pass.value } : {}),
      Secret: secret.value,
      ...(p.temporary ? { Value: mandatory.value } : {}),
    };
    success(
      await api<Result>(
        p.path,
        body,
        p.path.endsWith("nickname") || p.path === "system/config"
          ? "PATCH"
          : changingPassword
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
      <ul
        v-if="p.closing"
        class="close-list"
        aria-label="待解散房间"
        tabindex="0"
      >
        <li v-for="room in p.closing" :key="room.code">
          <div class="split wrap">
            <strong>{{ room.code }}</strong>
            <span class="status" :class="{ gold: room.paused }">{{
              room.state
            }}</span>
          </div>
          <small
            >{{ room.title }} · {{ room.players }} 名玩家 ·
            {{ room.watchers }} 名观战者</small
          >
        </li>
      </ul>
      <div class="summary" :class="{ warn: p.danger }">{{ p.detail }}</div>
      <template v-if="!unknown">
        <label v-if="changingPassword"
          >当前管理密码<input
            v-model="pass"
            type="password"
            autocomplete="current-password"
            required
        /></label>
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
        <label v-if="p.code"
          >输入完整房号确认<input v-model="code" autocomplete="off" required
        /></label>
        <label
          >操作原因（选填）<input
            v-model="reason"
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
