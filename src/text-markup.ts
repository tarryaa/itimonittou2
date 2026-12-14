export type MarkupNode =
  | { type: "text"; text: string }
  | { type: "bold"; children: MarkupNode[] }
  | { type: "marker"; index: number; children: MarkupNode[] }
  | { type: "ruby"; text: string; reading: string };

export const markerColors = [
  "yellow",
  "green",
  "blue",
  "pink",
  "purple",
  "orange",
] as const;
export type MarkerColor = (typeof markerColors)[number];
export type EmphasisRange = { type: "bold" | "marker"; start: number; end: number };

function escapedText(value: string): string {
  return value.replace(/\\([*{}|\\])/g, "$1");
}

/** This is a small text format, never HTML. Unclosed punctuation stays literal. */
export function parseMarkup(source: string, ranges?: EmphasisRange[]): MarkupNode[] {
  let markerIndex = 0;
  function parse(value: string, depth: number, offsetInSource = 0): MarkupNode[] {
    if (depth > 8) return [{ type: "text", text: escapedText(value) }];
    const nodes: MarkupNode[] = [];
    let plain = "";
    function flush() {
      if (plain) nodes.push({ type: "text", text: plain });
      plain = "";
    }
    function closing(delimiter: string, start: number): number {
      let innerBold = false;
      for (let end = start; end < value.length; end++) {
        if (value[end] === "\\") {
          end++;
          continue;
        }
        if (delimiter === "*" && value.startsWith("**", end)) {
          end++;
          continue;
        }
        if (
          delimiter === "**" &&
          value[end] === "*" &&
          !value.startsWith("**", end)
        )
          innerBold = !innerBold;
        if (delimiter === "**" && innerBold && value.startsWith("***", end))
          return end + 1;
        if (value.startsWith(delimiter, end)) return end;
      }
      return -1;
    }
    for (let index = 0; index < value.length; ) {
      if (value[index] === "\\" && /[*{}|\\]/.test(value[index + 1] ?? "")) {
        plain += value[index + 1];
        index += 2;
        continue;
      }
      if (value[index] === "{") {
        const end = closing("}", index + 1);
        const contents = end < 0 ? "" : value.slice(index + 1, end);
        let separator = -1;
        for (let offset = 0; offset < contents.length; offset++) {
          if (contents[offset] === "\\") {
            offset++;
            continue;
          }
          if (contents[offset] === "|") {
            separator = offset;
            break;
          }
        }
        if (
          separator > 0 &&
          separator < contents.length - 1 &&
          !/[{}\r\n]/.test(contents)
        ) {
          flush();
          nodes.push({
            type: "ruby",
            text: escapedText(contents.slice(0, separator)),
            reading: escapedText(contents.slice(separator + 1)),
          });
          index = end + 1;
          continue;
        }
      }
      if (value[index] === "*") {
        const delimiter = value.startsWith("**", index) ? "**" : "*";
        const start = index + delimiter.length;
        const end = closing(delimiter, start);
        if (end > start) {
          flush();
          ranges?.push({
            type: delimiter === "**" ? "marker" : "bold",
            start: offsetInSource + index,
            end: offsetInSource + end + delimiter.length,
          });
          if (delimiter === "**") {
            const nextMarker = markerIndex++;
            nodes.push({
              type: "marker",
              index: nextMarker,
              children: parse(value.slice(start, end), depth + 1, offsetInSource + start),
            });
          } else
            nodes.push({
              type: "bold",
              children: parse(value.slice(start, end), depth + 1, offsetInSource + start),
            });
          index = end + delimiter.length;
          continue;
        }
      }
      plain += value[index++];
    }
    flush();
    return nodes;
  }
  return parse(source, 0);
}

export function markupPlainText(source: string): string {
  function text(nodes: MarkupNode[]): string {
    return nodes
      .map((node) =>
        node.type === "text" || node.type === "ruby"
          ? node.text
          : text(node.children),
      )
      .join("");
  }
  return text(parseMarkup(source));
}
