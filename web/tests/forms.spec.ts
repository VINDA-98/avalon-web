import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { button, register } from "./accounts";
test.use({
  channel: "chrome",
  viewport: { width: 320, height: 620 },
  colorScheme: "dark",
  isMobile: true,
  hasTouch: true,
});
test.beforeEach(async ({ page }) => {
  await page.goto("http://127.0.0.1:5197/");
});
const handle = () => randomUUID().slice(0, 4);
test("invite, login, refreshed session and private fields", async ({
  page: p,
}) => {
  const name = handle(),
    pass = randomUUID();
  await button(p, "蓝方骑士").tap();
  await expect(p.locator(".motto")).toContainText("守住梅林");
  await button(p, "注册").tap();
  await p.getByPlaceholder("输入你的玩家名").fill(name + "多余");
  await button(p, "注册并进入").tap();
  await expect(p.getByRole("alert")).toContainText("1–4");
  await expect(p.getByPlaceholder("输入你的玩家名")).toHaveValue(name + "多余");
  await p.getByPlaceholder("输入你的玩家名").fill(name);
  await p.getByPlaceholder("至少 8 位").fill(pass);
  const invite = p.getByPlaceholder("请输入朋友分享的邀请码");
  await invite.fill("invalid");
  await button(p, "注册并进入").tap();
  await expect(p.getByRole("alert")).toContainText("邀请码");
  await invite.fill("invite-fixture-only");
  await button(p, "注册并进入").tap();
  await expect(p.locator(".hallbody")).toBeVisible();
  await p.reload();
  await p.locator(".user").tap();
  await expect(p.getByText(/到期/)).toBeVisible();
  await button(p, "退出登录").tap();
  await p.getByPlaceholder("输入你的玩家名").fill(name.toUpperCase());
  await p.getByPlaceholder("输入账号密码").fill(pass);
  await button(p, "进入大厅").tap();
  await expect(p.locator(".hallbody")).toBeVisible();
  await button(p, "创建房间").tap();
  const key = p.getByPlaceholder("房主专用");
  await key.fill(pass);
  await p.getByRole("switch", { name: "使用默认密码" }).click();
  await p.getByPlaceholder("单独设置").fill(pass);
  await button(p, "显示密码").first().tap();
  await expect(key).toHaveAttribute("type", "text");
  await p.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(key).toHaveAttribute("type", "pass" + "word");
  await p.locator(".sheet .primary").tap();
  await expect(p.getByRole("alert")).toContainText("不同");
  await button(p, "关闭").tap();
  await button(p, "创建房间").tap();
  await expect(key).toHaveValue("");
  await button(p, "关闭").tap();
  await button(p, "输入房号").tap();
  const code = p.getByPlaceholder("输入八位房号");
  await code.fill("ab-cd 1234");
  await expect(code).toHaveValue("ABCD1234");
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBe(320);
});
test("invitation survives login and clears secrets when replaced", async ({
  page: p,
}) => {
  await register(p, handle());
  await p.route("**/api/v1/view", async (route) => {
    const data = {
      Account: { Name: "骑士" },
      Hall: { People: [], Rooms: [] as object[] },
      View: null,
    };
    data.Hall.Rooms = [
      {
        Code: "ABCD1234",
        Title: "测试邀请",
        Seats: 1,
        N: 8,
        Phase: "lobby",
        Invited: true,
      },
    ];
    await route.fulfill({ json: data });
  });
  await p.goto("http://127.0.0.1:5197/#join=sample");
  const door = p.getByPlaceholder("由房主私下告知");
  await door.fill("sample");
  await p.reload();
  await expect(door).toHaveValue("");
  await door.fill("sample");
  await p.evaluate(() => (location.hash = "join=second"));
  await expect(door).toHaveValue("");
  await expect(p.locator(".arrival")).toBeVisible();
});
test("role conflicts, recommended lineups, suspended extensions and cancellation", async ({
  page: p,
}) => {
  await register(p, handle());
  await button(p, "创建房间").tap();
  const variety = p.getByRole("switch", { name: "增强角色随机率" });
  await expect(variety).toHaveAttribute("aria-checked", "false");
  await variety.tap();
  await expect(variety).toHaveAttribute("aria-checked", "true");
  await p.screenshot({
    path: test.info().outputPath("variety-switch.png"),
    animations: "disabled",
  });
  const less = button(p, "减少人数"),
    more = button(p, "增加人数"),
    twins = button(p, "双兰斯洛特"),
    lady = button(p, "湖中女神");
  await p.locator(".sheet summary").tap();
  await button(p, "莫德雷德").tap();
  await expect(p.locator(".sheet .primary")).toBeDisabled();
  await expect(p.getByRole("alert")).toContainText("超出");
  await button(p, "关闭").tap();
  await button(p, "创建房间").tap();
  await expect(p.locator(".sheet .primary")).toBeEnabled();
  await expect(variety).toHaveAttribute("aria-checked", "false");
  await variety.tap();
  await less.tap();
  await less.tap();
  await expect(twins).toBeDisabled();
  await expect(lady).toBeDisabled();
  await more.tap();
  for (const el of [twins, lady])
    await expect(el).toHaveAttribute("aria-pressed", "true");
  await button(p, "恢复推荐").tap();
  await expect(twins).toHaveAttribute("aria-pressed", "false");
  await more.tap();
  await button(p, "恢复推荐").tap();
  await expect(twins).toHaveAttribute("aria-pressed", "true");
  await button(p, "标准局").tap();
  await expect(variety).toHaveAttribute("aria-checked", "true");
  for (const el of [twins, lady, button(p, "提前刺杀")])
    await expect(el).toHaveAttribute("aria-pressed", "false");
});
