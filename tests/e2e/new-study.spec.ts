import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { applyMaterialCorrections } from "../../src/material-corrections";
import type { Dataset } from "../../src/model";

const source = applyMaterialCorrections(JSON.parse(
  readFileSync(
    new URL("../../public/data/original.json", import.meta.url),
    "utf8",
  ),
) as Dataset);

const firstId = "jp-kana-001-p012-q01";
const secondId = "jp-kana-001-p012-q02";
const thirdId = "jp-kana-001-p012-q03";
const card = (page: Page, id = firstId) => page.locator(`[data-qid="${id}"]`);

async function settled(page: Page) {
  await expect(page.locator(".questions")).toHaveAttribute(
    "data-restoring",
    "false",
  );
}

async function start(page: Page) {
  await page.goto("/");
  await expect(card(page)).toBeAttached();
  await settled(page);
}

async function close(page: Page) {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "閉じる", exact: true })
    .click();
  await settled(page);
}

async function display(page: Page) {
  await page
    .getByRole("button", { name: "赤字と空欄の表示設定", exact: true })
    .click();
  return page.getByRole("dialog", { name: "赤字と空欄の表示設定" });
}

async function settings(page: Page) {
  await display(page);
  await page
    .getByRole("dialog", { name: "赤字と空欄の表示設定" })
    .getByRole("button", { name: "設定・データ管理", exact: true })
    .click();
  return page.getByRole("dialog", { name: "設定・データ管理" });
}

async function putAt(page: Page, locator: Locator, top: number) {
  await locator.scrollIntoViewIfNeeded();
  await page.evaluate(
    async ({ selector, top }) => {
      const element = document.querySelector<HTMLElement>(selector)!;
      scrollBy(0, element.getBoundingClientRect().top - top);
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    },
    { selector: `[data-qid="${await locator.getAttribute("data-qid")}"]`, top },
  );
  await settled(page);
}

async function sameAnchor(locator: Locator, before: number) {
  await expect(locator).toBeAttached();
  await expect
    .poll(async () =>
      Math.abs(
        (await locator.evaluate(
          (element) => element.getBoundingClientRect().top,
        )) - before,
      ),
    )
    .toBeLessThan(5);
}

async function backup(page: Page) {
  const dialog = await settings(page);
  const downloading = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "全データをJSONで保存", exact: true })
    .click();
  const stream = await (await downloading).createReadStream();
  let json = "";
  for await (const chunk of stream!) json += chunk.toString();
  await close(page);
  return JSON.parse(json);
}

test("red text can remain shown while blanks and individual red exceptions remain tappable", async ({
  page,
}) => {
  await start(page);
  await card(page, secondId)
    .locator(".question-text .red-segment")
    .first()
    .click();
  const controls = await display(page);
  await controls
    .getByRole("button", { name: "赤字を表示・空欄を隠す", exact: true })
    .click();
  await close(page);
  const second = card(page, secondId);
  const red = second.locator(".question-text .red-segment");
  await expect(red.first()).toHaveAttribute("aria-pressed", "true");
  await expect(red.nth(1)).toHaveAttribute("aria-pressed", "true");
  await red.first().click();
  await expect(red.first()).toHaveAttribute("aria-pressed", "false");
  await red.first().click();
  await expect(red.first()).toHaveAttribute("aria-pressed", "true");
  await expect(second.locator(".blank").first()).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await second
    .getByRole("button", { name: "問題の編集とタグ", exact: true })
    .click();
  const menu = page.getByRole("dialog", { name: "p.12 · 問題の管理" });
  await menu.getByText("常時表示でも隠す赤字を選ぶ", { exact: true }).click();
  await menu.locator(".term-overrides input[type=checkbox]").first().check();
  await close(page);
  await expect(red.first()).toHaveAttribute("aria-pressed", "false");
  await expect(red.nth(1)).toHaveAttribute("aria-pressed", "true");
  await red.first().click();
  await expect(red.first()).toHaveAttribute("aria-pressed", "true");
  await second.locator(".blank").first().click();
  await expect(second.locator(".blank").first()).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.reload();
  await expect(red.first()).toHaveAttribute("aria-pressed", "false");
  await expect(red.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(second.locator(".blank").first()).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("importance can target the actual boxes independently of a question's own stars", async ({
  page,
}) => {
  await start(page);
  const mixed = source.questions.find(
    (question) =>
      question.importance_stars === 1 &&
      [
        ...question.segments,
        ...question.notes.flatMap((note) => note.segments),
      ].some(
        (segment) => segment.type === "blank" && (segment.stars ?? 0) >= 2,
      ),
  )!;
  expect(mixed).toBeTruthy();
  await page.getByRole("button", { name: /^絞り込み/ }).click();
  const dialog = page.getByRole("dialog", { name: "問題を絞り込む" });
  await dialog.getByRole("searchbox").fill(mixed.id);
  await dialog.getByLabel("重要度", { exact: true }).selectOption("2+");
  await dialog
    .getByLabel("重要度の対象", { exact: true })
    .selectOption("blank");
  await dialog
    .getByRole("button", { name: "この条件で表示", exact: true })
    .click();
  await expect(page.locator(".questions")).toHaveAttribute(
    "data-question-count",
    "1",
  );
  await expect(card(page, mixed.id)).toBeAttached();
  await page.getByRole("button", { name: /^絞り込み/ }).click();
  await dialog
    .getByLabel("重要度の対象", { exact: true })
    .selectOption("question");
  await dialog
    .getByRole("button", { name: "この条件で表示", exact: true })
    .click();
  await expect(page.locator(".questions")).toHaveAttribute(
    "data-question-count",
    "0",
  );
});

test("the chosen viewport line reveals terms above it and hides them again below it", async ({
  page,
}) => {
  await start(page);
  const controls = await display(page);
  await controls
    .getByRole("button", { name: "両方をラインで表示", exact: true })
    .click();
  const slider = controls.getByRole("slider", { name: "表示ラインの高さ" });
  await slider.focus();
  await slider.press("Home");
  for (let step = 0; step < 4; step++) await slider.press("ArrowRight");
  await expect(slider).toHaveValue("40");
  await close(page);
  const term = card(page, secondId)
    .locator(".question-text .red-segment")
    .first();
  await term.scrollIntoViewIfNeeded();
  async function move(relative: number) {
    await term.evaluate((element, relative) => {
      const bounds = element.getBoundingClientRect();
      scrollBy(
        0,
        bounds.top + bounds.height / 2 - innerHeight * 0.4 - relative,
      );
    }, relative);
  }
  await move(70);
  await expect(term).toHaveAttribute("aria-pressed", "false");
  await move(-70);
  await expect(term).toHaveAttribute("aria-pressed", "true");
  await move(70);
  await expect(term).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  const reopened = await display(page);
  await expect(
    reopened.getByRole("slider", { name: "表示ラインの高さ" }),
  ).toHaveValue("40");
  await expect(
    reopened
      .getByRole("group", { name: "文章中の赤字" })
      .getByRole("button", { name: "ライン", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("each blank retains its importance and its own remembered circle after restart", async ({
  page,
}) => {
  await start(page);
  const third = card(page, thirdId);
  await third.scrollIntoViewIfNeeded();
  const slots = third.locator(".blank-wrap");
  await expect(slots).toHaveCount(3);
  await slots.first().locator(".blank").click();
  await expect(slots.first().locator(".blank")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(
    slots.first().getByLabel("空欄の重要度 3", { exact: true }),
  ).toBeVisible();
  await slots
    .first()
    .getByRole("button", { name: "この空欄に○を付ける", exact: true })
    .click();
  await expect(slots.first().locator(".blank")).toHaveAttribute("aria-disabled", "true");
  await expect(slots.first().locator(".blank-known")).toHaveCSS("color", "rgb(178, 62, 65)");
  await expect(third).not.toHaveClass(/is-completed/);
  await third
    .getByRole("button", { name: "間違いを1回記録", exact: true })
    .click();
  await page.reload();
  await expect(slots.first().locator(".blank-known")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(slots.first().locator(".blank")).toHaveAttribute("aria-expanded", "true");
  await expect(slots.nth(1).locator(".blank-known")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(slots.nth(2).locator(".blank-known")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await slots.nth(1).locator(".blank").click({ button: "right" });
  await expect(slots.nth(1).locator(".blank")).toHaveClass(/force-hidden/);
  await expect(
    third.getByRole("button", { name: "間違い履歴を開く", exact: true }),
  ).toHaveText("1");
  for (const slot of [slots.nth(1), slots.nth(2)]) {
    await slot.getByRole("button", { name: "この空欄に○を付ける" }).click();
  }
  await expect(third).toHaveClass(/is-completed/);
  await expect(third.getByText("全空欄に○", { exact: true })).toBeVisible();
  await expect(third).toBeVisible();
  const background = (question = third) => question.evaluate((element) => {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d")!;
    context.fillStyle = getComputedStyle(element).backgroundColor;
    context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data[0];
  });
  const standard = await background();
  const preferences = await settings(page);
  const dimming = preferences.getByRole("slider", { name: "全空欄に○が付いた問題の薄さ" });
  await expect(dimming).toHaveValue("65");
  await dimming.fill("0");
  await expect.poll(() => background()).toBe(await background(card(page, secondId)));
  await dimming.fill("100");
  await expect.poll(() => background()).toBeLessThan(standard);
  await close(page);
  await page.reload();
  await expect(third).toHaveClass(/is-completed/);
  await expect(page.locator(".app-main")).toHaveCSS("--completed-dimming", "100%");
  await expect(slots.nth(1).locator(".blank")).toHaveAttribute("aria-expanded", "true");
  await slots.first().getByRole("button", { name: "この空欄の○を外す" }).click();
  await expect(third).not.toHaveClass(/is-completed/);
  await expect(slots.first().locator(".blank")).toHaveAttribute("aria-expanded", "false");
});

test("leaving keyword search restores the question and offset from before searching", async ({
  page,
}) => {
  await start(page);
  const third = card(page, thirdId);
  await putAt(page, third, 160);
  const before = await third.evaluate(
    (element) => element.getBoundingClientRect().top,
  );
  await page.getByRole("button", { name: /^絞り込み/ }).click();
  const dialog = page.getByRole("dialog", { name: "問題を絞り込む" });
  await dialog.getByRole("searchbox").fill("幕府");
  await dialog
    .getByRole("button", { name: "この条件で表示", exact: true })
    .click();
  await settled(page);
  await expect(page.locator(".search-status")).toContainText("幕府");
  await page.evaluate(() => scrollBy(0, 1100));
  await expect(third).toHaveCount(0);
  await page.getByRole("button", { name: "検索前に戻る" }).click();
  await settled(page);
  await sameAnchor(third, before);
  await expect(page.locator(".questions")).toHaveAttribute(
    "data-question-count",
    "1507",
  );
});

test("saving or cancelling editing restores the reading anchor and renders inline formatting", async ({
  page,
}) => {
  await start(page);
  const third = card(page, thirdId);
  await putAt(page, third, 160);
  const before = await third.evaluate(
    (element) => element.getBoundingClientRect().top,
  );
  await third
    .getByRole("button", { name: "問題の編集とタグ", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "問題文・赤字・空欄・解答を編集",
      exact: true,
    })
    .click();
  const editor = page.getByRole("dialog", { name: "問題 3 を編集" });
  const text = editor
    .getByRole("textbox", { name: "問題文", exact: true })
    .first();
  await text.fill(
    `*太字* **マーカー** {大化|たいか} ${await text.inputValue()}`,
  );
  await editor.getByRole("button", { name: "変更を保存", exact: true }).click();
  await settled(page);
  await sameAnchor(third, before);
  await expect(third.locator(".question-text strong.inline-bold")).toHaveText(
    "太字",
  );
  await expect(third.locator(".question-text rt").filter({ hasText: /^たいか$/ })).toHaveText("たいか");
  const marker = third.getByRole("button", {
    name: "マーカー1の色を変更",
    exact: true,
  });
  await marker.click();
  await page
    .getByRole("dialog", { name: "マーカーの色", exact: true })
    .getByRole("button", { name: "青のマーカー", exact: true })
    .click();
  await expect(marker).toHaveClass(/marker-blue/);
  await third
    .getByRole("button", { name: "問題の編集とタグ", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "問題文・赤字・空欄・解答を編集",
      exact: true,
    })
    .click();
  await editor
    .getByRole("button", { name: "編集を閉じる", exact: true })
    .click();
  await settled(page);
  await sameAnchor(third, before);
  await page.reload();
  await expect(third.locator(".question-text rt").filter({ hasText: /^たいか$/ })).toHaveText("たいか");
  await expect(
    third.getByRole("button", { name: "マーカー1の色を変更", exact: true }),
  ).toHaveClass(/marker-blue/);
});

test("both hiding levels collapse the question while retaining exact mistake events and recovery", async ({
  page,
}) => {
  await start(page);
  await card(page)
    .getByRole("button", { name: "間違いを1回記録", exact: true })
    .click();
  await card(page)
    .getByRole("button", { name: "間違いを1回記録", exact: true })
    .click();
  const before = (await backup(page)).state.mistakes;
  for (const [level, label] of [
    ["paused", "一時非表示"],
    ["mastered", "習得済み"],
  ]) {
    await card(page)
      .getByRole("button", { name: "問題の編集とタグ", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByLabel("この問題の表示", { exact: true })
      .selectOption(level);
    await close(page);
    await expect(card(page)).toHaveCount(0);
    await expect(page.locator(".questions")).toHaveAttribute(
      "data-question-count",
      "1506",
    );
    await page.reload();
    await expect(page.locator(".questions")).toHaveAttribute(
      "data-question-count",
      "1506",
    );
    const hiddenBackup = await backup(page);
    expect(hiddenBackup.state.study.hidden[firstId]).toBe(level);
    expect(hiddenBackup.state.mistakes).toEqual(before);
    if (level === "paused") {
      await page.getByRole("button", { name: "学習履歴", exact: true }).click();
      await page.getByRole("dialog", { name: "学習履歴", exact: true })
        .locator(".history-link").first().click();
      await settled(page);
      await expect(card(page)).toBeInViewport();
      await page.getByRole("button", { name: /^絞り込み/ }).click();
      const filters = page.getByRole("dialog", { name: "問題を絞り込む" });
      await expect(filters.getByLabel("非表示にした問題", { exact: true })).toHaveValue("all");
      await filters.getByLabel("非表示にした問題", { exact: true }).selectOption("visible");
      await filters.getByRole("button", { name: "この条件で表示", exact: true }).click();
      await settled(page);
      await expect(card(page)).toHaveCount(0);
    }
    const preferences = await settings(page);
    await preferences
      .getByRole("button", { name: "非表示の問題を管理" })
      .click();
    const hidden = page.getByRole("dialog", {
      name: "非表示の問題",
      exact: true,
    });
    await expect(hidden.locator(".hidden-row")).toContainText(label);
    await hidden
      .getByRole("button", { name: "学習に戻す", exact: true })
      .click();
    await close(page);
    await expect(page.locator(".questions")).toHaveAttribute(
      "data-question-count",
      "1507",
    );
    await expect(
      card(page).getByRole("button", { name: "間違い履歴を開く", exact: true }),
    ).toHaveText("2");
  }
  expect((await backup(page)).state.mistakes).toEqual(before);
});
