import { expect, test } from "@playwright/test";

test("the p.34 study terms show kanji readings with their answers", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "絞り込み", exact: true }).click();
  const filters = page.getByRole("dialog");
  await filters.getByRole("searchbox").fill("jp-kana-001-p034-c09-q03");
  await filters.getByRole("button", { name: "この条件で表示" }).click();
  const question = page.locator('[data-qid="jp-kana-001-p034-c09-q03"]');
  await expect(question).toBeVisible();
  const red = question.locator('[data-segment-id="jp-kana-001-p034-c09-q03-r02"]');
  await expect(red.locator("rt")).toHaveText("つくしのくにのみやつこ");
  await expect(red.locator("rt")).toHaveCSS("color", "rgba(0, 0, 0, 0)");
  await red.click();
  await expect(red).toHaveAttribute("aria-pressed", "true");
  await expect(red.locator("rt")).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
  const blank = question.locator(".blank").first();
  const bounds = await blank.boundingBox();
  const reserve = blank.locator(".blank-reserve");
  await expect(reserve).toHaveCSS("opacity", "0");
  await expect(reserve.locator("rt")).toBeHidden();
  await blank.click();
  await expect(reserve).toHaveCSS("opacity", "1");
  await expect(reserve.locator("rt")).toHaveText("いわい");
  await expect(reserve.locator("rt")).toBeVisible();
  await blank.click();
  await expect(reserve.locator("rt")).toBeHidden();
  expect((await blank.boundingBox())?.height).toBe(bounds?.height);
  await expect(question.locator(".note rt")).toHaveText("けいたい");
  await expect(question.locator(".question-text > span > ruby")).toHaveCount(0);
});

test("the p.40 blank reveals the corrected reading of 阿倍比羅夫", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "絞り込み", exact: true }).click();
  const filters = page.getByRole("dialog");
  await filters.getByRole("searchbox").fill("jp-kana-001-p040-c11-q12");
  await filters.getByRole("button", { name: "この条件で表示" }).click();
  const blank = page.locator('[data-blank-id="jp-kana-001-p040-c11-q12-b01"] .blank');
  await expect(blank.locator("rt")).toBeHidden();
  await blank.click();
  await expect(blank.locator("rt")).toBeVisible();
  await expect(blank.locator("rt")).toHaveText("あべのひらふ");
});

test("the p.57 answer and note use the reviewed historical readings", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "絞り込み", exact: true }).click();
  const filters = page.getByRole("dialog");
  const questionId = "jp-kana-001-p057-c17-q03";
  await filters.getByRole("searchbox").fill(questionId);
  await filters.getByRole("button", { name: "この条件で表示" }).click();
  const blank = page.locator(`[data-blank-id="${questionId}-b02"] .blank`);
  const red = page.locator(`[data-segment-id="${questionId}-n01-r01"]`);
  await blank.click();
  await expect(blank.locator("rt")).toHaveText(["さんぜ", "いっしん", "のほう"]);
  await red.click();
  await expect(red.locator("rt")).toHaveText("げんしょう");
});

test("the p.203 wholesale groups use the confirmed unvoiced reading", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "絞り込み", exact: true }).click();
  const filters = page.getByRole("dialog");
  const questionId = "jp-kana-001-p203-c67-q07";
  await filters.getByRole("searchbox").fill(questionId);
  await filters.getByRole("button", { name: "この条件で表示" }).click();
  for (const [sub, first] of [["s01", "とくみ"], ["s02", "にじゅうしくみ"]]) {
    const blank = page.locator(`[data-blank-id="${questionId}-${sub}-b01"] .blank`);
    await expect(blank.locator("rt").first()).toBeHidden();
    await blank.click();
    await expect(blank.locator("rt")).toHaveText([first, "といや"]);
  }
});

test("the corrected p.200 note is searchable and reveals 定穴 without ruby", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "検索", exact: true }).click();
  const input = page.getByRole("searchbox");
  await input.fill("定飛");
  await expect(page.locator(".lookup-hit")).toHaveCount(0);
  await input.fill("定穴");
  const match = page.locator(".lookup-hit");
  await expect(match).toHaveCount(1);
  await match.click();
  const term = page.locator('[data-segment-id="jp-kana-001-p200-c66-q10-n01-r02"]');
  await term.click();
  await expect(term).toHaveAttribute("aria-pressed", "true");
  await expect(term).toHaveText("定穴");
  await expect(term.locator("ruby, rt")).toHaveCount(0);
});

test("reviewed readings retain katakana in blanks and red terms", async ({ page }) => {
  await page.goto("/");
  for (const [question, selector, readings] of [
    ["p313-c106-q07-s03", ".blank", ["かんやひょう", "コンス"]],
    ["p346-c116-q11", '[data-segment-id$="-q11-r01"]', ["タンクー", "ていせん", "きょうてい"]],
  ] as const) {
    const id = "jp-kana-001-" + question;
    await page.getByRole("button", { name: /^絞り込み/ }).click();
    const filters = page.getByRole("dialog");
    await filters.getByRole("searchbox").fill(id);
    await filters.getByRole("button", { name: "この条件で表示" }).click();
    const term = page.locator(`[data-qid="${id}"]`).locator(selector);
    await term.click();
    await expect(term.locator("rt")).toHaveText([...readings]);
  }
});
