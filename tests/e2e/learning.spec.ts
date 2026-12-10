import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { normalizeDataset } from "../../src/dataset";
import type { Dataset } from "../../src/model";

const source = JSON.parse(
  readFileSync(
    new URL("../../public/data/original.json", import.meta.url),
    "utf8",
  ),
) as Dataset;
const questions = normalizeDataset(source);
async function settled(page: Page) {
  await expect(page.locator(".questions")).toHaveAttribute(
    "data-restoring",
    "false",
  );
}
async function navigate(page: Page, id: string) {
  const question = questions.find((q) => q.id === id)!;
  const firstInChapter = questions.find((q) => q.chapter === question.chapter)!;
  await page
    .getByRole("button", { name: "時代・章を選ぶ", exact: true })
    .click();
  const contents = page.getByRole("dialog", { name: "時代・章から探す" });
  await contents
    .locator(".contents-row")
    .filter({ hasText: question.chapter })
    .first()
    .click();
  await expect(contents).toHaveCount(0);
  await expect(card(page, firstInChapter.id)).toBeAttached();
  await settled(page);
  for (let step = 0; step < 45; step++) {
    if (await card(page, id).count()) {
      await card(page, id).scrollIntoViewIfNeeded();
      await settled(page);
      return;
    }
    await page.evaluate(async () => {
      scrollBy(0, 450);
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
  }
  await expect(
    card(page, id),
    `question ${id} remains reachable by continuous scrolling`,
  ).toBeAttached();
}

const firstId = "jp-kana-001-p012-q01";
const card = (page: Page, id = firstId) => page.locator(`[data-qid="${id}"]`);
async function start(page: Page) {
  await page.goto("/");
  await expect(page.locator(".questions")).toHaveAttribute(
    "data-question-count",
    "1496",
  );
  await expect(card(page)).toBeAttached();
  await settled(page);
  expect(await page.locator("[data-qid]").count()).toBeLessThanOrEqual(40);
}
async function close(page: Page) {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "閉じる", exact: true })
    .click();
}
async function filters(page: Page) {
  await page.getByRole("button", { name: /^絞り込み/ }).click();
  return page.getByRole("dialog", { name: "問題を絞り込む" });
}
async function settings(page: Page) {
  await page
    .getByRole("button", { name: "赤字と空欄の表示設定", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "赤字と空欄の表示設定" })
    .getByRole("button", { name: "設定・データ管理", exact: true })
    .click();
  return page.getByRole("dialog", { name: "設定・データ管理" });
}

test("source total stays complete while visible red terms toggle independently and blanks retain their answer", async ({
  page,
}) => {
  await start(page);
  const second = card(page, "jp-kana-001-p012-q02");
  const red = second.locator(".question-text .red-segment, .note .red-segment");
  await expect(red).toHaveCount(3);
  const tableRed = second.locator(".source-table .red-segment");
  await expect(tableRed).toHaveCount(3);
  await expect(tableRed.first()).toHaveAttribute("aria-pressed", "false");
  await tableRed.first().click();
  await expect(tableRed.first()).toHaveAttribute("aria-pressed", "true");
  await expect(red.nth(0)).toHaveAttribute("aria-pressed", "false");
  await red.nth(0).click();
  await expect(red.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(red.nth(1)).toHaveAttribute("aria-pressed", "false");
  await red.nth(0).click();
  await expect(red.nth(0)).toHaveAttribute("aria-pressed", "false");
  const blank = card(page).locator(".blank").first();
  await blank.scrollIntoViewIfNeeded();
  const before = await blank.boundingBox();
  expect(before).toBeTruthy();
  await expect(blank).toHaveAttribute("aria-expanded", "false");
  await expect
    .poll(() =>
      blank.locator(".blank-reserve").evaluate((el) =>
        Number(getComputedStyle(el).opacity),
      ),
    )
    .toBe(0);
  await blank.click();
  await expect(blank).toHaveAttribute("aria-expanded", "true");
  await expect
    .poll(() =>
      blank.locator(".blank-reserve").evaluate((el) =>
        Number(getComputedStyle(el).opacity),
      ),
    )
    .toBe(1);
  await expect(blank.locator(".blank-reserve")).toHaveText("700");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  const box = await blank.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);
  for (const dimension of ["x", "y", "width", "height"] as const)
    expect(Math.abs(box![dimension] - before![dimension])).toBeLessThan(1);
  await blank.click();
  await expect(blank).toHaveAttribute("aria-expanded", "false");
  await expect
    .poll(() =>
      blank.locator(".blank-reserve").evaluate((el) =>
        Number(getComputedStyle(el).opacity),
      ),
    )
    .toBe(0);
  const hidden = await blank.boundingBox();
  for (const dimension of ["x", "y", "width", "height"] as const)
    expect(Math.abs(hidden![dimension] - before![dimension])).toBeLessThan(1);
  await page.getByRole("button", { name: "すべて表示", exact: true }).click();
  await expect(red.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(card(page).locator(".blank")).toContainText("700");
  await page.getByRole("button", { name: "すべて隠す", exact: true }).click();
  await expect(red.nth(0)).toHaveAttribute("aria-pressed", "false");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await card(page).getByRole("button", { name: "問題の編集とタグ" }).click();
  const menu = page.getByRole("dialog", { name: "p.12 · 問題の管理" });
  await menu.getByText("解答一覧（全文）", { exact: true }).click();
  await expect(menu.locator(".answer-list")).toContainText("700万年前");
  await expect(menu.locator(".answer-list")).toContainText("700");
  await close(page);
});

test("mistake events persist individually and counter changes preserve scroll", async ({
  page,
}) => {
  await start(page);
  const q = card(page, "jp-kana-001-p014-c02-q03");
  await navigate(page, "jp-kana-001-p014-c02-q03");
  await q.getByRole("button", { name: "間違いを1回記録", exact: true }).click();
  const y = await page.evaluate(() => scrollY);
  await q.getByRole("button", { name: "間違いを1回記録", exact: true }).click();
  await expect(q.getByRole("button", { name: "間違い履歴を開く" })).toHaveText(
    "2",
  );
  expect(Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThan(3);
  await q.getByRole("button", { name: "間違いを1回取り消す" }).click();
  await expect(q.getByRole("button", { name: "間違い履歴を開く" })).toHaveText(
    "1",
  );
  await page.reload();
  await expect(q.getByRole("button", { name: "間違い履歴を開く" })).toHaveText(
    "1",
  );
  await q.getByRole("button", { name: "間違い履歴を開く" }).click();
  await expect(page.getByRole("dialog")).toContainText("日本時間（JST）");
  await expect(page.getByRole("dialog").locator(".history-row")).toHaveCount(1);
});

test("filter retains current anchor; marked questions bypass mistake conditions; removal selects a nearby question", async ({
  page,
}) => {
  await start(page);
  const id = "jp-kana-001-p026-c06-q01";
  const q = card(page, id);
  await navigate(page, id);
  await q.getByRole("button", { name: "注意マーク" }).click();
  await page.waitForTimeout(500);
  const top = await q.evaluate((e) => e.getBoundingClientRect().top);
  let modal = await filters(page);
  await modal.getByLabel("時代", { exact: true }).selectOption("古墳時代");
  await modal.getByRole("button", { name: "この条件で表示" }).click();
  await expect(q).toHaveCount(1);
  await settled(page);
  await expect
    .poll(async () =>
      Math.abs((await q.evaluate((e) => e.getBoundingClientRect().top)) - top),
    )
    .toBeLessThan(4);
  modal = await filters(page);
  await modal.getByLabel("間違い回数（以上）").fill("99");
  await modal.getByLabel("注意マーク「！」").selectOption("include");
  await modal.getByRole("button", { name: "この条件で表示" }).click();
  await expect(page.locator(".questions")).toHaveAttribute(
    "data-question-count",
    "1",
  );
  await settled(page);
  await expect(page.locator("[data-qid]")).toHaveCount(1);
  await expect(q).toBeInViewport();
  modal = await filters(page);
  await modal.getByRole("button", { name: "条件をリセット" }).click();
  await modal.getByRole("button", { name: "この条件で表示" }).click();
  await expect(page.locator(".questions")).toHaveAttribute(
    "data-question-count",
    "1496",
  );
  await settled(page);
  expect(await page.locator("[data-qid]").count()).toBeLessThanOrEqual(40);
  await expect(q).toBeInViewport();
  modal = await filters(page);
  await modal.getByLabel("時代", { exact: true }).selectOption("原始時代");
  await modal.getByRole("button", { name: "この条件で表示" }).click();
  await expect(q).toHaveCount(0);
  await settled(page);
  await expect(card(page, "jp-kana-001-p023-c04-q16")).toBeInViewport();
});

test("editor persists text overlay and retains original and history", async ({
  page,
}) => {
  await start(page);
  await card(page)
    .getByRole("button", { name: "間違いを1回記録", exact: true })
    .click();
  await card(page).getByRole("button", { name: "問題の編集とタグ" }).click();
  await page
    .getByRole("button", { name: "問題文・赤字・空欄・解答を編集" })
    .click();
  const editor = page.getByRole("dialog", { name: "問題 1 を編集" });
  const first = editor.getByRole("textbox", { name: "問題文", exact: true });
  const original = await first.inputValue();
  await first.fill("【動作検証】" + original);
  await editor.getByRole("button", { name: "変更を保存" }).click();
  await expect(card(page)).toContainText("【動作検証】");
  await page.reload();
  await expect(card(page)).toContainText("【動作検証】");
  await expect(
    card(page).getByRole("button", { name: "間違い履歴を開く" }),
  ).toHaveText("1");
  await card(page).getByRole("button", { name: "問題の編集とタグ" }).click();
  await page
    .getByRole("button", { name: "問題文・赤字・空欄・解答を編集" })
    .click();
  await editor.getByText("原文と元の解答を確認", { exact: true }).click();
  await expect(editor.locator(".original")).not.toContainText("【動作検証】");
  await editor.getByRole("button", { name: "編集を閉じる" }).click();
});

test("backup downloads all records, invalid restore is rejected, and valid restore previews before replacing", async ({
  page,
}) => {
  await start(page);
  await card(page)
    .getByRole("button", { name: "間違いを1回記録", exact: true })
    .click();
  await settings(page);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "全データをJSONで保存" }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  let body = "";
  for await (const chunk of stream!) body += chunk.toString();
  const parsed = JSON.parse(body);
  expect(parsed.dataset.questions).toHaveLength(1496);
  expect(parsed.state.mistakes).toHaveLength(1);
  const file = page.getByRole("dialog").locator("input[type=file]").first();
  await file.setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"bad":true}'),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "バックアップ復元の確認" }),
  ).toHaveCount(0);
  await page.getByRole("alert").getByRole("button", { name: "閉じる" }).click();
  await file.setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(body),
  });
  const preview = page.getByRole("dialog", { name: "バックアップ復元の確認" });
  await expect(preview).toContainText("1496問 / 1件の間違い記録");
  await preview.getByRole("button", { name: "キャンセル" }).click();
});

test("individual answers hide only after distant scrolling and bulk answers stay visible", async ({
  page,
}) => {
  await start(page);
  const first = card(page);
  const red = first.locator(".red-segment").first();
  const blank = first.locator(".blank");
  await red.click();
  await blank.click();
  await expect(blank).toHaveAttribute("aria-expanded", "true");
  await page.evaluate(() => window.scrollBy(0, 100));
  await expect(red).toHaveAttribute("aria-pressed", "true");
  await navigate(page, "jp-kana-001-p026-c06-q01");
  await expect(first).toHaveCount(0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await navigate(page, firstId);
  await expect(red).toHaveAttribute("aria-pressed", "false");
  await expect(blank).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "すべて表示", exact: true }).click();
  await navigate(page, "jp-kana-001-p026-c06-q01");
  await expect(
    card(page, "jp-kana-001-p026-c06-q01").locator(".blank").first(),
  ).toHaveClass(/bulk-visible/);
  await navigate(page, firstId);
  await expect(red).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(red).toHaveAttribute("aria-pressed", "false");
});

test("red text converts into a linked blank and returns to red without losing history", async ({
  page,
}) => {
  await start(page);
  const first = card(page);
  await first
    .getByRole("button", { name: "間違いを1回記録", exact: true })
    .click();
  await first.getByRole("button", { name: "問題の編集とタグ" }).click();
  await page
    .getByRole("button", { name: "問題文・赤字・空欄・解答を編集" })
    .click();
  let editor = page.getByRole("dialog", { name: "問題 1 を編集" });
  const note = editor.locator(".note-editor").first();
  const noteText = note.getByRole("textbox", { name: "補足説明 1", exact: true });
  await noteText.fill((await noteText.inputValue()).replace(/【赤(\d+):中新】/, "【空$1★2:中新】"));
  await editor.getByRole("button", { name: "変更を保存" }).click();
  await expect(first.locator(".blank")).toHaveCount(2);
  await first.locator(".note .blank").click();
  await expect(first.locator(".note .blank")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(first.locator(".note .blank-reserve")).toBeVisible();
  await expect(first.locator(".note .blank-reserve")).toContainText("中新");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await first.getByRole("button", { name: "問題の編集とタグ" }).click();
  await page
    .getByRole("button", { name: "問題文・赤字・空欄・解答を編集" })
    .click();
  editor = page.getByRole("dialog", { name: "問題 1 を編集" });
  const updatedNote = editor.getByRole("textbox", { name: "補足説明 1", exact: true });
  await updatedNote.fill((await updatedNote.inputValue()).replace(/【空(\d+)★2:中新】/, "【赤$1:中新】"));
  await editor.getByRole("button", { name: "変更を保存" }).click();
  await expect(first.locator(".blank")).toHaveCount(1);
  await expect(first.locator(".note .red-segment")).toContainText("中新");
  await expect(
    first.getByRole("button", { name: "間違い履歴を開く" }),
  ).toHaveText("1");
});

test("confirmed backup restore and undo preserve individual mistake events", async ({
  page,
}) => {
  await start(page);
  const first = card(page);
  const plus = first.getByRole("button", {
    name: "間違いを1回記録",
    exact: true,
  });
  await plus.click();
  await settings(page);
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "全データをJSONで保存" }).click();
  const download = await downloading;
  const stream = await download.createReadStream();
  let body = "";
  for await (const chunk of stream!) body += chunk.toString();
  await close(page);
  await plus.click();
  await settings(page);
  await page
    .getByRole("dialog")
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(body),
    });
  await page.getByRole("button", { name: "この内容で復元する" }).click();
  await expect(
    first.getByRole("button", { name: "間違い履歴を開く" }),
  ).toHaveText("1");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "直前の復元を取り消す" }).click();
  await expect(
    first.getByRole("button", { name: "間違い履歴を開く" }),
  ).toHaveText("2");
});

test("an interrupted IndexedDB write recovers the confirmed mistake after immediate restart", async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      if (mode === "readwrite")
        throw new DOMException("Simulated page interruption", "AbortError");
      return original.call(this, stores, mode, options);
    };
  });
  await card(page)
    .getByRole("button", { name: "間違いを1回記録", exact: true })
    .click();
  await expect(
    card(page).getByRole("button", { name: "間違い履歴を開く" }),
  ).toHaveText("1");
  await page.reload();
  await expect(
    card(page).getByRole("button", { name: "間違い履歴を開く" }),
  ).toHaveText("1");
});
