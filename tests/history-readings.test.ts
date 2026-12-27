import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { applyAutoReadings, getAutoReading } from "../src/auto-readings";
import checks from "../src/reading-checks.generated.json";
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
    ["p165-c53-q12-b02", "聚楽第", ["じゅらく", "てい"]],
    ["p165-c53-q19-s02-b02", "天正の石直し", ["てんしょう", "こくなお"]],
    ["p169-c55-q02-n01-r06", "平城", ["ひらじろ"]],
    ["p169-c55-q04-n02-r02", "聚楽第", ["じゅらく", "てい"]],
    ["p173-c56-q07-r08", "旗本知行地", ["はたもと", "ちぎょうち"]],
    ["p174-c56-q16-b01", "寺社奉行・町奉行・勘定奉行", ["じしゃぶぎょう", "まちぶぎょう", "かんじょうぶぎょう"]],
    ["p179-c58-q05-b01", "徳川和子", ["とくがわ", "まさこ"]],
    ["p182-c59-q23-s02-b01", "町年寄（名主・町名主・月行事）", ["まちどしより", "なぬし", "ちょうなぬし", "がつぎょうじ"]],
    ["p189-c61-q15-b01", "定高貿易仕法", ["さだめだか", "ぼうえき", "しほう"]],
    ["p191-c63-q04-b01", "末期養子", ["まつご", "ようし"]],
    ["p192-c63-q13-r02", "忠孝", ["ちゅうこう"]],
    ["p192-c63-q18-b02", "安井算哲（渋川春海）", ["やすい", "さんてつ", "しぶかわ", "はるみ"]],
    ["p195-c64-q13-s01-r06", "〆粕", ["しめ", "かす"]],
    ["p198-c66-q01-s01-b01", "中山", ["なかせん"]],
    ["p203-c67-q07-s01-b01", "十組問屋", ["とくみ", "といや"]],
    ["p203-c67-q07-s02-b01", "二十四組問屋", ["にじゅうしくみ", "といや"]],
    ["p206-c68-q12-b01", "知行合一", ["ちこう", "ごういつ"]],
    ["p207-c68-q21-b01", "渋川春海（安井算哲）", ["しぶかわ", "はるみ", "やすい", "さんてつ"]],
    ["p210-c70-q02-b01", "足高の制", ["たしだか", "せい"]],
    ["p211-c70-q07-b01", "検見法", ["けんみほう"]],
    ["p211-c70-q07-s01-b01", "検見法", ["けんみほう"]],
    ["p216-c72-q07-s01-b01", "町入用", ["ちょう", "にゅうよう"]],
    ["p221-c74-q16-b01", "上知令（上地令）", ["じょうちれい", "じょうちれい"]],
    ["p226-c75-q27-s02-r05", "出定後語", ["しゅつじょう", "ごご"]],
    ["p230-c77-q10-b02", "蛮書和解御用", ["ばんしょ", "わげ", "ごよう"]],
    ["p241-c81-q10-r02", "三条実美", ["さんじょう", "さねとみ"]],
    ["p243-c82-q10-s01-b01", "総裁・議定・参与", ["そうさい", "ぎじょう", "さんよ"]],
    ["p250-c83-q04-b04", "太政官", ["だじょうかん"]],
    ["p251-c83-q08-n01-r02", "太政官（だいじょうかん）", ["だいじょうかん"]],
    ["p265-c88-q08-b01", "内", ["ない"]],
    ["p267-c88-q23-b01", "穂積八束", ["ほづみ", "やつか"]],
    ["p272-c90-q08-b01", "陸奥宗光", ["むつ", "むねみつ"]],
    ["p252-c83-q10-r02", "刑部省", ["けいぶしょう"]],
    ["p254-c84-q08-s01-b01", "四", ["よん"]],
    ["p260-c86-q11-s01-b01", "敬神党（神風連）の乱", ["けいしんとう", "じんぷうれん", "らん"]],
    ["p282-c94-q01-b01", "三浦梧楼", ["みうら", "ごろう"]],
    ["p286-c95-q13-b01", "臥雲辰致", ["がうん", "ときむね"]],
    ["p286-c95-q15-s02-b01", "手紡・ガラ紡", ["てつむぎ", "ぼう"]],
    ["p299-c100-q07-s01-b01", "井上毅", ["いのうえ", "こわし"]],
    ["p313-c106-q07-s03-b01", "漢冶萍公司", ["かんやひょう", "コンス"]],
    ["p316-c107-q02-b01", "米", ["こめ"]],
    ["p319-c108-q04-s02-r03", "米", ["べい"]],
    ["p322-c108-q20-b01", "五・三〇事件", ["ご", "さんじゅう", "じけん"]],
    ["p343-c115-q15-b01", "塘沽停戦協定", ["タンクー", "ていせん", "きょうてい"]],
    ["p346-c116-q11-r01", "塘沽停戦協定", ["タンクー", "ていせん", "きょうてい"]],
    ["p371-c124-q11-b02", "金日成", ["きん", "にっせい"]],
    ["p373-c124-q23-b01", "板門店", ["はんもんてん"]],
    ["p379-c126-q16-s02-b01", "極東", ["きょくとう"]],
    ["p402-c131x-q20-b01", "マルタ島", ["とう"]],
    ["p402-c131x-q25-b01", "IS（イスラム国）", ["こく"]],
    ["p281-c93-q22-b01", "日本海海", ["にほんかい", "かい"]],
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

  it.each([[160, 247, 2065], [250, 281, 840], [282, 402, 2536]])("ships every reading and review note for pp.%i–%i", (first, last, count) => {
    const source = readFileSync(new URL(`../scripts/readings-p${first}-p${last}.tsv`, import.meta.url), "utf8");
    const rows = source.trimEnd().split(/\r?\n/).slice(1);
    const decisions = new Map(rows.map((line) => {
      const [id, note, markup] = line.split("\t");
      return [id, { note, markup }];
    }));
    const shipped = Object.entries(readings).filter(([id]) => {
      const page = Number(id.match(/-p(\d+)-/)?.[1]);
      return page >= first && page <= last;
    });
    expect(decisions.size).toBe(count);
    expect(rows.length).toBe(decisions.size);
    expect(shipped.length).toBe(decisions.size);
    for (const [id, entry] of shipped) {
      const markup = entry.ruby.reduceRight(
        (text, { start, end, reading }) =>
          text.slice(0, start) + "{" + text.slice(start, end) + "|" + reading + "}" + text.slice(end),
        entry.text,
      );
      expect(decisions.get(id)?.markup, id).toBe(markup);
      expect(entry.ruby.length === 0, id).toBe(decisions.get(id)?.note === "no-ruby");
    }
    expect(checks.filter(({ id }) => decisions.has(id)).map(({ id, note }) => [id, note])).toEqual(
      [...decisions]
        .filter(([, row]) => row.note !== "-" && row.note !== "no-ruby")
        .map(([id, row]) => [id, row.note]),
    );
  });

  it("keeps the confirmed p.200 term plain and closes all reviewed readings", () => {
    const id = "jp-kana-001-p200-c66-q10-n01-r02";
    expect(readings[id]).toEqual({ text: "定穴", ruby: [] });
    expect(getAutoReading(id, "定穴")).toBeUndefined();
    expect(checks).toEqual([]);
  });

  it("keeps provisional readings in sync with the displayed text", () => {
    expect(new Set(checks.map(({ id }) => id)).size).toBe(checks.length);
    for (const { id, term, reading } of checks) {
      const entry = getAutoReading(id, term)!;
      const pronunciation = entry.ruby.reduceRight(
        (text, span) => text.slice(0, span.start) + span.reading + text.slice(span.end), term,
      );
      expect(pronunciation).toBe(reading);
      expect(term).not.toMatch(/徳川和子|渋川春海|十組問屋|二十四組問屋/);
    }
  });

  it("only annotates non-overlapping kanji ranges with kana", () => {
    for (const [id, { text, ruby }] of Object.entries(readings)) {
      let end = 0;
      for (const span of ruby) {
        if (
          span.start < end || span.end <= span.start || span.end > text.length ||
          !/^[\p{Script=Han}々〆]+$/u.test(text.slice(span.start, span.end)) ||
          !/^[ぁ-ゖァ-ヺー]+$/u.test(span.reading)
        ) throw new Error(`Invalid reading range for ${id} (${text})`);
        end = span.end;
      }
    }
  });
});
