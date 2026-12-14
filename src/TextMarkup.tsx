import { useMemo, type ReactNode } from "react";
import { markerColors, parseMarkup, type MarkupNode } from "./text-markup";
import { applyAutoReadings, getAutoReading } from "./auto-readings";
import "./markup.css";

type Props = {
  text: string;
  segmentId: string;
  markerColors?: Record<string, string>;
  autoReadings?: boolean;
};
export const markerColorNames = {
  yellow: "黄",
  green: "緑",
  blue: "青",
  pink: "ピンク",
  purple: "紫",
  orange: "オレンジ",
};

export function TextMarkup({
  text,
  segmentId,
  markerColors: chosen = {},
  autoReadings = false,
}: Props) {
  const nodes = useMemo(() => {
    const parsed = parseMarkup(text);
    const reading = autoReadings ? getAutoReading(segmentId, text) : undefined;
    return reading ? applyAutoReadings(parsed, reading) : parsed;
  }, [text, segmentId, autoReadings]);
  function render(parts: MarkupNode[]): ReactNode {
    return parts.map((node, index) => {
      if (node.type === "text") return node.text;
      if (node.type === "bold")
        return (
          <strong className="inline-bold" key={index}>
            {render(node.children)}
          </strong>
        );
      if (node.type === "ruby")
        return (
          <ruby key={index}>
            {node.text}
            <rp>（</rp>
            <rt>{node.reading}</rt>
            <rp>）</rp>
          </ruby>
        );
      return (
        <mark className={markerClass(chosen[`${segmentId}:${node.index}`])} key={index}>
          {render(node.children)}
        </mark>
      );
    });
  }
  return <>{render(nodes)}</>;
}

export function markerClass(selected?: string) {
  const color = markerColors.find((color) => color === selected) ?? "yellow";
  return `inline-marker marker-${color}`;
}

export function PassageFormatting({
  formatting,
  colors,
  children,
}: {
  formatting?: import("./model").Segment["passageFormatting"];
  colors?: Record<string, string>;
  children: ReactNode;
}) {
  let result = children;
  for (const span of [...(formatting ?? [])].reverse()) {
    result = span.type === "bold"
      ? <strong className="inline-bold">{result}</strong>
      : <mark className={`${markerClass(colors?.[`${span.id}:0`])} passage-marker`}>{result}</mark>;
  }
  return result;
}

export default TextMarkup;
