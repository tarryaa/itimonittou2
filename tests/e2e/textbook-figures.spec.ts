import { expect, test } from "@playwright/test";

test("reviewed maps preserve their labels and wide tables scroll independently on a phone", async ({ page }) => {
  await page.goto("/");
  async function search(id: string) {
    await page.getByRole("button", { name: /^絞り込み/ }).click();
    const filters = page.getByRole("dialog");
    await filters.getByRole("searchbox").fill(id);
    await filters.getByRole("button", { name: "この条件で表示" }).click();
    return page.locator(`[data-qid="${id}"]`);
  }

  const mapQuestion = await search("jp-kana-001-p048-c14-q03");
  const map = mapQuestion.getByRole("figure", { name: "畿内（五畿）・七道の概略図" });
  await expect(map.getByRole("list", { name: "凡例" }).getByRole("listitem")).toHaveCount(6);
  const west = map.getByRole("group", { name: "七道", exact: true }).locator(".red-segment").first();
  await west.click();
  await expect(west).toContainText("西海道");
  await expect(west).toHaveAttribute("aria-pressed", "true");

  const ranks = await search("jp-kana-001-p049-c14-q10");
  const region = ranks.getByRole("region", { name: "律令制下の官位相当制" });
  await expect(region.getByRole("table").locator("tbody tr")).toHaveCount(9);
  await expect(region.getByRole("table").locator("tbody tr").last()).toContainText("下国目");
  const scroll = await region.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    return { table: element.scrollLeft, page: document.documentElement.scrollWidth - window.innerWidth };
  });
  expect(scroll.table).toBeGreaterThan(0);
  expect(scroll.page).toBeLessThanOrEqual(0);
});
