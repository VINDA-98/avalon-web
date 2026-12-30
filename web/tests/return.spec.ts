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
