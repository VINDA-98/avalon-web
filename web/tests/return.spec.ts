import { test, expect } from "@playwright/test";
import { button } from "./accounts";

const base = "http://127.0.0.1:5197/";
test.use({
  channel: "chrome",
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});

test("initial synchronization failure does not report a logout", async ({
  page,
}) => {
  let offline = true;
  await page.route("**/api/v1/view", (route) =>
    offline
      ? route.abort()
      : route.fulfill({
          json: {
            View: null,
            Account: { Name: "骑士" },
            Hall: { Rooms: [], People: [] },
          },
        }),
  );
  await page.goto(base);
  await expect(button(page, "重新连接")).toBeVisible();
  await expect(page.locator(".authpanel")).toHaveCount(0);
  offline = false;
  await button(page, "重新连接").tap();
  await expect(page.locator(".hallbody")).toBeVisible();
});

test("invites require control, survive QR errors and close on transfer", async ({
  page,
}) => {
  const view = {
    ID: "local",
    Title: "棋局",
    Code: "TEST1234",
    Invite: "",
    Host: 1,
    Me: 1,
    Control: false,
    Stage: 1,
    Rev: 1,
    Game: 0,
    Members: [
      { Name: "一号", Avatar: 1, Online: true },
      { Name: "二号", Avatar: 2, Online: true },
    ],
    Phase: "lobby",
    Config: { N: 8, Twins: true, Lady: true, Early: true },
    Sizes: [3, 4, 4, 5, 5],
    Roles: [],
  };
  await page.route("**/api/v1/view", (route) =>
    route.fulfill({ json: { View: view } }),
  );
  await page.routeWebSocket("**/api/v1/events", () => {});
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toDataURL = () => {
      throw new Error("fixture");
    };
  });
  await page.goto(base);
  await expect(button(page, "在此页接管")).toBeVisible();
  await expect(button(page, "邀请玩家")).toHaveCount(0);
  await page.locator(".room-code").tap();
  await expect(
    page.locator(".van-popup[role=dialog]:not(.van-toast)"),
  ).toContainText("请先在此页接管");
  await page.goBack();
  await expect(
    page.locator(".van-popup[role=dialog]:not(.van-toast)"),
  ).toBeHidden();
  const update = async () =>
    page.evaluate(() => window.dispatchEvent(new Event("online")));
  view.Control = true;
  view.Invite = "fixture";
  view.Rev++;
  await update();
  await button(page, "返回大厅").tap();
  await expect(button(page, "保留房间并返回")).toBeVisible();
  const second = view.Members.pop()!;
  view.Rev++;
  view.Stage++;
  await update();
  await expect(page.locator(".departure")).toContainText("1 / 8");
  await button(page, "留在圆桌").tap();
  view.Members.push(second);
  view.Rev++;
  view.Stage++;
  await update();
  await button(page, "邀请玩家").tap();
  await expect(button(page, "重试二维码")).toBeVisible();
  await expect(button(page, "复制邀请链接")).toBeEnabled();
  await expect(page.locator(".codeCopy")).toContainText(view.Code);
  view.Host = 2;
  view.Invite = "";
  view.Rev++;
  await update();
  await expect(
    page.locator(".van-popup[role=dialog]:not(.van-toast)"),
  ).toBeHidden();
  await page.goBack();
  await expect(
    page.locator(".van-popup[role=dialog]:not(.van-toast)"),
  ).toContainText("离开这张圆桌");
  await button(page, "取消").tap();
  await expect(page.locator(".room-code")).toBeVisible();
});

for (const [width, phase, action] of [
  [320, "lobby", "close"],
  [1280, "result", "close"],
  [320, "propose", "close"],
  [1280, "propose", "close"],
  [320, "propose", "abort"],
  [1280, "propose", "abort"],
] as const) {
  test(`host reviews ${phase} room details before ${action} without typing at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 320 ? 600 : 820 });
    const abort = action === "abort";
    const settled = phase === "result";
    const live = phase === "propose";
    const view = {
      ID: "room-fixture",
      Title: "骑士的圆桌",
      Code: "ABCD3456",
      Host: 1,
      Me: 1,
      Control: true,
      Stage: 1,
      Rev: 4,
      Game: settled || live ? 1 : 0,
      Phase: String(phase),
      Leader: 2,
      Quest: 1,
      Team: [] as number[],
      Winner: settled ? "蓝" : "",
      Reason: "",
      Members: Array.from({ length: 5 }, (_, i) => ({
        Name: "玩家" + (i + 1),
        Avatar: i + 1,
        Online: i < 3,
        Left: settled && i === 4,
      })),
      Spectators: [{ Name: "观众", Online: true }],
      Config: { N: 5, First: 1 },
      Sizes: [2, 3, 2, 3, 3],
      Roles: [],
      History: [],
    };
    const after = abort
      ? {
          ...view,
          Phase: "lobby",
          Locked: true,
          Stage: view.Stage + 2,
          Rev: view.Rev + 2,
        }
      : null;
    const writes: Record<string, unknown>[] = [];
    await page.routeWebSocket("**/api/v1/events", () => {});
    await page.route("**/api/v1/view", (route) =>
      route.fulfill({
        json: {
          View: writes.length ? after : view,
          Account: { Name: "玩家1" },
          Hall: { Rooms: [], People: [] },
        },
      }),
    );
    await page.route("**/api/v1/action", (route) => {
      writes.push(route.request().postDataJSON());
      return route.fulfill({ json: true });
    });
    await page.goto(base);
    const preview = page.getByLabel(abort ? "待中止对局" : "待解散房间");
    const confirm = button(page, abort ? "确认中止" : "确认解散");
    const open = async () => {
      await button(page, "房间管理").tap();
      if (!live) await expect(button(page, "中止本局")).toHaveCount(0);
      await button(page, abort ? "中止本局" : "永久解散房间").tap();
      await expect(preview).toContainText(view.Code);
    };
    if (live) {
      await open();
      await expect(preview).toContainText("游戏中 · 队长组队");
      await expect(page.locator(".sheet")).toContainText("不计胜负");
      if (abort) {
        await expect(page.locator(".sheet")).toContainText("保留房号");
        await expect(button(page, "确认解散")).toHaveCount(0);
      }
    } else {
      if (settled) {
        await expect(button(page, "返回大厅")).toHaveCount(0);
        await button(page, "房间管理").tap();
        await button(page, "离开或移交").tap();
      } else await button(page, "返回大厅").tap();
      await button(page, "解散房间").tap();
      await expect(preview).toContainText(view.Code);
      await expect(preview).toContainText(settled ? "已结算" : "等待开始");
    }
    await expect(preview).toContainText(
      (settled ? 4 : 5) + " 名玩家 · 1 名观战者",
    );
    await expect(page.locator(".sheet input")).toHaveCount(0);
    await button(page, "取消").tap();
    await expect(preview).toHaveCount(0);
    await open();
    if (live) {
      view.Phase = "vote";
      view.Team = [1, 2];
      view.Stage++;
    } else view.Code = "NEWR6789";
    view.Rev++;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(preview).toHaveCount(0);
    expect(writes).toHaveLength(0);
    if (live) {
      // Advancing to a vote opens the ballot automatically. Dismiss it without voting.
      await page
        .getByRole("dialog", { name: "组队表决" })
        .getByLabel("关闭")
        .tap();
    }
    await open();
    if (live) await expect(preview).toContainText("游戏中 · 组队表决");
    await expect(confirm).toBeInViewport();
    expect(
      await preview.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await confirm.tap();
    if (abort) {
      await expect(page.locator(".room-code")).toContainText(view.Code);
      await button(page, "房间管理").tap();
      await expect(
        page.getByRole("switch", { name: "锁定房间" }),
      ).toBeChecked();
      await expect(button(page, "中止本局")).toHaveCount(0);
    } else await expect(page.locator(".hallbody")).toBeVisible();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      Kind: action,
      Room: view.ID,
      Rev: view.Rev,
      Stage: view.Stage,
    });
    if (!abort) expect(writes[0].Code).toBe(view.Code.slice(-2));
  });
}
