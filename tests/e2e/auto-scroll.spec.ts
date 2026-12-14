import { expect, test } from "@playwright/test";

test("auto-scroll stops on touch unless locked, and retains the chosen speed", async ({ page }) => {
  await page.goto("/");
  const toggle = page.getByRole("button", { name: /^自動送り / });
  const speed = page.getByRole("combobox", { name: "自動送りの速度" });
  const scrollY = () => page.evaluate(() => window.scrollY);
  const first = page.locator('[data-qid="jp-kana-001-p012-q01"]');

  await expect(toggle).toHaveText("自動送り OFF");
  await toggle.tap();
  await expect(toggle).toHaveText("自動送り ON");
  const start = await scrollY();
  await expect.poll(scrollY).toBeGreaterThan(start + 8);
  await speed.selectOption("0.5");
  await expect(toggle).toHaveText("自動送り ON");
  await page.touchscreen.tap(28, 145);
  await expect(toggle).toHaveText("自動送り OFF");
  const stopped = await scrollY();
  await expect.poll(scrollY).toBe(stopped);

  await toggle.tap();
  await toggle.tap();
  await expect(toggle).toHaveText("自動送り 固定");
  const mistake = first.getByRole("button", { name: "間違いを1回記録" });
  // Tap the moving target at its current location, as a reader would.
  const box = (await mistake.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(first.getByRole("button", { name: "間違い履歴を開く" })).toHaveText("1");
  await expect(toggle).toHaveText("自動送り 固定");
  const afterMistake = await scrollY();
  await expect.poll(scrollY).toBeGreaterThan(afterMistake + 8);

  await speed.selectOption("3");
  await expect(speed).toHaveValue("3");
  await expect(toggle).toHaveText("自動送り 固定");
  // Measure the maximum position reached. Virtual rows can adjust their height
  // while scrolling, which can shift the absolute offset between samples.
  const moved = await page.evaluate(async () => {
    const before = scrollY;
    let furthest = before;
    const onScroll = () => { furthest = Math.max(furthest, scrollY); };
    window.addEventListener("scroll", onScroll);
    await new Promise((resolve) => setTimeout(resolve, 2000));
    window.removeEventListener("scroll", onScroll);
    return furthest - before;
  });
  expect(moved).toBeGreaterThan(55);
  await toggle.tap();
  await expect(toggle).toHaveText("自動送り OFF");
  await page.reload();
  await expect(speed).toHaveValue("3");
  await expect(toggle).toHaveText("自動送り OFF");
});
