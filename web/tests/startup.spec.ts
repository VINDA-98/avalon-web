import { test, expect } from "@playwright/test";
const base = "http://127.0.0.1:5197/";
test.use({
  channel: "chrome",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
test("early session is consumed once, retries a failed cover, and leaves room modules private", async ({
  page,
}) => {
  let reads = 0,
    images = 0;
  const unexpected: string[] = [];
  page.on("request", (req) => {
    if (
      /\/(?:audio|recordings)\.ts|\/App\.vue|\/api\/v1\/(?:action|peek|events)/.test(
        req.url(),
      )
    )
      unexpected.push(req.resourceType());
  });
  await page.route("**/api/v1/view", async (r) => {
    reads++;
    expect(r.request().headers()["x-resume"]).toBe("1");
    await r.fulfill({ json: { Account: null, View: null } });
  });
  await page.route("**/duel.webp*", async (r) => {
    if (r.request().resourceType() === "fetch" && ++images === 1)
      return r.abort();
    await r.continue();
  });
  await page.goto(base);
  await page.getByRole("button", { name: "注册", exact: true }).tap();
  await expect(page.locator(".invitation")).toBeVisible();
  await expect.poll(() => images).toBe(2);
  await expect(page.locator(".duel")).toHaveCSS("background-image", /blob:/);
  expect(reads).toBe(1);
  expect(unexpected).toEqual([]);
  await expect(
    page.locator("link[rel=icon][type='image/svg+xml']"),
  ).toHaveAttribute("href", "/avalon.svg");
  expect(
    await page.evaluate(
      () => performance.getEntriesByName("avalon.interactive").length,
    ),
  ).toBe(1);
});
test("a room form warms the interface without a seat or private requests", async ({
  page,
}) => {
  const privateRequests: string[] = [];
  page.on("request", (req) => {
    if (
      /\/api\/v1\/(?:action|peek)|\/(?:roles|faces-preview)\.webp(?:\?|$)/.test(
        req.url(),
      ) &&
      !req.url().includes("?import")
    )
      privateRequests.push(new URL(req.url()).pathname);
  });
  await page.route("**/api/v1/view", (r) =>
    r.fulfill({
      json: {
        Account: { Name: "星河" },
        View: null,
        Hall: { Rooms: [], People: [] },
      },
    }),
  );
  await page.goto(base);
  const roomCode = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/src/App.vue" && r.ok(),
  );
  await page.getByRole("button", { name: "创建房间", exact: true }).tap();
  await roomCode;
  await page.getByPlaceholder("房主专用").fill("demo");
  await expect(page.locator(".boardWrap")).toHaveCount(0);
  await expect(page.getByText("试听主持")).toHaveCount(0);
  expect(privateRequests).toEqual([]);
});

test("stalled entry preloads get one boot-only retry", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/v1/view", (r) =>
    r.fulfill({ json: { View: null, Account: null } }),
  );
  await page.route("**/src/main.ts*", async (r) => {
    if (++attempts === 1) return;
    await r.continue();
  });
  await page.goto(base, { waitUntil: "commit" });
  await expect(page.locator(".authpanel")).toBeVisible({ timeout: 15500 });
  expect(attempts).toBe(2);
});
test("a failed entry script can recover once without repeating a command", async ({
  page,
}) => {
  let attempts = 0;
  await page.route("**/src/main.ts*", async (r) =>
    ++attempts === 1 ? r.abort() : r.continue(),
  );
  await page.goto(base, { waitUntil: "commit" });
  await expect(page.locator(".authpanel")).toBeVisible({ timeout: 14000 });
  expect(attempts).toBe(2);
});
