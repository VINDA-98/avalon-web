import { expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

export const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
export async function register(
  p: Page,
  name: string,
  pass = randomUUID(),
  invite = "invite-fixture-only",
) {
  await button(p, "注册").click();
  await p.getByPlaceholder("输入你的玩家名").fill(name);
  await p.getByPlaceholder("至少 8 位").fill(pass);
  await p.getByPlaceholder("请输入朋友分享的邀请码").fill(invite);
  await button(p, "注册并进入").click();
  await expect(p.locator(".hallbody")).toBeVisible({ timeout: 15000 });
}
export async function find(p: Page, code: string) {
  await button(p, "刷新房间").click();
  await p.getByPlaceholder("房名、房号或房主").fill(code);
  await p.locator(".room").filter({ hasText: code }).click();
}
