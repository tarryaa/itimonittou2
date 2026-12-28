import { expect, test, type Page } from "@playwright/test";

const settle = (page: Page) =>
  expect(page.locator(".questions")).toHaveAttribute("data-restoring", "false");
const chapters = (page: Page) =>
  page.getByRole("button", { name: "時代・章を選ぶ" }).click();
const filters = (page: Page) =>
  page.getByRole("button", { name: /^絞り込み/ }).click();
const apply = (page: Page) =>
  page.getByRole("button", { name: "この条件で表示" }).click();

test.beforeEach(async ({page}) => {
  await page.goto("/");
  await settle(page);
});

test("live search visits results outside the filter and returns to the same book", async ({page}) => {
  await filters(page);
  await page.getByLabel("重要度", {exact: true}).selectOption("3");
  await apply(page);
  await settle(page);
  const count = await page.locator(".study-status").innerText();
  await page.getByRole("button", {name:"検索", exact:true}).click();
  const input = page.getByRole("searchbox");
  await input.fill("労働組合");
  expect(await input.evaluate(el => parseFloat(getComputedStyle(el).paddingLeft))).toBeGreaterThanOrEqual(36);
  await expect(page.locator(".lookup-hit").first()).toContainText("労働組合");
  await input.fill("南北戦争　奴隷");
  await expect(page.locator(".lookup-hit")).toHaveCount(1);
  await expect(page.locator(".lookup-hit mark")).toHaveCount(2);
  await page.locator(".lookup-hit").click();
  await settle(page);
  await expect(page.locator('[data-qid$="p247-c82x-q12"]')).toBeInViewport();
  await expect(page.locator(".lookup-strip")).toContainText("絞り込み対象外");
  await page.getByText("検索結果に戻る").click();
  await expect(input).toHaveValue("南北戦争　奴隷");
  await input.fill("南北戦争 ありえない語");
  await expect(page.locator(".lookup-count")).toContainText("0件");
  await page.getByRole("button", {name:"検索語を消去"}).click();
  await expect(input).toHaveValue("");
  await page.getByRole("button", {name:"閉じる",exact:true}).click();
  await page.getByText("検索前に戻る").click();
  await settle(page);
  await expect(page.locator(".study-status")).toHaveText(count);
  await expect(page.locator(".reading-progress")).toContainText("p.12");
});

test("chapter jump respects importance and chapter ratings persist independently", async ({page}) => {
  await filters(page);
  await page.getByLabel("重要度", {exact:true}).selectOption("3");
  await apply(page);
  await settle(page);
  const count = await page.locator(".study-status").innerText();
  await chapters(page);
  const row = page.locator(".chapter-entry").filter({hasText:"p.160"}).first();
  await expect(row.locator("select")).toHaveValue("0");
  await row.locator("select").selectOption("2");
  await row.locator("button").click();
  await settle(page);
  await expect(page.locator('[data-qid$="p160-c51-q02"]')).toBeInViewport();
  await expect(page.locator('[data-qid$="p160-c51-q01"]')).toHaveCount(0);
  await expect(page.locator(".study-status")).toHaveText(count);
  const chapterPicker = page.getByRole("button", { name: "時代・章を選ぶ" });
  const tapChapterPicker = async () => {
    // Playwright's locator actions can scroll a sticky button's container.
    const bounds = await chapterPicker.boundingBox();
    expect(bounds).not.toBeNull();
    await page.touchscreen.tap(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
  };
  await tapChapterPicker();
  const contents = page.getByRole("dialog", { name: "時代・章から探す" });
  const current = row.getByRole("button");
  await expect(current).toHaveAttribute("aria-current", "location");
  await expect(current).toBeInViewport({ ratio: 1 });
  await contents.getByLabel("時代の見出しへ移動").selectOption("0");
  await expect(contents.locator(".contents-row").first()).toBeInViewport();
  await contents.getByRole("button", { name: "閉じる" }).click();
  await tapChapterPicker();
  await expect(current).toBeInViewport({ ratio: 1 });
  await contents.getByRole("button", { name: "閉じる" }).click();
  await page.reload();
  await settle(page);
  await filters(page);
  await expect(page.getByLabel("重要度", {exact:true})).toHaveValue("3");
  await page.getByLabel("章の重要度", {exact:true}).selectOption("2+");
  await apply(page);
  await settle(page);
  await chapters(page);
  await expect(row.locator("select")).toHaveValue("2");
  await expect(row.locator("button")).toBeEnabled();
  await expect(page.locator(".contents-row").first()).toBeDisabled();
});

test("Meiji search crosses a blank boundary and opens the final question with its ruby", async ({page}) => {
  await page.getByRole("button", { name: "検索", exact: true }).click();
  const input = page.getByRole("searchbox");
  await input.fill("日本海海戦　バルチック");
  await expect(page.locator(".lookup-hit")).toHaveCount(1);
  await input.fill("日比谷焼打ち事件 戒厳令");
  const hit = page.locator(".lookup-hit");
  await expect(hit).toHaveCount(1);
  await hit.click();
  await settle(page);
  const last = page.locator('[data-qid$="p281-c93-q25"]');
  await expect(last).toBeInViewport();
  const blank = last.locator(".blank");
  await blank.click();
  await expect(blank.locator("rt")).toHaveText(["ひびや", "やきう", "じけん"]);
  await expect(last.locator(".note rt")).toHaveText("かいげんれい");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
