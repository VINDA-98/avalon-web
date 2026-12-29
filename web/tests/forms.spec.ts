import { test, expect } from "@playwright/test";
test.use({
  channel: "chrome",
  viewport: { width: 320, height: 620 },
  colorScheme: "dark",
  hasTouch: true,
  isMobile: true,
});
test.beforeEach(async ({ page }) => {
  await page.goto("http://127.0.0.1:5197");
});
test("field validation, private values, switching tabs and flexible room codes", async ({
  page: p,
}) => {
  const key = p.getByPlaceholder("输入建房口令"),
    pass = p.getByPlaceholder("单独设置密码");
  await p.getByRole("button", { name: "创建房间" }).tap();
  await expect(p.getByText("请输入昵称")).toBeVisible();
  await expect(p.getByText("请输入建房口令")).toBeVisible();
  await p.getByPlaceholder("怎么称呼你").fill("圆桌");
  await key.fill("fixture");
  await pass.fill("fixture");
  await p.getByRole("button", { name: "显示建房口令" }).tap();
  await expect(key).toHaveAttribute("type", "text");
  await p.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(key).toHaveAttribute("type", "password");
  await p.getByRole("button", { name: "创建房间" }).tap();
  await expect(p.getByText("请使用与建房口令不同的密码")).toBeVisible();
  await p.getByRole("button", { name: "加入房间" }).tap();
  await expect(p.getByPlaceholder("由房主提供")).toHaveValue("");
  await p.getByPlaceholder("8 位房间号").fill("ab-cd 1234");
  await expect(p.getByPlaceholder("8 位房间号")).toHaveValue("ABCD1234");
  await p.getByRole("button", { name: "创建房间" }).tap();
  await expect(key).toHaveValue("");
  await expect(p.getByPlaceholder("怎么称呼你")).toHaveValue("圆桌");
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBe(320);
});
test("conflicting roles cannot be saved, closing a draft restores the old rules", async ({
  page: p,
}) => {
  const open = p.getByRole("button", { name: "调整人数与角色" });
  await open.tap();
  const save = p.getByRole("button", { name: "使用此设置" });
  await p.getByRole("switch", { name: "莫德雷德" }).tap();
  await expect(p.getByRole("alert")).toContainText("红方超出 1 席");
  await expect(save).toBeDisabled();
  await p.getByRole("button", { name: "关闭", exact: true }).tap();
  await open.tap();
  await expect(p.getByRole("switch", { name: "莫德雷德" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  const fewer = p
    .getByRole("group", { name: "房间人数" })
    .getByRole("button")
    .first();
  await fewer.tap();
  await fewer.tap();
  await expect(p.getByRole("alert")).toContainText("5–6 人局");
  await p.getByRole("button", { name: "标准局" }).tap();
  await expect(save).toBeEnabled();
  await save.tap();
  await expect(open).toContainText("6 人局");
  await open.tap();
  await expect(p.getByRole("spinbutton")).toHaveValue("6");
  await expect(p.getByRole("switch", { name: "双兰斯洛特" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
});

test("same-tab invitations reset credentials and keep the nickname", async ({
  page,
}) => {
  const link = "http://127.0.0.1:5197/#join=sample";
  await page.getByPlaceholder("怎么称呼你").fill("在场");
  await page.getByPlaceholder("单独设置密码").fill("draft");
  await page.goto(link);
  await expect(page.getByText("已载入邀请")).toBeVisible();
  await expect(page.getByPlaceholder("由房主提供")).toHaveValue("");
  await page.getByRole("button", { name: "上帝观战" }).tap();
  await page.getByPlaceholder("6 位观战码").fill("123456");
  await page.getByPlaceholder("由房主提供").fill("draft");
  await page.goto(link + "2");
  await expect(page.getByPlaceholder("6 位观战码")).toHaveCount(0);
  await expect(page.getByPlaceholder("由房主提供")).toHaveValue("");
  await expect(page.getByPlaceholder("怎么称呼你")).toHaveValue("在场");
  await expect(page).toHaveURL("http://127.0.0.1:5197/");
});
