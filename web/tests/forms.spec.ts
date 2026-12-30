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
  const twins = p.getByRole("switch", { name: "双兰斯洛特" });
  const lady = p.getByRole("switch", { name: "湖中女神" });
  await expect(twins).toBeDisabled();
  await expect(lady).toBeDisabled();
  await expect(p.getByRole("switch", { name: "提前刺杀" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(p.getByText(/需 7 人起/)).toBeVisible();
  await expect(save).toBeEnabled();
  await save.tap();
  await expect(open).toContainText("6 人局");
  await open.tap();
  await expect(p.getByRole("spinbutton")).toHaveValue("6");
  await expect(p.getByRole("switch", { name: "双兰斯洛特" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await p
    .getByRole("group", { name: "房间人数" })
    .getByRole("button")
    .last()
    .tap();
  await expect(twins).toHaveAttribute("aria-checked", "true");
  await expect(lady).toHaveAttribute("aria-checked", "true");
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

test("recommended lineups follow the selected size and preserve manual switches", async ({
  page: p,
}) => {
  await p.getByRole("button", { name: "调整人数与角色" }).tap();
  const step = p.getByRole("group", { name: "房间人数" }).getByRole("button");
  for (let i = 0; i < 3; i++) await step.first().tap();
  const sw = (name: string) => p.getByRole("switch", { name, exact: true });
  for (let n = 5; n <= 10; n++) {
    if (n > 5) await step.last().tap();
    await p.getByRole("button", { name: new RegExp(n + " 人推荐") }).tap();
    for (const [label, checked] of Object.entries({
      湖中女神: n >= 7,
      双兰斯洛特: n >= 8,
      提前刺杀: n === 8 || n === 10,
      莫德雷德: n === 10,
    }))
      await expect(sw(label)).toHaveAttribute("aria-checked", String(checked));
    await expect(p.getByRole("button", { name: "使用此设置" })).toBeEnabled();
  }
  await step.first().tap();
  await expect(sw("莫德雷德")).toHaveAttribute("aria-checked", "false");
  await step.last().tap();
  await expect(sw("莫德雷德")).toHaveAttribute("aria-checked", "true");
  await sw("双兰斯洛特").tap();
  await expect(sw("双兰斯洛特")).toHaveAttribute("aria-checked", "false");
});
