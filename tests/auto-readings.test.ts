import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../src/readings.generated.json", () => ({
  default: {
    "red-emperor": {
      text: "継体天皇",
      ruby: [
        { start: 0, end: 2, reading: "けいたい" },
        { start: 2, end: 4, reading: "てんのう" },
      ],
    },
  },
}));

import TextMarkup from "../src/TextMarkup";
import {
  applyAutoReadings,
  getAutoReading,
  hasAutoReadings,
  type AutoReading,
} from "../src/auto-readings";
import { markupPlainText, parseMarkup, type MarkupNode } from "../src/text-markup";

function visibleText(nodes: MarkupNode[]): string {
  return nodes.map((node) => node.type === "text" || node.type === "ruby"
    ? node.text
    : visibleText(node.children)).join("");
}

describe("automatic readings of source red terms and answers", () => {
  it("annotates only the kanji while leaving numerals and okurigana intact", () => {
    const text = "527年に稲作を行う";
    const entry: AutoReading = {
      text,
      ruby: [
        { start: 3, end: 4, reading: "ねん" },
        { start: 5, end: 7, reading: "いなさく" },
        { start: 8, end: 9, reading: "おこな" },
      ],
    };
    const result = applyAutoReadings(parseMarkup(text), entry);
    expect(result).toEqual([
      { type: "text", text: "527" },
      { type: "ruby", text: "年", reading: "ねん" },
      { type: "text", text: "に" },
      { type: "ruby", text: "稲作", reading: "いなさく" },
      { type: "text", text: "を" },
      { type: "ruby", text: "行", reading: "おこな" },
      { type: "text", text: "う" },
    ]);
    expect(visibleText(result)).toBe(text);
  });

  it("requires an exact base spelling match but allows emphasis", () => {
    expect(hasAutoReadings("red-emperor", "*継体*天皇")).toBe(true);
    expect(getAutoReading("red-emperor", "{継体|つぐたい}天皇")).toBeDefined();
    expect(getAutoReading("red-emperor", "桓武天皇")).toBeUndefined();
    expect(hasAutoReadings("new-edited-segment", "継体天皇")).toBe(false);
  });

  it("preserves the explicit manual reading and the independently marked range", () => {
    const source = "{継体|つぐたい}**天皇**";
    const result = applyAutoReadings(parseMarkup(source), getAutoReading("red-emperor", source)!);
    expect(result).toEqual([
      { type: "ruby", text: "継体", reading: "つぐたい" },
      { type: "marker", index: 0, children: [
        { type: "ruby", text: "天皇", reading: "てんのう" },
      ] },
    ]);
    expect(visibleText(result)).toBe(markupPlainText(source));
  });

  it("does not split a compound pronunciation across an emphasis boundary", () => {
    const source = "*聖徳*太子";
    const parsed = parseMarkup(source);
    const result = applyAutoReadings(parsed, {
      text: "聖徳太子",
      ruby: [{ start: 0, end: 4, reading: "しょうとくたいし" }],
    });
    expect(result).toEqual(parsed);
    expect(visibleText(result)).toBe("聖徳太子");
  });

  it("uses UTF-16 offsets without disturbing an emoji or a line break", () => {
    const source = "🏯吉野\n";
    const result = applyAutoReadings(parseMarkup(source), {
      text: source,
      ruby: [{ start: 2, end: 4, reading: "よしの" }],
    });
    expect(result).toEqual([
      { type: "text", text: "🏯" },
      { type: "ruby", text: "吉野", reading: "よしの" },
      { type: "text", text: "\n" },
    ]);
  });

  it("ignores unsafe or invalid ranges and never annotates kana or numerals", () => {
    const source = "年527かな";
    const result = applyAutoReadings(parseMarkup(source), {
      text: source,
      ruby: [
        { start: -1, end: 1, reading: "ねん" },
        { start: 0, end: 1, reading: "<script>" },
        { start: 1, end: 4, reading: "ごひゃく" },
        { start: 4, end: 6, reading: "かな" },
        { start: 0, end: 20, reading: "ねん" },
      ],
    });
    expect(result).toEqual([{ type: "text", text: source }]);
  });

  it("normalizes combined dakuten in a valid hiragana reading", () => {
    expect(applyAutoReadings(parseMarkup("我"), {
      text: "我", ruby: [{ start: 0, end: 1, reading: "か\u3099" }],
    })).toEqual([{ type: "ruby", text: "我", reading: "が" }]);
  });

  it("opts into automatic ruby for study terms without nesting a manual ruby", () => {
    const render = (text: string, automatic: boolean) => renderToStaticMarkup(
      createElement(TextMarkup, { text, segmentId: "red-emperor", autoReadings: automatic }),
    );
    expect(render("継体天皇", false)).not.toContain("<rt>");
    expect(render("継体天皇", true)).toContain("<rt>けいたい</rt>");
    const manual = render("{継体|つぐたい}*天皇*", true);
    expect(manual.match(/<ruby>/g)).toHaveLength(2);
    expect(manual).toContain("<rt>つぐたい</rt>");
    expect(manual).not.toContain("<rt>けいたい</rt>");
    expect(manual).toContain('<strong class="inline-bold"><ruby>天皇');
    expect(render("<script>継体</script>", true)).toContain("&lt;script&gt;");
  });
});
