import { test, expect, type Page } from "@playwright/test";
test.use({
  channel: "chrome",
  isMobile: true,
  hasTouch: true,
  viewport: { width: 390, height: 844 },
});
// Vite can append a timestamp after a hot reload. Read the same module
// instance as the running page, including its query string.
async function moduleURL(page: Page, path: string) {
  return page.evaluate((path) => {
    const entry = performance
      .getEntriesByType("resource")
      .find((e) => new URL(e.name).pathname === path);
    if (!entry) throw Error("module not loaded: " + path);
    return entry.name;
  }, path);
}
async function fixture(page: Page, opts: object = {}) {
  const view = {
    ID: "demo",
    Game: 1,
    Stage: 13,
    Rev: 1,
    Phase: "early",
    Me: 2,
    Host: 1,
    Leader: 2,
    Control: true,
    Done: false,
    Paused: false,
    Count: 0,
    Quest: 2,
    Rejected: 0,
    Blue: 1,
    Red: 1,
    Lady: 4,
    Plan: [false, false, true, false, false],
    Sizes: [3, 4, 4, 5, 5],
    Team: [],
    Config: { N: 8, Twins: true, Early: true, Lady: true, Assassin: true },
    Members: Array.from({ length: 8 }, (_, i) => ({
      Name: "玩家" + (i + 1),
      Avatar: i + 1,
      Online: true,
      Role: "忠臣",
      Color: "蓝",
    })),
    ...opts,
  };
  const actions: string[] = [];
  await page.routeWebSocket("**/api/v1/events", () => {});
  await page.route("**/api/v1/view", (r) =>
    r.fulfill({ json: { View: view, CSRF: "fixture" } }),
  );
  await page.route("**/api/v1/action", (r) => {
    actions.push(r.request().postDataJSON().Kind);
    return r.fulfill({ json: true });
  });
  await page.route("**/api/v1/peek", (r) =>
    r.fulfill({ json: { Assassin: true, Role: "刺客", Red: true } }),
  );
  await page.goto("http://127.0.0.1:5197/");
  await expect(page.locator(".boardWrap")).toBeVisible();
  return {
    actions,
    btn: (name: string) => page.getByRole("button", { name, exact: true }),
    update: async (changes: object) => {
      Object.assign(view, changes);
      await page.evaluate(
        async (url) => (await import(url)).sync(),
        await moduleURL(page, "/src/client.ts"),
      );
    },
  };
}
test("a cancelled identity press cannot turn into a tap or dismiss the next vote", async ({
  page,
}) => {
  const f = await fixture(page, { Phase: "propose", Quest: 1 });
  const trigger = f.btn("身份");
  const card = page.locator("[data-panel=identity]");
  let reads = 0;
  let respond!: () => void;
  const pending = new Promise<void>((resolve) => (respond = resolve));
  await page.route("**/api/v1/peek", async (route) => {
    reads++;
    await pending;
    await route.fulfill({ json: { Role: "忠臣" } }).catch(() => {});
  });
  for (const reason of ["blur", "visibilitychange", "pointercancel"]) {
    await trigger.hover();
    await page.mouse.down();
    await page.evaluate((reason) => {
      if (reason === "blur") window.dispatchEvent(new Event(reason));
      else if (reason === "visibilitychange")
        document.dispatchEvent(new Event(reason));
      else window.dispatchEvent(new PointerEvent(reason, { pointerId: 1 }));
    }, reason);
    await page.mouse.up();
    await expect(card).toHaveCount(0);
    expect(reads).toBe(0);
  }
  await trigger.hover();
  await page.mouse.down();
  await expect.poll(() => reads).toBe(1);
  await f.update({ Phase: "vote", Stage: 14, Team: [1, 2, 3] });
  await expect(page.locator("[data-panel=vote]")).toBeVisible();
  await page.mouse.up();
  respond();
  await expect(
    page.getByRole("button", { name: "赞成", exact: true }),
  ).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(f.actions).toEqual([]);
});
test("hold release hides private text before the neutral shell exits", async ({
  page,
}) => {
  const { btn } = await fixture(page, { Phase: "propose", Quest: 1 });
  const trigger = btn("身份");
  for (let i = 0; i < 3; i++) {
    await trigger.hover();
    await page.mouse.down();
    await expect(
      page.locator("[data-panel=identity] .card b"),
    ).toBeInViewport();
    await page.mouse.up();
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll("[data-private]")].every(
          (x) =>
            getComputedStyle(x).visibility === "hidden" ||
            !x.getClientRects().length,
        ),
      ),
    ).toBeTruthy();
    await expect(page.locator(".oathPopup")).toHaveCount(0);
    await trigger.click({ trial: true });
  }
});
test("sensitive confirmation and watcher roster expire without sending choices", async ({
  page,
}) => {
  const { btn, actions } = await fixture(page);
  await btn("身份").tap();
  await btn("发动提前刺杀").tap();
  await expect(btn("确认发动")).toBeVisible();
  await expect(btn("确认发动")).toBeHidden({ timeout: 6800 });
  expect(actions).toEqual([]);
  await btn("身份").tap();
  await expect(btn("发动提前刺杀")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(btn("发动提前刺杀")).toBeHidden();
  await page.unrouteAll();
  const guest = await fixture(page, { Me: 0, Spectating: true });
  await guest.btn("上帝").tap();
  await expect(page.locator("[data-private]")).toBeVisible();
  await expect(page.locator("[data-private]")).toBeHidden({ timeout: 12000 });
  expect(guest.actions).toEqual([]);
});
test("a new swap is handled once even when stages coalesce or resume", async ({
  page,
}) => {
  const { update } = await fixture(page);
  await update({ Phase: "propose", Stage: 14, Quest: 3, Flipped: true });
  await expect(page.locator(".twins")).toBeVisible();
  await update({ Paused: true, Stage: 15 });
  await update({ Paused: false, Stage: 16 });
  await expect(page.locator(".twins")).toHaveCount(0);
  await update({ Control: false });
  await update({ Control: true });
  await expect(page.locator(".twins")).toHaveCount(0);
  await update({ Game: 2, Quest: 2, Phase: "early", Stage: 20 });
  await update({ Stage: 22, Quest: 3, Phase: "vote", Team: [1, 2, 3, 4] });
  await expect(
    page.getByText("本轮双兰已换阵，请先确认当前阵营"),
  ).toBeVisible();
  const url = await moduleURL(page, "/src/audio.ts");
  expect(
    await page.evaluate(async (url) => (await import(url)).sound.line, url),
  ).toBe("兰斯洛特，本轮转换阵营。确认组队信息，请投票。");
});
test("standard rules and a rejected proposal do not imply play", async ({
  page,
}) => {
  const { btn } = await fixture(page, {
    Phase: "propose",
    Config: { N: 8, Assassin: true },
    Plan: null,
    Rejected: 1,
    History: [
      {
        Team: [1, 2, 3],
        Try: 1,
        Quest: 1,
        Leader: 1,
        Pass: false,
        Yes: [1, 2, 3, 4],
        No: [5, 6, 7, 8],
      },
    ],
  });
  await btn("身份").tap();
  await expect(page.locator(".persona")).toBeVisible();
  await expect(page.getByRole("dialog")).not.toContainText(
    /女神|红兰|提前出手/,
  );
  await btn("关闭").tap();
  await btn("手册").tap();
  await btn("基础规则").tap();
  await expect(page.getByRole("dialog")).not.toContainText("女神查验完毕");
  await page.evaluate(
    async (url) => (await import(url)).hide(),
    await moduleURL(page, "/src/client.ts"),
  );
  await btn("投票记录").tap();
  await btn("按玩家").tap();
  await btn("1 号 玩家1").tap();
  await expect(page.locator(".totals")).toContainText("出征 0 次");
  await page.locator(".ballots summary").tap();
  await expect(page.locator(".ballots")).toContainText("提名未出征");
});

test("sound settings reflect actual phases and parity", async ({ page }) => {
  const { btn } = await fixture(page, {
    Me: 2,
    Host: 1,
    Recording: "zhufeng-packs-v1",
    Phase: "propose",
    Lady: 0,
    Plan: null,
    Config: { N: 7, Assassin: true },
  });
  await btn("语音主持").tap();
  const cyber = page.getByRole("switch", { name: "低沉赛博音色" });
  await expect(cyber).toBeChecked();
  await cyber.tap();
  await expect(cyber).not.toBeChecked();
  await expect(btn("表决未通过")).toBeVisible();
  await expect(btn("平票重组")).toHaveCount(0);
  for (const label of ["湖中女神", "双兰换阵", "提前刺杀"])
    await expect(btn(label)).toHaveCount(0);
  await expect(btn("最终刺杀")).toBeVisible();
  await page.locator("summary").filter({ hasText: "更多扩展音效" }).tap();
  for (const label of ["湖中女神", "双兰换阵", "提前刺杀"])
    await expect(btn(label)).toBeVisible();
});

test("returning or timing out never spends the early assassination decision", async ({
  page,
}) => {
  const { btn, actions } = await fixture(page);
  const identity = page.locator('[data-panel="identity"]');
  await btn("身份").tap();
  await expect(btn("本次不刺杀")).toBeVisible();
  await expect(identity).not.toContainText(/盖上|轻点翻牌/);
  await btn("点按身份牌回到圆桌").tap();
  await expect(identity).toHaveCount(0);
  await btn("查看身份并确认").tap();
  await expect(btn("发动提前刺杀")).toBeVisible();
  await expect(identity).toContainText("10 秒后回到圆桌");
  await btn("延长阅读至 20 秒").tap();
  await expect(identity).toContainText("20 秒后回到圆桌");
  // Crossing the original deadline must not dismiss the extended view.
  await page.waitForTimeout(10400);
  await expect(btn("本次不刺杀")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(identity).toHaveCount(0);
  await btn("查看身份并确认").tap();
  await expect(btn("本次不刺杀")).toBeVisible();
  await expect(identity).toContainText("10 秒后回到圆桌");
  await expect(identity).toHaveCount(0, { timeout: 11500 });
  await expect(btn("查看身份并确认")).toBeEnabled();
  expect(actions).toEqual([]);
});

test("deal opens in one tap, returning to the table never acknowledges it", async ({
  page,
}) => {
  const { btn, actions } = await fixture(page, { Phase: "deal", Quest: 1 });
  await btn("查看身份牌").tap();
  await expect(btn("确认身份")).toBeVisible();
  await btn("回到圆桌").tap();
  await expect(page.locator(".seats")).toBeVisible();
  await expect(page.locator("[data-private]")).toHaveCount(0);
  expect(actions).toEqual([]);
  await btn("查看身份牌").tap();
  await btn("确认身份").tap();
  await expect.poll(() => actions.slice()).toEqual(["deal"]);
});

test("identity presents only server-issued clues and closes before a delayed peek can reveal", async ({
  page,
}) => {
  const { btn, actions } = await fixture(page, {
    Phase: "propose",
    Me: 6,
    Quest: 1,
  });
  let reads = 0,
    release!: () => void;
  const slow = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/peek", async (route) => {
    if (++reads === 1) await slow;
    await route
      .fulfill({
        json: {
          Role: "刺客",
          Red: true,
          Assassin: true,
          Hints: [
            { Seat: 7, What: "初始红兰" },
            { Seat: 8, What: "初始队友" },
          ],
        },
      })
      .catch(() => {});
  });
  await btn("身份").tap();
  await expect(page.locator(".await-identity")).toBeVisible();
  await btn("回到圆桌").tap();
  release();
  await expect(page.locator("[data-panel=identity]")).toHaveCount(0);
  await btn("身份").tap();
  await expect(page.locator(".my-seat")).toHaveText("6 号 · 玩家6");
  await expect(page.locator(".my-number")).toHaveText("6");
  await expect(page.locator(".persona h2")).toHaveText("刺客");
  const hints = page.locator(".sight-list li");
  await expect(hints).toHaveCount(2);
  await expect(hints.locator("b")).toHaveText(["7", "8"]);
  await expect(hints).toContainText([/玩家7.*初始红兰/, /玩家8.*初始队友/]);
  await expect(page.locator(".sight")).not.toContainText(/莫甘娜|忠臣/);
  await btn("回到圆桌").tap();
  expect(actions).toEqual([]);
  expect(reads).toBe(2);
});
test("short landscape identity keeps every clue and decision in reach", async ({
  page,
}) => {
  await page.setViewportSize({ width: 568, height: 320 });
  const { btn, actions } = await fixture(page, {
    Me: 6,
    Leader: 7,
    Lady: 8,
    Members: Array.from({ length: 8 }, (_, i) => ({
      Name: "月下骑" + (i + 1),
      Online: true,
      Avatar: i + 1,
    })),
  });
  await page.route("**/api/v1/peek", (r) =>
    r.fulfill({
      json: {
        Role: "刺客",
        Red: true,
        Assassin: true,
        Hints: [
          { Seat: 7, What: "初始红兰" },
          { Seat: 8, What: "初始队友" },
        ],
      },
    }),
  );
  await btn("身份").tap();
  await expect(page.locator(".sight-leader")).toBeVisible();
  await expect(page.locator(".sight-lady")).toBeVisible();
  for (const selector of [
    ".persona",
    ".sight-list",
    ".blade-call",
    ".oathSheet .actions",
  ])
    await expect(page.locator(selector)).toBeInViewport({ ratio: 1 });
  await btn("点按身份牌回到圆桌").tap();
  await expect(page.locator("[data-private]")).toHaveCount(0);
  expect(actions).toEqual([]);
});

test("the last proposal reaches a reader without dismissing the ledger", async ({
  page,
}) => {
  const { btn, update } = await fixture(page, {
    Phase: "propose",
    Leader: 4,
    Rejected: 4,
  });
  await btn("投票记录").tap();
  await btn("按玩家").tap();
  await update({ Phase: "vote", Team: [1, 2, 3, 5], Stage: 14 });
  await btn("轮到你表决 · 去投票").tap();
  await expect(page.locator(".oath-stage")).toContainText("4 号队长 玩家4");
  await expect(page.getByRole("alert")).toContainText("红方获胜");
  await btn("稍后再投").tap();
  await btn("投票记录").tap();
  await expect(btn("按玩家")).toHaveAttribute("aria-pressed", "true");
});
test("one or two legal mission actions have the same public silhouette", async ({
  page,
}) => {
  const { btn, actions } = await fixture(page, {
    Phase: "mission",
    Team: [1, 2, 3, 4],
    Threshold: 1,
  });
  let shape;
  for (const [Success, Fail] of [
    [true, false],
    [true, true],
    [false, true],
  ]) {
    await page.route(
      "**/api/v1/peek",
      (route) =>
        route.fulfill({
          json: { Success, Fail, Role: Fail ? "刺客" : "忠臣", Red: Fail },
        }),
      { times: 1 },
    );
    await btn("秘密出牌").tap();
    await expect(page.locator(".cards > *")).toHaveCount(2);
    await expect(page.locator(".cards > :first-child")).toContainText("成功");
    await expect(page.locator(".cards > :last-child")).toContainText("失败");
    await expect(page.locator(".timer")).toContainText("14 秒");
    await expect(btn("确认出牌")).toBeDisabled();
    await expect(btn("成功")).toHaveCount(Number(Success));
    await expect(btn("失败")).toHaveCount(Number(Fail));
    const metrics = await page
      .locator(".cards > *")
      .evaluateAll((els) =>
        els.map((el) => [
          el.clientWidth,
          el.clientHeight,
          getComputedStyle(el).backgroundImage,
        ]),
      );
    if (shape) expect(metrics).toEqual(shape);
    shape = metrics;
    await btn("稍后再出").tap();
  }
  expect(actions).toEqual([]);
});

test("a rotating dial never enlarges the mobile viewport under a private sheet", async ({
  page,
}) => {
  const { btn } = await fixture(page, {
    Phase: "mission",
    Team: [1, 2, 3, 4],
    Threshold: 1,
  });
  await page.route("**/api/v1/peek", (r) =>
    r.fulfill({ json: { Role: "忠臣", Red: false, Success: true } }),
  );
  // Freeze the orbit at its widest point, including both decorative tails.
  await page.addStyleTag({
    content: "#citadel .orbit { animation: none; transform: rotate(45deg) }",
  });
  for (const [width, height] of [
    [390, 844],
    [430, 920],
    [320, 620],
  ]) {
    await page.setViewportSize({ width, height });
    await btn("秘密出牌").tap();
    const sheet = page.locator(".van-popup:has(.cards)");
    await expect(sheet).toBeVisible();
    await expect
      .poll(() =>
        sheet.evaluate((node) => {
          const box = node.getBoundingClientRect();
          return [
            document.documentElement.scrollWidth,
            innerWidth,
            Math.round(box.right),
            Math.round(box.bottom),
          ];
        }),
      )
      .toEqual([width, width, width, height]);
    await btn("稍后再出").tap();
    await expect(sheet).toBeHidden();
  }
});

const proposal = {
  Try: 1,
  Quest: 2,
  Leader: 8,
  Team: [1, 2, 3, 4],
  Pass: true,
  Yes: [1, 2, 3, 4, 5],
  No: [6, 7, 8],
};

test("skipping a ballot cannot advance the next result or submit a card", async ({
  page,
}) => {
  const { btn, update, actions } = await fixture(page, {
    Phase: "vote",
    Leader: 8,
    Team: proposal.Team,
    History: [],
  });
  await update({ Stage: 14, Phase: "mission", History: [proposal] });
  await expect(page.locator(".auto-next")).toHaveCSS("--duration", "2800ms");
  await btn("跳过回顾").tap();
  await expect(page.locator(".p-mission")).toBeVisible();
  await update({
    Stage: 15,
    Phase: "lady",
    Team: [],
    Holders: [4],
    History: [{ ...proposal, Result: "失败", Fails: 1 }],
  });
  await expect(page.locator(".auto-next")).toHaveCSS("--duration", "3500ms");
  await page.waitForTimeout(2850);
  await expect(page.locator(".p-quest")).toBeVisible();
  await expect(page.locator(".p-lady")).toBeVisible();
  expect(actions).toEqual([]);
});

test("reconnection skips stale recaps and clears drafts without replaying a swap", async ({
  page,
}) => {
  const { update, actions } = await fixture(page, {
    Phase: "mission",
    Leader: 1,
    Team: proposal.Team,
    History: [proposal],
  });
  await update({
    Phase: "propose",
    Stage: 14,
    Quest: 3,
    Leader: 2,
    Team: [],
    History: [{ ...proposal, Result: "成功", Fails: 0 }],
  });
  await expect(page.locator(".auto-next")).toHaveCSS("--duration", "3000ms");
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await update({ Rev: 3 });
  await expect(page.locator(".p-propose")).toBeVisible();
  await page.locator(".chair").first().tap();
  await expect(page.locator(".chair.picked")).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await update({ Rev: 4 });
  await expect(page.locator(".chair.picked")).toHaveCount(0);
  await page.waitForTimeout(3200);
  await expect(page.locator(".twins, .auto-next")).toHaveCount(0);
  expect(actions).toEqual([]);
});

test("wrap-around leader rotation is local, once only, and fifth rejection ends directly", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, { pulses: 0 });
    Object.defineProperty(navigator, "vibrate", {
      value: () => {
        (window as any).pulses++;
        return true;
      },
    });
  });
  const { btn, update, actions } = await fixture(page, {
    Phase: "vote",
    Me: 1,
    Leader: 8,
    History: [],
    Team: proposal.Team,
  });
  await page.evaluate(
    async (url) => {
      (await import(url)).haptic.value = true;
    },
    await moduleURL(page, "/src/ux.ts"),
  );
  const tie = { ...proposal, Pass: false, Yes: [1, 2, 3, 4], No: [5, 6, 7, 8] };
  await update({
    Stage: 14,
    Phase: "propose",
    Leader: 1,
    Rejected: 1,
    Team: [],
    History: [tie],
  });
  await expect(page.locator(".auto-next")).toHaveCSS("--duration", "3200ms");
  await btn("跳过回顾").tap();
  await expect(page.locator(".captain .chief")).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => (window as any).pulses)).toBe(1);
  await update({ Rev: 3 });
  expect(await page.evaluate(() => (window as any).pulses)).toBe(1);
  await update({
    Stage: 21,
    Phase: "vote",
    Rejected: 4,
    History: Array(4).fill(tie),
  });
  await update({
    Stage: 22,
    Phase: "result",
    Rejected: 5,
    Winner: "红",
    Reason: "连续否决",
    History: Array(5).fill(tie),
  });
  await expect(page.locator(".p-result")).toBeVisible();
  await expect(page.locator(".last-decision")).toContainText("4 赞成");
  expect(actions).toEqual([]);
});

test("a private reading can be extended and covered, only explicit acknowledgement acts", async ({
  page,
}) => {
  const { btn, actions } = await fixture(page, {
    Phase: "read",
    Reader: 2,
    Lady: 6,
    Holders: [2, 6],
  });
  await page.route("**/api/v1/peek", (r) =>
    r.fulfill({
      json: { Role: "忠臣", Checks: [{ Quest: 2, To: 6, Red: true }] },
    }),
  );
  await expect(page.locator(".transfer")).toContainText("2 号查验了 6 号");
  await btn("翻开查验结果").tap();
  const result = page.locator("[data-private]");
  await expect(result).toContainText("当时为红方");
  await expect(page.locator(".phaseTag")).toContainText("10 秒后隐藏");
  await btn("延长阅读至 20 秒").tap();
  await expect(page.locator(".phaseTag")).toContainText("20 秒后隐藏");
  await page.waitForTimeout(10500);
  await expect(result).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(result).toHaveCount(0);
  expect(actions).toEqual([]);
  await btn("翻开查验结果").tap();
  await btn("我已看清，继续").tap();
  await expect.poll(() => actions.slice()).toEqual(["read"]);
});

test("role filter counts unique roles and falls back from an absent role", async ({
  page,
}) => {
  const { btn } = await fixture(page, {
    Phase: "propose",
    Roles: [
      "梅林",
      "派西维尔",
      "蓝兰斯洛特",
      "忠臣",
      "忠臣",
      "刺客",
      "红兰斯洛特",
      "莫甘娜",
    ],
  });
  await btn("手册").tap();
  const entries = page.locator(".roster button");
  await expect(entries).toHaveCount(10);
  await entries.last().tap();
  await expect(page.getByText(/本局未启用/)).toBeVisible();
  await btn("本局 7 种").tap();
  await expect(entries).toHaveCount(7);
  await expect(entries.filter({ hasText: "忠臣" })).toHaveCount(1);
  await expect(page.getByText(/本局未启用/)).toHaveCount(0);
  await btn("全部 10 种").tap();
  await expect(entries).toHaveCount(10);
});
test("watcher replacement is public even if both snapshots have the same count", async ({
  page,
}) => {
  const { update, btn } = await fixture(page, {
    Phase: "vote",
    Team: [1, 3, 4, 8],
    WatchEnabled: true,
    Spectators: [{ Name: "晚星", Online: true }],
  });
  await expect(btn("观战名单，1 人")).toBeVisible();
  await btn("反对").tap();
  await update({ Spectators: [{ Name: "木木", Online: true }] });
  await expect(page.locator(".van-toast")).toContainText("木木 加入观战");
  await btn("观战名单，1 人").tap();
  await expect(page.getByRole("dialog", { name: "上帝观战" })).toContainText(
    "木木",
  );
  await btn("关闭").tap();
  await btn("继续表决").tap();
  await expect(btn("确认投票")).toBeDisabled();
});
test("moonlight is the default, the lakeside preference and ballot remain usable", async ({
  page,
}) => {
  const { btn, update } = await fixture(page, { Phase: "propose", Leader: 1 });
  await expect(page.locator(".moon-score")).toBeVisible();
  await btn("房间管理").tap();
  await page.getByRole("switch", { name: "湖光圆桌" }).tap();
  await btn("关闭").tap();
  await page.reload();
  await expect(page.locator(".lakeside")).toBeVisible();
  await update({ Phase: "vote", Stage: 14, Team: [1, 2, 3, 5] });
  await expect(btn("赞成")).toBeVisible();
  await expect(page.locator(".moonSheet")).toHaveCount(0);
});
test("offline ballot status never discloses a vote and clears on return", async ({
  page,
}) => {
  const members = (online: boolean, cast: boolean) =>
    Array.from({ length: 8 }, (_, i) => ({
      Name: "玩家" + (i + 1),
      Online: i !== 7 || online,
      BallotCast: i === 7 && cast,
    }));
  const { update } = await fixture(page, {
    Phase: "vote",
    Team: [2, 3, 4, 5],
    Done: true,
    Count: 2,
    Members: members(false, false),
  });
  await expect(page.locator(".offline")).toHaveText("离线");
  const notice = page.locator(".seat-alert");
  await expect(notice).toContainText("待交票");
  await update({ Rev: 2, Count: 3, Members: members(false, true) });
  await expect(notice).toContainText("已交票");
  await expect(notice).not.toContainText(/赞成|反对/);
  await update({ Rev: 3, Members: members(true, false) });
  await expect(notice).toHaveCount(0);
  await expect(page.locator(".offline")).toHaveCount(0);
});
test("assassin recognises named allies but not a replacement red Lancelot", async ({
  page,
}) => {
  const { btn, update } = await fixture(page, {
    Phase: "propose",
    Quest: 2,
    Me: 6,
    Flipped: false,
  });
  await page.route("**/api/v1/peek", (r) =>
    r.fulfill({
      json: {
        Role: "刺客",
        Assassin: true,
        Red: true,
        Hints: [
          { Seat: 7, What: "初始红兰" },
          { Seat: 8, What: "莫甘娜" },
        ],
      },
    }),
  );
  for (const [Flipped, side] of [
    [false, "当前红方"],
    [true, "已转蓝 · 当前是对手"],
    [false, "已转回红方"],
  ] as const) {
    if (Flipped) await update({ Quest: 3, Stage: 14, Rev: 2, Flipped });
    if (side === "已转回红方")
      await update({
        Quest: 4,
        Stage: 15,
        Rev: 3,
        Flipped,
        Plan: [false, false, true, true, false],
      });
    await btn("身份").tap();
    const allies = page.locator(".recognition li");
    await expect(allies).toHaveCount(2);
    await expect(allies.first()).toContainText("初始红兰斯洛特");
    await expect(allies.first()).toContainText(side);
    await expect(allies.last()).toContainText("莫甘娜");
    await expect(allies.last()).toContainText("当前红方");
    await btn("回到圆桌").tap();
    await expect(page.locator(".recognition")).toHaveCount(0);
  }
});

test("round confirmation follows offline seats, reconnects and the next phase", async ({
  page,
}) => {
  const members = Array.from({ length: 8 }, (_, i) => ({
    Name: "玩家" + (i + 1),
    Avatar: i + 1,
    Online: i !== 6,
  }));
  const { update, actions } = await fixture(page, {
    Members: members,
    Count: 6,
    PendingConfirmations: [2, 7],
  });
  const progress = page.locator(".confirm-progress");
  const pending = progress.getByRole("listitem");
  await expect(pending).toHaveCount(2);
  await expect(pending.first()).toContainText("我");
  await expect(pending.last()).toContainText("玩家7");
  await expect(pending.last()).toContainText("离线");
  await update({ Rev: 2, Count: 7, PendingConfirmations: [7], Done: true });
  await expect(pending).toHaveCount(1);
  await expect(progress).toContainText("7 号");
  await expect(progress).not.toContainText("玩家2");
  await expect(progress).not.toContainText("刺客");
  await update({
    Rev: 3,
    Members: members.map((m) => ({ ...m, Online: true })),
  });
  await expect(progress).not.toContainText("离线");
  await expect(progress).toContainText("待确认 1 人");
  await update({ Phase: "propose", Stage: 14, Rev: 4, Quest: 3, Done: false });
  await expect(progress).toHaveCount(0);
  expect(actions).toEqual([]);
});
test("public receipt markers follow only the current eligible seats on a small phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 620 });
  const Members = Array.from({ length: 10 }, (_, i) => ({
    Name: "远征骑" + "一二三四五六七八九十"[i],
    Online: i !== 6,
    Avatar: i + 1,
  }));
  const { update, actions } = await fixture(page, {
    Members,
    Phase: "vote",
    Team: [1, 3, 5, 7],
    Done: true,
    Count: 8,
    PendingActions: [7, 8],
    Config: { N: 10, Twins: true, Lady: true, Early: true },
  });
  const progress = page.locator("#screen .confirm-progress");
  await expect(progress).toContainText("已表决 8 / 10");
  await expect(progress).toContainText("远征骑七");
  await expect(progress).toContainText("离线");
  await expect(progress).toContainText("远征骑八");
  await expect(
    page.locator(".seat-status").filter({ hasText: "已表决" }),
  ).toHaveCount(8);
  await expect(
    page.locator(".seat-status").filter({ hasText: "待表决" }),
  ).toHaveCount(2);
  await expect(progress).not.toContainText(/赞成|反对/);
  await page.locator("#screen main").evaluate(async (el) => {
    await Promise.allSettled(
      el
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished),
    );
  });
  await page.screenshot({
    path: test.info().outputPath("remaining-votes.png"),
  });
  await expect(page.locator("#screen footer")).toBeInViewport({ ratio: 0.99 });
  await update({
    Rev: 2,
    Stage: 14,
    Phase: "mission",
    Done: false,
    Count: 2,
    PendingActions: [3, 7],
  });
  await expect(progress).toContainText("已出牌 2 / 4");
  await expect(
    page.locator(".seat-status").filter({ hasText: "已出牌" }),
  ).toHaveCount(2);
  await expect(
    page.locator(".seat-status").filter({ hasText: "待出牌" }),
  ).toHaveCount(2);
  await expect(page.locator(".seat-alert")).toContainText("离线 · 待出牌");
  await expect(progress).not.toContainText(/赞成|反对|成功|失败|远征骑八/);
  await update({ Rev: 3, Count: 3, PendingActions: [3] });
  await expect(page.locator(".seat-alert")).toHaveCount(0);
  await expect(progress).toContainText("远征骑三");
  await expect(progress).not.toContainText("远征骑七");
  await update({ Rev: 4, Stage: 15, Phase: "lady", PendingActions: undefined });
  await expect(progress).toHaveCount(0);
  expect(actions).toEqual([]);
});
test("only the executor can open the hunt, backgrounding and a new stage discard the target", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 620 });
  const { btn, actions, update } = await fixture(page, {
    Phase: "kill",
    Assailant: 3,
    Config: { N: 8, Twins: true, Lady: true, Early: true, Hunt: "continuous" },
  });
  await expect(btn("选择刺杀目标")).toHaveCount(0);
  await update({ Rev: 2, Assailant: 2 });
  await page.route("**/api/v1/peek", (r) =>
    r.fulfill({
      json: {
        Role: "莫甘娜",
        Assassin: true,
        Red: true,
        Allies: [
          { Seat: 5, What: "奥伯伦" },
          { Seat: 7, What: "当前红兰" },
        ],
      },
    }),
  );
  await btn("选择刺杀目标").tap();
  const hunt = page.locator(".hunt-panel");
  await expect(hunt).toContainText("奥伯伦");
  await expect(hunt.locator(".targets button")).toHaveCount(5);
  await expect(btn("刺杀！梅林！")).toBeDisabled();
  await hunt.locator(".targets button").first().tap();
  await expect(btn("刺杀！梅林！")).toBeEnabled();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(hunt).toHaveCount(0);
  await update({ Rev: 3, Stage: 14, Attempts: [1] });
  await btn("继续追猎").tap();
  await expect(hunt.locator(".targets button")).toHaveCount(4);
  await expect(hunt).toContainText("第 2 刀");
  await expect(hunt).toContainText("首刀未中，蓝方已胜");
  await expect(hunt).toContainText("1 号未中 · 还可选 4 人");
  await expect(page.locator(".merlin-reveal")).toHaveCount(0);
  await expect(btn("刺杀！梅林！")).toBeDisabled();
  await hunt.locator(".targets button").last().tap();
  await expect(btn("刺杀！梅林！")).toBeInViewport({ ratio: 0.98 });
  await page.screenshot({ path: test.info().outputPath("private-hunt.png") });
  await update({ Rev: 4, Stage: 15, Attempts: [1, 3] });
  await expect(hunt).toHaveCount(0);
  await btn("投票记录").tap();
  await btn("事件").tap();
  await expect(page.getByRole("dialog")).toContainText(
    "第 2 刀 · 3 号 · 未命中",
  );
  await expect(page.getByRole("dialog")).not.toContainText("奥伯伦");
  expect(actions).toEqual([]);
});

const sampleTrips = [
  {
    Quest: 1,
    Try: 1,
    Team: [2, 7, 8],
    Leader: 1,
    Pass: false,
    Yes: [1, 2, 3],
    No: [4, 5, 6, 7, 8],
    Fails: 0,
    Result: "",
  },
  ...[
    [1, 2, 3],
    [1, 3, 4, 5],
    [1, 3, 6, 7],
    [2, 3, 4, 6, 8],
    [1, 2, 3, 5, 8],
  ].map((Team, i) => ({
    Quest: i + 1,
    Try: i ? 1 : 2,
    Leader: i + 2,
    Team,
    Pass: true,
    Yes: [1, 2, 3, 4, 5],
    No: [6, 7, 8],
    Fails: i >= 1 && i <= 3 ? 1 : 0,
    Result: ["成功", "失败", "失败", "成功", ""][i],
  })),
];
const snap = async (page: Page, name: string) => {
  await expect(page.locator("vite-error-overlay")).toHaveCount(0);
  await expect(page).toHaveTitle(/阿瓦隆/);
  await page.waitForTimeout(380);
  await page.screenshot({ path: test.info().outputDir + "/" + name + ".png" });
};
test("public expeditions count completed teams only, comparisons and ballots", async ({
  page,
}) => {
  const { btn, actions } = await fixture(page, {
    Phase: "mission",
    Quest: 5,
    History: sampleTrips,
    Team: sampleTrips[5].Team,
    Done: true,
    Holders: [8, 2, 5, 6],
  });
  await btn("投票记录").tap();
  const j = page.locator(".journeys");
  await expect(btn("任务摘要")).toHaveAttribute("aria-pressed", "true");
  await expect(j.locator(".trip")).toHaveCount(5);
  await expect(j.locator(".choices button")).toHaveCount(4);
  await expect(j.locator(".trip").nth(3)).toContainText(
    /成功.*1 张失败牌.*需 2 张/s,
  );
  await expect(j.locator(".trip").last()).toContainText("执行中");
  await expect(j.locator(".compare")).toContainText("失败任务共同出征");
  const groups = j.locator(".match");
  await expect(groups.first().locator("button")).toHaveText([
    "1 玩家1",
    "3 玩家3",
  ]);
  await expect(groups.nth(1).locator("button")).toHaveText([
    "4 玩家4",
    "5 玩家5",
  ]);
  await expect(groups.nth(2).locator("button")).toHaveText([
    "6 玩家6",
    "7 玩家7",
  ]);
  await snap(page, "comparison");
  await btn("对比任务四").tap();
  await expect(groups.first().locator("button")).toHaveText(["3 玩家3"]);
  await expect(groups.nth(3).locator("button")).toHaveText([
    "2 玩家2",
    "8 玩家8",
  ]);
  await expect(btn("对比任务一")).toBeDisabled();
  await btn("清除选择").tap();
  await expect(groups).toHaveCount(0);
  await btn("任务一 · 查看组队投票").tap();
  await expect(page.locator(".detail")).toContainText(/反对.*玩家8/s);
  await expect(page.locator(".attempt")).toHaveCount(6);
  await btn("按玩家").tap();
  await expect(j.locator(".travelers > button")).toHaveCount(8);
  await expect(
    j.locator(".travelers > button").nth(2).locator(".trips span"),
  ).toHaveCount(4);
  await snap(page, "roster");
  await btn("3 号 玩家3").tap();
  await expect(j.locator(".totals")).toContainText(
    /出征 4 次.*成功 2.*失败 2/s,
  );
  await expect(j.locator(".log").first()).toContainText("2 玩家2");
  await j.locator(".ballots summary").tap();
  await expect(j.locator(".ballots .line")).toHaveCount(6);
  await expect(j.locator(".ballots summary")).toContainText("赞成 6 次");
  await j.locator(".log").first().getByText("2 玩家2").tap();
  await expect(j.locator("h3")).toContainText("2 号 玩家2");
  await btn("全员出征记录").tap();
  await btn("事件").tap();
  await expect(page.getByRole("dialog")).toContainText("双兰转换阵营");
  await expect(page.getByRole("dialog")).toContainText("8 号查验了 2 号");
  await expect(page.getByRole("dialog")).not.toContainText(
    /当时为|邪恶阵营|正义阵营/,
  );
  expect(actions).toEqual([]);
});
for (const red of [true, false]) {
  test(
    "private lake verdict and neutral swap warning " + (red ? "red" : "blue"),
    async ({ page }) => {
      const { btn, actions, update } = await fixture(page, {
        Phase: "read",
        Reader: 2,
        Lady: 6,
        Holders: [2, 6],
      });
      await page.route("**/api/v1/peek", (r) =>
        r.fulfill({
          json: {
            Role: "忠臣",
            Held: true,
            Checks: [{ Quest: 2, From: 2, To: 6, Red: red }],
          },
        }),
      );
      await btn("翻开查验结果").tap();
      const side = page.locator(".lake-side");
      await expect(side).toContainText(red ? "红方邪恶阵营" : "蓝方正义阵营");
      await expect(
        side.locator(red ? "svg.lucide-swords" : "svg.lucide-shield"),
      ).toHaveCount(1);
      await expect(page.locator(".lake-target")).toContainText("6 号 · 玩家6");
      await snap(page, red ? "red" : "blue");
      await btn("隐藏").tap();
      await expect(side).toHaveCount(0);
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "翻开查验结果" })
        .tap();
      await expect(side).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await expect(side).toHaveCount(0);
      expect(actions).toEqual([]);
      await update({
        Stage: 17,
        Phase: "result",
        Winner: "蓝",
        Quest: 4,
        Blue: 3,
        Reason: "任务完成",
        History: sampleTrips.slice(0, 5),
      });
      await btn("身份").tap();
      const memory = page.locator(".lake-memory");
      await expect(memory).toContainText("我的查验记录");
      await expect(memory).toContainText("任务二后 · 6 号 玩家6");
      await expect(memory).toContainText(red ? "当时为红方" : "当时为蓝方");
      await expect(memory).toContainText("此后发生过双兰换阵");
      await expect(memory).not.toContainText(/兰斯洛特|忠臣/);
      await memory.scrollIntoViewIfNeeded();
      await snap(page, red ? "memory" : "memory-blue");
      await update({
        Phase: "deal",
        Stage: 19,
        Game: 2,
        History: [],
        Holders: [8],
        Lady: 8,
      });
      await expect(page.locator("[data-private]")).toHaveCount(0);
      await expect(btn("查看身份牌")).toBeVisible();
    },
  );
}
test("five rejections do not generate a mission or a failed player", async ({
  page,
}) => {
  const { btn } = await fixture(page, {
    Phase: "result",
    Winner: "红",
    Reason: "同一任务连续五次组队被否决",
    Quest: 1,
    History: Array.from({ length: 5 }, (_, i) => ({
      ...sampleTrips[0],
      Try: i + 1,
    })),
  });
  await btn("查看战报").tap();
  await expect(page.locator(".journeys")).toContainText("暂无出征记录");
  await btn("按玩家").tap();
  await expect(page.getByText("暂未出征", { exact: true })).toHaveCount(8);
  await btn("投票").tap();
  await expect(page.locator(".attempt")).toHaveCount(5);
});
test("replay requires the owner, a full room and all seats online", async ({
  page,
}) => {
  const Members = Array.from({ length: 8 }, (_, i) => ({
    Name: "月下骑" + (i + 1),
    Online: i !== 7,
    NextReady: i !== 0,
    Role: "忠臣",
    Color: "蓝",
  }));
  const { btn, actions, update } = await fixture(page, {
    Phase: "result",
    Me: 1,
    Winner: "红",
    Reason: "三次任务失败",
    Quest: 3,
    Members,
  });
  await expect(btn("等待上线")).toBeDisabled();
  await expect(page.locator(".next-status")).toContainText("月下骑8");
  await page.locator(".next-status").tap();
  await expect(page.locator(".next-roster li").last()).toContainText("离线");
  Members[7].Online = true;
  Members[7].NextReady = false;
  await update({ Members, Rev: 2 });
  await expect(page.locator(".next-roster li").last()).toContainText("待准备");
  await btn("关闭").tap();
  await expect(btn("等待准备")).toBeDisabled();
  await update({ NextSeats: [1, 2, 3, 4, 5, 6, 7], Rev: 3 });
  await expect(btn("等待补位")).toBeDisabled();
  Members[7].NextReady = true;
  await update({ Members, NextSeats: [1, 2, 3, 4, 5, 6, 7, 8], Rev: 4 });
  await expect(btn("再来一局")).toBeEnabled();
  expect(actions).toEqual([]);
  await btn("再来一局").tap();
  await expect.poll(() => actions.slice()).toEqual(["rematch"]);
});

test("lake memory distinguishes possession, read-only review, loss of focus and redeal", async ({
  page,
}) => {
  const { btn, update, actions } = await fixture(page, {
    Phase: "propose",
    Quest: 3,
    Lady: 4,
    Holders: [8, 4],
  });
  let secret: object = { Role: "忠臣" };
  await page.route("**/api/v1/peek", (route) =>
    route.fulfill({ json: secret }),
  );
  async function memory(phrase: string) {
    await btn("身份").tap();
    await expect(page.locator(".lake-memory")).toContainText(phrase);
    await btn("关闭").tap();
  }
  await memory("未持有湖中女神");
  secret = { Role: "忠臣", Held: true };
  await update({ Lady: 2, Holders: [8, 2], Rev: 2 });
  await memory("当前持有 · 尚未查验");
  await update({ Phase: "result", Winner: "红", Stage: 14, Rev: 3 });
  await memory("曾持有 · 本局未进行查验");
  await update({
    Phase: "lobby",
    Stage: 15,
    Rev: 4,
    Lady: 0,
    Holders: [],
    CanReview: true,
    Winner: "",
  });
  secret = {
    Role: "",
    LastCheck: { Quest: 2, Name: "原玩家", To: 7, Red: false, Swapped: true },
  };
  await btn("投票记录").tap();
  await btn("上局 · 我的查验记录").tap();
  await expect(page.locator(".lake-memory")).toContainText("7 号 原玩家");
  await expect(page.locator(".persona")).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator("[data-private]")).toHaveCount(0);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await update({ Phase: "deal", Game: 2, Stage: 16, Rev: 5, CanReview: false });
  await expect(btn("查看身份牌")).toBeVisible();
  await expect(page.locator(".boardWrap")).not.toContainText("原玩家");
  expect(actions).toEqual([]);
});
for (const [width, height] of [
  [320, 620],
  [390, 844],
  [768, 1024],
  [1440, 900],
]) {
  test("verdict, summary and rematch at " + width, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (e) => {
      if (e.type() === "error") errors.push(e.text().slice(0, 80));
    });
    await page.setViewportSize({ width, height });
    const { btn, actions, update } = await fixture(page, {
      Phase: "read",
      Reader: 2,
      Lady: 6,
      Holders: [2, 6],
    });
    await page.route("**/api/v1/peek", (r) =>
      r.fulfill({
        json: { Role: "忠臣", Checks: [{ Quest: 2, To: 6, Red: false }] },
      }),
    );
    await btn("翻开查验结果").tap();
    await expect(page.locator(".lake-side")).toContainText("正义阵营");
    await snap(page, "verdict" + width);
    await expect(btn("我已看清，继续")).toBeInViewport({ ratio: 0.98 });
    await btn("我已看清，继续").tap();
    await expect.poll(() => actions.slice()).toEqual(["read"]);
    await update({
      Phase: "result",
      Stage: 18,
      History: sampleTrips.slice(0, 5),
      Quest: 4,
      Winner: "蓝",
      Reason: "刺杀未命中梅林",
      Rev: 2,
      Assailant: 1,
      Target: 2,
      Me: 2,
    });
    await expect(btn("再来一局")).toBeInViewport({ ratio: 0.98 });
    await btn("查看战报").tap();
    await expect(page.locator(".journeys .trip")).toHaveCount(4);
    await snap(page, "journeys" + width);
    await page.locator(".review-lines summary").tap();
    await expect(page.locator(".review-lines .rowline").first()).toBeVisible();
    await page.locator(".review-lines summary").tap();
    for (const selector of [
      ".record-tabs",
      ".journeys",
      ".journeys .choices",
    ]) {
      expect(
        await page
          .locator(selector)
          .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      ).toBe(true);
    }
    await btn("按玩家").tap();
    await expect(page.locator(".travelers > button")).toHaveCount(8);
    await btn("关闭").tap();
    await btn("再来一局").tap();
    await expect.poll(() => actions.slice()).toEqual(["read", "nextReady"]);
    expect(errors).toEqual([]);
  });
}
