import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Use the real embedded UI. No production login, credentials or writes.
const origin = "http://127.0.0.1:18182";
const room = {
  ID: "fixture-room-001",
  Rev: 17,
  Code: "ABC23456",
  Title: "回归测试",
  Phase: "vote",
  Live: true,
  Host: 1,
  Owner: "圆桌",
  Online: 8,
  N: 8,
  Seats: Array.from({ length: 8 }, (_, i) => ({
    Name: "玩家" + (i + 1),
    Online: true,
  })),
  Watch: [{ Name: "观众", Online: true }],
  Alerts: [],
};
const user = {
  id: "fixture-user-001",
  name: "昵称",
  login: "原名",
  status: "normal",
  version: 3,
  room: room.ID,
  room_rev: room.Rev,
  code: room.Code,
  phase: room.Phase,
  online: true,
  seat: 3,
  total: 1,
  devices: [],
};
async function consolePage(
  page: Page,
  role = "root",
  signedIn = true,
  rooms = [room],
) {
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  const data: Record<string, unknown> = {
    "auth/me": {
      Login: "fixture",
      Role: role,
      Until: Math.floor(Date.now() / 1000) + 600,
    },
    dashboard: {
      Rooms: rooms,
      Limit: 20,
      Users: 8,
      Online: 8,
      Games: 0,
      New: 0,
      Creation: true,
    },
    statistics: [],
    "audit-logs": [],
    users: [user],
    ["users/" + user.id]: user,
    "system/config": {
      Options: { Creation: true, Registration: true },
      Rev: 1,
    },
    announcements: [],
    admins: [],
  };
  await page.route(origin + "/admin/api/v2/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.slice("/admin/api/v2/".length);
    if (req.method() === "GET") {
      if (path === "auth/me" && !signedIn)
        return route.fulfill({ body: "null", contentType: "application/json" });
      if (!(path in data))
        return route.fulfill({
          status: 404,
          json: { Error: "未配置测试数据" },
        });
      return route.fulfill({ json: data[path] });
    }
    const body = req.postDataJSON();
    writes.push({ path, body });
    if (path === "auth/login") signedIn = true;
    return route.fulfill({ json: { Op: body.Op, Action: path, OK: true } });
  });
  await page.goto(origin);
  if (signedIn) await expect(page.getByText("实时概览")).toBeVisible();
  return writes;
}
async function navigate(page: Page, name: string) {
  const menu = page.getByRole("button", { name: "打开导航" });
  if (await menu.isVisible()) await menu.click();
  await page.locator("nav").getByRole("button", { name, exact: true }).click();
  await expect(page.locator("h1")).toHaveText(name);
}
async function confirm(page: Page) {
  const d = page.getByRole("dialog");
  await expect(d.getByLabel(/动态码|验证器|^管理密码/)).toHaveCount(0);
  await d.getByRole("button", { name: /^确认/ }).click();
}
test.use({ channel: "chrome" });
test("admin signs in with only account and password and adds an unpaired viewer", async ({
  page,
}) => {
  const writes = await consolePage(page, "root", false);
  await expect(page.locator("form input")).toHaveCount(2);
  const pass = randomUUID();
  await page.getByLabel("管理员账号").fill("fixture");
  await page.getByLabel("管理密码").fill(pass);
  await page.getByRole("button", { name: "登录管理中心" }).click();
  await expect(page.getByText("实时概览")).toBeVisible();
  expect(writes).toEqual([
    { path: "auth/login", body: { Login: "fixture", Pass: pass } },
  ]);
  await navigate(page, "管理设置");
  await expect(page.getByText(/动态码|验证器/)).toHaveCount(0);
  await page.getByPlaceholder(/账号，字母开头/).fill("reviewer");
  const add = page.getByRole("button", { name: "添加管理员", exact: true });
  await add.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  expect(writes).toHaveLength(1);
  await add.click();
  const next = randomUUID();
  await dialog.getByLabel("新管理员密码").fill(next);
  await dialog.getByLabel("再次输入").fill(next);
  await confirm(page);
  await expect(dialog).not.toBeVisible();
  expect(writes[1].body).toEqual({
    Confirm: "admins/add",
    Login: "reviewer",
    Scope: "viewer",
    Secret: next,
    Reason: "",
    Op: expect.any(String),
  });
});
test("admin mobile navigation and live room confirmation", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const writes = await consolePage(page);
  for (const name of [
    "工作台",
    "用户管理",
    "对局管理",
    "系统管理",
    "操作审计",
    "管理设置",
    "房间管理",
  ]) {
    await navigate(page, name);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  }
  await page.locator("button.roomline").first().click();
  await page.getByRole("button", { name: "强制解散房间" }).click();
  const d = page.getByRole("dialog");
  await expect(d).toContainText("8 名玩家 · 1 名观战者");
  await expect(d).toContainText(room.Code);
  await expect(d).toContainText("游戏中 · 组队表决");
  await expect(d.locator("input[required]")).toHaveCount(0);
  await expect(d.getByLabel(/房号|选中数量/)).toHaveCount(0);
  await d.getByRole("button", { name: "取消", exact: true }).click();
  expect(writes).toHaveLength(0);
  await page.getByRole("button", { name: "强制解散房间" }).click();
  await confirm(page);
  await expect(d).not.toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    path: "rooms/" + room.ID + "/close",
    body: {
      Confirm: "rooms/" + room.ID + "/close",
      Value: true,
      Rev: room.Rev,
      Code: room.Code,
    },
  });
});
for (const width of [320, 1440]) {
  test(`batch close previews latest rooms without typing at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 640 });
    const lobby = {
      ...room,
      ID: "fixture-room-002",
      Code: "XYZ23456",
      Phase: "lobby",
      Live: false,
      Seats: room.Seats.slice(0, 2),
      Online: 2,
      Watch: [],
    };
    const paused = {
      ...room,
      ID: "fixture-room-003",
      Code: "JKL23456",
      Paused: true,
      Phase: "mission",
      Rev: 6,
      Watch: [],
    };
    const rooms = [room, lobby, paused];
    const writes = await consolePage(page, "operator", true, rooms);
    await navigate(page, "房间管理");
    await page.getByRole("button", { name: "选择非游戏房间" }).click();
    await expect(page.getByLabel("选择 " + lobby.Code)).toBeChecked();
    await expect(page.getByLabel("选择 " + room.Code)).not.toBeChecked();
    await page.getByLabel("选择 " + paused.Code).check();
    const open = page.getByRole("button", { name: "批量解散 (2)" });
    await open.click();
    const d = page.getByRole("dialog");
    await expect(d).toContainText("共 2 间房，10 人");
    await expect(d).not.toContainText(room.Code);
    await d.getByRole("button", { name: "取消", exact: true }).click();
    expect(writes).toHaveLength(0);

    // A player joins after selection, before opening a new confirmation.
    lobby.Rev++;
    lobby.Seats.push(room.Seats[2]);
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await expect(
      page.locator("button.roomline").filter({ hasText: lobby.Code }),
    ).toContainText("/ 3");
    await open.click();
    const items = d.getByRole("listitem");
    await expect(items).toHaveCount(2);
    await expect(items.first()).toContainText(lobby.Code);
    await expect(items.first()).toContainText("等待开始");
    await expect(items.first()).toContainText("3 名玩家 · 0 名观战者");
    await expect(items.last()).toContainText(paused.Code);
    await expect(items.last()).toContainText("已暂停 · 任务执行");
    await expect(items.last()).toContainText("8 名玩家 · 0 名观战者");
    await expect(d).toContainText("共 2 间房，11 人");
    await expect(d).toContainText("将立即终止 1 场对局");
    await expect(d.locator("input[required]")).toHaveCount(0);
    await expect(d.getByLabel(/房号|选中数量/)).toHaveCount(0);
    expect(await d.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await confirm(page);
    await expect(d).not.toBeVisible();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      path: "rooms/batch-close",
      body: {
        Confirm: "rooms/batch-close",
        Value: true,
        Text: "2",
        Rooms: [lobby, paused].map(({ ID, Rev, Code }) => ({ ID, Rev, Code })),
      },
    });
  });
}
for (const width of [320, 1440]) {
  test(`room controls preview the target and submit without typing a code at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    const current = { ...room, WatchEnabled: true };
    const writes = await consolePage(page, "operator", true, [current]);
    await navigate(page, "房间管理");
    await page.locator("button.roomline").first().click();
    const dialog = page.getByRole("dialog");
    const rotate = page.getByRole("button", { name: "更换房号", exact: true });
    await rotate.click();
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    expect(writes).toHaveLength(0);
    const actions = [
      ["暂停对局", "pause", "保留当前进度", {}],
      ["更换房号", "rotate", "旧邀请", {}],
      ["移交房主", "transfer", "2 号 玩家2", { Seat: 2 }],
      ["移除", "remove-spectator", "观众", { Seat: 1 }],
      ["关闭观战", "watch", "移除全部观战者", { Value: false }],
      ["撤销观战码", "revoke-watch", "继续观战", {}],
    ] as const;
    for (const [button, action, impact, fields] of actions) {
      await page
        .getByRole("button", { name: button, exact: true })
        .first()
        .click();
      await expect(dialog).toContainText(room.Code);
      await expect(dialog).toContainText("游戏中 · 组队表决");
      await expect(dialog).toContainText("8 名玩家 · 1 名观战者");
      await expect(dialog).toContainText(impact);
      await expect(dialog.locator("input[required]")).toHaveCount(0);
      await expect(dialog.getByLabel(/房号/)).toHaveCount(0);
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await confirm(page);
      await expect(dialog).not.toBeVisible();
      const path = "rooms/" + room.ID + "/" + action;
      expect(writes.at(-1)).toMatchObject({
        path,
        body: { ...fields, Code: room.Code, Rev: room.Rev, Confirm: path },
      });
    }
    expect(writes).toHaveLength(actions.length);
  });
}
test("room credentials require the new value only", async ({ page }) => {
  const writes = await consolePage(page);
  await navigate(page, "房间管理");
  await page.locator("button.roomline").first().click();
  await page.getByLabel("改密时锁房并换号").check();
  await page.getByRole("button", { name: "重置房间密码" }).click();
  const d = page.getByRole("dialog");
  await expect(d).toContainText("同时锁房并更换房号");
  await expect(d.getByLabel(/房号/)).toHaveCount(0);
  const value = randomUUID();
  await d.getByLabel("新房间密码").fill(value);
  await d.getByLabel("再次输入").fill(value);
  await confirm(page);
  await expect(d).not.toBeVisible();
  expect(writes[0].body).toMatchObject({
    Value: true,
    Secret: value,
    Code: room.Code,
    Rev: room.Rev,
  });
});
test("room announcement uses selected room and shows the same preview", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  const writes = await consolePage(page);
  await navigate(page, "系统管理");
  await page.locator("#announce textarea").fill("比赛提醒");
  await page.getByLabel("公告范围").selectOption("room");
  await page.getByLabel("公告目标房间").selectOption(room.Code);
  await page.getByRole("button", { name: "发布公告" }).click();
  const d = page.getByRole("dialog");
  await expect(d).toContainText(room.Code);
  await expect(d).toContainText("比赛提醒");
  await expect(d.locator("input[required]")).toHaveCount(0);
  await confirm(page);
  await expect(d).not.toBeVisible();
  expect(writes[0]).toMatchObject({
    path: "announcements/save",
    body: { Scope: "room", Code: room.Code, Text: "比赛提醒" },
  });
});
test("admin desktop nickname and temporary credential keep seat revision", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const writes = await consolePage(page);
  await navigate(page, "用户管理");
  await page.locator("button.roomline").first().click();
  await page.getByLabel("显示昵称").fill("新名字");
  await page.getByRole("button", { name: "修改昵称" }).click();
  const d = page.getByRole("dialog");
  await expect(d).toContainText("登录名 原名");
  await confirm(page);
  await expect(d).not.toBeVisible();
  expect(writes[0]).toMatchObject({
    path: "users/" + user.id + "/nickname",
    body: { Value: false, Text: "新名字", Rev: 3 },
  });
  await page.getByRole("button", { name: "重置密码" }).click();
  await d.getByRole("button", { name: "生成临时密码" }).click();
  const mandatory = d.getByLabel("下次登录必须改密");
  await expect(mandatory).toBeChecked();
  await expect(mandatory).toBeDisabled();
  await confirm(page);
  await expect(d).not.toBeVisible();
  expect(writes[1].body).toMatchObject({
    Value: true,
    Room: room.ID,
    RoomRev: room.Rev,
    Rev: 3,
    Secret: expect.any(String),
  });
  expect(writes[0].body.Op).not.toBe(writes[1].body.Op);
  for (const { body, path } of writes) {
    expect(body.Confirm).toBe(path);
    expect(body).not.toHaveProperty("Pass");
    expect(body).not.toHaveProperty("OTP");
  }
});
test("read-only console keeps destructive controls hidden", async ({
  page,
}) => {
  const writes = await consolePage(page, "viewer");
  await navigate(page, "用户管理");
  await page.locator("button.roomline").first().click();
  await expect(
    page.getByRole("heading", { name: "昵称 · 原名" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "重置密码" })).toHaveCount(0);
  await page.getByRole("button", { name: /查看房间/ }).click();
  await expect(page.getByText("玩家席位")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /解散|移交房主|暂停对局/ }),
  ).toHaveCount(0);
  expect(writes).toHaveLength(0);
});
