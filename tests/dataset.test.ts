import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  chapterLabel,
  hasPhotoReview,
  normalizeDataset,
  parseDataset,
  validateDataset,
} from "../src/dataset";
import type { Dataset } from "../src/model";
import { applyMaterialCorrections } from "../src/material-corrections";
const raw = JSON.parse(
  readFileSync(
    new URL("../public/data/original.json", import.meta.url),
    "utf8",
  ),
) as Dataset;

describe("lossless source dataset", () => {
  it("validates every source blank/answer pair and retains every record unchanged", () => {
    expect(parseDataset(raw)).toBe(raw);
    const check = validateDataset(raw);
    expect(check.errors).toEqual([]);
    expect(check.stats).toMatchObject({
      pages: 385,
      questions: 4073,
      mainQuestions: 2663,
      subquestions: 1410,
      answers: 5368,
      blanks: 5368,
      tables: 45,
      notes: 1673,
      reviewIssues: 158,
      missingPages: 6,
    });
    const normalized = normalizeDataset(raw);
    expect(normalized).toHaveLength(raw.questions.length);
    for (const item of normalized) {
      expect(item.source).toBe(raw.questions.find((q) => q.id === item.id));
      expect(item.answers.every((a) => a.question_id === item.id)).toBe(true);
      expect(
        item.source.segments
          .filter((s) => s.type === "blank")
          .every((s) =>
            item.answers.some(
              (a) => a.id === s.answer_id && a.blank_id === s.id,
            ),
          ),
      ).toBe(true);
    }
  });
  it("keeps child questions after their own parent, including page continuations and appended records", () => {
    const normalized = normalizeDataset(raw);
    const ids = normalized.map((q) => q.id);
    expect(ids.indexOf("jp-kana-001-p014-c01-q11-s01")).toBe(
      ids.indexOf("jp-kana-001-p014-c01-q11") + 1,
    );
    expect(ids.indexOf("jp-kana-001-p100-c31-q01-s01")).toBe(
      ids.indexOf("jp-kana-001-p100-c31-q01") + 1,
    );
    expect(ids.indexOf("jp-kana-001-p013-q05-s02")).toBe(
      ids.indexOf("jp-kana-001-p012-q05-s01") + 1,
    );
    expect(
      normalized.every(
        (q, i) => i === 0 || normalized[i - 1].pageNumber <= q.pageNumber,
      ),
    ).toBe(true);
  });
  it("labels each question by chapter number, including a page crossing chapters", () => {
    const normalized = normalizeDataset(raw);
    expect(
      normalized.find((q) => q.id === "jp-kana-001-p014-c01-q10")?.chapter,
    ).toBe("日本文化のあけぼの");
    expect(
      normalized.find((q) => q.id === "jp-kana-001-p014-c02-q01")?.chapter,
    ).toBe("縄文文化の成立");
  });
  it("reports source omissions and draft status without silently correcting source", () => {
    const { warnings } = validateDataset(raw);
    expect(warnings.some((s) => s.includes("98・99"))).toBe(true);
    expect(warnings.some((s) => s.includes("問題本文が未収録のページ: 125"))).toBe(true);
    expect(warnings.some((s) => s.includes("本番利用不可"))).toBe(true);
    expect(raw.ready_for_production).toBe(false);
  });
  it("rejects duplicate IDs, cross-question answer links, orphan answers and broken page references", () => {
    const duplicate = structuredClone(raw);
    duplicate.questions.push(duplicate.questions[0]);
    expect(() => parseDataset(duplicate)).toThrow(/重複/);
    const wrong = structuredClone(raw);
    wrong.questions[0].segments.find((s) => s.type === "blank")!.answer_id =
      wrong.answers[1].id;
    expect(() => parseDataset(wrong)).toThrow(/対応/);
    const orphan = structuredClone(raw);
    orphan.answers[0].blank_id = "unknown";
    expect(() => parseDataset(orphan)).toThrow(/参照|対応/);
    const page = structuredClone(raw);
    page.questions[0].page_id = "unknown";
    expect(() => parseDataset(page)).toThrow(/ページ/);
  });
  it("rejects malformed JSON before normalization and supports unknown metadata losslessly", () => {
    expect(() =>
      parseDataset({
        dataset_id: "test",
        schema_version: "1",
        pages: [],
        questions: [],
        answers: [],
      }),
    ).toThrow(/空/);
    const invalid = structuredClone(raw);
    (invalid.questions[0] as unknown as Record<string, unknown>).segments =
      null;
    expect(() => parseDataset(invalid)).toThrow(/構造/);
    const extra = structuredClone(raw);
    extra.future_metadata = { note: "preserved" };
    expect(parseDataset(extra).future_metadata).toEqual({ note: "preserved" });
  });
});

describe("diagram ownership and import robustness", () => {
  it("applies the photographed pages without replacing IDs or other editions", () => {
    const reviewed = applyMaterialCorrections(raw);
    expect(parseDataset(reviewed)).toBe(reviewed);
    const branch = "jp-kana-001-p020-c03-q13-s01";
    const ako = "jp-kana-001-p075-c22-q06-s01";
    const calligraphy = "jp-kana-001-p119-c36-q21-s01";
    const muromachiBranches = [
      "jp-kana-001-p127-c39-q08-s01",
      "jp-kana-001-p132-c41-q08-s01",
      "jp-kana-001-p133-c41-q13-s01",
    ];
    const sengokuBranches = [
      "jp-kana-001-p146-c46-q11-s03",
      "jp-kana-001-p147-c46-q23-s01",
      "jp-kana-001-p145-c46-q08-s01",
      "jp-kana-001-p146-c46-q15-s01",
    ];
    const nyosetsu = "jp-kana-001-p155-c49-q08-s02";
    expect(reviewed.questions.map((q) => q.id)).toEqual([
      ...raw.questions.map((q) => q.id), branch, ako, calligraphy, ...muromachiBranches,
      ...sengokuBranches, nyosetsu,
    ]);
    const retired = new Set([
      "jp-kana-001-p068-c20-q13-s01-a02",
      "jp-kana-001-p071-c21-q04-a01",
      "jp-kana-001-p072-c21-q10-a02",
      "jp-kana-001-p076-c22-q13-a02",
      "jp-kana-001-p086-c26-q11-s04-a03",
      "jp-kana-001-p087-c26-q17-a02",
      "jp-kana-001-p092-c28-q13-s02-a01",
      "jp-kana-001-p097-c30-q12-a02",
      "jp-kana-001-p140-c44-q15-a02",
      "jp-kana-001-p140-c44-q21-a01",
      "jp-kana-001-p147-c46-q21-a02",
      "jp-kana-001-p151-c48-q07-s02-a02",
      "jp-kana-001-p154-c49-q04-s03-a01",
      "jp-kana-001-p154-c49-q08-a02",
      "jp-kana-001-p155-c50-q01-a01",
    ]);
    expect(reviewed.answers.map((a) => a.id)).toEqual([
      ...raw.answers.map((a) => a.id).filter((id) => !retired.has(id)),
      `${branch}-a01`,
      "jp-kana-001-p064-c19-q03-s06-a03",
      "jp-kana-001-p073-c21-q18-s02-a01",
      "jp-kana-001-p073-c21-q18-s02-a02",
      `${ako}-a01`,
      "jp-kana-001-p076-c22-q13-a03",
      `${calligraphy}-a01`,
      `${calligraphy}-a02`,
      ...muromachiBranches.map((id) => `${id}-a01`),
      `${muromachiBranches[2]}-a02`,
      ...sengokuBranches.map((id) => `${id}-a01`),
      `${nyosetsu}-a01`,
      "jp-kana-001-p151-c48-q06-s01-a02",
    ]);
    expect(applyMaterialCorrections(reviewed)).toBe(reviewed);
    const suffix = "p014-c01-q12";
    const questionId = `jp-kana-001-${suffix}`;
    const findAnswer = (dataset: Dataset) => dataset.answers.find((a) => a.question_id === questionId)!;
    expect(findAnswer(reviewed)).toMatchObject({ text: "後期", fill_text: "後" });
    expect(findAnswer(raw).fill_text).toBe("後期");
    const imported = structuredClone(raw);
    findAnswer(imported).fill_text = "後（別版）";
    expect(findAnswer(applyMaterialCorrections(imported)).fill_text).toBe("後（別版）");
    expect(reviewed.tables!.filter((table) => table.illustration)).toHaveLength(0);
  });

  it("adds the page continuation with its own answer and places body diagrams with their questions", () => {
    const reviewed = applyMaterialCorrections(raw);
    const normalized = normalizeDataset(reviewed);
    const page20 = normalized.filter((q) => q.pageNumber === 20);
    const continuation = page20[0];
    expect(continuation.source).toMatchObject({
      id: "jp-kana-001-p020-c03-q13-s01",
      parent_id: "jp-kana-001-p019-c03-q13",
    });
    expect(continuation.answers).toMatchObject([{ text: "垂柳遺跡", fill_text: "垂柳" }]);
    expect(continuation.source.segments.find((s) => s.type === "blank")?.stars).toBe(2);
    expect(reviewed.pages.find((p) => p.page_number === 20)?.question_ids).toContain(continuation.id);
    expect(page20[1].source.notes).toHaveLength(0);
    const kingdom = normalized.find((q) => q.id.endsWith("p023-c04-q10"))!;
    expect(kingdom.answers[1].fill_text).toBe("邪馬台国");
    expect(kingdom.source.segments.map((s) => s.text).join("")).toContain("（国名）が30余国（29国）");
    const owner = normalized.find((q) => q.id.endsWith("p024-c05-q04-s02"))!;
    expect(owner.tables[0].diagram!.panels.map((p) => p.title)).toEqual(["3世紀", "4〜5世紀"]);
    expect(normalized.find((q) => q.id.endsWith("p025-c05-q06"))?.tables[0].columns).toHaveLength(4);
  });

  it("omits retired margin illustrations when loading a previously exported source", () => {
    const old = structuredClone(raw);
    const marginFigure = {
      id: "jp-kana-001-p012-q04-photo-figure",
      page_id: "jp-kana-001-p012",
      related_question_id: "jp-kana-001-p012-q04",
      illustration: { asset: "naumann-elephant", alt: "ナウマンゾウ" },
    };
    const imported = { ...marginFigure, illustration: { ...marginFigure.illustration, asset: "user-diagram" } };
    old.tables!.push(marginFigure);
    expect(applyMaterialCorrections(old).tables).not.toContain(marginFigure);
    old.tables![old.tables!.length - 1] = imported;
    expect(applyMaterialCorrections(old).tables).toContain(imported);
  });

  it("keeps all six temple plans tied to their original blanks", () => {
    const reviewed = applyMaterialCorrections(raw);
    const questions = normalizeDataset(parseDataset(reviewed));
    const diagramQuestion = questions.find((q) => q.id.endsWith("p037-c10-q07-s02"))!;
    const plans = diagramQuestion.tables[0].temple_plans!;
    expect(plans.map((plan) => plan.label)).toEqual(["A", "B", "C", "D", "E", "F"]);
    for (const [index, plan] of plans.entries()) {
      expect(diagramQuestion.answers[index]).toMatchObject({ id: plan.answer_id, blank_id: plan.blank_id });
    }
    expect(diagramQuestion.answers.map((answer) => answer.fill_text)).toEqual([
      "飛鳥", "四天王", "法隆", "薬師", "東大", "大安",
    ]);
    const easternTowers = plans[4].buildings.filter((feature) => feature.kind === "tower");
    const southernTowers = plans[5].buildings.filter((feature) => feature.kind === "tower");
    expect(easternTowers).toHaveLength(2);
    expect(southernTowers).toHaveLength(2);
    expect(easternTowers.every((tower) => tower.row < southernTowers[0].row)).toBe(true);

    const bad = structuredClone(reviewed);
    const [planA, planB] = bad.tables!.find((t) => t.id.endsWith("p037-fig01"))!.temple_plans!;
    planA.answer_id = planB.answer_id;
    expect(() => parseDataset(bad)).toThrow(/伽藍配置図の空欄参照/);
  });

  it("attaches all reviewed figures and tables to the related questions on pages 41, 48 and 49", () => {
    const reviewed = parseDataset(applyMaterialCorrections(raw));
    const questions = normalizeDataset(reviewed);
    const table = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!.tables[0];
    expect(table("p041-c11-q16").diagram?.panels.map((panel) => panel.title))
      .toEqual(["4〜5世紀", "6世紀〜", "7世紀〜"]);
    const map = table("p048-c14-q03").diagram!;
    expect(map.panels[1].cells.map((c) => c.text)).toEqual(expect.arrayContaining([
      "西海道", "山陰道", "北陸道", "山陽道", "東山道", "東海道", "南海道",
    ]));
    expect(map.legend).toContain("◎ 紀伊（国）");
    expect(table("p049-c14-q09-s03").rows).toHaveLength(4);
    const rankTable = table("p049-c14-q10");
    expect(rankTable.rows).toHaveLength(9);
    expect(rankTable.rows![0][0]).toMatchObject({ row_span: 5 });
    expect(rankTable.rows!.at(-1)!.slice(-2)).toEqual(["令使", "下国目"]);
  });

  it("preserves the reviewed answers, stars and diagram bindings on pages 50–61", () => {
    const reviewed = parseDataset(applyMaterialCorrections(raw));
    const questions = normalizeDataset(reviewed);
    const find = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!;
    expect(questions.filter((q) => q.pageNumber >= 50 && q.pageNumber <= 61)).toHaveLength(133);
    expect(find("p051-c15-q05-s02").answers.map((a) => a.fill_text)).toEqual(["2", "1", "120"]);
    expect(find("p052-c15-q09").source.notes[0].segments.map((s) => s.text).join(""))
      .toBe("職田も租は免除されたが、郡司職田の租は免除されなかった。");
    expect(find("p052-c15-q14").source.importance_stars).toBe(2);
    expect(find("p052-c15-q15").tables[0].rows?.[1][1]).toMatchObject({ col_span: 3 });
    expect(find("p054-c16-q03").answers[1].fill_text).toBe("朝堂院・大極殿");
    const diagram = find("p055-c16-q04-s04");
    expect(diagram.tables[0].city_plan!.markers.map((marker) => marker.blank_id))
      .toEqual(diagram.source.segments.filter((s) => s.type === "blank").map((s) => s.id));
    expect(diagram.answers.map((a) => a.fill_text)).toEqual(["宮城（大内裏）", "外", "右", "左", "西", "東", "朱雀", "羅城"]);
    expect(find("p060-c17-q19").answers[1].fill_text).toBe("天智");
    expect(find("p061-c18-q03").answers[0].fill_text).toBe("法相宗・華厳宗・律宗・倶舎宗");
    const plan = reviewed.tables!.find((t) => t.id.endsWith("p055-t01"))!.city_plan!;
    plan.markers[0].answer_id = plan.markers[1].answer_id;
    expect(() => parseDataset(reviewed)).toThrow(/平城京図の空欄参照/);
  });

  it("attaches diagrams to the question identified by exact blank/answer IDs", () => {
    const normalized = normalizeDataset(raw);
    for (const number of [37, 55]) {
      const table = raw.tables!.find((t) => t.page_id.endsWith(`p0${number}`))!;
      const owner = normalized.find((q) =>
        q.tables.some((t) => t.id === table.id),
      )!;
      expect(owner.pageNumber).toBe(number);
      expect(owner.source.kind).toBe("subquestion");
    }
  });
  it("restores the printed blanks and preserves existing answer identities on pages 62–73", () => {
    const reviewed = parseDataset(applyMaterialCorrections(raw));
    const questions = normalizeDataset(reviewed);
    const find = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!;
    expect(questions.filter((q) => q.pageNumber >= 62 && q.pageNumber <= 73)).toHaveLength(126);
    const histories = find("p064-c19-q03-s06");
    expect(histories.answers.map((a) => a.text)).toEqual(["続日本紀", "日本三代実録", "六国史"]);
    expect(histories.answers.map((a) => a.id.slice(-3))).toEqual(["a01", "a03", "a02"]);
    expect(find("p069-c20-q22-s01").answers.map((a) => a.text)).toEqual(["藤原冬嗣", "嵯峨天皇"]);
    expect(find("p070-c20-q28").answers.map((a) => a.text)).toEqual(["公営田"]);
    expect(find("p070-c20-q28-s02").source.segments.map((s) => s.text ?? "［空欄］").join(""))
      .toBe("皇室財政収入のため開墾された土地を［空欄］と呼び、皇族には天皇から賜田が与えられた。");
    expect(find("p071-c21-q04").answers.map((a) => a.id.slice(-3))).toEqual(["a02"]);
    expect(find("p073-c21-q18-s02").answers.map((a) => a.text)).toEqual(["最澄", "風信帖"]);
    const plan = find("p067-c20-q04-s03").tables[0].city_plan!;
    expect(plan.layout).toBe("heian");
    expect(plan.markers).toHaveLength(7);
    expect(find("p065-c19-q10").extras).toEqual([]);

    const conflicting = structuredClone(raw);
    conflicting.answers.find((a) => a.id.endsWith("p071-c21-q04-a01"))!.text = "別の版の解答";
    const kept = parseDataset(applyMaterialCorrections(conflicting));
    expect(kept.answers.find((a) => a.id.endsWith("p071-c21-q04-a01"))?.text).toBe("別の版の解答");
  });
  it("restores the missing branch, petition blanks and summary on pages 74–85", () => {
    const questions = normalizeDataset(parseDataset(applyMaterialCorrections(raw)));
    const find = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!;
    expect(questions.filter((q) => q.pageNumber >= 74 && q.pageNumber <= 85)).toHaveLength(130);
    const branch = find("p075-c22-q06-s01");
    expect(branch.source.parent_id).toBe(find("p074-c22-q06").id);
    expect(branch.answers.map((a) => a.text)).toEqual(["阿衡の紛議（阿衡事件）"]);
    expect(branch.source.segments.find((s) => s.type === "blank")?.stars).toBe(2);

    const petition = find("p076-c22-q13");
    expect(petition.answers.map((a) => [a.blank_id.slice(-3), a.fill_text])).toEqual([
      ["b03", "三善清行"], ["b01", "醍醐"],
    ]);
    expect(petition.source.segments).toContainEqual(expect.objectContaining({
      type: "red_text", text: "意見封事十二箇条",
    }));

    const table = find("p076-c22-q18-s02").tables[0];
    expect(table.title).toBe("藤原氏の他氏排斥事件（まとめ）");
    expect(table.rows).toHaveLength(5);
    expect(table.rows?.[2]?.[3]).toBe("橘広相");
  });
  it("preserves the figure and the battles' two summaries with their questions", () => {
    const reviewed = parseDataset(applyMaterialCorrections(raw));
    const questions = normalizeDataset(reviewed);
    const find = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!;
    expect(questions.filter((q) => q.pageNumber >= 86 && q.pageNumber <= 97)).toHaveLength(125);
    const hierarchy = find("p087-c26-q19").tables[0].diagram!;
    expect(hierarchy.layout).toBe("hierarchy");
    expect(hierarchy.panels[0].cells).toContainEqual(expect.objectContaining({
      text: "名主・田堵", parts: [{ text: "名主", red: true }, { text: "・田堵" }],
    }));
    expect(find("p093-c29-q03-s05").tables[0].rows?.[1]).toEqual(["×", "×", "×", "×"]);
    expect(find("p093-c29-q04-s02").tables[0].rows?.[1]?.[0]).toMatchObject({ col_span: 3 });
    expect(find("p097-c30-q12").answers.map((answer) => answer.text)).toEqual(["平家納経"]);
    expect(find("p092-c28-q13-s02").answers.map((answer) => answer.blank_id.slice(-3))).toEqual(["b02"]);
    expect(find("p096-c30-q11-s01").answers[0].text).toBe("鳥獣人物戯画");
  });
  it("places the Kamakura trees beside their questions and retains the photographed blanks", () => {
    const reviewed = parseDataset(applyMaterialCorrections(raw));
    const questions = normalizeDataset(reviewed);
    const find = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!;
    expect(questions.filter((q) => q.pageNumber >= 100 && q.pageNumber <= 111)).toHaveLength(132);
    const families = find("p103-c31-q23").tables[0].tree!.root;
    expect(families.children?.map((node) => node.children?.map((child) => child.text))).toEqual([
      ["③ 鷹司家"], ["④ 二条家", "⑤ 一条家"],
    ]);
    expect(find("p106-c32-q20").tables[0].tree?.root.children?.[0]).toMatchObject({
      text: "執権・連署", later: true,
    });
    expect(find("p106-c32-q16-s01").answers[0].fill_text).toBe("新補率法");
    expect(find("p108-c32-q24").answers[0]).toMatchObject({ text: "三浦泰村", fill_text: "三浦" });
    expect(find("p106-c32-q20-s01")).toMatchObject({ pageNumber: 107 });
    const invalid = structuredClone(reviewed);
    invalid.tables!.find((table) => table.id.endsWith("p103-fig01"))!.tree!.root.text = "";
    expect(() => parseDataset(invalid)).toThrow(/図表/);
  });
  it("restores the calligraphy continuation, Buddhism table and imperial branches", () => {
    const reviewed = parseDataset(applyMaterialCorrections(raw));
    const questions = normalizeDataset(reviewed);
    const find = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!;
    expect(questions.filter((q) => q.pageNumber >= 112 && q.pageNumber <= 123)).toHaveLength(131);
    const calligraphy = find("p119-c36-q21-s01");
    expect(calligraphy.source.parent_id).toBe(find("p119-c36-q21").id);
    expect(calligraphy.answers.map((a) => a.fill_text)).toEqual(["伏見", "鷹巣帖"]);
    expect(calligraphy.source.segments.filter((s) => s.type === "blank").map((s) => s.stars)).toEqual([0, 0]);
    expect(find("p117-c36-q09").answers[1].text).toBe("東大寺");
    const table = find("p115-c35-q08-s03").tables[0];
    expect(table.rows?.[0][3]).toMatchObject({ row_span: 4 });
    expect(table.rows?.[4][3]).toMatchObject({ row_span: 2 });
    const tree = find("p122-c38-q01").tables[0].tree!;
    expect(tree.root.children?.map((node) => node.text)).toEqual(["90 亀山（大覚寺統）", "89 後深草（持明院統）"]);
  });
  it("relinks the photographed Muromachi branches, pages and figures", () => {
    const reviewed = parseDataset(applyMaterialCorrections(raw));
    const questions = normalizeDataset(reviewed);
    const find = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!;
    expect(questions.filter((q) => q.pageNumber >= 124 && q.pageNumber <= 135)).toHaveLength(113);
    expect(questions.filter((q) => q.pageNumber === 125)).toHaveLength(0);
    const kitabatake = find("p127-c39-q07-s01");
    expect(kitabatake.source.parent_id).toBe(find("p127-c39-q06").id);
    expect(kitabatake.answers[0].text).toBe("北畠親房");
    expect(find("p127-c39-q09").tables).toHaveLength(0);
    const yagyuu = find("p134-c42-q12-s04");
    expect(yagyuu.pageNumber).toBe(135);
    expect(reviewed.pages.find((p) => p.page_number === 134)?.question_ids).not.toContain(yagyuu.id);
    expect(reviewed.pages.find((p) => p.page_number === 135)?.question_ids).toContain(yagyuu.id);
    const map = find("p129-c40-q13-s02").tables[0].diagram!;
    expect(map.panels[0].cells.filter((cell) => cell.red).map((cell) => cell.text)).toEqual([
      "上野", "下野", "常陸", "武蔵", "相模", "下総", "上総", "安房",
    ]);
    const onin = find("p133-c41-q13-s01");
    expect(onin.source.parent_id).toBe(find("p132-c41-q13").id);
    expect(onin.tables.map((table) => table.page_id)).toEqual([onin.source.page_id, onin.source.page_id]);
    expect(onin.tables[0].rows).toHaveLength(4);
    expect(onin.tables[1].tree?.root.children).toHaveLength(3);
  });
  it("keeps the diplomacy chapter on its printed pages and restores the Sengoku map", () => {
    const reviewed = parseDataset(applyMaterialCorrections(raw));
    const questions = normalizeDataset(reviewed);
    const find = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!;
    expect(questions.filter((q) => q.pageNumber >= 136 && q.pageNumber <= 147)).toHaveLength(133);
    expect(find("p137-c43-q01").pageNumber).toBe(136);
    expect(find("p137-c43-q08").answers[2].text).toBe("大統暦");
    const ezo = find("p140-c44-q21");
    expect(ezo.answers.map((answer) => answer.text)).toEqual(["道南十二館"]);
    expect(find("p147-c46-q21-s01").source.parent_id).toBe(find("p146-c46-q20").id);
    expect(find("p147-c46-q21").answers[0].fill_text).toBe("出雲");
    const map = find("p147-c46-q26").tables[0];
    expect(map.diagram?.panels[0].cells.map((cell) => cell.text)).toEqual(map.rows?.map((row) => row[0]));
    expect(map.rows).toHaveLength(18);
  });
  it("reviews the entire shipped edition and restores the last Muromachi pages", () => {
    const reviewed = parseDataset(applyMaterialCorrections(raw));
    const questions = normalizeDataset(reviewed);
    const find = (suffix: string) => questions.find((q) => q.id.endsWith(suffix))!;
    expect(questions.filter((q) => q.pageNumber >= 148 && q.pageNumber <= 157)).toHaveLength(122);
    expect(reviewed.questions.filter((q) => q.review_status !== "photo_compared")).toEqual([]);
    expect(hasPhotoReview(raw)).toBe(false);
    expect(hasPhotoReview(reviewed)).toBe(true);
    expect(validateDataset(reviewed).warnings.join("\n")).not.toContain("原画像との完全照合は未完了");
    const rennyo = find("p149-c47-q08-s01");
    expect(rennyo.pageNumber).toBe(151);
    expect(rennyo.source.parent_id).toBe(find("p151-c48-q09").id);
    expect(rennyo.answers[0].text).toBe("吉崎");
    expect(find("p151-c48-q06-s01").answers.map((answer) => answer.text)).toEqual(["建仁寺", "寿福寺"]);
    expect(find("p152-c48-q11").answers[0].text).toBe("増鏡");
    expect(find("p152-c48-q18").answers[0].text).toBe("職原抄");
    expect(find("p155-c49-q08-s02").source.parent_id).toBe(find("p154-c49-q08").id);
    expect(find("p157-c50-q18").answers[0].text).toBe("御伽草子");
  });
  it("continues through the two history supplements in print order", () => {
    const all = normalizeDataset(applyMaterialCorrections(raw));
    const added = all.filter((q) => q.pageNumber >= 160 && q.pageNumber <= 247);
    expect(all).toHaveLength(4084);
    expect(added).toHaveLength(977);
    expect(added.flatMap((q) => q.answers)).toHaveLength(1266);
    expect(added[0].id).toBe("jp-kana-001-p160-c51-q01");
    expect(chapterLabel(added[0])).toBe("第51章");
    const chapters = [...new Set(added.map((q) => q.source.chapter_number))];
    const counts = [13,16,24,10,22,21,18,13,30,23,16,12,32,28,19,18,23,24,17,16,19,18,16,33,28,19,19,26,11,9,17,15,19,13];
    expect(chapters).toHaveLength(counts.length);
    chapters.forEach((chapter, i) => {
      const main = added.filter((q) => q.source.chapter_number === chapter && !q.source.parent_id);
      expect(main.map((q) => Number(q.source.printed_number))).toEqual(
        Array.from({ length: counts[i] }, (_, j) => j + 1),
      );
    });
    const civilWar = added.find((q) => q.id.endsWith("p247-c82x-q12"))!;
    expect(civilWar.answers[0]).toMatchObject({ text: "南北戦争", fill_text: "南北" });
    const continued = added.find((q) => q.id.endsWith("p166-c53-q19-s13"))!;
    expect(continued.source.parent_id).toBe("jp-kana-001-p165-c53-q19");
    const summary = added.find((q) => q.id.endsWith("p245-c82-q19"))!;
    expect(summary.tables[0].rows).toHaveLength(15);
    expect(summary.answers).toHaveLength(10);
    expect(chapterLabel(added.at(-1))).toBe("補足");
    expect(added.at(-1)?.answers[0].text).toBe("労働組合");
  });
  it("covers each Meiji page and keeps all printed parent and branch numbers in sequence", () => {
    const all = normalizeDataset(applyMaterialCorrections(raw));
    const added = all.filter((q) => q.pageNumber >= 250 && q.pageNumber <= 281);
    expect(added).toHaveLength(326);
    expect(added.every((q) => q.era === "明治時代")).toBe(true);
    expect([...new Set(added.map((q) => q.pageNumber))]).toEqual(
      Array.from({ length: 32 }, (_, i) => i + 250),
    );
    expect(added.flatMap((q) => q.answers)).toHaveLength(449);
    expect(added.flatMap((q) => q.source.notes)).toHaveLength(195);
    expect(added.flatMap((q) => q.tables.map(() => q.pageNumber))).toEqual([253, 267, 278]);
    const counts = [16, 15, 22, 24, 16, 29, 8, 10, 12, 16, 25];
    counts.forEach((count, i) => {
      const chapter = added.filter((q) => q.source.chapter_number === i + 83);
      const parents = chapter.filter((q) => !q.source.parent_id);
      expect(parents.map((q) => q.source.printed_number)).toEqual(
        Array.from({ length: count }, (_, j) => String(j + 1)),
      );
      parents.forEach((parent) => {
        const branches = chapter.filter((q) => q.source.parent_id === parent.id);
        branches.forEach((branch, k) => {
          expect(branch.source.printed_number).toBe(String(k + 1));
          expect(branch.order).toBe(parent.order + k + 1);
        });
      });
    });
    expect(added.find((q) => q.id.endsWith("p266-c88-q11-s01"))?.source.parent_id)
      .toBe("jp-kana-001-p265-c88-q11");
    expect(added.at(-1)?.answers[0].text).toBe("日比谷焼打ち事件");
  });
  it("keeps the reviewed wording and answer boundaries on pp.379, 400 and 402", () => {
    const reviewed = applyMaterialCorrections(raw);
    expect(applyMaterialCorrections(reviewed)).toBe(reviewed);
    const questions = normalizeDataset(reviewed);
    for (const [suffix, answer, fill, phrase] of [
      ["p379-c126-q16-s02", "極東", "極東", "在日アメリカ軍の極東および"],
      ["p400-c131x-q06", "文化大革命", "文化大革命", "中国の思想・奪権運動を文化大革命という。"],
      ["p402-c131x-q20", "マルタ島会談", "マルタ島", "1989年のマルタ島会談によって"],
    ]) {
      const id = "jp-kana-001-" + suffix;
      const q = questions.find((item) => item.id === id)!;
      expect(q.answers[0]).toMatchObject({
        id: id + "-a01", blank_id: id + "-b01", text: answer, fill_text: fill,
      });
      const sentence = q.source.segments.map((segment) =>
        segment.type === "blank" ? q.answers[0].fill_text : segment.text,
      ).join("");
      expect(sentence).toContain(phrase);
    }
  });
  it("preserves a locally edited answer when updating the source book", () => {
    const id = "jp-kana-001-p379-c126-q16-s02-a01";
    const answers = raw.answers.map((a) => a.id === id ? { ...a, text: "自分の解答" } : a);
    const reviewed = applyMaterialCorrections({ ...raw, answers });
    expect(reviewed.answers.find((a) => a.id === id)?.text).toBe("自分の解答");
    expect(reviewed.answers.find((a) => a.id.endsWith("p402-c131x-q20-a01"))?.text)
      .toBe("マルタ島会談");
  });
  it("uses the p.276 close-up and leaves each answer in its original slot", () => {
    const question = normalizeDataset(applyMaterialCorrections(raw))
      .find((q) => q.id.endsWith("p276-c92-q04-s01"))!;
    const text = question.source.segments.map((s) =>
      s.type === "blank" ? question.answers.find((a) => a.id === s.answer_id)?.fill_text : s.text,
    ).join("");
    expect(text).toBe("憲政党の大隈内閣は、文部大臣尾崎行雄の共和演説事件を契機に分裂状態に陥り崩壊した。");
  });
  it("keeps pp.282–402, including the four supplements and cross-page branches, in print order", () => {
    const added = normalizeDataset(applyMaterialCorrections(raw)).filter((q) => q.pageNumber >= 282);
    expect(added).toHaveLength(1274);
    expect([...new Set(added.map((q) => q.pageNumber))]).toEqual(
      Array.from({ length: 121 }, (_, i) => i + 282),
    );
    expect(added.flatMap((q) => q.answers)).toHaveLength(1561);
    expect(added.flatMap((q) => q.source.notes)).toHaveLength(617);
    expect(added.flatMap((q) => q.tables.map(() => q.pageNumber))).toEqual(
      [287, 300, 312, 321, 339, 345, 349, 361, 366, 378, 393],
    );
    const chapters = [...new Set(added.map((q) => q.source.chapter_number))];
    const counts = [
      25, 25, 23, 22, 17, 16, 22, 15, 8, 30, 24, 20, 13, 23,
      17, 20, 18, 16, 18, 22, 13, 23, 22, 23, 31, 32, 31, 7,
      17, 15, 11, 19, 22, 31, 23, 30, 45, 23, 24, 29, 27, 25,
    ];
    expect(chapters.filter(Number.isInteger)).toEqual(Array.from({ length: 38 }, (_, i) => i + 94));
    expect(chapters.filter((n) => !Number.isInteger(n))).toEqual([104.5, 112.5, 119.5, 131.5]);
    chapters.forEach((chapter, i) => {
      const rows = added.filter((q) => q.source.chapter_number === chapter);
      const parents = rows.filter((q) => !q.source.parent_id);
      expect(parents.map((q) => Number(q.source.printed_number))).toEqual(
        Array.from({ length: counts[i] }, (_, j) => j + 1),
      );
      parents.forEach((parent) => {
        rows.filter((q) => q.source.parent_id === parent.id).forEach((branch, j) => {
          expect(branch.source.printed_number).toBe(String(j + 1));
          expect(branch.order).toBe(parent.order + j + 1);
        });
      });
    });
    expect(added.find((q) => q.id.endsWith("p352-c117-q23-s01"))?.source.parent_id)
      .toBe("jp-kana-001-p351-c117-q23");
    expect(added.at(-1)?.id).toBe("jp-kana-001-p402-c131x-q25");
    expect(added.at(-1)?.answers[0].text).toBe("IS（イスラム国）");
  });
  it("rejects malformed table rows and page-extra segments before rendering", () => {
    const bad = structuredClone(raw);
    (bad.tables![0] as any).rows = ["bad"];
    expect(() => parseDataset(bad)).toThrow(/図表/);
    const extra = structuredClone(raw);
    (extra.page_extras![0] as any).segments = "bad";
    expect(() => parseDataset(extra)).toThrow(/ページ補足/);
  });
});
