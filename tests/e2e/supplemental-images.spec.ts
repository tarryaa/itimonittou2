import { expect, test } from "@playwright/test";

test("supplemental image edits persist separately from the source and fold like figures", async ({ page }) => {
  await page.goto("/");
  const question = page.locator('[data-qid="jp-kana-001-p012-q01"]');
  const edit = async () => {
    await question.getByRole("button", { name: "問題の編集とタグ" }).click();
    await page.getByRole("button", { name: "問題文・赤字・空欄・解答を編集" }).click();
    return page.getByRole("dialog", { name: "問題 1 を編集" });
  };
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "red";
    context.fillRect(0, 0, 100, 100);
    context.fillStyle = "blue";
    context.fillRect(100, 0, 100, 100);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const editor = await edit();
  const addImage = editor.getByRole("button", { name: "補助画像を追加" });
  const chooser = page.waitForEvent("filechooser");
  await addImage.click();
  await (await chooser).setFiles({ name: "diagram.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await editor.getByLabel("図の見出し（任意）").fill("時代の図");
  await editor.getByRole("slider", { name: "表示サイズ" }).fill("60");
  await editor.getByText("トリミング", { exact: true }).click();
  await editor.getByRole("slider", { name: "左を切り取る" }).fill("50");
  const preview = editor.getByRole("img", { name: "補助画像のプレビュー" });
  await expect(preview).toHaveCSS("width", /px$/);
  await expect(preview.locator("..")).toHaveCSS("aspect-ratio", "1 / 1");
  await editor.getByRole("button", { name: "変更を保存" }).click();
  await expect(editor).toHaveCount(0);
  await page.reload();

  const figure = question.locator("details.supplemental-figure");
  const summary = figure.getByText("図 · 時代の図", { exact: true });
  const image = figure.locator("img");
  await expect(summary).toBeVisible();
  await expect(image).toBeHidden();
  await summary.click();
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("alt", "時代の図");
  expect(await image.evaluate(async (element: HTMLImageElement) => {
    await element.decode();
    return { width: element.parentElement!.style.width, left: element.style.left, resolution: element.naturalWidth };
  })).toEqual({ width: "60%", left: "-100%", resolution: 200 });
  await summary.click();
  await expect(image).toBeHidden();

  await page.getByRole("button", { name: "赤字と空欄の表示設定", exact: true }).click();
  await page.getByRole("button", { name: "設定・データ管理", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "設定・データ管理" });
  const download = page.waitForEvent("download");
  await settings.getByRole("button", { name: "全データをJSONで保存" }).click();
  const stream = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  const backup = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const id = "jp-kana-001-p012-q01";
  expect(backup.state.edits[id].question.supplementalImages[0]).toMatchObject({
    title: "時代の図", width: 60, crop: { left: 50 },
  });
  expect(backup.dataset.questions.find((item: { id: string }) => item.id === id).supplementalImages).toBeUndefined();
  await settings.getByRole("button", { name: "閉じる", exact: true }).click();

  const reopened = await edit();
  await expect(reopened.getByRole("slider", { name: "表示サイズ" })).toHaveValue("60");
  await reopened.getByText("トリミング", { exact: true }).click();
  await expect(reopened.getByRole("slider", { name: "左を切り取る" })).toHaveValue("50");
  await reopened.getByRole("button", { name: "トリミングを戻す" }).click();
  await expect(reopened.getByRole("slider", { name: "左を切り取る" })).toHaveValue("0");
  await reopened.getByRole("button", { name: "この画像を削除" }).click();
  await reopened.getByRole("button", { name: "変更を保存" }).click();
  await expect(figure).toHaveCount(0);
  await expect(question.locator(".blank-wrap")).toHaveCount(1);

  await page.getByRole("button", { name: "赤字と空欄の表示設定", exact: true }).click();
  await page.getByRole("button", { name: "設定・データ管理", exact: true }).click();
  await settings.getByLabel("バックアップから復元").setInputFiles({
    name: "backup.json", mimeType: "application/json", buffer: Buffer.concat(chunks),
  });
  await page.getByRole("button", { name: "この内容で復元する" }).click();
  await expect(page.getByRole("dialog", { name: "バックアップ復元の確認" })).toHaveCount(0);
  await settings.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(summary).toBeVisible();
  await summary.click();
  await expect(image.locator("..")).toHaveCSS("aspect-ratio", "1 / 1");
});
