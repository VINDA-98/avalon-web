import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
const base = "http://127.0.0.1:5197";
const select = (p: Page, label: string) =>
  p.locator("#screen").getByRole("button", { name: label, exact: true });
const click = async (p: Page, s: string) => {
  await select(p, s).click();
};
const confirm = async (p: Page, s = "确认") => {
  await p
    .getByRole("dialog")
    .getByRole("button", { name: s, exact: true })
    .click();
};
test.use({ channel: "chrome", viewport: { width: 390, height: 844 } });
test("8 isolated browsers, secret choices and permanent closure", async ({
  browser,
}) => {
  test.setTimeout(75000);
  const err: string[] = [],
    pages: Page[] = [];
  const roomKey = randomUUID().slice(0, 12),
    suffix = randomUUID().slice(0, 3);
  const contexts = await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      browser.newContext({
        viewport:
          i === 7 ? { width: 1240, height: 930 } : { width: 390, height: 844 },
      }),
    ),
  );
  try {
    await Promise.all(
      contexts.map(async (c, i) => {
        const p = await c.newPage();
        pages[i] = p;
        p.on("pageerror", (e) => err.push(e.message));
        p.on("console", (e) => {
          if (["error", "warning"].includes(e.type()))
            err.push(e.text().slice(0, 120));
        });
        await p.goto(base);
        await expect(p).toHaveTitle(/阿瓦隆/);
        await expect(p.locator("vite-error-overlay")).toHaveCount(0);
        await p.getByPlaceholder("怎么称呼你").fill("旅人" + (i + 1) + suffix);
      }),
    );
    const host = pages[0];
    await host.getByPlaceholder("输入系统建房口令").fill("local-fixture-only");
    await host.getByPlaceholder("另设密码，私下分享").fill(roomKey);
    await host.locator(".arrival .action").click();
    await expect(host.locator(".hero .plain")).toBeVisible();
    const code = (await host.locator(".hero .plain").innerText())
      .trim()
      .split(" ")
      .pop()!;
    await click(host, "邀请玩家");
    await expect(host.getByRole("dialog").locator("img")).toBeVisible();
    await host.getByRole("dialog").getByLabel("关闭").click();
    await Promise.all(
      pages.slice(1).map(async (p) => {
        await p.locator(".segment button").first().click();
        await p.getByPlaceholder("输入 8 位房间号").fill(code);
        await p.getByPlaceholder("由房主提供").fill(roomKey);
        await p.locator(".arrival .action").click();
        await expect(p.locator(".hero")).toContainText("8 / 8", {
          timeout: 15000,
        });
      }),
    );
    await Promise.all(pages.map((p) => click(p, "准备")));
    await click(host, "开始发牌");
    await confirm(host);
    console.log("all seated");
    const states = async () =>
      Promise.all(
        pages.map((p) =>
          p.evaluate(
            async () => (await (await fetch("/api/v1/view")).json()).View,
          ),
        ),
      );
    const views = await states();
    expect(
      views.every(
        (v) => v.Members.every((m: any) => !m.Role && !m.Color) && !v.Plan,
      ),
    ).toBe(true);
    await Promise.all(
      pages.map(async (p) => {
        await click(p, "查看身份并确认");
        await expect(p.locator(".card h2")).not.toBeEmpty();
        await confirm(p, "盖牌并确认");
      }),
    );
    await expect(host.locator(".sectionHead h2")).toHaveText("选择队员");
    const players = await states();
    const leader = pages[players.findIndex((v) => v.Me === v.Leader)];
    const selectTeam = async (p: Page) => {
      for (const i of [0, 1, 2]) await p.locator(".grid button").nth(i).click();
      await click(p, "确认队伍");
      await confirm(p);
    };
    await pages[7].screenshot({ path: "../.local/wide.png" });
    await host.screenshot({ path: "../.local/play.png" });
    await selectTeam(leader);
    await Promise.all(
      pages.map(async (p, i) => {
        await click(p, i < 4 ? "赞成" : "反对");
        await click(p, "确认表决");
      }),
    );
    await expect(host.locator(".sectionHead h2")).toHaveText("选择队员");
    const vote = await states();
    expect(vote[0].History[0].No.length).toBe(4);
    expect(vote[0].Leader).not.toBe(players[0].Leader);
    await selectTeam(pages[vote.findIndex((v) => v.Me === v.Leader)]);
    await Promise.all(
      pages.map(async (p) => {
        await click(p, "赞成");
        await click(p, "确认表决");
      }),
    );
    await expect(host.locator(".sectionHead h2")).toHaveText("执行任务");
    await Promise.all(
      pages.map(async (p, i) => {
        if (vote[i].Me > 3) return;
        await click(p, "秘密出牌");
        await p.locator(".choice:not(:disabled)").first().click();
        await confirm(p, "确认出牌");
      }),
    );
    await expect(host.locator(".hero h1")).toHaveText("任务二");
    await host.reload();
    await expect(host.locator(".hero h1")).toHaveText("任务二");
    await click(host, "投票记录");
    await expect(host.locator(".sheet .entry")).toHaveCount(2);
    await host.getByRole("dialog").getByLabel("关闭").click();
    await click(host, "房间管理");
    await confirm(host, "永久解散房间");
    await host.locator(".sheet input").fill(code.slice(-2));
    await confirm(host, "永久解散房间");
    await Promise.all(
      pages.map((p) =>
        expect(p.locator(".arrival")).toBeVisible({ timeout: 7000 }),
      ),
    );
    expect(err).toEqual([]);
    console.log(
      "verified roles, 4-4, 8-0, anonymous mission, refresh and close",
    );
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});
