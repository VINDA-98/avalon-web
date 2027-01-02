import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { button, register, find } from "./accounts";

test.use({ actionTimeout: 6500 });
const base = "http://127.0.0.1:5197/";
test.use({
  channel: "chrome",
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const chair = (p: Page, n: number) => p.locator(".seats .chair").nth(n - 1);
const dialog = (p: Page) =>
  p.locator('[role="dialog"]:not(.van-toast)').filter({ visible: true });
async function view(p: Page) {
  return p.evaluate(async () =>
    (
      await fetch("/api/v1/view", {
        headers: { "X-Tab": sessionStorage.getItem("controller")! },
      })
    ).json(),
  );
}
async function create(p: Page, pass: string) {
  await button(p, "创建房间").tap();
  await p.getByPlaceholder("房主专用").fill("local-fixture-only");
  await p.getByRole("switch", { name: "使用默认密码" }).click();
  await p.getByPlaceholder("单独设置").fill(pass);
  await p.locator(".sheet .primary").tap();
  await expect(p.locator(".room-code")).toBeVisible();
  return (await view(p)).View.Code;
}
async function join(p: Page, code: string, pass: string) {
  await find(p, code);
  await p.getByPlaceholder("由房主私下告知").fill(pass);
  await p.locator(".arrival button[type=submit]").tap();
  await expect(p.locator(".p-lobby")).toBeVisible();
}
async function closeRoom(p: Page) {
  await button(p, "房间管理").tap();
  await dialog(p).getByText("永久解散房间", { exact: true }).tap();
  await button(p, "确认解散").tap();
  await expect(p.locator(".hallbody")).toBeVisible();
}
test("role variety toggles on an existing room and survives a reload", async ({
  page: p,
}) => {
  await p.goto(base);
  await register(p, "星" + randomUUID().slice(0, 3));
  await create(p, randomUUID());
  for (const on of [true, false]) {
    await button(p, "房间管理").tap();
    await dialog(p).getByText("人数与角色", { exact: true }).tap();
    const toggle = dialog(p).getByRole("switch", { name: "增强角色随机率" });
    await expect(toggle).toHaveAttribute("aria-checked", String(!on));
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-checked", String(on));
    if (on)
      await p.screenshot({
        path: test.info().outputPath("room-variety.png"),
        animations: "disabled",
      });
    await button(p, "保存并重新准备").tap();
    await expect
      .poll(async () => !!(await view(p)).View.Config.RoleVariety)
      .toBe(on);
    await p.reload();
    await expect(p.locator(".room-code")).toBeVisible();
  }
  await closeRoom(p);
});
test("creation labels, empty title fallback, focused validation and global profile", async ({
  page: p,
}) => {
  test.setTimeout(50000);
  const tag = randomUUID().slice(0, 3),
    login = "月" + tag,
    nick = "风" + tag,
    pass = randomUUID();
  await p.goto(base);
  await register(p, login, pass);
  await p.locator(".user").tap();
  await button(p, "修改昵称").tap();
  const input = p.getByLabel("新昵称");
  await input.fill("五个字太长");
  await button(p, "保存昵称").tap();
  await expect(dialog(p)).toContainText("1–4");
  await input.fill(nick);
  await button(p, "保存昵称").tap();
  await expect(p.locator("header .user")).toHaveText(nick);
  await p.reload();
  await expect(p.locator("header .user")).toHaveText(nick);
  await p.locator(".user").tap();
  await expect(dialog(p)).toContainText(login);
  await button(p, "退出登录").tap();
  await p.getByPlaceholder("输入你的玩家名").fill(login);
  await p.getByPlaceholder("输入账号密码").fill(pass);
  await button(p, "进入大厅").tap();
  await expect(p.locator("header .user")).toHaveText(nick);
  await button(p, "创建房间").tap();
  const title = p.getByRole("textbox", { name: "房间名" });
  await p.getByRole("switch", { name: "使用默认密码" }).click();
  await expect(p.locator(".field-label small")).toHaveText([
    "选填",
    "必填",
    "必填",
  ]);
  await expect(title).toHaveAttribute("placeholder", new RegExp(nick));
  await title.tap();
  await expect(title).toHaveAttribute("placeholder", "");
  await title.fill("月夜圆桌");
  await title.blur();
  await title.tap();
  await expect(title).toHaveValue("月夜圆桌");
  await title.fill("");
  const submit = p.locator(".sheet .primary");
  await submit.tap();
  await expect(p.getByPlaceholder("房主专用")).toBeFocused();
  await p.getByPlaceholder("房主专用").fill("local-fixture-only");
  await submit.tap();
  await expect(p.getByPlaceholder("单独设置")).toBeFocused();
  await p.getByPlaceholder("单独设置").fill(randomUUID());
  await submit.tap();
  await expect(p.locator(".room-code")).toBeVisible();
  const r = (await view(p)).View;
  expect([r.Title, r.Members[0].Name]).toEqual([nick + "的圆桌", nick]);
  await button(p, "房间管理").tap();
  await expect(dialog(p)).not.toContainText("修改昵称");
  await dialog(p).getByLabel("关闭").tap();
  await button(p, "返回大厅").tap();
  await button(p, "保留房间并返回").tap();
  await p.locator(".user").tap();
  await expect(button(p, "修改昵称")).toBeDisabled();
  await dialog(p).getByLabel("关闭").tap();
  await button(p, "回到圆桌").first().tap();
  await closeRoom(p);
});

test("players can move, consent to an exchange and be removed from the correct avatar", async ({
  browser,
}) => {
  test.setTimeout(60000);
  const tag = randomUUID().slice(0, 3),
    pass = randomUUID();
  const pages = await Promise.all(
    [390, 320, 390].map((width) =>
      browser.newPage({
        viewport: { width, height: width === 320 ? 620 : 844 },
        hasTouch: true,
        isMobile: true,
      }),
    ),
  );
  const [h, p, b] = pages,
    errors: string[] = [];
  try {
    await Promise.all(
      pages.map(async (page, i) => {
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto(base);
        await register(page, tag + i);
      }),
    );
    const code = await create(h, pass);
    await join(p, code, pass);
    await button(h, "我已就绪").tap();
    await button(p, "调整座次").tap();
    await dialog(p).getByRole("button", { name: "8 号空位" }).tap();
    await button(p, "移至 8 号").tap();
    await expect(chair(h, 8)).toContainText(tag + "1");
    await expect(chair(h, 1)).toContainText("已准备");
    await expect(h.locator(".heart")).toContainText("2 / 8");
    await expect(chair(h, 2)).not.toContainText("离线");
    await expect(button(h, "邀请玩家")).toBeEnabled();
    await join(b, code, pass);
    await expect(chair(p, 2)).toContainText(tag + "2");
    await chair(b, 6).tap();
    await button(b, "确认换座").tap();
    await expect(chair(h, 6)).toContainText(tag + "2");
    await chair(p, 6).tap();
    await expect(dialog(p)).not.toContainText("移除成员");
    await dialog(p).getByText("邀请换座").tap();
    await button(p, "发送邀请").tap();
    await b.locator(".swap-hint").tap();
    await button(b, "婉拒").tap();
    await expect(p.locator(".swap-hint")).toHaveCount(0);
    await expect(chair(h, 8)).toContainText(tag + "1");
    await button(p, "调整座次").tap();
    await dialog(p)
      .getByRole("button", { name: "6 " + tag + "2" })
      .tap();
    await button(p, "邀请 6 号换座").tap();
    await b.locator(".swap-hint").tap();
    await button(b, "同意换座").tap();
    await expect(chair(h, 6)).toContainText(tag + "1");
    await expect(chair(h, 8)).toContainText(tag + "2");
    await chair(h, 6).tap();
    await dialog(h).getByText("移除成员").tap();
    await expect(h.locator(".van-dialog")).toContainText(tag + "1");
    await button(h, "确认移除").tap();
    await expect(p.locator(".hallbody")).toBeVisible();
    await expect(chair(h, 8)).toContainText(tag + "2");
    await expect(chair(h, 6)).toContainText("空位");
    await expect(h.locator(".heart")).toContainText("2 / 8");
    await closeRoom(h);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(pages.map((p) => p.close()));
  }
});
