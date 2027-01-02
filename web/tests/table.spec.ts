import { recording } from "../src/cues";
import { register, find, button } from "./accounts";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
const withSound = existsSync("../media/zhufeng.sums");
const base = "http://127.0.0.1:5197";
const select = (p: Page, label: string) =>
  p.locator("#screen").getByRole("button", { name: label, exact: true });
const click = async (p: Page, s: string) => {
  await select(p, s).click();
};
const confirm = async (p: Page, s: string) => {
  await p
    .getByRole("dialog")
    .filter({ visible: true })
    .getByRole("button", { name: s, exact: true })
    .click();
};
test.use({ channel: "chrome", viewport: { width: 390, height: 844 } });
for (const mode of ["abort", "early", "full", "failure", "close"] as const)
  test(
    "8 isolated browsers, " +
      {
        abort: "host aborts a live game and redeals in the same room",
        early: "early assassination",
        full: "five missions and final assassination",
        failure: "three failed missions end the game without assassination",
        close: "host closes a live game with a spectator",
      }[mode],
    async ({ browser }) => {
      const early = mode === "early";
      const quick = mode === "close";
      test.setTimeout(205000);
      const failure = mode === "failure";
      const err: string[] = [],
        pages: Page[] = [];
      const roomKey = randomUUID().slice(0, 12),
        suffix = randomUUID().slice(0, 3);
      const contexts = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          browser.newContext({
            viewport:
              i === 7
                ? { width: 1240, height: 930 }
                : i === 6
                  ? { width: 320, height: 620 }
                  : { width: 390, height: 844 },
          }),
        ),
      );
      try {
        await Promise.all(
          contexts.map(async (c, i) => {
            const p = await c.newPage();
            pages[i] = p;
            p.setDefaultTimeout(15000);
            await p.addInitScript(() => {
              const metrics = { sounds: 0, animations: 0 };
              Object.assign(window, { metrics });
              const start = AudioBufferSourceNode.prototype.start;
              AudioBufferSourceNode.prototype.start = function (
                at,
                offset,
                duration,
              ) {
                if (
                  this.context.state === "running" &&
                  this.buffer &&
                  duration &&
                  offset !== undefined
                ) {
                  const rate = this.buffer.sampleRate;
                  if (
                    this.buffer
                      .getChannelData(0)
                      .subarray(offset * rate, (offset + duration) * rate)
                      .some((x) => Math.abs(x) > 0.02)
                  )
                    metrics.sounds++;
                }
                return start.call(this, at, offset, duration);
              };
              document.addEventListener(
                "animationstart",
                () => metrics.animations++,
              );
              const animate = Element.prototype.animate;
              Element.prototype.animate = function (frames, opts) {
                metrics.animations++;
                return animate.call(this, frames, opts);
              };
            });
            p.on("pageerror", (e) => err.push(e.message));
            p.on("console", (e) => {
              if (["error", "warning"].includes(e.type()))
                err.push(e.text().slice(0, 120));
            });
            await p.goto(base);
            await expect(p).toHaveTitle(/阿瓦隆/);
            await expect(p.locator("vite-error-overlay")).toHaveCount(0);
            await register(
              p,
              "旅" +
                String.fromCodePoint(19968 + parseInt(suffix, 16)) +
                "客" +
                (i + 1),
            );
          }),
        );
        const host = pages[0];
        const auto = async (phase: string) =>
          Promise.all(
            pages.map((p) =>
              expect(p.locator(".p-" + phase)).toBeVisible({ timeout: 10500 }),
            ),
          );
        await host.screenshot({
          path:
            (process.env.AVALON_QA_DIR || test.info().outputDir) + "/entry.png",
        });
        const holdSound = mode === "abort" && withSound;
        let resumeSound = () => {},
          requested = false;
        if (holdSound) {
          const resume = new Promise<void>((resolve) => {
            resumeSound = resolve;
          });
          await host.route("**/api/v1/peek", async (route) => {
            if (route.request().postDataJSON().Kind === recording) {
              requested = true;
              await resume;
            }
            await route.continue();
          });
        }
        await button(host, "创建房间").click();
        await host.getByPlaceholder("房主专用").fill("local-fixture-only");
        const quickSwitch = (p: Page) =>
          p.getByRole("switch", { name: "使用默认密码" });
        await expect(quickSwitch(host)).toHaveAttribute("aria-checked", "true");
        if (!quick) {
          await quickSwitch(host).click();
          await host.getByPlaceholder("单独设置").fill(roomKey);
        }
        if (mode === "full")
          await host.getByRole("switch", { name: "增强角色随机率" }).click();
        await host.locator(".sheet .primary").click();
        await expect(host.locator(".room-code")).toBeVisible();
        const code = (await host.locator(".room-code small").innerText())
          .trim()
          .split(" ")
          .pop()!;
        await host.screenshot({
          path:
            (process.env.AVALON_QA_DIR || test.info().outputDir) + "/lobby.png",
        });
        await click(host, "邀请玩家");
        await expect(host.getByRole("dialog").locator("img")).toBeVisible();
        await Promise.all(
          pages.slice(1).map(async (p) => {
            await find(p, code);
            if (quick)
              await expect(quickSwitch(p)).toHaveAttribute(
                "aria-checked",
                "true",
              );
            else await p.getByPlaceholder("由房主私下告知").fill(roomKey);
            await p.locator(".arrival button[type=submit]").click();
            await expect(p.locator("#screen")).toContainText("全员入座", {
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
        await swap.getByRole("button", { name: /^2 旅/ }).click();
        await swap.getByRole("button", { name: /^4 旅/ }).click();
        await expect(
          swap.getByRole("button", { name: "调整座次", exact: true }),
        ).toBeEnabled();
        await swap
          .getByRole("button", { name: "调整座次", exact: true })
          .click();
        await confirm(host, "确认换座");
        await Promise.all(
          pages.map((p) =>
            expect(p.locator(".seats button").nth(1)).toHaveAttribute(
              "aria-label",
              oldFourth!.replace(/^4 /, "2 "),
            ),
          ),
        );

        const watchers: Page[] = [];
        const roster = async (count: number) => {
          await click(host, "观战 " + count + " 人");
          await expect(
            host.getByRole("dialog", { name: "上帝观战" }),
          ).toBeVisible();
        };
        const closeSheet = async (p: Page) =>
          p.getByRole("dialog").getByLabel("关闭", { exact: true }).click();
        const joinWatcher = async (i: number) => {
          const ctx = await browser.newContext({
            viewport: { width: 375, height: 812 },
            hasTouch: true,
          });
          contexts.push(ctx);
          const w = await ctx.newPage();
          watchers.push(w);
          w.on("pageerror", (e) => err.push(e.message));
          await w.goto(base);
          await register(
            w,
            "月" +
              String.fromCodePoint(19968 + parseInt(suffix, 16)) +
              "光" +
              i,
          );
          await find(w, code);
          await button(w, "上帝观战").click();
          if (quick)
            await expect(quickSwitch(w)).toHaveAttribute(
              "aria-checked",
              "true",
            );
          else await w.getByPlaceholder("由房主私下告知").fill(roomKey);
          await expect(w.getByPlaceholder("向房主索取六位码")).toHaveCount(0);
          await w.locator(".arrival button[type=submit]").click();
          await expect(select(w, "观战 " + i + " 人")).toBeVisible();
          await expect(host.locator("button.code")).toHaveCount(0);
          await expect(w.locator(".chair:enabled")).toHaveCount(0);
        };
        if (!early && !failure) {
          await roster(0);
          await host.getByRole("switch", { name: "允许观战" }).click();
          await joinWatcher(1);
          await closeSheet(host);
          await expect(select(pages[1], "观战 1 人")).toBeVisible();
        }
        await Promise.all(pages.map((p) => click(p, "我已就绪")));
        await click(host, "开始发牌");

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
            (v) =>
              v.Config.N === 8 &&
              !!v.Config.RoleVariety === (mode === "full") &&
              v.Config.Early &&
              v.Config.Twins &&
              v.Config.Lady,
          ),
        ).toBe(true);
        expect(
          views.every(
            (v) => v.Members.every((m: any) => !m.Role && !m.Color) && !v.Plan,
          ),
        ).toBe(true);
        await expect(host.locator(".p-night")).toHaveCount(0);
        await expect(host.locator(".cardBack")).toBeVisible({ timeout: 4000 });
        if (holdSound) {
          resumeSound();
          expect(requested).toBe(true);
        }
        await expect(host.locator(".dawn")).toBeVisible({ timeout: 20500 });
        // Only a request from the controlling tab receives the recording version.
        expect(views.every((v) => !v.Recording)).toBe(true);
        const available = await host.evaluate(async () => {
          const headers = { "X-Tab": sessionStorage.getItem("controller")! };
          return !!(await (await fetch("/api/v1/view", { headers })).json())
            .View.Recording;
        });
        expect(available).toBe(withSound);
        expect(await host.evaluate(() => (window as any).metrics.sounds)).toBe(
          0,
        );
        await expect(host.locator(".card b")).toHaveCount(0);
        await expect(
          host.getByRole("list", { name: "待确认玩家" }).locator("li"),
        ).toHaveCount(8);
        const lastPlayer = pages[6];
        const lastSeat = views[6].Me;
        const lastMember = views[6].Members[lastSeat - 1];
        await Promise.all(
          pages
            .filter((p) => p !== lastPlayer)
            .map(async (p) => {
              await click(p, "查看身份牌");
              await expect(p.locator(".card b")).not.toBeEmpty();
              if (p === host) {
                await p.getByRole("dialog").getByLabel("关闭").hover();
                await p.screenshot({
                  path:
                    (process.env.AVALON_QA_DIR || test.info().outputDir) +
                    "/identity.png",
                });
              }
              await confirm(p, "确认身份");
            }),
        );
        const pending = host
          .getByRole("list", { name: "待确认玩家" })
          .locator("li");
        await expect(pending).toHaveCount(1);
        await expect(pending).toContainText(lastSeat + " 号");
        await expect(pending).toContainText(lastMember.Name);
        await expect(lastPlayer.locator(".confirm-count")).toContainText(
          "待确认 1 人",
        );
        await click(lastPlayer, "查看身份牌");
        await expect(lastPlayer.locator(".card b")).not.toBeEmpty();
        await expect(pending).toHaveCount(1);
        await confirm(lastPlayer, "确认身份");
        await expect(host.locator(".p-propose")).toBeVisible({ timeout: 9000 });
        if (mode === "abort") {
          await click(host, "房间管理");
          await confirm(host, "中止本局");
          const preview = host.getByLabel("待中止对局");
          await expect(preview).toContainText(code);
          await expect(preview).toContainText("8 名玩家 · 1 名观战者");
          await expect(preview).toContainText("游戏中 · 队长组队");
          await expect(host.locator(".sheet")).toContainText("保留房号");
          await expect(host.locator(".sheet input")).toHaveCount(0);
          await confirm(host, "确认中止");
          await Promise.all(
            [...pages, ...watchers].map((p) =>
              expect(p.locator(".p-lobby")).toBeVisible({ timeout: 7000 }),
            ),
          );
          await expect(host.locator(".room-code")).toContainText(code);
          await expect(select(host, "观战 1 人")).toBeVisible();
          const waiting = await states();
          for (const [i, v] of waiting.entries()) {
            expect(v).toMatchObject({
              ID: views[i].ID,
              Code: code,
              Me: views[i].Me,
              Phase: "lobby",
              Locked: true,
              Paused: false,
              Config: views[i].Config,
            });
            expect(v.Members).toHaveLength(8);
            expect(v.Members.every((m: any) => !m.Role && !m.Ready)).toBe(true);
          }
          await Promise.all(pages.map((p) => click(p, "我已就绪")));
          await click(host, "开始发牌");

          await expect(host.locator(".p-night")).toHaveCount(0);
          const next = await states();
          expect(
            next.every(
              (v) =>
                v.ID === views[0].ID &&
                v.Game === views[0].Game + 1 &&
                v.Phase === "deal",
            ),
          ).toBe(true);
          expect(err).toEqual([]);
          return;
        }
        await click(host, "房间管理");
        await confirm(host, "永久解散房间");
        const livePreview = host.getByLabel("待解散房间");
        await expect(livePreview).toContainText("游戏中 · 队长组队");
        await expect(livePreview).toContainText(code);
        await expect(livePreview).toContainText(
          "8 名玩家 · " + watchers.length + " 名观战者",
        );
        await expect(host.locator(".sheet")).toContainText("不计胜负");
        await expect(host.locator(".sheet input")).toHaveCount(0);
        if (mode === "close") {
          await confirm(host, "确认解散");
          await Promise.all(
            [...pages, ...watchers].map((p) =>
              expect(p.locator(".hallbody")).toBeVisible({ timeout: 7000 }),
            ),
          );
          expect(err).toEqual([]);
          return;
        }
        await confirm(host, "取消");
        await expect(livePreview).toHaveCount(0);
        const trigger = select(host, "身份");
        await expect(trigger).toBeEnabled();
        const identityPanel = host.locator('[data-panel="identity"]');
        await expect(identityPanel).toHaveCount(0);
        await trigger.hover();
        const rect = await trigger.boundingBox();
        await host.mouse.move(rect!.x + 10, rect!.y + 12);
        await host.mouse.down();
        await expect(
          identityPanel.locator("[data-private] b").first(),
        ).toBeInViewport();
        await host.mouse.up();
        await expect(
          identityPanel.locator("[data-private]").first(),
        ).toBeHidden();
        await expect(identityPanel).toHaveCount(0);
        await trigger.click({ trial: true });
        await click(host, "身份");
        await expect(host.locator(".card b")).not.toBeEmpty();
        await host.evaluate(() => window.dispatchEvent(new Event("blur")));
        await expect(host.locator(".card b")).toHaveCount(0);
        if (!early && !failure) {
          await roster(1);
          await joinWatcher(2);
          await closeSheet(host);
          for (const w of watchers) {
            await click(w, "只读 · 身份与进度");
            await expect(w.locator(".pair small")).toHaveCount(8);
            await expect(w.locator(".pair")).toContainText("梅林");
            await w.evaluate(() => window.dispatchEvent(new Event("blur")));
            await expect(w.locator("[data-private]")).toHaveCount(0);
          }
          await roster(2);
          await host
            .getByRole("button", { name: "移除", exact: true })
            .first()
            .click();
          await confirm(host, "确认移除");
          await expect(watchers[0].locator(".hallbody")).toBeVisible();
          await closeSheet(host);
          await expect(select(pages[1], "观战 1 人")).toBeVisible();
        }
        const players = await states();
        const leader = pages[players.findIndex((v) => v.Me === v.Leader)];
        const selectTeam = async (p: Page, size = 3) => {
          for (let i = 0; i < size; i++)
            await p.locator(".seats button").nth(i).click();
          await click(p, "核对名单");
          await confirm(p, "提交名单");
        };
        await pages[7].screenshot({
          path:
            (process.env.AVALON_QA_DIR || test.info().outputDir) + "/wide.png",
        });
        await host.screenshot({
          path:
            (process.env.AVALON_QA_DIR || test.info().outputDir) + "/play.png",
        });
        await selectTeam(leader);
        await expect(host.locator(".spell h2")).toHaveText("全员表决");
        await host.waitForTimeout(300);
        await host.screenshot({
          path:
            (process.env.AVALON_QA_DIR || test.info().outputDir) + "/vote.png",
        });
        if (early) {
          await confirm(host, "赞成");
          await Promise.all(
            pages.map((p) =>
              expect(p.getByRole("dialog", { name: "组队表决" })).toBeHidden({
                timeout: 28500,
              }),
            ),
          );
          expect((await states())[0].Count).toBe(0);
          await Promise.all(
            pages.map(async (p) => {
              await click(p, "继续表决");
              await expect(
                p.getByRole("button", { name: "确认投票" }),
              ).toBeDisabled();
            }),
          );
        }
        await Promise.all(
          pages.map(async (p, i) => {
            await confirm(p, i < 4 ? "赞成" : "反对");
            await confirm(p, i < 4 ? "确认赞成" : "确认反对");
          }),
        );
        await expect(host.locator(".spell h2")).toHaveText("组队否决");
        await expect(host.locator(".token-vote")).toHaveCount(8);
        await host.waitForTimeout(350);
        await host.screenshot({
          path:
            (process.env.AVALON_QA_DIR || test.info().outputDir) + "/tie.png",
        });
        await auto("propose");
        await expect(host.locator(".captain .chief")).toHaveCount(1);
        const vote = await states();
        expect(vote[0].History[0].No.length).toBe(4);
        expect(vote[0].Leader).toBe((players[0].Leader % 8) + 1);
        const bySeat = (n: number) =>
          pages[players.findIndex((v) => v.Me === n)];
        // Build a legal team from these test seats' current allegiances,
        // including converted Lancelots. The fourth quest needs two fail cards.
        const mission = async (q: number, fails: number) => {
          await auto("propose");
          const [r] = await states();
          expect(r.Quest).toBe(q);
          const seats = await Promise.all(
            Array.from({ length: 8 }, async (_, i) => {
              const p = bySeat(i + 1);
              await click(p, p === pages[7] ? "我的身份" : "身份");
              const red = (await p.locator(".card").innerText()).includes(
                "当前红方",
              );
              await confirm(p, "回到圆桌");
              return { p, red, n: i + 1 };
            }),
          );

          const team = [
            ...seats.filter((s) => s.red).slice(0, fails),
            ...seats.filter((s) => !s.red).slice(0, r.Sizes[q - 1] - fails),
          ];
          const leader = bySeat(r.Leader);
          for (const member of team)
            await leader
              .locator(".seats button")
              .nth(member.n - 1)
              .click();
          await click(leader, "核对名单");
          await confirm(leader, "提交名单");
          await Promise.all(
            pages.map(async (p) => {
              await confirm(p, "赞成");
              await confirm(p, "确认赞成");
            }),
          );
          await auto("mission");
          await Promise.all(
            team.map(async ({ p, red }) => {
              await click(p, "秘密出牌");
              await expect(
                p.getByRole("dialog").getByRole("button", { name: "确认出牌" }),
              ).toBeDisabled();
              if (!red) await expect(button(p, "失败")).toHaveCount(0);
              if (red && (await p.locator(".sealed-slot").count()))
                await expect(
                  p.getByRole("button", { name: "成功", exact: true }),
                ).toHaveCount(0);
              await confirm(p, red ? "失败" : "成功");
              await p
                .getByRole("dialog")
                .getByRole("button", { name: /提交(成功|失败)牌/ })
                .click();
            }),
          );
          await expect(host.locator(".spell h2")).toHaveText(
            fails >= r.Threshold ? "任务失败" : "任务成功",
          );
        };
        await mission(1, failure ? 1 : 0);
        await auto("propose");
        // Speech is now scheduled sentence by sentence, after the prior audio ends.
        if (withSound)
          await expect
            .poll(() => host.evaluate(() => (window as any).metrics.sounds), {
              timeout: 10000,
            })
            .toBeGreaterThan(3);
        const metrics = await Promise.all(
          pages.map((p) => p.evaluate(() => (window as any).metrics)),
        );
        console.log("motion, audio", metrics);
        if (withSound) expect(metrics[0].sounds).toBeGreaterThan(3);
        else expect(metrics[0].sounds).toBe(0);
        expect(metrics.every((m) => m.animations > 0)).toBeTruthy();
        expect(metrics.slice(1).every((m) => !m.sounds)).toBeTruthy();
        await host.reload();
        await expect(host.locator(".rail .eyebrow")).toContainText("任务 2");
        await click(host, "投票记录");
        const history = host.getByRole("dialog");
        await expect(history.locator(".journeys .trip")).toHaveCount(1);
        await confirm(host, "投票");
        await expect(history.locator(".attempt")).toHaveCount(2);
        await history.locator(".attempt button").first().click();
        await expect(history.locator(".detail")).toContainText("失败牌");
        await confirm(host, "按玩家");
        await expect(history.locator(".travelers button")).toHaveCount(8);
        await confirm(host, "事件");
        await confirm(host, "任务摘要");
        await host.screenshot({
          path:
            (process.env.AVALON_QA_DIR || test.info().outputDir) +
            "/history.png",
        });
        await host.getByRole("dialog").getByLabel("关闭").click();
        const [second] = await states();
        expect(second.Leader).toBe((vote[0].Leader % 8) + 1);
        const observer = second.Leader === second.Me ? pages[1] : host;
        await observer.locator(".seats button").first().click();
        const profile = observer.getByRole("dialog", { name: "玩家详情" });
        await expect(profile).toContainText("公开组队票");
        await expect(profile.getByText("最终身份")).toHaveCount(0);
        await profile.getByLabel("关闭").click();
        await mission(2, 1);
        const lady = async () => {
          await auto("lady");
          const [check] = await states(),
            reader = bySeat(check.Lady);
          await expect(
            reader.locator(".seats button").nth(check.Lady - 1),
          ).toBeDisabled();
          if (early) {
            await reader.locator(".seats button:enabled").first().click();
            await confirm(reader, "取消");
            await expect(reader.locator(".chair.picked")).toHaveCount(0);
          }
          await reader.locator(".seats button:enabled").first().click();
          await confirm(reader, "确认查验并传递");
          await auto("read");
          const [transfer] = await states();
          const msg =
            check.Lady +
            " 号查验了 " +
            transfer.Lady +
            " 号，女神传至 " +
            transfer.Lady +
            " 号";
          await Promise.all(
            pages.map(async (p) => {
              await expect(p.locator(".transfer")).toHaveText(msg);
              await expect(p.locator("[data-private]")).toHaveCount(0);
              if (p !== reader)
                await expect(select(p, "翻开查验结果")).toHaveCount(0);
            }),
          );
          const witness = reader === host ? pages[1] : host;
          await click(witness, "投票记录");
          await confirm(witness, "事件");
          await expect(witness.locator(".lake-path")).toContainText(
            transfer.Holders.join(" → "),
          );
          await expect(witness.getByRole("dialog")).toContainText(msg);
          await expect(witness.getByRole("dialog")).not.toContainText("当时为");
          await closeSheet(witness);
          await click(reader, "翻开查验结果");
          await expect(
            reader.getByRole("dialog", { name: "查验结果" }),
          ).toContainText("当时为");
          if (early) {
            await expect(reader.locator("[data-private]")).toHaveCount(0, {
              timeout: 12000,
            });
            expect((await states())[0].Phase).toBe("read");
            await confirm(reader, "翻开查验结果");
          }
          await confirm(reader, "我已看清，继续");
        };
        await lady();
        await expect(host.locator(".spell h2")).toHaveText("回合确认");
        await expect(host.locator(".confirm-progress li")).toHaveCount(8);
        await Promise.all(
          pages.map((p) => expect(p.getByText("发动提前刺杀")).toHaveCount(0)),
        );
        const privateActors = await Promise.all(
          pages.map(async (p) => {
            await click(p, "查看身份并确认");
            await expect(p.locator(".card b")).not.toBeEmpty();
            await expect(
              p
                .getByRole("dialog")
                .getByRole("button", { name: /^(确认继续|本次不刺杀)$/ }),
            ).toBeVisible();
            return await p
              .getByRole("button", { name: "发动提前刺杀" })
              .isVisible();
          }),
        );
        expect(privateActors.filter(Boolean)).toHaveLength(1);
        const assassin = pages[privateActors.indexOf(true)];
        if (early) {
          await confirm(assassin, "发动提前刺杀");
          await confirm(assassin, "确认发动");
        } else {
          await Promise.all(
            pages.map((p) =>
              confirm(p, p === assassin ? "本次不刺杀" : "确认继续"),
            ),
          );
          for (let q = 3; q <= 5; q++) {
            // Reach 2:2 with a single fail on quest four, or three failures on quest three.
            await mission(q, q === 5 ? 0 : 1);
            if (failure) {
              await auto("result");
              const [end] = await states();
              expect(end).toMatchObject({
                Red: 3,
                Quest: 3,
                Winner: "红",
                Reason: "三次任务失败",
                Assailant: 0,
              });
              await click(host, "阵营双旗");
              await expect(host.locator(".standard button")).toHaveCount(8);
              await click(host, "圆桌揭晓");
              await expect(host.locator(".reveal button")).toHaveCount(8);
              await click(host, "房间管理");
              await confirm(host, "永久解散房间");
              await expect(host.getByLabel("待解散房间")).toContainText(code);
              await confirm(host, "确认解散");
              await Promise.all(
                pages.map((p) => expect(p.locator(".hallbody")).toBeVisible()),
              );
              expect(err).toEqual([]);
              return;
            }
            if (q < 5) await lady();
            else await auto("kill");
          }
        }
        await expect(assassin.locator(".spell h2")).toHaveText(
          early ? "刺杀已发动" : "终局刺杀",
        );
        if (early) {
          await expect(assassin.locator(".seats button:enabled")).toHaveCount(
            7,
          );
          await assassin.locator(".seats button:enabled").first().click();
          await click(assassin, "锁定目标");
          await confirm(assassin, "刺杀！梅林！");
        } else {
          const [view] = await states();
          const seats = await Promise.all(
            pages.map((p) =>
              p.evaluate(async () => {
                const headers = {
                  "X-Tab": sessionStorage.getItem("controller")!,
                  "Content-Type": "application/json",
                };
                const { View, CSRF } = await (
                  await fetch("/api/v1/view", { headers })
                ).json();
                const data = await (
                  await fetch("/api/v1/peek", {
                    method: "POST",
                    headers: { ...headers, "X-CSRF": CSRF },
                    body: JSON.stringify({ Room: View.ID, Stage: View.Stage }),
                  })
                ).json();
                return { seat: View.Me, ...data };
              }),
            ),
          );
          expect(seats.filter((x) => x.Allies)).toHaveLength(1);
          const merlin = seats.find((x) => x.Role === "梅林").seat;
          const sequence = [
            ...seats
              .filter((x) => !x.Red && x.seat !== merlin)
              .map((x) => x.seat)
              .slice(0, 2),
            merlin,
          ];
          for (const [i, n] of sequence.entries()) {
            await click(assassin, i ? "继续追猎" : "选择刺杀目标");
            const targets = assassin.locator(".targets button");
            await expect(targets).toHaveCount(5 - i);
            await targets
              .filter({ hasText: new RegExp("^\\s*" + n) })
              .first()
              .click();
            await confirm(assassin, "刺杀！梅林！");
            if (i < 2) {
              await expect(select(assassin, "继续追猎")).toBeVisible();
              await expect(assassin.locator(".targets")).toHaveCount(0);
              const [next] = await states();
              expect(next.Stage).toBe(view.Stage + i + 1);
              expect(next.Winner).toBe("");
              expect(next.Attempts).toEqual(sequence.slice(0, i + 1));
              expect(next.Members.every((m: any) => !m.Role)).toBe(true);
              if (i === 0) await assassin.reload();
            }
          }
        }
        await Promise.all(
          pages.map((p) =>
            expect(p.locator(".endgame h2")).toHaveText(/方获胜/),
          ),
        );
        const settled = await states();
        if (mode === "full") {
          const seat =
            settled[0].Members.findIndex(
              (m: { Role: string }) => m.Role === "梅林",
            ) + 1;
          expect(settled[0].Winner).toBe("蓝");
          await expect(host.locator(".merlin-reveal strong")).toContainText(
            seat + " 号",
          );
          await expect(host.locator(".merlin-reveal small")).toContainText(
            "第 3 刀找到 · 胜负不变",
          );
          await expect(host.locator(".strike-order .found")).toHaveText(
            String(seat),
          );
        }
        expect(
          settled.every(
            (v) =>
              v.EarlyUsed === early &&
              v.Quest === (early ? 2 : 5) &&
              v.Winner === settled[0].Winner &&
              v.Members.every((m: any) => m.Role && m.Color),
          ),
        ).toBe(true);
        await expect(host.locator(".finale")).toHaveCount(0);
        await host.screenshot({
          path:
            (process.env.AVALON_QA_DIR || test.info().outputDir) +
            "/settled.png",
        });
        await observer.locator(".reveal button").first().click();
        await expect(profile.getByText("最终身份")).toBeVisible();
        await profile.getByLabel("关闭").click();
        if (!early && !failure) {
          await roster(1);
          await host.getByRole("switch", { name: "允许观战" }).click();
          await confirm(host, "关闭观战");
          await expect(watchers[1].locator(".hallbody")).toBeVisible();
          await closeSheet(host);
          await expect(select(pages[1], "观战 0 人")).toBeVisible();
        }
        await expect(select(host, "返回大厅")).toHaveCount(0);
        await click(pages[1], "再来一局");
        await expect(host.locator(".next-status")).toContainText("1 / 7");
        await host.locator(".next-status").click();
        await expect(host.locator(".next-roster li")).toHaveCount(8);
        await expect(host.locator(".next-roster .ready")).toHaveCount(1);
        await closeSheet(host);
        await click(pages[1], "已准备 · 取消");
        await expect(host.locator(".next-status")).toContainText("0 / 7");
        await click(pages[1], "再来一局");
        await expect(host.locator(".next-status")).toContainText("1 / 7");
        await click(host, "房间管理");
        await confirm(host, "离开或移交");
        await confirm(host, "解散房间");
        const preview = host.getByLabel("待解散房间");
        await expect(preview).toContainText("已结算");
        await expect(preview).toContainText(code);
        await expect(preview).toContainText("8 名玩家");
        await expect(host.locator(".sheet input")).toHaveCount(0);
        await confirm(host, "取消");
        if (mode === "full") {
          await Promise.all(pages.slice(2).map((p) => click(p, "再来一局")));
          await expect(host.locator(".next-status")).toContainText("7 / 7");
          await click(pages[1], "查看战报");
          await expect(pages[1].locator(".journeys .trip")).toHaveCount(5);
          await click(pages[2], "身份");
          await expect(pages[2].locator(".persona")).toBeVisible();
          await click(host, "再来一局");
          await auto("deal");
          for (const [i, v] of (await states()).entries()) {
            expect(v).toMatchObject({
              ID: settled[i].ID,
              Me: settled[i].Me,
              Config: settled[i].Config,
              Game: settled[i].Game + 1,
              Phase: "deal",
              Count: 0,
            });
            expect(v.Config.RoleVariety).toBe(true);
            expect(v.Members.every((m: any) => !m.NextReady && !m.Role)).toBe(
              true,
            );
            await expect(
              pages[i].locator("[data-private],.journeys"),
            ).toHaveCount(0);
            await expect(select(pages[i], "查看身份牌")).toBeVisible();
          }
          await Promise.all(
            pages.map(async (p) => {
              await click(p, "查看身份牌");
              await confirm(p, "确认身份");
            }),
          );
          await auto("propose");
          await click(host, "房间管理");
          await confirm(host, "中止本局");
          await confirm(host, "确认中止");
          await auto("lobby");
        } else {
          await click(host, "调整阵容与座次");
          await confirm(host, "返回等待圆桌");
          await expect(host.locator(".rail h2")).toHaveText("等待入座");
          await Promise.all(
            pages.map((p) =>
              expect(p.locator(".room-code")).toContainText("已锁房"),
            ),
          );
          await expect(select(pages[1], "取消准备")).toBeVisible();
        }
        await click(host, "房间管理");
        await confirm(host, "永久解散房间");
        await expect(preview).toContainText("等待开始 · 已锁房");
        await expect(preview).toContainText(code);
        await expect(host.locator(".sheet input")).toHaveCount(0);
        await confirm(host, "确认解散");
        await Promise.all(
          pages.map((p) =>
            expect(p.locator(".hallbody")).toBeVisible({ timeout: 7000 }),
          ),
        );
        expect(err).toEqual([]);
        console.log(
          "verified rematch and closure after",
          settled[0].Quest,
          "missions",
        );
      } finally {
        // Limit cleanup to the room created by this isolated host.
        const host = pages[0];
        if (host && !host.isClosed())
          await host
            .evaluate(async () => {
              const tab = sessionStorage.getItem("controller");
              if (!tab) return;
              const headers = {
                "X-Tab": tab,
                "Content-Type": "application/json",
              };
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
    },
  );
