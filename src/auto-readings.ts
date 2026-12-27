import generatedReadings from "./readings.generated.json";
import { markupPlainText, type MarkupNode } from "./text-markup";

export interface ReadingSpan {
  start: number;
  end: number;
  reading: string;
}

export interface AutoReading {
  text: string;
  ruby: ReadingSpan[];
}

const readings = generatedReadings as Record<string, AutoReading>;
const kanjiOnly = /^[\p{Script=Han}々〆]+$/u;
const kanaOnly = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;

/** User text must still have the original base spelling. Formatting and manual
 * ruby are allowed, but a changed word never receives a stale generated reading. */
export function getAutoReading(
  segmentId: string,
  text: string,
): AutoReading | undefined {
  const entry = readings[segmentId];
  return entry && entry.ruby.length && entry.text === markupPlainText(text)
    ? entry
    : undefined;
}

export function hasAutoReadings(segmentId: string, text: string): boolean {
  return getAutoReading(segmentId, text) !== undefined;
}

/** Offsets refer to UTF-16 positions in the visible base text, just like browser
 * selections. Explicit ruby wins; spans crossing an emphasis boundary are left
 * alone rather than dividing a pronunciation without reliable information. */
export function applyAutoReadings(
  nodes: MarkupNode[],
  entry: AutoReading,
): MarkupNode[] {
  const spans = entry.ruby
    .filter(
      (span) =>
        Number.isInteger(span.start) &&
        Number.isInteger(span.end) &&
        span.start >= 0 &&
        span.end > span.start &&
        span.end <= entry.text.length &&
        kanjiOnly.test(entry.text.slice(span.start, span.end)) &&
        kanaOnly.test(span.reading.normalize("NFC")),
    )
    .sort((a, b) => a.start - b.start);
  if (!spans.length) return nodes;
  let offset = 0;
  function visit(parts: MarkupNode[]): MarkupNode[] {
    return parts.flatMap((node): MarkupNode[] => {
      if (node.type === "bold" || node.type === "marker") {
        return [{ ...node, children: visit(node.children) }];
      }
      const start = offset;
      const end = start + node.text.length;
      offset = end;
      if (node.type === "ruby") return [node];
      const result: MarkupNode[] = [];
      let cursor = start;
      for (const span of spans) {
        if (span.start < cursor || span.end > end) continue;
        if (span.start > cursor) {
          result.push({
            type: "text",
            text: node.text.slice(cursor - start, span.start - start),
          });
        }
        result.push({
          type: "ruby",
          text: node.text.slice(span.start - start, span.end - start),
          reading: span.reading.normalize("NFC"),
        });
        cursor = span.end;
      }
      if (cursor < end) {
        result.push({ type: "text", text: node.text.slice(cursor - start) });
      }
      return result;
    });
  }
  return visit(nodes);
}
