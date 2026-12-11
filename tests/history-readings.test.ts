import { describe, expect, it } from "vitest";
import { applyAutoReadings, getAutoReading } from "../src/auto-readings";
import readings from "../src/readings.generated.json";
import { parseMarkup } from "../src/text-markup";

describe("historical readings in the shipped dataset", () => {
  it.each([
    ["p036-c09-q13-s03-b02", "旻", ["みん"]],
    ["p032-c08-q06-s01-n01-r03", "刑", ["おしさか"]],
    ["p035-c09-q07-n01-r01", "敏達（びだつ）", ["びだつ"]],
    ["p035-c09-q09-s01-t02-photo-r02", "仁", ["じん"]],
    ["p038-c10-q10-b02", "夢殿救世観音", ["ゆめどの", "くせかんのん"]],
    ["p040-c11-q07-s02-r02", "旻", ["みん"]],
    ["p040-c11-q10-b01", "渟足柵・磐舟柵", ["ぬたりのさく", "いわふねのさく"]],
    ["p040-c11-q12-b01", "阿倍比羅夫", ["あべのひらふ"]],
    ["p046-c13-q03-b01", "刑部", ["おさかべ"]],
    ["p046-c13-q05-s01-b01", "元正", ["げんしょう"]],
    ["p047-c13-q09-s05-b01", "刑部", ["ぎょうぶ"]],
    ["p057-c17-q02-b01", "元正", ["げんしょう"]],
    ["p057-c17-q03-n01-r01", "元正", ["げんしょう"]],
    ["p057-c17-q03-b02", "三世一身法", ["さんぜ", "いっしん", "のほう"]],
    ["p057-c17-q03-s01-b01", "三世一身法", ["さんぜ", "いっしん", "のほう"]],
    ["p063-c19-q03-s01-b02", "元正", ["げんしょう"]],
    ["p069-c20-q19-b02", "北", ["ほっ"]],
    ["p074-c22-q04-b02", "源信", ["みなもとのまこと"]],
    ["p083-c25-q04-r02", "源信", ["げんしん"]],
    ["p094-c29-q11-b01", "地頭", ["じとう"]],
    ["p126-c39-q03-s02-b02", "北", ["ほく"]],
    ["p135-c42-q17-s02-b01", "畠山義就", ["はたけやまよしなり"]],
    ["p137-c43-q02-b01", "明", ["みん"]],
    ["p139-c44-q08-b01", "三浦の乱", ["さんぽ", "らん"]],
  ])("uses the reading for the historical context in %s", (id, text, expected) => {
    expect(getAutoReading(`jp-kana-001-${id}`, text)?.ruby.map((span) => span.reading))
      .toEqual(expected);
  });

  it("keeps a learner's saved reading on a corrected source term", () => {
    const editedText = "{阿倍比羅夫|あべのひらぶ}";
    const nodes = parseMarkup(editedText);
    const reading = getAutoReading("jp-kana-001-p040-c11-q12-b01", editedText);
    expect(reading).toBeDefined();
    expect(applyAutoReadings(nodes, reading!)).toEqual(nodes);
  });

  it("only annotates non-overlapping kanji ranges with hiragana", () => {
    for (const [id, { text, ruby }] of Object.entries(readings)) {
      let end = 0;
      for (const span of ruby) {
        if (
          span.start < end || span.end <= span.start || span.end > text.length ||
          !/^[\p{Script=Han}々]+$/u.test(text.slice(span.start, span.end)) ||
          !/^[ぁ-ゖー]+$/u.test(span.reading)
        ) throw new Error(`Invalid reading range for ${id} (${text})`);
        end = span.end;
      }
    }
  });
});
