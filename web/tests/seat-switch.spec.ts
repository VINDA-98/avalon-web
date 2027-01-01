import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { button, register, find } from "./accounts";

test.use({
  channel: "chrome",
  isMobile: true,
  hasTouch: true,
  viewport: { width: 390, height: 844 },
});
const base = "http://127.0.0.1:5197/";
const seat = (p: Page, n: number) => p.locator(".seats .chair").nth(n - 1);
const status = (p: Page, n: number) => seat(p, n).locator(".seat-status");
const state = (p: Page) =>
  p.evaluate(async () =>
    (
      await fetch("/api/v1/view", {
        headers: { "X-Tab": sessionStorage.getItem("controller")! },
      })
    ).json(),
  );
test("ready can be cancelled before a full table, after a pushed confirmation and before the host deals", async ({
  browser,
}) => {
  test.setTimeout(75000);
  const players: Page[] = [];
  const tag = randomUUID().slice(0, 3),
    pass = randomUUID().slice(0, 12);
  const errors: string[] = [];
  try {
    await Promise.all(
      Array.from({ length: 8 }, async (_, i) => {
        const p = await browser.newPage({
          isMobile: true,
          hasTouch: true,
          viewport:
            i === 1 ? { width: 320, height: 620 } : { width: 390, height: 844 },
        });
        p.on("pageerror", (e) => errors.push(e.message));
        players[i] = p;
        await p.goto(base);
        await register(p, tag + i);
      }),
    );
    const [owner, guest] = players;
    await button(owner, "创建房间").tap();
    await owner.getByPlaceholder("房主专用").fill("local-fixture-only");
    await owner.getByRole("switch", { name: "使用默认密码" }).click();
    await owner.getByPlaceholder("单独设置").fill(pass);
    await owner.locator(".sheet .primary").tap();
    await expect(owner.locator(".room-code")).toBeVisible();
    const code = (await state(owner)).View.Code;
    const join = async (p: Page) => {
      await find(p, code);
      await p.getByPlaceholder("由房主私下告知").fill(pass);
      await p.locator(".arrival button[type=submit]").tap();
      await expect(p.locator(".p-lobby")).toBeVisible();
    };
    await join(guest);
    await expect(status(owner, 2)).toHaveText("待准备");
    await expect(status(owner, 3)).toHaveCount(0);
    const submitted: boolean[] = [];
    let release!: () => void;
    const wait = new Promise<void>((resolve) => (release = resolve));
    await guest.route("**/api/v1/action", async (route) => {
      const body = route.request().postDataJSON();
      if (body.Kind !== "ready") return route.continue();
      submitted.push(body.Value);
      if (submitted.length !== 1) return route.continue();
      const response = await route.fetch();
      await wait;
      await route.fulfill({ response }).catch(() => {});
    });
    try {
      await button(guest, "我已就绪").tap();
      await expect(status(owner, 2)).toHaveText("已准备");
      await button(guest, "取消准备").tap({ timeout: 3000 });
      await expect(status(owner, 2)).toHaveText("待准备");
    } finally {
      release();
    }
    await button(guest, "我已就绪").tap();
    await expect(status(owner, 2)).toHaveText("已准备");
    await Promise.all(players.slice(2).map(join));
    await expect(status(owner, 2)).toHaveText("已准备");
    await expect(owner.locator(".heart")).toContainText("8 / 8");
    await Promise.all(
      players
        .filter((p) => p !== guest)
        .map((p) => button(p, "我已就绪").tap()),
    );
    await expect(button(owner, "开始发牌")).toBeEnabled();
    await button(guest, "取消准备").tap();
    await expect(owner.locator(".van-dialog")).toBeHidden();
    await expect(button(owner, "开始发牌")).toHaveCount(0);
    await expect(status(owner, 2)).toHaveText("待准备");
    expect((await state(owner)).View.Phase).toBe("lobby");
    expect(submitted).toEqual([true, false, true, false]);
    await button(guest, "我已就绪").tap();
    await expect(button(owner, "开始发牌")).toBeEnabled();
    await button(owner, "取消准备").tap();
    await expect(status(guest, 1)).toHaveText("待准备");
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(players.map((p) => p.close()));
  }
});

test("only the same account can move a seat, two device confirmations have a single winner", async ({
  browser,
}) => {
  test.setTimeout(50000);
  const pages = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      browser.newPage({
        viewport:
          i === 2 ? { width: 320, height: 620 } : { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      }),
    ),
  );
  const [host, player, a, b, other] = pages;
  const tag = randomUUID().slice(0, 3),
    pass = randomUUID(),
    roomPass = randomUUID().slice(0, 12);
  try {
    await Promise.all(pages.map((p) => p.goto(base)));
    await Promise.all([
      register(host, tag + "房", pass),
      register(player, tag + "客", pass),
      register(other, tag + "外"),
    ]);
    await button(host, "创建房间").click();
    await host.getByPlaceholder("房主专用").fill("local-fixture-only");
    await host.getByRole("switch", { name: "使用默认密码" }).click();
    await host.getByPlaceholder("单独设置").fill(roomPass);
    await host.locator(".sheet .primary").click();
    await expect(host.locator(".room-code")).toBeVisible();
    const original = (await state(host)).View;
    await find(player, original.Code);
    await player.getByPlaceholder("由房主私下告知").fill(roomPass);
    await player.locator(".arrival button[type=submit]").tap();
    await button(player, "我已就绪").tap();
    await expect(status(host, 2)).toHaveText("已准备");
    const stranger = (await state(other)).Hall.Rooms.find(
      (r: { Code: string }) => r.Code === original.Code,
    );
    expect(stranger.Transfer).toBeUndefined();
    await find(other, original.Code);
    await expect(other.getByPlaceholder("由房主私下告知")).toBeVisible();
    await expect(button(other, "确认换机")).toHaveCount(0);
    const login = async (p: Page, suffix: string) => {
      await p.getByPlaceholder("输入你的玩家名").fill(tag + suffix);
      await p.getByPlaceholder("输入账号密码").fill(pass);
      await button(p, "进入大厅").tap();
      await p.getByRole("button", { name: /换到此设备/ }).tap();
      await expect(button(p, "确认换机")).toBeVisible();
      await expect(p.getByRole("dialog").locator("input")).toHaveCount(0);
    };
    await Promise.all([login(a, "客"), login(b, "客")]);
    await button(a, "暂不换机").tap();
    await expect(status(player, 2)).toHaveText("已准备");
    await a.getByRole("button", { name: /换到此设备/ }).tap();
    const code = async (p: Page) => {
      const response = p.waitForResponse(
        (r) =>
          r.url().endsWith("/action") &&
          r.request().postDataJSON().Kind === "switchDevice",
      );
      await button(p, "确认换机").tap();
      return (await response).status();
    };
    const statuses = await Promise.all([code(a), code(b)]);
    expect([...statuses].sort()).toEqual([200, 409]);
    const current = statuses[0] === 200 ? a : b;
    await expect(player.locator(".authpanel")).toBeVisible();
    expect((await state(player)).Account).toBeNull();
    await expect(status(current, 2)).toHaveText("已准备");
    await button(current, "取消准备").tap();
    await expect(status(host, 2)).toHaveText("待准备");
    await login(player, "房");
    await button(player, "确认换机").tap();
    await expect(host.locator(".authpanel")).toBeVisible();
    await expect(button(player, "邀请玩家")).toBeVisible();
    const moved = (await state(player)).View;
    expect([
      moved.ID,
      moved.Me,
      moved.Host,
      moved.Control,
      moved.Members.length,
    ]).toEqual([original.ID, 1, 1, true, 2]);
    await button(player, "房间管理").tap();
    await expect(player.getByRole("dialog")).not.toContainText("展示码");
  } finally {
    await Promise.all(pages.map((p) => p.close()));
  }
});
