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

test("the Fujiwara summary follows its question and reveals historical readings", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: /^絞り込み/ }).click();
  const filters = page.getByRole("dialog");
  const id = "jp-kana-001-p076-c22-q18-s02";
  await filters.getByRole("searchbox").fill(id);
  await filters.getByRole("button", { name: "この条件で表示" }).click();

  const summary = page.locator(`[data-qid="${id}"]`).locator(".source-table");
  await expect(summary.locator("summary")).toHaveText("藤原氏の他氏排斥事件（まとめ）");
  const rows = summary.getByRole("row");
  await expect(rows).toHaveCount(6);
  const jowa = rows.nth(1).getByRole("cell").nth(1).locator(".red-segment");
  await expect(jowa).toHaveAttribute("aria-pressed", "false");
  await jowa.click();
  await expect(jowa).toHaveAttribute("aria-pressed", "true");
  await expect(jowa.locator("rt")).toHaveText("じょうわ");
  await expect(rows.nth(3).getByRole("cell").last()).toHaveText("橘広相");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("the estate hierarchy and Heian conflict summaries fit a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  async function search(suffix: string) {
    await page.getByRole("button", { name: /^絞り込み/ }).click();
    const filters = page.getByRole("dialog");
    const id = `jp-kana-001-${suffix}`;
    await filters.getByRole("searchbox").fill(id);
    await filters.getByRole("button", { name: "この条件で表示" }).click();
    return page.locator(`[data-qid="${id}"]`);
  }
  const question = await search("p087-c26-q19");
  const hierarchy = question.getByRole("figure", { name: "荘園公領制の仕組み" });
  await expect(hierarchy).toContainText("下人・所従");
  const landholders = hierarchy.locator('[data-row="6"] .red-segment');
  await landholders.tap();
  await expect(landholders.locator("rt")).toHaveText("なぬし");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  const hogen = (await search("p093-c29-q03-s05")).getByRole("table");
  await expect(hogen.getByRole("row").nth(1).getByRole("cell")).toHaveCount(4);
  const heiji = (await search("p093-c29-q04-s02")).getByRole("table");
  await expect(heiji.getByRole("cell", { name: "×", exact: true })).toHaveAttribute("colspan", "3");
  await expect(heiji.getByRole("cell", { name: "平重盛", exact: true })).toBeVisible();
});

test("Kamakura charts preserve branches and reveal red terms on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  async function findFigure(suffix: string, name: string) {
    await page.getByRole("button", { name: /^絞り込み/ }).click();
    const filters = page.getByRole("dialog");
    const id = `jp-kana-001-${suffix}`;
    await filters.getByRole("searchbox").fill(id);
    await filters.getByRole("button", { name: "この条件で表示" }).click();
    return page.locator(`[data-qid="${id}"]`).getByRole("figure", { name });
  }
  const families = await findFigure("p103-c31-q23", "五摂家の分立");
  const takatsukasa = families.locator(".red-segment").nth(1);
  await takatsukasa.tap();
  await expect(takatsukasa.locator("rt")).toHaveText("たかつかさ");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  const organs = await findFigure("p106-c32-q20", "鎌倉幕府の機構");
  await expect(organs.getByText("中央（鎌倉）", { exact: true })).toBeVisible();
  await expect(organs.getByText("地方（諸国）", { exact: true })).toBeVisible();
  const later = organs.locator(".source-tree-node.is-later");
  await expect(later).toHaveCount(4);
  await expect(later.nth(1)).toHaveCSS("border-top-style", "dashed");
});

test("the Buddhism table and imperial branches remain readable on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  async function search(suffix: string) {
    await page.getByRole("button", { name: /^絞り込み/ }).click();
    const filters = page.getByRole("dialog");
    const id = `jp-kana-001-${suffix}`;
    await filters.getByRole("searchbox").fill(id);
    await filters.getByRole("button", { name: "この条件で表示" }).click();
    return page.locator(`[data-qid="${id}"]`);
  }
  const question = await search("p115-c35-q08-s03");
  const region = question.getByRole("region", { name: "鎌倉新仏教一覧" });
  await expect(region.getByRole("cell", { name: "他力" })).toHaveAttribute("rowspan", "4");
  await expect(region.getByRole("cell", { name: "自力" })).toHaveAttribute("rowspan", "2");
  expect(await region.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0);

  const figure = (await search("p122-c38-q01")).getByRole("figure", { name: "大覚寺統・持明院統の系図" });
  const kameyama = figure.locator(".red-segment").first();
  await kameyama.tap();
  await expect(kameyama.locator("rt")).toHaveText("かめやま");
  await expect(figure.getByText("栄仁親王", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("the Kamakura-fu map and Muromachi diagrams reveal their printed red labels", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  async function search(suffix: string) {
    await page.getByRole("button", { name: /^絞り込み/ }).click();
    const filters = page.getByRole("dialog");
    const id = `jp-kana-001-${suffix}`;
    await filters.getByRole("searchbox").fill(id);
    await filters.getByRole("button", { name: "この条件で表示" }).click();
    return page.locator(`[data-qid="${id}"]`);
  }
  const map = (await search("p129-c40-q13-s02")).getByRole("figure", { name: "鎌倉府の管轄図" });
  await expect(map.getByText("甲斐", { exact: true })).toBeVisible();
  const provinces = map.locator(".red-segment");
  await expect(provinces).toHaveCount(8);
  await provinces.first().tap();
  await expect(provinces.first().locator("rt")).toHaveText("こうずけ");
  await expect(provinces.last()).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  const organization = (await search("p130-c40-q22")).getByRole("figure", { name: "室町幕府の機構" });
  await expect(organization.getByText("羽州探題", { exact: true })).toBeVisible();
  await expect(organization.getByText("地頭", { exact: true })).toBeVisible();

  const onin = await search("p133-c41-q13-s01");
  await expect(onin.getByRole("table").locator("tbody tr")).toHaveCount(4);
  const genealogy = onin.getByRole("figure", { name: "応仁の乱の家系図" });
  await expect(genealogy.getByText("畠山氏", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  const sengoku = await search("p147-c46-q26");
  const sengokuMap = sengoku.getByRole("figure", { name: "戦国大名のおおよその勢力範囲（16世紀半ば頃）" });
  await expect(sengokuMap.locator(".source-diagram-cell")).toHaveCount(18);
  const daimyo = sengoku.getByRole("table").getByRole("row").nth(1).locator(".red-segment");
  await daimyo.tap();
  await expect(daimyo.locator("rt")).toHaveText("だてたねむね");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
