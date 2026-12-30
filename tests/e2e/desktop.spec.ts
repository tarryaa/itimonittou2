import { expect, test, type Page } from "@playwright/test";

async function settled(page: Page) {
  await expect(page.locator(".questions")).toHaveAttribute("data-restoring", "false");
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await expect(page.locator(".questions")).toHaveAttribute("data-question-count", "4084");
  await settled(page);
});

test("desktop index follows the reader and the original mobile controls return at narrow widths", async ({ page }) => {
  const list = page.locator(".desk-list");
  const here = list.locator("[aria-current]");
  const bar = page.getByRole("button", { name: "時代・章を選ぶ" });
  const numbers = page.locator(".desk-numbers");
  await expect(here).toContainText("第1章");
  await page.getByLabel("目次で時代を選ぶ").selectOption({ label: "明治時代" });
  await expect(list.getByText("明治時代", { exact: true })).toBeInViewport();
  await list.getByRole("button", { name: /第94章/ }).click();
  await expect(bar).toContainText("第94章");
  await settled(page);
  await expect(here).toContainText("第94章");
  await expect(here).toBeInViewport();
  await numbers.getByRole("button", {name: "問4へ移動", exact: true}).click();
  await settled(page);
  await expect(numbers.locator("[aria-current]")).toHaveText("4");
  await page.getByLabel("目次で時代を選ぶ").selectOption({ label: "原始時代" });
  await expect(here).not.toBeInViewport();
  await page.getByRole("button", {name: "目次を現在の章に戻す"}).click();
  await expect(here).toBeInViewport();
  for (const width of [1100, 1600, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await settled(page);
    await expect(bar).toContainText("第94章");
    if (width === 390) {
      await expect(list).toHaveCount(0);
      await expect(page.locator(".bottom-nav")).toHaveCSS("position","fixed");
      await expect(page.locator(".bottom-nav > button")).toHaveCount(5);
    } else {
      await expect(here).toBeInViewport();
      await expect(numbers.locator("[aria-current]")).toHaveText("4");
      await expect.poll(() => page.evaluate(() => {
        const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        return rect(".desk-index").right < rect(".app-main").left &&
          rect(".app-main").right < rect(".bottom-nav").left &&
          rect(".bottom-nav").right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
      })).toBe(true);
    }
  }
});

test("desktop review and question indicators use the existing history and filters", async ({ page }) => {
  const review = page.locator(".desk-review");
  const first = page.locator('[data-qid="jp-kana-001-p012-q01"]');
  const missed = review.getByRole("button", {name:/間違えた問題/});
  const marked = review.getByRole("button", {name:/注意マーク/});
  await expect(missed).toBeDisabled();
  await first.getByRole("button",{name:"間違いを1回記録",exact:true}).click();
  await first.getByRole("button",{name:"注意マーク"}).click();
  await expect(missed).toContainText("1問");
  await expect(marked).toContainText("1問");
  await expect(page.locator('.desk-numbers [data-missed="true"]')).toHaveText("1");
  await missed.click();
  await expect(page.locator(".questions")).toHaveAttribute("data-question-count","1");
  await expect(missed).toHaveAttribute("aria-pressed","true");
  await marked.click();
  await expect(marked).toHaveAttribute("aria-pressed","true");
  await review.getByRole("button",{name:"絞り込み解除"}).click();
  await expect(page.locator(".questions")).toHaveAttribute("data-question-count","4084");
  await page.locator(".desk-sync").click();
  await expect(page.getByRole("dialog",{name:"スマホ・PCの同期"})).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
