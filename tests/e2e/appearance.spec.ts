import { expect, test, type Page } from "@playwright/test";

const accents = [
  ["indigo", "藍"],
  ["blue", "青"],
  ["sky", "水色"],
  ["teal", "青緑"],
  ["emerald", "緑"],
  ["olive", "オリーブ"],
  ["amber", "琥珀"],
  ["orange", "橙"],
  ["vermilion", "朱"],
  ["rose", "ローズ"],
  ["purple", "紫"],
  ["slate", "墨"],
] as const;
const first = (page: Page) => page.locator('[data-qid="jp-kana-001-p012-q01"]');

async function display(page: Page) {
  await page
    .getByRole("button", { name: "赤字と空欄の表示設定", exact: true })
    .click();
  return page.getByRole("dialog", {
    name: "赤字と空欄の表示設定",
    exact: true,
  });
}
async function settings(page: Page) {
  const panel = await display(page);
  await panel
    .getByRole("button", { name: "設定・データ管理", exact: true })
    .click();
  return page.getByRole("dialog", { name: "設定・データ管理", exact: true });
}
async function close(page: Page) {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "閉じる", exact: true })
    .click();
  await expect(page.locator(".questions")).toHaveAttribute(
    "data-restoring",
    "false",
  );
}
function luminance(css: string) {
  const components = css
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number)
    .map((value) => {
      const channel = value / 255;
      return channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    });
  return (
    components[0] * 0.2126 + components[1] * 0.7152 + components[2] * 0.0722
  );
}

test("all twelve accents affect controls with readable text in light and dark themes", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/");
  await expect(first(page)).toBeAttached();
  await expect(page.locator(".app-header")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "設定とデータ管理", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "時代・章を選ぶ", exact: true }),
  ).toBeVisible();
  for (const theme of ["classic", "aqua-dark"] as const) {
    if (theme === "aqua-dark") {
      const preferences = await settings(page);
      await preferences
        .getByRole("radio", { name: "アクア・ダーク", exact: true })
        .click();
      await close(page);
    }
    const panel = await display(page);
    const choices = panel.getByRole("radiogroup", {
      name: "アクセントカラー",
      exact: true,
    });
    await expect(choices.getByRole("radio")).toHaveCount(12);
    const seen = new Set<string>();
    const selectedMode = panel
      .getByRole("group", { name: "文章中の赤字", exact: true })
      .getByRole("button", { name: "タップ", exact: true });
    for (const [id, label] of accents) {
      const choice = choices.getByRole("radio", { name: label, exact: true });
      await choice.click();
      await expect(choice).toBeChecked();
      await expect(page.locator("html")).toHaveAttribute("data-accent", id);
      const colors = await selectedMode.evaluate((element) => ({
        background: getComputedStyle(element).backgroundColor,
        text: getComputedStyle(element).color,
      }));
      seen.add(colors.background);
      const a = luminance(colors.background),
        b = luminance(colors.text);
      expect(
        (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
        `${theme} ${label} contrast`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    expect(seen.size).toBe(12);
    await close(page);
  }
});

test("accent choice, mistakes and backup survive restart through the relocated settings entry", async ({
  page,
}) => {
  await page.goto("/");
  await expect(first(page)).toBeAttached();
  await first(page)
    .getByRole("button", { name: "間違いを1回記録", exact: true })
    .click();
  let panel = await display(page);
  await panel.getByRole("radio", { name: "朱", exact: true }).click();
  await close(page);
  await page.reload();
  await expect(
    first(page).getByRole("button", { name: "間違い履歴を開く", exact: true }),
  ).toHaveText("1");
  await expect(page.locator("html")).toHaveAttribute(
    "data-accent",
    "vermilion",
  );
  panel = await display(page);
  await expect(
    panel.getByRole("radio", { name: "朱", exact: true }),
  ).toBeChecked();
  await panel
    .getByRole("button", { name: "設定・データ管理", exact: true })
    .click();
  const preferences = page.getByRole("dialog", {
    name: "設定・データ管理",
    exact: true,
  });
  const sourceText = first(page).locator(".question-text");
  await expect(preferences.getByRole("radio", { name: "明朝体＋ゴシック体" })).toBeChecked();
  const originalFont = await sourceText.evaluate((element) => getComputedStyle(element).fontFamily);
  await preferences.getByRole("radio", { name: "ゴシック体で統一" }).check();
  await expect(sourceText).toHaveCSS("font-family", await page.locator("body")
    .evaluate((element) => getComputedStyle(element).fontFamily));
  await preferences
    .getByRole("radio", { name: "アクア・ライト", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-accent",
    "vermilion",
  );
  const downloading = page.waitForEvent("download");
  await preferences
    .getByRole("button", { name: "全データをJSONで保存", exact: true })
    .click();
  const stream = await (await downloading).createReadStream();
  let content = "";
  for await (const chunk of stream!) content += chunk.toString();
  const backup = JSON.parse(content);
  expect(backup.state.settings.accent).toBe("vermilion");
  expect(backup.state.settings.theme).toBe("aqua-light");
  expect(backup.state.settings.readingFont).toBe("gothic");
  expect(backup.state.mistakes).toHaveLength(1);
  expect(backup.dataset.questions).toHaveLength(2484);
  await preferences.getByRole("button", { name: "教材の収録状況・要確認事項" }).click();
  const audit = page.getByRole("dialog", { name: "教材の収録状況" });
  await expect(audit).toContainText("問題文を写真と照合しました");
  const checks = audit.locator(".reading-checks");
  await checks.locator("summary").click();
  await expect(checks.locator(".audit-issue").first()).toBeVisible();
  await expect(checks).not.toContainText("二十四組問屋");
  await close(page);
  await page.reload();
  await expect(page.locator(".app-main")).toHaveAttribute("data-reading-font", "gothic");
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme",
    "aqua-light",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-accent",
    "vermilion",
  );
  await expect(
    first(page).getByRole("button", { name: "間違い履歴を開く", exact: true }),
  ).toHaveText("1");
  const reopened = await settings(page);
  await reopened.getByRole("radio", { name: "明朝体＋ゴシック体" }).check();
  await expect(sourceText).toHaveCSS("font-family", originalFont);
});
