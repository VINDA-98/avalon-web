import { register, button } from "./accounts";
import { test, expect, type Page } from "@playwright/test";
import { recording, cues, ballots, ballotID, partOf } from "../src/cues";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
test.use({
  channel: "chrome",
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const home = "http://127.0.0.1:5197/";
async function mediaStatus(page: Page, room: string, otherTab = false) {
  return page.evaluate(
    async ({ room, otherTab, recording }) => {
      const tab = otherTab
        ? crypto.randomUUID()
        : sessionStorage.getItem("controller")!;
      const headers = { "X-Tab": tab, "Content-Type": "application/json" };
      const { CSRF } = await (await fetch("/api/v1/view", { headers })).json();
      const r = await fetch("/api/v1/peek", {
        method: "POST",
        headers: { ...headers, "X-CSRF": CSRF },
        body: JSON.stringify({
          Room: room,
          Kind: recording,
          CacheID: "a".repeat(32),
        }),
      });
      return r.status;
    },
    { room, otherTab, recording },
  );
}
test("only seated players load the recording, and each track can play alone", async ({
  page,
}) => {
  test.setTimeout(60_000);
  let downloads = 0;
  page.on("response", (r) => {
    if (r.headers()["content-type"]?.startsWith("application/octet-stream"))
      downloads++;
  });
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    const tracks: number[] = [];
    Object.assign(window, { tracks });
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
      tracks.push(offset!);
      return start.call(this, when, offset, duration);
    };
  });
  const tracks = () => page.evaluate(() => (window as any).tracks);
  await page.goto(home);
  await expect(page.locator(".authpanel")).toBeVisible();
  for (const s of ["语音主持", "试听主持", "主持设置"])
    await expect(page.getByRole("button", { name: s })).toHaveCount(0);
  await register(page, randomUUID().slice(0, 4));
  await expect(page.getByText("试听主持")).toHaveCount(0);
  await button(page, "创建房间").tap();
  const key = page.getByPlaceholder("房主专用");
  await key.fill("invalid-local-key");
  await page.getByRole("switch", { name: "使用默认密码" }).click();
  await page.getByPlaceholder("单独设置").fill(randomUUID().slice(0, 12));
  const submit = page.locator(".sheet .primary");
  const invalid = page.waitForResponse(
    (r) => r.url().endsWith("/action") && r.status() === 403,
  );
  await submit.tap();
  await invalid;
  expect(downloads).toBe(0);
  expect(await mediaStatus(page, "none")).toBe(403);
  // Both the table image and the private recording must survive a broken first transfer.
  let images = 0,
    requests = 0,
    resultRequests = 0;
  await page.route("**/dial*.webp*", async (route) => {
    // In dev the lazy table also imports the URL as a Vite JS module.
    if (route.request().resourceType() !== "fetch") return route.continue();
    if (++images === 1) return route.abort("failed");
    await route.continue();
  });
  let allowDownload!: () => void;
  const delayed = new Promise<void>((resolve) => (allowDownload = resolve));
  await page.route("**/api/v1/peek", async (route) => {
    const req = route.request();
    if (req.postDataJSON()?.Kind === recording + ":C" && ++resultRequests === 1)
      return route.fulfill({
        status: 429,
        headers: { "Retry-After": "1" },
        json: { Error: "temporary" },
      });
    if (
      req.postDataJSON()?.Kind === recording &&
      req.headers()["x-tab"] === activeTab
    ) {
      if (++requests === 1) return route.abort("failed");
      await delayed;
    }
    await route.continue();
  });
  const activeTab = await page.evaluate(() =>
    sessionStorage.getItem("controller"),
  );
  await key.fill("local-fixture-only");
  await submit.tap();
  await expect(page.locator(".room-code")).toBeVisible();
  const room = await page.evaluate(
    async () => (await (await fetch("/api/v1/view")).json()).View.ID,
  );
  try {
    expect(await mediaStatus(page, room, true)).toBe(403);
    if (!existsSync("../media/zhufeng.sums")) {
      await expect(page.getByRole("button", { name: "语音主持" })).toHaveCount(
        0,
      );
      expect(await mediaStatus(page, room)).toBe(403);
      expect(downloads).toBe(0);
      return;
    }
    await expect.poll(() => requests).toBe(2);

    await page.getByRole("button", { name: "语音主持" }).tap();
    const panel = page.getByRole("dialog", { name: "声音与动效" });
    const toggle = (name: string) =>
      panel.getByRole("switch", { name, exact: true }).tap();
    const sample = panel.getByRole("button", { name: "双兰换阵", exact: true });
    await sample.tap();
    const status = panel.getByRole("status");
    await expect(status).toContainText("正在加载");
    await sample.tap();
    await expect(status).not.toContainText("正在加载");
    await sample.tap();
    await page.waitForTimeout(4300);
    await expect(status).toContainText("正在加载");
    expect(await tracks()).toEqual([]);
    allowDownload();
    await expect.poll(tracks).toEqual([cues.swap[1], cues.swap[3]]);
    await sample.tap();
    // Vite can append HMR timestamps. Use the same player instance as the UI.
    const loadedModule = (path: string) =>
      page.evaluate((path) => {
        const entry = performance
          .getEntriesByType("resource")
          .find((r) => new URL(r.name).pathname === path);
        if (!entry) throw Error("页面没有加载 " + path);
        return entry.name;
      }, path);
    const cached = async () =>
      page.evaluate(
        async (url) => {
          const { cacheState } = await import(url);
          return cacheState.count;
        },
        await loadedModule("/src/recordings.ts"),
      );
    // Muting both channels cancels an in-flight pack. Finish the simulated
    // 429 retry before testing mute so its request count is deterministic.
    await expect.poll(cached, { timeout: 12_000 }).toBe(5);
    await toggle("中文主持");
    await sample.tap();
    await expect.poll(tracks).toHaveLength(3);
    expect((await tracks()).at(-1)).toBe(cues.swap[1]);
    await sample.tap();
    await toggle("场景音效");
    await expect(sample).toBeDisabled();
    await toggle("中文主持");
    await sample.tap();
    await expect.poll(tracks).toHaveLength(4);
    expect((await tracks()).at(-1)).toBe(cues.swap[3]);
    // Stop the short sample before waiting for unrelated network transfers.
    // A tap after natural completion would start a second sample.
    await sample.tap();
    await expect(sample).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => downloads).toBe(5);
    await expect.poll(() => images).toBe(2);
    await expect(page.locator(".wheel[data-loaded=true]")).toBeVisible();
    await toggle("场景音效");
    // A ballot supersedes the invitation. A quick inspection and handoff
    // must keep both earcons and the recorded handoff, then play the swap.
    const audioURL = await loadedModule("/src/audio.ts");
    const run = async (ids: string[]) =>
      page.evaluate(
        async ({ audioURL, ids }) => {
          const { announce } = await import(audioURL);
          announce(ids);
        },
        { audioURL, ids },
      );
    await run(["vote"]);
    await page.waitForTimeout(540);
    await run(["cnt8"]);
    await expect.poll(tracks, { timeout: 900 }).toHaveLength(8);
    await page.evaluate(async (url) => {
      const { stop } = await import(url);
      stop();
    }, audioURL);
    await run(["success", "lake"]);
    await run(["send"]);
    await run(["swap"]);
    await expect.poll(tracks, { timeout: 8000 }).toHaveLength(15);
    expect((await tracks()).slice(-7)).toEqual([
      cues.success[1],
      cues.success[3],
      cues.lake[1],
      cues.send[1],
      cues.send[3],
      cues.swap[1],
      cues.swap[3],
    ]);
    // Check every possible total against the real, decrypted C buffer.
    const results = await page.evaluate(async (url) => {
      const { announce, stop, sound } = await import(url);
      const original = AudioBufferSourceNode.prototype.start;
      const clips: {
        offset: number;
        len: number;
        at: number;
        signal: boolean;
      }[] = [];
      try {
        AudioBufferSourceNode.prototype.start = function (at, offset, len) {
          const buffer = this.buffer!;
          clips.push({
            at: at!,
            offset: offset!,
            len: len!,
            signal: buffer
              .getChannelData(0)
              .subarray(
                Math.round(offset! * buffer.sampleRate),
                Math.round((offset! + len!) * buffer.sampleRate),
              )
              .some((v) => Math.abs(v) > 0.02),
          });
          return original.call(this, at, offset, len);
        };
        const data = [];
        for (let n = 5; n <= 10; n++)
          for (let yes = 0; yes <= n; yes++) {
            stop();
            clips.length = 0;
            announce([n === 8 ? "cnt" + yes : "cnt" + n + "-" + yes]);
            await new Promise((r) => setTimeout(r, 5));
            data.push({ n, yes, line: sound.line, clips: clips.slice() });
          }
        return data;
      } finally {
        stop();
        AudioBufferSourceNode.prototype.start = original;
      }
    }, audioURL);
    expect(results).toHaveLength(51);
    for (const { n, yes, line, clips } of results) {
      const id = ballotID(n, yes),
        digits = "零一两三四五六七八九十";
      const ok = yes > n / 2;
      expect(partOf(id)).toBe("C");
      expect(line).toBe(
        digits[yes] +
          "票赞成，" +
          digits[n - yes] +
          "票反对。组队" +
          (ok ? "" : "未") +
          "通过。",
      );
      expect(clips[0].offset).toBe(cues[ok ? "yes" : "no"][1]);
      expect(clips.every((c) => c.signal)).toBe(true);
      expect(clips).toHaveLength(n === 8 ? 2 : 4);
      if (Math.max(yes, n - yes) > 8) {
        // Verify the spoken number and direction independently of the cue table.
        const extra = yes > 8 ? clips[1] : clips[2];
        const times = yes > 8 ? [37.91, 39.16] : [40.41, 41.66];
        expect(extra.offset).toBeCloseTo(times[Math.max(yes, n - yes) - 9], 5);
        expect(clips[3].offset).toBe(cues[ok ? "yes" : "no"][3]);
        expect(clips[2].at - clips[1].at - clips[1].len).toBeCloseTo(0.095, 5);
        expect(clips[3].at - clips[2].at - clips[2].len).toBeCloseTo(0.23, 5);
      }
      if (n !== 8)
        expect(clips.slice(1).map((c) => c.offset)).toEqual(
          ballots[id].phrases.map((c) => c[0]),
        );
      for (let i = 1; i < clips.length; i++)
        expect(clips[i].at).toBeGreaterThanOrEqual(
          clips[i - 1].at + clips[i - 1].len - 0.001,
        );
    }
    await expect.poll(cached).toBe(5);
    expect(resultRequests).toBe(2);
    const refreshed = page.waitForResponse(
      (r) =>
        r.url().endsWith("/peek") &&
        r.request().postDataJSON().Kind === recording,
    );
    await page.reload();
    await refreshed;
    const sources = () =>
      page.evaluate(() =>
        performance
          .getEntriesByName("avalon.pack")
          .map((e) => (e as PerformanceMeasure).detail.source),
      );
    await expect.poll(sources).toEqual(Array(5).fill("cache"));
    expect(downloads).toBe(5);
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((r) => {
        const req = indexedDB.open("avalon-voice-v1");
        req.onsuccess = () => r(req.result);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("media", "readwrite"),
          store = tx.objectStore("media"),
          q = store.get("B");
        q.onsuccess = () => {
          const entry = q.result;
          new Uint8Array(entry.sealed)[22] ^= 42;
          store.put(entry, "B");
        };
        tx.oncomplete = () => resolve();
        tx.onabort = reject;
      });
      db.close();
    });
    await page.reload();
    await expect.poll(sources).toEqual(["network", ...Array(4).fill("cache")]);
    expect(downloads).toBe(6);
    await page.getByRole("button", { name: "语音主持" }).tap();
    await page.getByRole("button", { name: "重新加载" }).tap();
    await expect.poll(() => downloads).toBe(11);
    await expect(page.getByText("逐风主持已重新加载")).toBeVisible();
    await page.getByRole("button", { name: "清除缓存" }).tap();
    await page.getByRole("button", { name: "清除", exact: true }).tap();
    await expect.poll(cached).toBe(0);
    const before = await sources();
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.getByRole("button", { name: "语音主持" }).tap();
    await expect(page.getByText(/本机缓存已清除/)).toBeVisible();
    expect(await sources()).toEqual(before);
    await page.getByRole("button", { name: "双兰换阵", exact: true }).tap();
    await expect
      .poll(async () => (await sources()).length)
      .toBe(before.length + 1);
    expect(downloads).toBe(12);
    expect(
      await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve) => {
          const req = indexedDB.open("avalon-voice-v1");
          req.onsuccess = () => resolve(req.result);
        });
        try {
          return await new Promise<number>((resolve) => {
            const req = db.transaction("media").objectStore("media").count();
            req.onsuccess = () => resolve(req.result);
          });
        } finally {
          db.close();
        }
      }),
    ).toBe(0);
  } finally {
    await page.evaluate(async (room) => {
      const headers = {
        "X-Tab": sessionStorage.getItem("controller")!,
        "Content-Type": "application/json",
      };
      const { View: v, CSRF } = await (
        await fetch("/api/v1/view", { headers })
      ).json();
      if (v?.ID === room && v.Me === v.Host && v.Control)
        await fetch("/api/v1/action", {
          method: "POST",
          headers: { ...headers, "X-CSRF": CSRF },
          body: JSON.stringify({
            Kind: "close",
            Room: room,
            Code: v.Code.slice(-2),
            Stage: v.Stage,
            Rev: v.Rev,
            Op: crypto.randomUUID(),
          }),
        });
    }, room);
  }
  await expect(page.locator(".hallbody")).toBeVisible();
  await expect(page.getByRole("button", { name: "语音主持" })).toHaveCount(0);
  expect(await mediaStatus(page, room)).toBe(403);
});
test("public cues only use the first tied re-proposal and a public assassination", async ({
  page,
}) => {
  await page.goto(home);
  await expect(page.locator(".authpanel")).toBeVisible();
  const actual = await page.evaluate(async () => {
    const { phaseCues } = await import("/src/round.ts");
    const tie = { Pass: false, Yes: [1, 2, 3, 4] };
    const room = {
      Phase: "propose",
      Config: { N: 8 },
      Rejected: 1,
      Quest: 3,
      Plan: [false, false, true],
      History: [tie],
    };
    return [
      phaseCues(
        {
          ...room,
          Phase: "read",
          Holders: [1, 3],
          History: [{ ...tie, Pass: true, Result: "失败" }],
        },
        { Phase: "mission", History: [{ ...tie, Pass: true }], Holders: [1] },
      ),
      phaseCues(room, { History: [] }),
      phaseCues({ ...room, History: [tie, tie] }, room),
      phaseCues({ ...room, Phase: "early" }),
      phaseCues({ ...room, Phase: "kill", EarlyUsed: true }),
      phaseCues({ ...room, Phase: "kill", EarlyUsed: false }),
      phaseCues({ ...room, Phase: "deal" }),
      phaseCues(
        { ...room, Phase: "kill", Attempts: [3] },
        { ...room, Phase: "kill" },
      ),
      phaseCues({ ...room, Phase: "kill", Attempts: [3] }),
      phaseCues({
        ...room,
        Phase: "result",
        Target: 2,
        Winner: "蓝",
        Attempts: [3, 2],
        Config: { N: 8, Hunt: "continuous" },
      }),
      phaseCues({
        ...room,
        Phase: "result",
        Target: 2,
        Winner: "",
        Attempts: [2],
        Config: { N: 8, Hunt: "hunt" },
      }),
      phaseCues(
        { ...room, Phase: "result", Winner: "红", Target: 0 },
        { History: [] },
      ),
      phaseCues(
        {
          ...room,
          Config: { N: 7 },
          Phase: "mission",
          History: [{ Pass: true, Yes: [1, 2, 3, 4] }],
        },
        { History: [] },
      ),
    ];
  });
  expect(actual).toEqual([
    ["failure", "lake", "send"],
    ["cnt4", "ask"],
    ["cnt4"],
    ["early"],
    ["assassinate", "bluff"],
    ["final", "bluff"],
    [],
    ["miss"],
    [],
    ["found"],
    ["found"],
    ["cnt4", "rejectWin"],
    ["cnt7-4"],
  ]);
});
