import type { Answer, Note, Question, Segment, Style } from "./model";
import { parseMarkup, type EmphasisRange } from "./text-markup";

export type Kind = "赤" | "空" | "書" | "改";
type Token = {
  text: string;
  kind?: Kind;
  ref?: number;
  stars?: number;
  start: number;
  end: number;
};
type Part = { segment: Segment; answer?: Answer };
type Block = { text: string; plain: Map<string, Segment> };
type Formatting = NonNullable<Segment["passageFormatting"]>;
const delimiter = (type: EmphasisRange["type"]) => type === "bold" ? "*" : "**";

export const escape = (text: string) => text.replace(/[\\【】]/g, "\\$&");
export const unescape = (text: string) => text.replace(/\\([\\【】])/g, "$1");

export const isRed = (segment: Segment) =>
  segment.type === "red_text" || segment.style?.color === "red";

export function command(kind: Kind, text: string, ref?: number, stars = 0) {
  return `【${kind}${ref ?? ""}${kind === "空" ? `★${stars}` : ""}:${escape(text)}】`;
}

export function readCommands(text: string): Token[] {
  const result: Token[] = [];
  let end = 0;
  for (const match of text.matchAll(
    /\\[\\【】]|【([赤空書改])(\d*)(?:★([0-3]))?[:：]((?:\\[\\【】]|[^\\【】]|\\(?![\\【】]))*)】|【(?=[赤空書改](?:\d|★|[:：]))/gu,
  )) {
    if (!match[0].startsWith("【")) continue;
    const [, kind, ref, stars, body] = match;
    if (!kind || (kind !== "空" && stars !== undefined))
      throw new Error(
        "赤字・空欄の記号を確認してください。例： 【赤:用語】、【空★2:解答】",
      );
    if (match.index > end)
      result.push({
        text: unescape(text.slice(end, match.index)),
        start: end,
        end: match.index,
      });
    result.push({
      kind: kind as Kind,
      ...(ref && { ref: Number(ref) }),
      ...(stars !== undefined && { stars: Number(stars) }),
      text: unescape(body),
      start: match.index,
      end: match.index + match[0].length,
    });
    end = match.index + match[0].length;
  }
  if (end < text.length)
    result.push({
      text: unescape(text.slice(end)),
      start: end,
      end: text.length,
    });
  return result;
}

function textStyle(previous: Style | undefined, kind: Kind | undefined): Style {
  const style = { ...previous };
  delete style.box;
  style.color = kind === "赤" ? "red" : "black";
  return style;
}

export function createEditorText(question: Question, answers: Answer[]) {
  const references = new Map<number, Part>();
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  const blocks = new Map<string, Block>();
  const body = question.id;
  let nextRef = 1;

  for (const [key, segments] of [
    [body, question.segments] as const,
    ...question.notes.map((note) => [note.id, note.segments] as const),
  ]) {
    const plain = new Map<string, Segment>();
    let text = "";
    let previousRef = "0";
    let formatting: Formatting = [];
    for (const segment of segments) {
      const next = segment.passageFormatting ?? [];
      let common = 0;
      while (common < formatting.length && formatting[common].id === next[common]?.id) common++;
      for (const span of formatting.slice(common).reverse()) text += delimiter(span.type);
      for (const span of next.slice(common)) text += delimiter(span.type);
      formatting = next;
      const answer = byId.get(segment.answer_id ?? "");
      const special =
        segment.style &&
        Object.keys(segment.style).some(
          (key) => !["color", "size", "color_verified"].includes(key),
        );
      const kind =
        segment.type === "blank"
          ? "空"
          : isRed(segment)
            ? "赤"
            : segment.type === "break" || segment.type === "line_break"
              ? "改"
              : special || plain.has(previousRef) || !segment.text
                ? "書"
                : undefined;
      if (kind) {
        const ref = nextRef++;
        references.set(ref, { segment, answer });
        const content =
          kind === "空"
            ? (answer?.fill_text ?? answer?.text ?? "")
            : (segment.text ?? "");
        text += command(kind, content, ref, segment.stars);
        previousRef = String(ref);
      } else {
        plain.set(previousRef, segment);
        text += escape(segment.text ?? "");
      }
    }
    for (const span of [...formatting].reverse()) text += delimiter(span.type);
    blocks.set(key, { text, plain });
  }

  return { body, blocks, references };
}

export type EditorText = ReturnType<typeof createEditorText>;

type DraftBlock = { key: string; text: string; note?: Note };

function formattedCommands(text: string) {
  const tokens = readCommands(text);
  const commands = tokens.filter((token) => token.kind);
  const ranges: EmphasisRange[] = [];
  // Commands are atomic in the passage. Their own emphasis and ruby are parsed separately.
  parseMarkup(tokens.map((token) => token.kind
    ? "あ".repeat(token.end - token.start)
    : text.slice(token.start, token.end)).join(""), ranges);
  const spans = ranges.filter((span) => commands.some((token) =>
    token.start > span.start && token.end < span.end));
  const boundaries = spans.flatMap((span) => {
    const size = delimiter(span.type).length;
    return [[span.start, span.start + size], [span.end - size, span.end]];
  }).sort((left, right) => left[0] - right[0]);
  const fragments = tokens.flatMap((token) => {
    if (token.kind) return [token];
    const result: Token[] = [];
    let start = token.start;
    for (const [open, close] of boundaries) {
      if (open < token.start || close > token.end) continue;
      if (open > start) result.push({ start, end: open, text: unescape(text.slice(start, open)) });
      start = close;
    }
    if (start < token.end) result.push({ start, end: token.end, text: unescape(text.slice(start, token.end)) });
    return result;
  });
  return { fragments, spans };
}

export function compileEditorText(
  source: EditorText,
  blocks: DraftBlock[],
  question: Question,
  uid: (kind: string) => string,
  fullAnswers: Record<number, string> = {},
) {
  const used = new Set<number>();
  const parsedAnswers: Answer[] = [];
  const usedFormatting = new Set<string>();
  const parsedBlocks = blocks.map(({ key, text, note }) => {
    const { fragments: tokens, spans } = formattedCommands(text);
    const spanIds = new Map<EmphasisRange, string>();
    const original = source.blocks.get(key);
    const claimed = new Set<string>();
    let prior = "0";
    const segments: Segment[] = [];
    // Exact unchanged text keeps its ID even if a new command was inserted next to it.
    const exact = new Map<Token, Segment>();
    for (const token of tokens) {
      if (token.kind) continue;
      const match = [...(original?.plain.values() ?? [])].find(
        (s) => s.text === token.text && !claimed.has(s.id),
      );
      if (match) {
        claimed.add(match.id);
        exact.set(token, match);
      }
    }
    for (const span of spans) {
      const candidates = tokens.filter((token) => token.start > span.start && token.end < span.end);
      for (const token of candidates) {
        const previous = token.ref === undefined ? exact.get(token) : source.references.get(token.ref)?.segment;
        const index = spans.filter((outer) => token.start > outer.start && token.end < outer.end).indexOf(span);
        const format = previous?.passageFormatting?.[index];
        if (format?.type !== span.type || usedFormatting.has(format.id)) continue;
        spanIds.set(span, format.id);
        usedFormatting.add(format.id);
        break;
      }
    }
    for (const token of tokens) {
      const ref = token.ref;
      if (ref !== undefined) {
        if (used.has(ref))
          throw new Error(
            `番号 ${ref} は1回だけ使えます。複製するときは番号を消してください。`,
          );
        if (!source.references.has(ref))
          throw new Error(
            `番号 ${ref} が見つかりません。新しい赤字・空欄には番号を付けずに入力してください。`,
          );
        used.add(ref);
      }
      const part = ref === undefined ? undefined : source.references.get(ref);
      let base = part?.segment;
      if (!token.kind) {
        const anchor = original?.plain.get(prior);
        base =
          exact.get(token) ??
          (anchor && !claimed.has(anchor.id) ? anchor : undefined);
        if (base) claimed.add(base.id);
      } else {
        prior = ref === undefined ? "new" : String(ref);
      }
      const id = base?.id ?? uid(token.kind === "空" ? "b" : "s");
      const style = base?.style ?? (note ? { size: "small" } : undefined);
      const passageFormatting = spans.filter((span) => token.start > span.start && token.end < span.end)
        .map((span) => {
          let formatId = spanIds.get(span);
          if (!formatId) {
            formatId = uid("format");
            spanIds.set(span, formatId);
            usedFormatting.add(formatId);
          }
          return { type: span.type, id: formatId };
        });
      const formatting = passageFormatting.length || base?.passageFormatting
        ? { passageFormatting: passageFormatting.length ? passageFormatting : undefined } : {};
      if (token.kind === "空") {
        const old = part?.answer;
        const oldFill = old?.fill_text ?? old?.text;
        const changeFill = token.text !== oldFill;
        const answer = {
          ...old,
          id: old?.id ?? uid("a"),
          question_id: question.id,
          blank_id: id,
          text:
            (ref === undefined ? undefined : fullAnswers[ref]) ??
            (!old || (changeFill && old.text === oldFill && token.text.trim())
              ? token.text
              : old.text),
          ...((changeFill ||
            (ref !== undefined &&
              Object.hasOwn(fullAnswers, ref) &&
              old?.fill_text === undefined)) && { fill_text: token.text }),
          display_order: parsedAnswers.length + 1,
        };
        if (!answer.text.trim() && !token.text.trim()) {
          throw new Error("空欄に入る文字を入力してください。");
        }
        parsedAnswers.push(answer);
        segments.push({
          ...base,
          id,
          type: "blank",
          text: base?.type === "blank" ? base.text : undefined,
          stars: token.stars ?? base?.stars ?? 0,
          answer_id: answer.id,
          style: base?.type === "blank" ? style : { ...style, box: true },
          ...formatting,
        });
      } else if (token.kind === "改") {
        segments.push({
          ...base,
          id,
          type: base?.type === "break" ? "break" : "line_break",
          ...formatting,
        });
      } else {
        const type =
          token.kind === "赤"
            ? "red_text"
            : base?.type === "text"
              ? base.type
              : "text";
        const sameType =
          base &&
          (token.kind === "赤"
            ? base.type !== "blank" && isRed(base)
            : base.type === "text" && !isRed(base));
        segments.push({
          ...base,
          id,
          type: sameType && base ? base.type : type,
          text: token.text,
          ...(base?.type === "blank" && {
            answer_id: undefined,
            stars: undefined,
          }),
          style: sameType ? base?.style : textStyle(style, token.kind),
          ...formatting,
        });
      }
    }
    return segments;
  });
  return { parsedBlocks, answers: parsedAnswers };
}
