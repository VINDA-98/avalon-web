import { test, expect, type Page } from "@playwright/test";
import { button } from "./accounts";
test.use({
  channel: "chrome",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
const base = "http://127.0.0.1:5197/";
async function session(page: Page, signed = false) {
  await page.addInitScript(() => {
    const back = history.back.bind(history);
    (window as any).backs = 0;
    history.back = () => {
      (window as any).backs++;
      back();
    };
  });
  const m = { reads: 0, posts: 0, fail: 0, drop: false, slow: false, signed };
  await page.route("**/api/v1/view", async (r) => {
    m.reads++;
    if (m.fail > 0) {
      m.fail--;
      return r.abort("connectionreset");
    }
    if (m.slow) await new Promise((r) => setTimeout(r, 2350));
    return r.fulfill({
      json: {
        Account: m.signed ? { Name: "骑士" } : null,
        View: null,
        CSRF: "fixture",
        Hall: { Rooms: [], People: [] },
      },
    });
  });
  await page.route("**/api/v1/action", async (r) => {
    m.posts++;
    m.signed = !m.signed;
    if (m.drop) return r.abort("connectionreset");
    return r.fulfill({ json: true });
  });
  await page.goto(base);
  await expect(page.locator(signed ? ".hallbody" : ".authpanel")).toBeVisible();
  if (signed) await page.locator(".user").tap();
  else {
    await page.getByPlaceholder("输入你的玩家名").fill("骑士");
    await page.getByPlaceholder("输入账号密码").fill("fixture-only");
  }
  return m;
}
for (const logout of [true, false])
  for (const failure of ["normal", "dropped", "offline", "read", "slow"]) {
    test((logout ? "logout" : "login") + " " + failure, async ({ page }) => {
      const m = await session(page, logout);
      const buttonName = logout ? "退出登录" : "进入大厅";
      m.drop = failure === "dropped";
      if (failure === "offline") {
        m.fail = 10;
        await page.evaluate(() => window.dispatchEvent(new Event("offline")));
        await button(page, buttonName).tap();
        await expect(page.locator(".error").first()).toContainText("尚未发送");
        expect(m.posts).toBe(0);
        m.fail = 0;
        await page.evaluate(() => window.dispatchEvent(new Event("online")));
        await expect.poll(() => m.reads).toBeGreaterThanOrEqual(3);
      }
      if (failure === "read") m.fail = 1;
      m.slow = failure === "slow";
      await button(page, buttonName).tap();
      if (failure === "read" || failure === "slow") {
        if (logout) await expect(page.locator(".hallbody")).toBeHidden();
        else await expect(page.locator(".authpanel .primary")).toBeDisabled();
      }
      await expect(
        page.locator(logout ? ".authpanel" : ".hallbody"),
      ).toBeVisible();
      expect(m.posts).toBe(1);
      if (logout) {
        await expect
          .poll(() =>
            page.evaluate(() => [
              (window as any).backs,
              !!history.state?.avalonGuard,
            ]),
          )
          .toEqual([1, false]);
        await expect(page).toHaveURL(base);
      }
      if (failure === "normal" || failure === "slow" || failure === "dropped")
        expect(m.reads).toBe(2);
    });
  }
test("leaving the lobby releases its pending background before logout completes", async ({
  page,
}) => {
  let started = 0;
  await page.route("**/avalon.webp*", (r) => {
    if (r.request().resourceType() === "fetch") {
      started++;
      return;
    }
    return r.continue();
  });
  await session(page, true);
  await expect.poll(() => started).toBe(1);
  const cancelled = page.waitForEvent("requestfailed", {
    predicate: (r) => r.url().includes("/avalon.webp"),
  });
  await button(page, "退出登录").tap();
  await cancelled;
  await expect(page.locator(".authpanel")).toBeVisible();
});
test("manual room refresh yields a pending cover and then restores it", async ({
  page,
}) => {
  let count = 0;
  await page.route("**/avalon.webp*", (r) => {
    if (r.request().resourceType() === "fetch" && ++count === 1) return;
    return r.continue();
  });
  const m = await session(page, true);
  await button(page, "关闭").tap();
  await expect.poll(() => count).toBe(1);
  const cancel = page.waitForEvent("requestfailed", {
    predicate: (r) => r.url().includes("/avalon.webp"),
  });
  m.slow = true;
  const refresh = button(page, "刷新房间");
  await refresh.tap();
  await cancel;
  await refresh.tap();
  await expect(refresh).toHaveAttribute("aria-busy", "false");
  await expect.poll(() => count).toBe(2);
  expect(m.posts).toBe(0);
  expect(m.reads).toBe(2);
});
test("slow initial read has no polling duplicate", async ({ page }) => {
  let count = 0;
  await page.route("**/api/v1/view", async (r) => {
    count++;
    await new Promise((r) => setTimeout(r, 2100));
    await r.fulfill({ json: { Account: null, View: null } });
  });
  await page.goto(base);
  await expect(page.locator(".authpanel")).toBeVisible();
  expect(count).toBe(1);
});
