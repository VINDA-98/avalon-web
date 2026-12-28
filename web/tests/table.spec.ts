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
    .filter({ visible: true })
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
    await host.getByPlaceholder("输入建房口令").fill("local-fixture-only");
    await host.getByPlaceholder("单独设置密码").fill(roomKey);
    await host.locator(".arrival .action").click();
    await expect(host.locator(".hero .plain")).toBeVisible();
    const code = (await host.locator(".hero .plain").innerText())
      .trim()
      .split(" ")
      .pop()!;
    await host.screenshot({ path: "../.local/lobby.png" });
    await click(host, "邀请玩家");
    await expect(host.getByRole("dialog").locator("img")).toBeVisible();
    await Promise.all(
      pages.slice(1).map(async (p) => {
        await p.getByRole("tab", { name: "加入房间" }).click();
        await p.getByPlaceholder("8 位房间号").fill(code);
        await p.getByPlaceholder("由房主提供").fill(roomKey);
        await p.locator(".arrival .action").click();
        await expect(p.locator(".hero")).toContainText("8 / 8", {
          timeout: 15000,
        });
      }),
    );
    await expect(host.getByRole("dialog")).toContainText("已入座 8 / 8");
    await host.getByRole("dialog").getByLabel("关闭").click();
    const oldFourth = await host
      .locator(".seats button")
      .nth(3)
      .getAttribute("aria-label");
    await click(host, "房间管理");
    await host.getByRole("dialog").getByText("调整座次").click();
    const swap = host.getByRole("dialog", { name: "调整座次" });
    await swap.getByRole("button", { name: /^2 旅人/ }).click();
    await swap.getByRole("button", { name: /^4 旅人/ }).click();
    await expect(
      swap.getByRole("button", { name: "调整座次", exact: true }),
    ).toBeEnabled();
    await swap.getByRole("button", { name: "调整座次", exact: true }).click();
    await confirm(host);
    await Promise.all(
      pages.map((p) =>
        expect(p.locator(".seats button").nth(1)).toHaveAttribute(
          "aria-label",
          oldFourth!.replace(/^4 /, "2 "),
        ),
      ),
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
    await click(host, "我的身份");
    await expect(host.locator(".card h2")).not.toBeEmpty();
    await host.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expect(host.locator(".card h2")).toHaveCount(0);
    await Promise.all(
      pages.map(async (p) => {
        await click(p, "查看身份并确认");
        await expect(p.locator(".card h2")).not.toBeEmpty();
        if (p === host) {
          await p.getByRole("dialog").getByLabel("关闭").hover();
          await p.screenshot({ path: "../.local/identity.png" });
        }
        await confirm(p, "盖牌并确认");
      }),
    );
    await expect(host.locator(".sectionHead h2")).toHaveText("选择队员");
    const players = await states();
    const leader = pages[players.findIndex((v) => v.Me === v.Leader)];
    const selectTeam = async (p: Page, size = 3) => {
      for (let i = 0; i < size; i++)
        await p.locator(".seats button").nth(i).click();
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
    await expect(
      host.getByRole("dialog").getByText(/失败 .* 票/),
    ).toBeVisible();
    await host.getByRole("tab", { name: "按玩家" }).click();
    await expect(
      host.getByRole("dialog").locator(".van-collapse-item"),
    ).toHaveCount(8);
    await host.getByRole("tab", { name: "按任务" }).click();
    await host.screenshot({ path: "../.local/history.png" });
    await host.getByRole("dialog").getByLabel("关闭").click();
    const [second] = await states();
    const observer = second.Leader === second.Me ? pages[1] : host;
    await observer.locator(".seats button").first().click();
    const profile = observer.getByRole("dialog", { name: "玩家详情" });
    await expect(profile).toContainText("公开组队票");
    await expect(profile.getByText("最终身份")).toHaveCount(0);
    await profile.getByLabel("关闭").click();
    const bySeat = (n: number) => pages[players.findIndex((v) => v.Me === n)];
    await selectTeam(bySeat(second.Leader), 4);
    await Promise.all(
      pages.map(async (p) => {
        await click(p, "赞成");
        await click(p, "确认表决");
      }),
    );
    await Promise.all(
      [1, 2, 3, 4].map(async (n) => {
        const p = bySeat(n);
        await click(p, "秘密出牌");
        await expect(
          p.getByRole("dialog").getByRole("button", { name: "确认出牌" }),
        ).toBeDisabled();
        await p.locator(".choice:not(:disabled)").first().click();
        await confirm(p, "确认出牌");
      }),
    );
    await expect(host.locator(".sectionHead h2")).toHaveText("湖中女神");
    const [check] = await states(),
      reader = bySeat(check.Lady);
    await expect(
      reader.locator(".seats button").nth(check.Lady - 1),
    ).toBeDisabled();
    await reader.locator(".seats button:enabled").first().click();
    await click(reader, "确认查验");
    await confirm(reader);
    await click(reader, "私下查看查验结果");
    await expect(
      reader.getByRole("dialog", { name: "查验结果" }),
    ).toContainText("仅代表查验时的阵营");
    await confirm(reader, "已读并盖上");
    await expect(host.locator(".sectionHead h2")).toHaveText("回合确认");
    const privateActors = await Promise.all(
      pages.map(async (p) => {
        await click(p, "打开回合确认");
        await expect(
          p
            .getByRole("dialog")
            .getByRole("button", { name: "继续游戏", exact: true }),
        ).toBeVisible();
        return await p
          .getByRole("button", { name: "发动提前刺杀" })
          .isVisible();
      }),
    );
    expect(privateActors.filter(Boolean)).toHaveLength(1);
    const assassin = pages[privateActors.indexOf(true)];
    await confirm(assassin, "发动提前刺杀");
    await confirm(assassin);
    await expect(assassin.locator(".sectionHead h2")).toHaveText(
      "选择刺杀目标",
    );
    await expect(assassin.locator(".seats button:enabled")).toHaveCount(7);
    await assassin.locator(".seats button:enabled").first().click();
    await click(assassin, "确认刺杀");
    await confirm(assassin);
    await Promise.all(
      pages.map((p) => expect(p.locator(".hero h1")).toHaveText(/方胜利/)),
    );
    const settled = await states();
    expect(
      settled.every(
        (v) =>
          v.EarlyUsed &&
          v.Quest === 2 &&
          v.Winner === settled[0].Winner &&
          v.Members.every((m: any) => m.Role && m.Color),
      ),
    ).toBe(true);
    await host.screenshot({ path: "../.local/settled.png" });
    await observer.locator(".seats button").first().click();
    await expect(profile.getByText("最终身份")).toBeVisible();
    await profile.getByLabel("关闭").click();
    await click(host, "原房再来一局");
    await confirm(host);
    await expect(host.locator(".hero h1")).toHaveText("围桌入座");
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
      "verified roles, 4-4, 8-0, two missions, refresh, lady, early assassination, settlement, rematch and close",
    );
  } finally {
    // Limit cleanup to the room created by this isolated host.
    const host = pages[0];
    if (host && !host.isClosed())
      await host
        .evaluate(async () => {
          const tab = sessionStorage.getItem("controller");
          if (!tab) return;
          const headers = { "X-Tab": tab, "Content-Type": "application/json" };
          const { View: v, CSRF } = await (
            await fetch("/api/v1/view", { headers })
          ).json();
          if (!v || v.Host !== v.Me || !v.Control) return;
          await fetch("/api/v1/action", {
            method: "POST",
            headers: { ...headers, "X-CSRF": CSRF },
            body: JSON.stringify({
              Kind: "close",
              Room: v.ID,
              Stage: v.Stage,
              Rev: v.Rev,
              Op: crypto.randomUUID(),
              Code: v.Code.slice(-2),
            }),
          });
        })
        .catch(() => {});
    await Promise.all(contexts.map((c) => c.close()));
  }
});
