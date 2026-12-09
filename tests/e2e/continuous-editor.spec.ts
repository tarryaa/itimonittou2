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
  ).toHaveText("ちゅうしんせい");
});
