import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Dataset, Question } from "../src/model";
import {
  command,
  compileEditorText,
  createEditorText,
} from "../src/editor-text";

const data = JSON.parse(
  readFileSync(
    new URL("../public/data/original.json", import.meta.url),
    "utf8",
  ),
) as Dataset;
const byAnswer = new Map(data.answers.map((answer) => [answer.id, answer]));

function setup(question: Question) {
  const answers = question.answer_ids.map((id) => byAnswer.get(id)!);
  const source = createEditorText(question, answers);
  const blocks = [
    { key: question.id, text: source.blocks.get(question.id)!.text },
    ...question.notes.map((note) => ({
      key: note.id,
      text: source.blocks.get(note.id)!.text,
      note,
    })),
  ];
  let nextId = 0;
  const compile = () =>
    compileEditorText(
      source,
      blocks,
      question,
      (kind) => `new-${kind}-${++nextId}`,
    );
  return { blocks, compile, answers, source };
}

it("round-trips the entire published source without rewriting IDs or metadata", () => {
  for (const question of data.questions) {
    const { compile, answers } = setup(question);
    expect(compile()).toEqual({
      parsedBlocks: [
        question.segments,
        ...question.notes.map((note) => note.segments),
      ],
      answers,
    });
  }
});

it("keeps a moved blank's answer and ID, and updates only its stars and order", () => {
  const question = data.questions[0];
  const { compile, blocks, answers } = setup(question);
  blocks[0].text = blocks[0].text.replace(/【空1★1:700】/, "");
  blocks[1].text += "、【空1★3:700】";
  const result = compile();
  expect(result.parsedBlocks[1].at(-1)).toMatchObject({
    id: answers[0].blank_id,
    answer_id: answers[0].id,
    stars: 3,
  });
  expect(result.answers[0]).toEqual(answers[0]);
});

it("keeps different full and inline answers when their fields change", () => {
  const question = data.questions[0];
  const { blocks, source, answers } = setup(question);
  blocks[0].text = blocks[0].text.replace("700】", "800】");
  const revised = compileEditorText(source, blocks, question, () => "new", {
    1: "約800万年前",
  });
  expect(revised.answers[0]).toEqual({
    ...answers[0],
    fill_text: "800",
    text: "約800万年前",
  });
});

it("rejects incomplete and duplicate commands, and reads escaped punctuation", () => {
  const { blocks, compile } = setup(data.questions[0]);
  const body = blocks[0].text;
  for (const addition of [
    "【空1★2:追加】",
    "【赤:未完",
    "【空★9:不正】",
    "【空★1:】",
  ]) {
    blocks[0].text = body + addition;
    expect(compile).toThrow();
  }
  blocks[0].text = body + command("赤", "【追記】\\*");
  expect(compile().parsedBlocks[0].at(-1)?.text).toBe("【追記】\\*");
});

it("applies emphasis across command boundaries while preserving answers and revisitable markup", () => {
  const question = data.questions[0];
  const { blocks, compile, answers } = setup(question);
  blocks[0].text = '***前【赤:**内側**】【空1★1:700】後***';
  const result = compile();
  const segments = result.parsedBlocks[0];
  expect(segments.map((segment) => segment.type)).toEqual(["text", "red_text", "blank", "text"]);
  expect(segments.map((segment) => segment.text)).toEqual(["前", "**内側**", undefined, "後"]);
  const formatting = segments[0].passageFormatting;
  expect(formatting?.map((entry) => entry.type)).toEqual(["marker", "bold"]);
  for (const segment of segments) expect(segment.passageFormatting).toEqual(formatting);
  expect(result.answers).toEqual(answers);

  const edited = { ...question, segments };
  const reopened = createEditorText(edited, result.answers);
  const text = reopened.blocks.get(question.id)!.text;
  expect(text.startsWith("***前")).toBe(true);
  expect(text.endsWith("後***")).toBe(true);
  const compiledAgain = compileEditorText(reopened, [{ key: question.id, text: `先頭${text}` }], edited, (kind) => `added-${kind}`);
  expect(compiledAgain.parsedBlocks[0].find((segment) => segment.type === "blank")?.passageFormatting)
    .toEqual(formatting);
});
