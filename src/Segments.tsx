import { useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { Circle, CircleCheck } from "lucide-react";
import type { Answer, Segment, Style } from "./model";
import { TextMarkup } from "./TextMarkup";
import { markupPlainText, parseMarkup, type MarkupNode } from "./text-markup";
import { useSegmentVisibility, useStudyDisplay } from "./RevealContext";
import { hasAutoReadings } from "./auto-readings";
import "./answers.css";

const graphemes =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("ja", { granularity: "grapheme" })
    : null;
type Props = {
  segments: Segment[];
  answers: Answer[];
  allVisible: boolean;
  revealed: Set<string>;
  onToggle: (id: string) => void;
};

export function segmentStyle(style?: Style): CSSProperties {
  if (!style) return {};
  const fontSize =
    style.size === "small"
      ? "max(12px, .84em)"
      : style.size === "large"
        ? "1.16em"
        : undefined;
  const indent =
    typeof style.indent === "number"
      ? `${Math.max(0, Math.min(10, style.indent))}em`
      : typeof style.indent === "string" &&
          /^\d+(\.\d+)?(em|px|rem)$/.test(style.indent)
        ? style.indent
        : undefined;
  return {
    fontSize,
    fontWeight: style.bold ? 700 : undefined,
    textDecoration: style.underline ? "underline" : undefined,
    marginInlineStart: indent,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  };
}

function Markup({
  text,
  id,
  interactive = true,
  autoReadings = false,
}: {
  text: string;
  id: string;
  interactive?: boolean;
  autoReadings?: boolean;
}) {
  const { study, onStudyChange } = useStudyDisplay();
  return (
    <TextMarkup
      text={text}
      segmentId={id}
      autoReadings={autoReadings}
      markerColors={study?.markerColors}
      onMarkerColor={
        interactive && onStudyChange
          ? (index, color) =>
              onStudyChange({
                markerColors: {
                  ...study?.markerColors,
                  [`${id}:${index}`]: color,
                },
              })
          : undefined
      }
    />
  );
}

/** Marker controls stay outside the native reveal button, so keyboard users
 * never encounter a focusable child inside a button or hidden answer reserve. */
function FormatControls({
  text,
  id,
  visible,
}: {
  text: string;
  id: string;
  visible: boolean;
}) {
  const context = useStudyDisplay();
  const count = useMemo(() => {
    if (!text.includes("**")) return 0;
    function countMarkers(nodes: MarkupNode[]): number {
      return nodes.reduce(
        (total, node) =>
          total +
          (node.type === "marker" ? 1 : 0) +
          (node.type === "marker" || node.type === "bold"
            ? countMarkers(node.children)
            : 0),
        0,
      );
    }
    return countMarkers(parseMarkup(text));
  }, [text]);
  if (!count || !context.onStudyChange) return null;
  const controls = Array.from(
    { length: count },
    (_, index) => `**色${index + 1}**`,
  ).join(" ");
  return (
    <span
      className="format-controls"
      aria-hidden={!visible}
      style={{ visibility: visible ? "visible" : "hidden" }}
    >
      <TextMarkup
        text={controls}
        segmentId={id}
        markerColors={context.study?.markerColors}
        onMarkerColor={
          visible
            ? (index, color) =>
                context.onStudyChange?.({
                  markerColors: {
                    ...context.study?.markerColors,
                    [`${id}:${index}`]: color,
                  },
                })
            : undefined
        }
      />
    </span>
  );
}

function Blank({
  segment,
  answer,
  open,
  allVisible,
  onToggle,
}: {
  segment: Segment;
  answer?: Answer;
  open: boolean;
  allVisible: boolean;
  onToggle: () => void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const { visible, toggle, forced, toggleForced, bulk, known, context } =
    useSegmentVisibility(
      anchor,
      segment.id,
      "blanks",
      open,
      allVisible,
      onToggle,
    );
  const reserve = answer?.fill_text?.trim()
    ? answer.fill_text
    : answer?.text?.trim()
      ? answer.text
      : "解答未登録";
  const plainAnswer = markupPlainText(reserve);
  const hasReading = hasAutoReadings(segment.id, reserve) || /\{[^{}|]+\|[^{}|]+\}/u.test(reserve);
  const stars = Math.max(0, Math.min(3, segment.stars ?? 0));
  const letters = useMemo(() => {
    if (hasReading || /[\*{}]/.test(reserve)) return null;
    const parts: string[] = [];
    const characters = graphemes
      ? graphemes.segment(reserve)
      : reserve.replace(/\r\n/g, "\n");
    for (const part of characters) {
      if (parts.length === 36) return null;
      parts.push(typeof part === "string" ? part : part.segment);
    }
    return parts;
  }, [reserve, hasReading]);
  return (
    <span
      className={`blank-wrap ${known ? "is-known" : ""}`}
      style={{
        display: "inline-flex",
        maxWidth: "100%",
        verticalAlign: "baseline",
      }}
      data-blank-id={segment.id}
    >
      <span className="blank-slot">
        <button
          ref={anchor}
          type="button"
          className={`blank inline-answer ${bulk ? "bulk-visible" : ""} ${visible ? "is-open is-revealed" : ""} ${forced ? "force-hidden" : ""} ${hasReading ? "has-reading" : ""}`}
          data-revealed={visible}
          aria-label={
            known
              ? `解答：${plainAnswer}。○付きのため常時表示`
              : visible
                ? `解答：${plainAnswer}。タップして隠す`
                : `空欄の解答を表示、重要度${stars}`
          }
          aria-description={
            visible && answer?.text?.trim() && answer.text !== reserve
              ? `解答全文：${markupPlainText(answer.text)}`
              : undefined
          }
          aria-expanded={visible}
          aria-disabled={known || undefined}
          onClick={toggle}
          onContextMenu={(event) => {
            if (context.onStudyChange) {
              event.preventDefault();
              toggleForced();
            }
          }}
          style={{
            ...segmentStyle(segment.style),
            maxWidth: "100%",
            position: "relative",
            verticalAlign: "baseline",
          }}
        >
          <span
            className="blank-reserve"
            aria-hidden="true"
            style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
          >
            {letters ? (
              letters.map((letter, index) =>
                /[\r\n]/.test(letter) ? (
                  <br key={index} />
                ) : (
                  <span
                    className="blank-letter"
                    key={index}
                    style={
                      { "--letter-index": Math.min(index, 12) } as CSSProperties
                    }
                  >
                    {letter}
                  </span>
                ),
              )
            ) : (
              <span className="blank-letter blank-run">
                <Markup text={reserve} id={segment.id} interactive={false} autoReadings />
              </span>
            )}
          </span>
          <span
            className="blank-stars"
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {"★".repeat(stars) || "…"}
          </span>
        </button>
        <span className="blank-importance" aria-label={`空欄の重要度 ${stars}`}>
          ★{stars}
        </span>
      </span>
      {context.onStudyChange && (
        <button
          type="button"
          className="blank-known"
          aria-label={known ? "この空欄の○を外す" : "この空欄に○を付ける"}
          aria-pressed={known}
          onClick={() => {
            if (!known && open) onToggle();
            context.onStudyChange?.({
              knownBlanks: {
                ...context.study?.knownBlanks,
                [segment.id]: !known,
              },
            });
          }}
        >
          {known ? (
            <CircleCheck size={22} aria-hidden="true" />
          ) : (
            <Circle size={17} aria-hidden="true" />
          )}
        </button>
      )}
      <FormatControls text={reserve} id={segment.id} visible={visible} />
    </span>
  );
}

function Red({
  segment,
  open,
  allVisible,
  onToggle,
}: {
  segment: Segment;
  open: boolean;
  allVisible: boolean;
  onToggle: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const { visible, toggle, forced, toggleForced, context } =
    useSegmentVisibility(ref, segment.id, "red", open, allVisible, onToggle);
  return (
    <span className="red-wrap">
      <button
        ref={ref}
        type="button"
        className={`red-segment ${visible ? "revealed" : "masked"} ${forced ? "force-hidden" : ""}`}
        data-segment-id={segment.id}
        style={{
          ...segmentStyle(segment.style),
          color: visible ? "var(--red, #a53636)" : "transparent",
        }}
        aria-label={
          visible
            ? `${markupPlainText(segment.text ?? "")}を隠す`
            : "赤字を表示"
        }
        aria-pressed={visible}
        onClick={toggle}
        onContextMenu={(event) => {
          if (context.onStudyChange) {
            event.preventDefault();
            toggleForced();
          }
        }}
      >
        <span aria-hidden={!visible}>
          <Markup
            text={segment.text ?? ""}
            id={segment.id}
            interactive={false}
            autoReadings
          />
        </span>
      </button>
      <FormatControls
        text={segment.text ?? ""}
        id={segment.id}
        visible={visible}
      />
    </span>
  );
}

export function Segments({
  segments,
  answers,
  allVisible,
  revealed,
  onToggle,
}: Props) {
  return (
    <>
      {segments.map((segment) => {
        if (segment.type === "blank") {
          const answer = answers.find(
            (candidate) =>
              candidate.id === segment.answer_id &&
              candidate.blank_id === segment.id,
          );
          return (
            <Blank
              key={segment.id}
              segment={segment}
              answer={answer}
              open={revealed.has(segment.id)}
              allVisible={allVisible}
              onToggle={() => onToggle(segment.id)}
            />
          );
        }
        if (segment.type === "line_break" || segment.type === "break")
          return <br key={segment.id} />;
        if (segment.type === "red_text" || segment.style?.color === "red")
          return (
            <Red
              key={segment.id}
              segment={segment}
              open={revealed.has(segment.id)}
              allVisible={allVisible}
              onToggle={() => onToggle(segment.id)}
            />
          );
        return (
          <span key={segment.id} style={segmentStyle(segment.style)}>
            <Markup text={segment.text ?? ""} id={segment.id} />
          </span>
        );
      })}
    </>
  );
}
