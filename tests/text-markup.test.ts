import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import TextMarkup from "../src/TextMarkup";
import { markupPlainText, parseMarkup } from "../src/text-markup";

describe("inline study text formatting", () => {
  it("uses single stars for bold and double stars for a marker", () => {
    expect(parseMarkup("前*強調*と**重要**後")).toEqual([
      { type: "text", text: "前" },
      { type: "bold", children: [{ type: "text", text: "強調" }] },
      { type: "text", text: "と" },
      { type: "marker", index: 0, children: [{ type: "text", text: "重要" }] },
      { type: "text", text: "後" },
    ]);
  });
  it("preserves bold inside a marker and assigns independent marker indices", () => {
    const nodes = parseMarkup("**重要な*語句*** と **復習**");
    expect(nodes).toEqual([
      {
        type: "marker",
        index: 0,
        children: [
          { type: "text", text: "重要な" },
          { type: "bold", children: [{ type: "text", text: "語句" }] },
        ],
      },
      { type: "text", text: " と " },
      { type: "marker", index: 1, children: [{ type: "text", text: "復習" }] },
    ]);
  });
  it("renders supplied readings without changing the base spelling", () => {
    expect(parseMarkup("{墾田永年私財法|こんでんえいねんしざいほう}")).toEqual([
      {
        type: "ruby",
        text: "墾田永年私財法",
        reading: "こんでんえいねんしざいほう",
      },
    ]);
    expect(markupPlainText("{墾田|こんでん}の*歴史*と**制度**")).toBe(
      "墾田の歴史と制度",
    );
  });
  it("keeps unclosed or malformed input readable while editing", () => {
    for (const source of [
      "前*未完成",
      "**未完成",
      "{漢字|}",
      "{漢字}",
      "{漢字|よみ",
      "a\nb",
      "****",
    ]) {
      expect(markupPlainText(source)).toBe(source);
    }
  });
  it("lets users escape formatting punctuation", () => {
    expect(parseMarkup(String.raw`\*文字\* \{漢字\|よみ\} \\`)).toEqual([
      { type: "text", text: "*文字* {漢字|よみ} \\" },
    ]);
  });
  it("preserves line breaks and combined Japanese characters", () => {
    expect(markupPlainText("前\n*か\u3099*\n**😀**")).toBe("前\nか\u3099\n😀");
  });
  it("renders HTML-like input as text and semantic ruby and emphasis", () => {
    const output = renderToStaticMarkup(
      createElement(TextMarkup, {
        text: "<script>alert(1)</script>*太字*{漢字|かんじ}",
        segmentId: "q-text-1",
      }),
    );
    expect(output).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(output).not.toContain("<script>");
    expect(output).toContain('<strong class="inline-bold">太字</strong>');
    expect(output).toContain(
      "<ruby>漢字<rp>（</rp><rt>かんじ</rt><rp>）</rp></ruby>",
    );
  });
  it("restores independently chosen marker colors using the segment and index", () => {
    const output = renderToStaticMarkup(
      createElement(TextMarkup, {
        text: "**最初** **次**",
        segmentId: "seg",
        markerColors: { "seg:1": "pink" },
      }),
    );
    expect(output).toContain('class="inline-marker marker-yellow"');
    expect(output).toContain('class="inline-marker marker-pink"');
  });
});
