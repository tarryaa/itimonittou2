import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { markerColors, parseMarkup, type MarkupNode } from "./text-markup";
import { applyAutoReadings, getAutoReading } from "./auto-readings";
import "./markup.css";

type Props = {
  text: string;
  segmentId: string;
  markerColors?: Record<string, string>;
  onMarkerColor?: (index: number, color: string) => void;
  autoReadings?: boolean;
};
const colorNames = {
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
  onMarkerColor,
  autoReadings = false,
}: Props) {
  const nodes = useMemo(() => {
    const parsed = parseMarkup(text);
    const reading = autoReadings ? getAutoReading(segmentId, text) : undefined;
    return reading ? applyAutoReadings(parsed, reading) : parsed;
  }, [text, segmentId, autoReadings]);
  const [editing, setEditing] = useState<number>();
  const opener = useRef<HTMLElement | null>(null);
  const palette = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editing === undefined) return;
    const first = palette.current?.querySelector<HTMLButtonElement>("button");
    first?.focus({ preventScroll: true });
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setEditing(undefined);
      }
      if (event.key === "Tab" && palette.current) {
        const buttons = [
          ...palette.current.querySelectorAll<HTMLButtonElement>("button"),
        ];
        if (event.shiftKey && document.activeElement === buttons[0]) {
          event.preventDefault();
          buttons.at(-1)?.focus();
        } else if (
          !event.shiftKey &&
          document.activeElement === buttons.at(-1)
        ) {
          event.preventDefault();
          buttons[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", keydown, true);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      if (opener.current?.isConnected)
        opener.current.focus({ preventScroll: true });
    };
  }, [editing]);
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
      const selected = chosen[`${segmentId}:${node.index}`] ?? "yellow";
      const color = markerColors.includes(
        selected as (typeof markerColors)[number],
      )
        ? selected
        : "yellow";
      return (
        <mark
          className={`inline-marker marker-${color}`}
          key={index}
          role={onMarkerColor ? "button" : undefined}
          tabIndex={onMarkerColor ? 0 : undefined}
          aria-label={
            onMarkerColor ? `マーカー${node.index + 1}の色を変更` : undefined
          }
          aria-haspopup={onMarkerColor ? "dialog" : undefined}
          onClick={
            onMarkerColor
              ? (event) => {
                  event.stopPropagation();
                  opener.current = event.currentTarget;
                  setEditing(node.index);
                }
              : undefined
          }
          onKeyDown={
            onMarkerColor
              ? (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    event.stopPropagation();
                    opener.current = event.currentTarget;
                    setEditing(node.index);
                  }
                }
              : undefined
          }
        >
          {render(node.children)}
        </mark>
      );
    });
  }
  return (
    <>
      {render(nodes)}
      {editing !== undefined &&
        onMarkerColor &&
        createPortal(
          <div
            className="marker-backdrop"
            onClick={(event) => {
              event.stopPropagation();
              if (event.target === event.currentTarget) setEditing(undefined);
            }}
          >
            <div
              className="marker-palette"
              ref={palette}
              role="dialog"
              aria-modal="true"
              aria-label="マーカーの色"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="marker-palette-title">
                <span>マーカーの色</span>
                <button
                  type="button"
                  aria-label="マーカーの色選択を閉じる"
                  onClick={() => setEditing(undefined)}
                >
                  閉じる
                </button>
              </div>
              <div className="marker-color-options">
                {markerColors.map((color) => (
                  <button
                    type="button"
                    key={color}
                    aria-label={`${colorNames[color]}のマーカー`}
                    aria-pressed={
                      (chosen[`${segmentId}:${editing}`] ?? "yellow") === color
                    }
                    onClick={() => {
                      onMarkerColor(editing, color);
                      setEditing(undefined);
                    }}
                  >
                    <span
                      className={`marker-sample marker-${color}`}
                      aria-hidden="true"
                    />
                    {colorNames[color]}
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export default TextMarkup;
