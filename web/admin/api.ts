import { computed, ref, shallowRef } from "vue";
export type Admin = {
  Login: string;
  Role: "root" | "operator" | "viewer";
  Until: number;
};
export type Seat = {
  Vacant?: boolean;
  Name: string;
  Seen: number;
  Online: boolean;
  Left: boolean;
};
export type Room = {
  ID: string;
  Rev: number;
  Code: string;
  Title: string;
  Host: number;
  Deputy: number;
  Owner: string;
  Phase: string;
  Live: boolean;
  Paused: boolean;
  AdminPaused: boolean;
  PausedAt: number;
  Game: number;
  Quest: number;
  N: number;
  Seats: Seat[];
  Occupied?: number;
  Watch: Seat[];
  WatchEnabled: boolean;
  Locked: boolean;
  Online: number;
  Active: boolean;
  Changed: string;
  Created: number;
  Alerts: string[];
};
export type Stats = {
  Rooms: Room[];
  Users: number;
  New: number;
  Online: number;
  Games: number;
  Day: number;
  Sockets: number;
  DB: number;
  MaxDB: number;
  Since: string;
  Version: string;
  Requests: number;
  Failures: number;
  Limit: number;
  Creation: boolean;
};
export type Point = {
  day: string;
  users: number;
  games: number;
  peak: number | null;
};
export type User = {
  id: string;
  login: string;
  name: string;
  created: string;
  last_login_at: string;
  version: number;
  status: string;
  ban_reason: string;
  ban_until: string;
  changed_at: string;
  must_change: boolean;
  room: string;
  room_rev: number;
  code: string;
  phase: string;
  seat: number;
  watching: boolean;
  host: boolean;
  online: boolean;
  seen: string;
  total: number;
  devices?: {
    device_id: string;
    seen: string;
    expires: string;
    seated: boolean;
  }[];
};
export type Confirm = {
  path: string;
  title: string;
  detail: string;
  fields?: Record<string, unknown>;
  rooms?: ReturnType<typeof roomPreview>[];
  secret?: string;
  reason?: string;
  danger?: boolean;
  temporary?: boolean;
  after?: (out: Result) => void;
};
export type Result = {
  Op: string;
  Action: string;
  NewCode?: string;
  Results?: { Code: string; OK: boolean; Error?: string }[];
};
export const me = ref<Admin>(),
  root = computed(() => me.value?.Role === "root"),
  operate = computed(() => !!me.value && me.value.Role !== "viewer");
export const pending = shallowRef<Confirm>(),
  message = ref(""),
  revision = ref(0),
  now = ref(Date.now());
export const phases: Record<string, string> = {
  lobby: "等待开始",
  deal: "身份确认",
  propose: "队长组队",
  vote: "组队表决",
  mission: "任务执行",
  lady: "女神查验",
  read: "查验确认",
  early: "回合确认",
  kill: "刺杀阶段",
  result: "已结算",
};
export function phase(r: Room) {
  return (r.Paused ? "已暂停 · " : "") + (phases[r.Phase] || "状态更新中");
}
export function roomPreview(room: Room) {
  return {
    code: room.Code,
    title: room.Title,
    state: (room.Live && !room.Paused ? "游戏中 · " : "") + phase(room),
    paused: room.Paused,
    players: room.Seats.filter((s) => !s.Left).length,
    watchers: room.Watch.filter((s) => !s.Left).length,
  };
}
export function time(v: string | number, short = false) {
  if (!v) return "—";
  const d = new Date(typeof v === "number" ? v * 1000 : v);
  return d.toLocaleString("zh-CN", {
    ...(short ? {} : { month: "2-digit", day: "2-digit" }),
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}
export function age(v: string | number) {
  if (!v) return "暂无记录";
  const n = Math.max(
    0,
    Math.round(
      (now.value - (typeof v === "number" ? v * 1000 : +new Date(v))) / 1000,
    ),
  );
  return n < 60
    ? n + " 秒前"
    : n < 3600
      ? Math.floor(n / 60) + " 分钟前"
      : n < 86400
        ? Math.floor(n / 3600) + " 小时前"
        : time(v);
}
let timer = 0;
export function tell(text: string) {
  message.value = text;
  clearTimeout(timer);
  timer = window.setTimeout(() => (message.value = ""), 5500);
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 16000);
  try {
    const res = await fetch("/admin/api/v2/" + path, {
      cache: "no-store",
      method: body ? method : "GET",
      headers: { "X-Console": "2", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (res.status === 401) {
      me.value = undefined;
      pending.value = undefined;
    }
    if (res.status === 429) throw new ApiError("操作过于频繁，请稍后再试", 429);
    const data = await res.json();
    if (!res.ok) throw new ApiError(data.Error || "请求失败", res.status);
    return data as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError("连接中断，请重新同步", 0);
  } finally {
    clearTimeout(timer);
  }
}
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "请求异常";
export function dates(from: string, to: string) {
  return {
    from: from ? new Date(from + "T00:00:00").toISOString() : "",
    to: to
      ? new Date(+new Date(to + "T00:00:00") + 86400000).toISOString()
      : "",
  };
}
export function exportRows(rows: (string | number | null)[][], title: string) {
  const blob = new Blob(
    [
      "\uFEFF" +
        rows
          .map((row) =>
            row
              .map((cell) => {
                const s = String(cell ?? "");
                return (
                  '"' +
                  (/^[\s]*[=+@-]/.test(s) ? "'" : "") +
                  s.replaceAll('"', '""') +
                  '"'
                );
              })
              .join(","),
          )
          .join("\r\n"),
    ],
    { type: "text/csv;charset=utf-8" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = title + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const roles: Record<string, string> = {
  root: "超级管理员",
  operator: "房间管理员",
  viewer: "只读管理员",
};
export function actionName(path: string) {
  const key = path.split("/").at(-1)!;
  return (
    (
      {
        login: "管理员登录",
        nickname: "修改昵称",
        "reset-password": "重置密码",
        logout: "强制下线",
        ban: "限制账号",
        unban: "解除限制",
        deactivate: "注销",
        restore: "恢复账号",
        close: "强制解散",
        "batch-close": "批量解散",
        pause: "暂停游戏",
        resume: "恢复游戏",
        abort: "中止本局",
        transfer: "移交房主",
        rotate: "更换房号",
        title: "修改房名",
        kick: "移除玩家",
        watch: "设置观战",
        "revoke-watch": "撤销观战码",
        "remove-spectator": "移除观战",
        save: "发布公告",
        remove: "下架公告",
        config: "系统配置",
        invite: "更换邀请码",
        create: "更换建房口令",
        password: "修改管理密码",
        toggle: "管理员状态",
        add: "添加管理员",
        lock: "锁房设置",
      } as Record<string, string>
    )[key] || key
  );
}
