import { test, expect } from "@playwright/test";
test.use({ channel: "chrome", hasTouch: true, isMobile: true });
test("all table sizes, long names, private timeouts and late peek replies", async ({
  page,
}) => {
  test.setTimeout(60000);
  const origin = "http://127.0.0.1:5197";
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const state = {
    Phase: "vote",
    Stage: 10,
    Game: 1,
    Me: 1,
    Leader: 3,
    Host: 2,
    ID: "fixture-table",
    Control: true,
    Config: { N: 8, Twins: true, Early: true, Lady: true },
    Sizes: [3, 4, 4, 5, 5],
    Team: [1, 3, 4, 5],
    Quest: 3,
    Blue: 1,
    Red: 1,
    Rejected: 1,
    Lady: 4,
    Holders: [8, 4],
    Plan: [true, false, true, false, false],
    Winner: "蓝",
    Reason: "刺杀未命中梅林",
    Assailant: 2,
    Target: 6,
  };
  const members = () =>
    Array.from({ length: state.Config.N }, (_, i) => ({
      Name: "月下骑" + "一二三四五六七八九十"[i],
      Avatar: i + 1,
      Online: true,
      Role: state.Phase === "result" ? "派西维尔" : undefined,
      Color: state.Phase === "result" ? "蓝" : undefined,
    }));
  await page.route("**/api/v1/view", (route) =>
    route.fulfill({
      json: { View: { ...state, Members: members() }, CSRF: "fixture" },
    }),
  );
  await page.routeWebSocket("**/api/v1/events", () => {});
  let slow = false;
  await page.route("**/api/v1/peek", async (route) => {
    if (slow) await new Promise((r) => setTimeout(r, 800));
    await route.fulfill({
      json: {
        Role: "梅林",
        Red: false,
        Assassin: false,
        Hints: [3, 4, 5].map((Seat) => ({ Seat, What: "初始红方" })),
      },
    });
  });
  for (const n of [5, 6, 7, 8, 9, 10]) {
    state.Config.N = n;
    for (const phase of ["lobby", "vote", "result"]) {
      state.Phase = phase;
      await page.goto(origin);
      await expect(
        page.locator(phase === "result" ? ".reveal button" : ".seats button"),
      ).toHaveCount(n);
      for (const [width, height] of [
        ...(phase === "lobby" ? [[320, 568]] : []),
        [320, 620],
        [390, 844],
        [768, 1024],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(100);
        const box = await page.locator("#screen footer").boundingBox();
        expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
        expect(box!.y + box!.height).toBeLessThanOrEqual(height + 1);
        await expect
          .poll(() =>
            page
              .locator("#screen footer")
              .evaluate((e) => e.scrollWidth - e.clientWidth),
          )
          .toBeLessThanOrEqual(1);
        if (phase === "vote") {
          const submit = page.getByRole("button", {
            name: "赞成",
            exact: true,
          });
          expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(
            44,
          );
        }
        if (phase === "result") continue;
        const collisions = await page.locator(".seats").evaluate((el) => {
          const buttons = [...el.querySelectorAll("button")];
          return buttons.flatMap((b, i) => {
            const tag = b.lastElementChild!.getBoundingClientRect();
            return buttons.flatMap((other, j) => {
              if (i === j) return [];
              const coin = other
                .querySelector(".token")!
                .getBoundingClientRect();
              const x = coin.left + coin.width / 2,
                y = coin.top + coin.height / 2;
              const dx = Math.max(tag.left - x, x - tag.right, 0),
                dy = Math.max(tag.top - y, y - tag.bottom, 0);
              return Math.hypot(dx, dy) < coin.width / 2 - 1
                ? [i + 1 + "→" + (j + 1)]
                : [];
            });
          });
        });
        expect(collisions, [n, width, phase].join(" / ")).toEqual([]);
        if (n === 10 && width !== 768)
          await page.screenshot({
            path: test.info().outputPath(phase + width + ".png"),
          });
      }
    }
  }
  state.Config.N = 8;
  state.Phase = "early";
  await page.setViewportSize({ width: 320, height: 620 });
  let retries = -1;
  // Retries must reuse the canonical URL so the successful transfer can
  // populate the ordinary fingerprinted cache for the next visit.
  await page.route("**/roles*.webp", (r) => {
    if (r.request().resourceType() !== "fetch") return r.continue();
    retries++;
    return retries < 2 ? r.abort("failed") : r.continue();
  });
  const art = page.waitForRequest("**/roles*.webp", { timeout: 5000 });
  await page.goto(origin);
  await art;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("身份").tap();
  await expect(page.locator(".card b")).toHaveText("梅林");
  await expect(page.locator(".persona .paint.preview")).toBeVisible();
  await expect(page.locator(".persona .paint:not(.alt, .preview)")).toBeVisible(
    {
      timeout: 4200,
    },
  );
  expect(retries).toBe(2);
  expect(
    await page.locator(".persona .paint").evaluate(async (el) => {
      const url = getComputedStyle(el, "::before").backgroundImage.match(
        /^url\("([^"]+)"\)/,
      )?.[1];
      if (!url?.startsWith("blob:")) return false;
      const img = new Image();
      img.src = url;
      await img.decode();
      return img.naturalWidth > 0 && img.naturalHeight > 0;
    }),
  ).toBeTruthy();
  expect(
    await page
      .locator(".persona")
      .evaluate((el) => getComputedStyle(el, "::before").backgroundColor),
  ).toBe("rgb(11, 36, 68)");
  await expect(page.getByText("初始红方").last()).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".sight-list li")).toHaveCount(3);
  await expect(page.locator(".sight-list")).not.toContainText(
    /刺客|初始红兰|莫甘娜/,
  );
  await expect(page.locator("[data-panel=identity]")).toHaveCount(0, {
    timeout: 11500,
  });
  await expect(page.getByText("梅林", { exact: true })).toHaveCount(0);
  await button("身份").tap();
  await expect(page.locator(".card b")).toHaveText("梅林");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.locator(".card b")).toHaveCount(0);
  const identity = button("身份");
  const hold = async () => {
    const rect = await identity.boundingBox();
    await page.mouse.move(rect!.x + 12, rect!.y + 12);
    await page.mouse.down();
    await expect(page.locator(".persona")).toBeVisible();
    await page.mouse.up();
    await expect(page.locator("[data-private]")).toHaveCount(0, {
      timeout: 1000,
    });
  };
  await hold();
  // Even a delayed compatibility click must not reopen a covered secret.
  await page.waitForTimeout(410);
  await identity.dispatchEvent("click", { detail: 1 });
  await page.waitForTimeout(130);
  await expect(page.locator("[data-private]")).toHaveCount(0);
  await hold();
  await identity.tap();
  await expect(page.locator(".persona")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.locator("[data-private]")).toHaveCount(0);
  slow = true;
  const peek = page.waitForRequest("**/api/v1/peek");
  await button("身份").tap();
  await peek;
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.waitForTimeout(950);
  await expect(page.locator("[data-private]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a delayed proposal response cannot swallow the captain's vote", async ({
  page,
}) => {
  const state = {
    ID: "case-propose",
    Game: 1,
    Phase: "propose",
    Rev: 1,
    Stage: 4,
    Me: 1,
    Host: 2,
    Leader: 1,
    Quest: 1,
    Rejected: 0,
    Control: true,
    Done: false,
    Team: [] as number[],
    Config: { N: 5 },
    Sizes: [2, 3, 2, 3, 3],
    Members: Array.from({ length: 5 }, (_, i) => ({
      Name: "席" + (i + 1),
      Avatar: i + 1,
      Online: true,
    })),
  };
  let release!: () => void;
  const response = new Promise<void>((done) => {
    release = done;
  });
  let notify: (() => void) | undefined;
  let votes = 0;
  await page.route("**/api/v1/view", (route) =>
    route.fulfill({ json: { View: state, CSRF: "fixture" } }),
  );
  await page.routeWebSocket("**/api/v1/events", (ws) => {
    notify = () => ws.send("update");
  });
  await page.route("**/api/v1/action", async (route) => {
    const body = route.request().postDataJSON();
    if (body.Kind === "propose") {
      state.Phase = "vote";
      state.Team = body.Team;
      state.Stage++;
      state.Rev++;
      notify!();
      await response;
    } else if (body.Kind === "vote") {
      expect(body.Value).toBe(false);
      votes++;
      state.Done = true;
      state.Rev++;
    }
    await route.fulfill({ json: true });
  });
  await page.goto("http://127.0.0.1:5197");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.locator(".seats button").first().click();
  await page.locator(".seats button").nth(1).click();
  await expect.poll(() => !!notify).toBe(true);
  await button("核对名单").click();
  await button("提交名单").click();
  try {
    await button("反对").click();
    await expect(button("确认反对")).toBeVisible({ timeout: 1400 });
    await expect(button("确认反对")).toBeDisabled();
    // A WebSocket update may show the new round before the preceding
    // action has finished. A hold would be ignored during that interval.
    await expect(page.locator("button.mobile.identity")).toBeDisabled();
  } finally {
    release();
  }
  await button("确认反对").click();
  await expect(page.locator(".spell h2")).toHaveText("已表决");
  await expect(page.locator("button.mobile.identity")).toBeEnabled();
  expect(votes).toBe(1);
});

test("both reveals use the final allegiance, including converted Lancelots, and preserve all ten seats", async ({
  page,
}) => {
  const members = [
    "刺客",
    "派西维尔",
    "红兰斯洛特",
    "忠臣",
    "莫甘娜",
    "蓝兰斯洛特",
    "梅林",
    "忠臣",
    "忠臣",
    "莫德雷德",
  ].map((Role, i) => ({
    Role,
    Name: "月下骑" + "一二三四五六七八九十"[i],
    Color: [0, 4, 5, 9].includes(i) ? "红" : "蓝",
    Online: true,
    Avatar: i + 1,
  }));
  const view = {
    ID: "round-table",
    Phase: "result",
    Control: true,
    Game: 1,
    Stage: 29,
    Rev: 49,
    Me: 1,
    Host: 2,
    Leader: 5,
    Quest: 5,
    Config: {
      N: 10,
      Twins: true,
      Lady: true,
      Early: true,
      Assassin: true,
      Mordred: true,
    },
    Sizes: [3, 4, 4, 5, 5],
    Members: members,
    Lady: 4,
    Holders: [10, 8, 6, 4],
    Blue: 3,
    Red: 2,
    Winner: "蓝",
    Reason: "刺杀未命中梅林",
    Assailant: 1,
    Target: 2,
    Plan: [false, false, true, false, false],
  };
  const actions: string[] = [];
  await page.routeWebSocket("**/api/v1/events", () => {});
  await page.route("**/api/v1/view", (route) =>
    route.fulfill({ json: { View: view, CSRF: "fixture" } }),
  );
  await page.route("**/api/v1/action", (route) => {
    actions.push(route.request().postDataJSON().Kind);
    return route.fulfill({ json: true });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:5197/");
  await expect(page.locator(".endgame h2")).toHaveText("蓝方获胜");
  await expect(page.locator(".finale")).toHaveCount(0);
  const hero = page.locator(".merlin-reveal");
  await expect(hero.locator("strong")).toHaveText(/7 号\s*月下骑七/);
  await expect(hero).toContainText("梅林存活");
  await expect(hero).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator(".duel-review")).toContainText(
    /初始红兰.*最终蓝方/,
  );
  await page.getByRole("button", { name: "圆桌揭晓" }).tap();
  const reveals = page.locator(".reveal button");
  const roster = () =>
    reveals.evaluateAll((els) =>
      els.map((e) => e.getAttribute("aria-label")).sort(),
    );
  await expect(reveals).toHaveCount(10);
  const first = await roster();
  await expect(
    page.locator(".azure").filter({ hasText: "月下骑三" }),
  ).toHaveCount(1);
  await expect(
    page.locator(".scarlet").filter({ hasText: "月下骑六" }),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "阵营双旗" }).tap();
  await expect(page.locator(".standard:not(.wine) button")).toHaveCount(6);
  await expect(page.locator(".standard.wine button")).toHaveCount(4);
  expect(await roster()).toEqual(first);
  await expect(page.locator(".standard:not(.wine)")).toContainText("月下骑三");
  await expect(page.locator(".standard.wine")).toContainText("月下骑六");
  for (const [width, height] of [
    [320, 620],
    [390, 844],
    [430, 932],
    [768, 1024],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator("#screen footer")).toBeInViewport({
      ratio: 0.99,
    });
    await expect(page.locator(".standard.wine button").last()).toBeInViewport({
      ratio: 0.99,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.getByRole("button", { name: /6 号 月下骑六/ }).tap();
  await expect(page.getByRole("dialog")).toContainText("蓝兰斯洛特 · 当前红方");
  await page.getByRole("button", { name: "关闭", exact: true }).tap();
  await page.getByRole("button", { name: "圆桌揭晓" }).tap();
  expect(await roster()).toEqual(first);
  Object.assign(view, {
    Config: { ...view.Config, Hunt: "continuous" },
    Attempts: [2, 3, 4, 7],
    Target: 7,
    Reason: "首刀未命中梅林",
  });
  await page.reload();
  await expect(hero).toContainText("第 4 刀找到 · 胜负不变");
  await expect(
    page.locator(".duel-review .transfer-pair button").last(),
  ).toContainText("月下骑二");
  await expect(page.locator(".strike-order .found b")).toHaveText("7");
  await expect(page.locator(".endgame h2")).toHaveText("蓝方获胜");
  for (const [width, height] of [
    [320, 620],
    [390, 844],
    [430, 932],
    [768, 1024],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(hero).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator("#screen footer")).toBeInViewport({
      ratio: 0.99,
    });
    await expect(page.locator(".strike-order")).toBeInViewport({ ratio: 0.99 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: test.info().outputPath("merlin-" + width + ".png"),
      animations: "disabled",
    });
  }
  await page.setViewportSize({ width: 320, height: 620 });
  Object.assign(view, {
    Config: { ...view.Config, Hunt: "hunt" },
    Attempts: [2, 3, 4, 8, 9, 7],
    Winner: "",
    Reason: "第 6 刀找到梅林 · 不计阵营胜负",
  });
  await page.reload();
  await expect(hero).toContainText("追猎完成 · 不计胜负");
  await expect(page.locator(".endgame h2")).toHaveText("追猎完成");
  await expect(page.locator(".strike-order li")).toHaveCount(6);
  await expect(page.locator(".strike-order li").last()).toBeInViewport({
    ratio: 0.99,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  for (const early of [false, true]) {
    Object.assign(view, {
      Config: { ...view.Config, Hunt: "continuous" },
      EarlyUsed: early,
      Attempts: [7],
      Winner: "红",
      Reason: early ? "刺中梅林" : "首刀命中梅林",
    });
    await page.reload();
    await expect(hero).toContainText(early ? "提前刺杀命中" : "首刀命中");
    await expect(page.locator(".strike-order")).toHaveCount(0);
    await expect(page.locator(".endgame h2")).toHaveText("红方获胜");
  }
  expect(actions).toEqual([]);
});
