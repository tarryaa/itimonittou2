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
  const lastCells = region.getByRole("table").locator("tbody tr").last().getByRole("cell");
  await expect(lastCells.nth(-2)).toHaveText("令使");
  await expect(lastCells.last()).toHaveText("下国目");
  const scroll = await region.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    return { table: element.scrollLeft, page: document.documentElement.scrollWidth - window.innerWidth };
  });
  expect(scroll.table).toBeGreaterThan(0);
  expect(scroll.page).toBeLessThanOrEqual(0);

  const tax = await search("jp-kana-001-p052-c15-q15");
  await expect(tax.getByRole("table").getByRole("cell", { name: /田1段につき/ }))
    .toHaveAttribute("colspan", "3");

  const city = await search("jp-kana-001-p055-c16-q04-s04");
  await expect(city.getByRole("img", { name: /^平城京の配置/ })).toBeVisible();
  const numbered = city.getByRole("list", { name: "図の空欄" });
  await expect(numbered.getByRole("listitem")).toHaveCount(8);
  const palace = numbered.getByRole("listitem", { name: "図の空欄 1" }).locator(".blank");
  const gate = numbered.getByRole("listitem", { name: "図の空欄 8" }).locator(".blank");
  await expect(palace).toHaveAttribute("aria-expanded", "false");
  await palace.click();
  await expect(palace).toHaveAttribute("aria-expanded", "true");
  await expect(palace).toContainText("宮城");
  await expect(gate).toHaveAttribute("aria-expanded", "false");
  await gate.click();
  await expect(gate).toContainText("羅城");

  const heian = await search("jp-kana-001-p067-c20-q04-s03");
  const mapOfHeian = heian.getByRole("img", { name: /^平安京の配置/ });
  await expect(mapOfHeian).toBeVisible();
  await expect(mapOfHeian).toContainText("現在の京都御所");
  await expect(mapOfHeian).not.toContainText("北辺");
  const heianBlanks = heian.getByRole("list", { name: "図の空欄" });
  await expect(heianBlanks.getByRole("listitem")).toHaveCount(7);
  const right = heianBlanks.getByRole("listitem", { name: "図の空欄 2" }).locator(".blank");
  await right.click();
  await expect(right).toHaveAttribute("aria-expanded", "true");
  await expect(right.locator("rt")).toHaveText("う");
  await expect(heianBlanks.getByRole("listitem", { name: "図の空欄 3" }).locator(".blank"))
    .toHaveAttribute("aria-expanded", "false");
});
