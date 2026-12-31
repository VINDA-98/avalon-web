import { test, expect } from "@playwright/test";
test.use({
  channel: "chrome",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
const base = "http://127.0.0.1:5197/";
test("a direct deal overtakes a stalled read, old and duplicate frames cannot undo it", async ({
  page,
}) => {
  const room = {
    ID: "sample",
    Code: "ABCDEFGH",
    Game: 0,
    Stage: 3,
    Rev: 12,
    Phase: "lobby",
    Me: 6,
    Host: 1,
    Control: true,
    Config: { N: 8, Twins: true, Lady: true, Early: true },
    Sizes: [3, 4, 4, 5, 5],
    Members: Array.from({ length: 8 }, (_, i) => ({
      Name: "座" + i,
      Avatar: i + 1,
      Ready: true,
      Online: true,
    })),
  };
  const deal = { ...room, Phase: "deal", Rev: 13, Stage: 4, Game: 1 };
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let gets = 0;
  await page.addInitScript(() => {
    const state = window as any;
    state.sent = [];
    state.WebSocket = class {
      readyState = 1;
      protocol = "avalon.v2";
      onopen?: () => void;
      constructor() {
        state.feed = this;
        setTimeout(() => this.onopen?.(), 5);
      }
      send(data: string) {
        state.sent.push(JSON.parse(data));
      }
      close() {}
    };
  });
  await page.route("**/api/v1/view", async (route) => {
    if (++gets > 1) await held;
    await route
      .fulfill({ json: { CSRF: "test", Account: { Name: "座5" }, View: room } })
      .catch(() => {});
  });
  let peeks = 0;
  await page.route("**/api/v1/peek", (r) => {
    peeks++;
    return r.abort();
  });
  await page.goto(base);
  await expect(page.locator(".p-lobby")).toBeVisible();
  const deliver = (View: object) =>
    page.evaluate(
      (View) =>
        (window as any).feed.onmessage({ data: JSON.stringify({ View }) }),
      View,
    );
  await page.evaluate(() => {
    (window as any).feed.onmessage({ data: "update" });
  });
  await expect.poll(() => gets).toBeGreaterThanOrEqual(2);
  await deliver(deal);
  await expect(page.locator(".p-deal,.p-night")).toBeVisible({ timeout: 1800 });
  await deliver(room);
  await deliver(deal);
  release();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).sent.filter((a: any) => a.Stage === 4 && a.Game === 1)
            .length,
      ),
    )
    .toBe(2);
  await page.waitForTimeout(300);
  await expect(page.locator(".p-lobby")).toHaveCount(0);
  expect(peeks).toBe(0);
});
test("number search works on a stale hall and never treats the number as a credential", async ({
  page,
}) => {
  await page.route("**/api/v1/view", (r) =>
    r.fulfill({
      json: {
        Account: { Name: "旅客" },
        CSRF: "fixture",
        Hall: { Rooms: [], People: [] },
      },
    }),
  );
  let searches = 0;
  await page.route("**/api/v1/action", (r) => {
    const body = r.request().postDataJSON();
    expect(body).toEqual({ Kind: "lookup", Code: "ABC12345" });
    searches++;
    return r.fulfill({
      json: [
        {
          Title: "新圆桌",
          Owner: "朋友",
          Phase: "lobby",
          Code: body.Code,
          Seats: 1,
          N: 8,
        },
      ],
    });
  });
  await page.goto(base);
  await page.getByPlaceholder("房名、房号或房主").fill("abc12345");
  await page.locator(".room").filter({ hasText: "新圆桌" }).click();
  await page.locator(".arrival button[type=submit]").click();
  await expect(page.locator(".arrival input:invalid")).toHaveCount(1);
  await expect(page.locator(".p-lobby")).toHaveCount(0);
  expect(searches).toBe(1);
});

test("a cached login script does not classify a cold board as fast", async ({
  page,
}) => {
  await page.route("**/api/v1/view", (route) =>
    route.fulfill({ json: { Account: null, View: null } }),
  );
  await page.goto(base);
  await expect(page.locator(".authpanel")).toBeVisible();
  const protectedEntry = await page.evaluate(async () => {
    const url = performance
      .getEntriesByType("resource")
      .find((e) => new URL(e.name).pathname === "/src/timing.ts")!.name;
    const { protectArrival } = await import(url);
    const original = performance.getEntriesByType.bind(performance);
    performance.clearMeasures("avalon.interactive");
    performance.measure("avalon.interactive", { start: 0, duration: 100 });
    try {
      Object.defineProperty(performance, "getEntriesByType", {
        configurable: true,
        value: (type: string) =>
          type === "resource"
            ? [
                {
                  initiatorType: "script",
                  name: location.origin + "/assets/main-cache.js",
                  transferSize: 0,
                  decodedBodySize: 1000,
                },
              ]
            : original(type),
      });
      return protectArrival();
    } finally {
      Reflect.deleteProperty(performance, "getEntriesByType");
    }
  });
  expect(protectedEntry).toBe(true);
});
test("role and dial originals serialize even if the first role transfer is lost", async ({
  page,
}) => {
  await page.route("**/api/v1/view", (r) =>
    r.fulfill({ json: { Account: null, View: null } }),
  );
  let active = false,
    parallel = false,
    roles = 0,
    dial = 0;
  await page.route(/\/(roles|dial)\.webp$/, async (r) => {
    if (r.request().resourceType() !== "fetch") return r.continue();
    if (r.request().url().endsWith("dial.webp")) {
      dial++;
      parallel ||= active;
      return r.continue();
    }
    roles++;
    if (roles !== 1) return r.continue();
    active = true;
    await page.waitForTimeout(350);
    active = false;
    await r.abort("failed");
  });
  await page.goto(base);
  await expect(page.locator(".authpanel")).toBeVisible();
  const loaded = await page.evaluate(async () => {
    const url = new URL("/src/artwork.ts", location.href).href;
    const { portraits, roundArt } = await import(url);
    await Promise.all([portraits.load(), roundArt.load()]);
    return [!!portraits.src.value, !!roundArt.src.value];
  });
  expect(loaded).toEqual([true, true]);
  expect({ parallel, roles, dial }).toEqual({
    parallel: false,
    roles: 2,
    dial: 1,
  });
});
