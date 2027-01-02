import { test, expect, type Locator } from "@playwright/test";
import sharp from "sharp";
import { button } from "./accounts";

test.use({ channel: "chrome", hasTouch: true, isMobile: true });

// Sample just the text box, not the button's bright ornamental edges. A
// visible DOM node can still have dark text on an equally dark gradient.
async function readable(label: Locator) {
  await expect(label).toBeInViewport({ ratio: 1 });
  const pixels = await sharp(await label.screenshot())
    .removeAlpha()
    .raw()
    .toBuffer();
  const linear = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  let min = 1,
    max = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    const l =
      0.2126 * linear(pixels[i]) +
      0.7152 * linear(pixels[i + 1]) +
      0.0722 * linear(pixels[i + 2]);
    min = Math.min(min, l);
    max = Math.max(max, l);
  }
  expect(
    (max + 0.05) / (min + 0.05),
    await label.innerText(),
  ).toBeGreaterThanOrEqual(4.5);
}

for (const dark of [true, false]) {
  test(`room confirmations stay readable in ${dark ? "dark" : "light"} mode`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const view = {
      ID: "fixture",
      Title: "月下圆桌",
      Code: "TEST1234",
      Host: 1,
      Me: 1,
      Control: true,
      Stage: 1,
      Rev: 1,
      Game: 0,
      Phase: "lobby",
      Config: { N: 5, First: 1 },
      Sizes: [2, 3, 2, 3, 3],
      Roles: [],
      History: [],
      Members: ["月下骑士", "守夜骑士", "旅人", "圆桌", "北星"].map(
        (Name, i) => ({ Name, Avatar: i + 1, Online: true }),
      ),
    };
    await page.routeWebSocket("**/api/v1/events", () => {});
    await page.route("**/api/v1/view", (route) =>
      route.fulfill({ json: { View: view } }),
    );
    await page.goto("http://127.0.0.1:5197/");
    await button(page, "房间管理").tap();
    if (!dark) await page.getByRole("switch", { name: "深色模式" }).tap();
    await page.getByRole("dialog").getByText("调整座次", { exact: true }).tap();
    const picker = page.getByRole("dialog", { name: "调整座次" });
    for (const name of ["2 守夜骑士", "1 月下骑士", "调整座次"]) {
      await picker.getByRole("button", { name, exact: true }).tap();
    }
    const dialog = page.locator(".van-dialog");
    const label = dialog.locator(".van-dialog__confirm .van-button__text");
    // A visible Vant dialog can still be blending with its backdrop.
    await expect(label).toHaveText("确认换座");
    await expect(dialog).toHaveCSS("opacity", "1");
    await readable(dialog.locator(".van-dialog__message"));
    await readable(label);
    await label.hover();
    await page.mouse.down();
    await expect(dialog.locator(".van-dialog__confirm:active")).toBeVisible();
    await readable(label);
    await page.mouse.move(1, 1);
    await page.mouse.up();
    await button(page, "取消").tap();
    await page.locator(".seats .chair").nth(1).tap();
    await page.getByRole("dialog").getByText("移除成员", { exact: true }).tap();
    await expect(label).toHaveText("确认移除");
    await expect(dialog).toHaveCSS("opacity", "1");
    await readable(label);
    await button(page, "取消").tap();

    Object.assign(view, {
      Phase: "result",
      Game: 1,
      Stage: 2,
      Rev: 2,
      Leader: 2,
      Quest: 1,
      Team: [],
      Winner: "蓝",
    });
    await page.setViewportSize({ width: 568, height: 320 });
    await page.reload();
    await button(page, "调整阵容与座次").tap();
    await expect(dialog).toHaveCSS("opacity", "1");
    await readable(dialog.locator("p").first());
    await expect(label).toHaveText("返回等待圆桌");
    await readable(label);
    await button(page, "取消").tap();
    await expect(dialog).toBeHidden();
  });
}
