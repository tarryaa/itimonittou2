import { expect, test } from "@playwright/test";

test("one field per passage keeps existing boxes and adds a formatted note from the top", async ({
  page,
}) => {
  await page.goto("/");
  const q = page.locator('[data-qid="jp-kana-001-p012-q01"]');
  const blank = q.locator(".blank-wrap");
  const originalId = await blank.getAttribute("data-blank-id");
  await blank.locator(".blank-known").click();
  await q.getByRole("button", { name: "間違いを1回記録", exact: true }).click();
  await q.getByRole("button", { name: "問題の編集とタグ" }).click();
  await page
    .getByRole("button", { name: "問題文・赤字・空欄・解答を編集" })
    .click();

  const editor = page.getByRole("dialog", { name: "問題 1 を編集" });
  const body = editor.getByRole("textbox", { name: "問題文", exact: true });
  const original = await body.inputValue();
  expect(original).toContain("【空1★1:700】万年前");
  await expect(editor.locator("textarea")).toHaveCount(2);
  await body.fill(original.replace("★1:700", "★3:700"));
  await editor
    .getByRole("button", { name: "補足説明を追加", exact: true })
    .click();
  const note = editor.getByRole("textbox", { name: "補足説明 2", exact: true });
  await expect(note).toBeFocused();
  await expect(editor.locator("textarea")).toHaveCount(3);
  await note.fill("時代と地域を確認する。");
  await note.evaluate((field) =>
    (field as HTMLTextAreaElement).setSelectionRange(0, 2),
  );
  await editor
    .getByRole("group", { name: "補足説明 2の書式" })
    .getByRole("button", { name: "赤字に", exact: true })
    .click();
  await expect(note).toHaveValue("【赤:時代】と地域を確認する。");
  await editor.getByRole("button", { name: "変更を保存" }).click();
  await page.reload();

  await expect(blank).toHaveAttribute("data-blank-id", originalId!);
  await expect(blank.locator(".blank-known")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(blank).toContainText("★3");
  await expect(q.getByRole("button", { name: "間違い履歴を開く" })).toHaveText(
    "1",
  );
  await expect(q.locator(".note .red-segment")).toHaveCount(2);
  await expect(
    q.locator(".note .red-segment").first().locator("rt"),
  ).toHaveText("ちゅうしん");
});

test("emphasis crosses red terms and blanks and its colors are chosen in the editor", async ({ page }) => {
  await page.goto("/");
  const question = page.locator('[data-qid="jp-kana-001-p012-q01"]');
  const edit = async () => {
    await question.getByRole("button", { name: "問題の編集とタグ" }).click();
    await page.getByRole("button", { name: "問題文・赤字・空欄・解答を編集" }).click();
    return page.getByRole("dialog", { name: "問題 1 を編集" });
  };
  const diagram = question.locator(".blank-wrap");
  const blankId = await diagram.getAttribute("data-blank-id");
  const editor = await edit();
  const body = editor.getByRole("textbox", { name: "問題文", exact: true });
  await body.fill("前【赤:赤字】【空1★1:700】後【赤:**内側**】【空★2:**別解**】");
  await body.evaluate((field) => {
    const input = field as HTMLTextAreaElement;
    input.setSelectionRange(0, input.value.indexOf("後") + 1);
  });
  await editor.getByRole("group", { name: "問題文の書式" })
    .getByRole("button", { name: "マーカー", exact: true }).click();
  await expect(body).toHaveValue("**前【赤:赤字】【空1★1:700】後**【赤:**内側**】【空★2:**別解**】");
  await body.fill((await body.inputValue()).replace("**前", "***前").replace("後**", "後***"));
  await editor.getByText("ふりがな・プレビュー・マーカーの色", { exact: true }).first().click();
  await editor.getByRole("combobox", { name: "問題文のマーカー1の色（前赤字700後）" }).selectOption("green");
  await editor.getByRole("combobox", { name: "問題文のマーカー2の色（内側）" }).selectOption("pink");
  await editor.getByRole("combobox", { name: "問題文のマーカー3の色（別解）" }).selectOption("blue");
  await editor.getByRole("button", { name: "変更を保存" }).click();
  await page.reload();

  const text = question.locator(".question-text");
  await expect(text.locator("mark.marker-green strong.inline-bold")).toHaveCount(4);
  await expect(text.locator("mark.marker-green .blank-wrap")).toHaveAttribute("data-blank-id", blankId!);
  await text.locator(".red-segment").last().click();
  await text.locator(".blank").last().click();
  await expect(text.locator(".red-segment mark.marker-pink")).toBeVisible();
  await expect(text.locator(".blank mark.marker-blue")).toBeVisible();
  await expect(text.getByRole("button", { name: /マーカー.*色/ })).toHaveCount(0);
  await expect(text.getByText("前", { exact: true })).toBeVisible();
  const reopened = await edit();
  await reopened.getByText("ふりがな・プレビュー・マーカーの色", { exact: true }).first().click();
  await expect(reopened.getByRole("combobox", { name: "問題文のマーカー1の色（前赤字700後）" })).toHaveValue("green");
});
