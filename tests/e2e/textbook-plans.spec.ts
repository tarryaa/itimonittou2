import { expect, test } from "@playwright/test";

test("the p.37 temple plans reveal the original answers beside their own diagrams", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "絞り込み", exact: true }).click();
  const filters = page.getByRole("dialog");
  const id = "jp-kana-001-p037-c10-q07-s02";
  await filters.getByRole("searchbox").fill(id);
  await filters.getByRole("button", { name: "この条件で表示" }).click();

  const question = page.locator(`[data-qid="${id}"]`);
  const diagrams = question.locator(".temple-plan");
  await expect(diagrams).toHaveCount(6);
  await expect(question.locator(".blank")).toHaveCount(6);
  const planA = question.getByRole("figure", { name: "配置図 A" });
  const blankA = planA.locator(`[data-blank-id="${id}-b01"] .blank`);
  const blankB = question.getByRole("figure", { name: "配置図 B" }).locator(".blank");
  await expect(planA.getByRole("group", { name: "建物の配置" })).toContainText("講堂");
  await expect(blankA).toHaveAttribute("aria-expanded", "false");
  await blankA.click();
  await expect(blankA).toHaveAttribute("aria-expanded", "true");
  await expect(blankA.locator("rt")).toHaveText("あすか");
  await expect(blankB).toHaveAttribute("aria-expanded", "false");
  await planA.getByRole("button", { name: "この空欄に○を付ける" }).click();
  await page.reload();
  await expect(blankA).toHaveAttribute("aria-expanded", "true");
  await expect(blankA).toHaveAccessibleName("解答：飛鳥。○付きのため常時表示");
  await expect(blankB).toHaveAttribute("aria-expanded", "false");
  await expect(question).not.toHaveClass(/is-completed/);
  await expect(planA.getByRole("button", { name: "この空欄の○を外す" })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => innerWidth),
  );
});
