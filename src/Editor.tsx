import { useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import Sheet from "./Sheet";
import TextMarkup, { markerColorNames, PassageFormatting } from "./TextMarkup";
import { markerColors, markupPlainText, parseMarkup, type MarkupNode } from "./text-markup";
import {
  command,
  compileEditorText,
  createEditorText,
  escape,
  isRed,
  readCommands,
  unescape,
  type Kind,
} from "./editor-text";
import type { Answer, Note, Question, Segment } from "./model";
import { SupplementalImageEditor } from "./SupplementalImages";
import "./editor-text.css";

type Props = {
  question: Question;
  answers: Answer[];
  original: Question;
  originalAnswers: Answer[];
  markerChoices: Record<string, string>;
  onSave: (question: Question, answers: Answer[], markerChanges: Record<string, string>) => Promise<void>;
  onClose: () => void;
};

function originalText(segments: Segment[], answers: Answer[]) {
  return segments
    .map((segment) => {
      if (segment.type === "blank") {
        return `［${answers.find((answer) => answer.id === segment.answer_id)?.text ?? "解答なし"}］`;
      }
      if (segment.type === "break" || segment.type === "line_break")
        return "\n";
      return segment.text ?? "";
    })
    .join("");
}

function markerOptions(segments: Segment[], answers: Answer[]) {
  const options = new Map<string, { key: string; text: string }>();
  const label = (text: string) => text.length > 24 ? `${text.slice(0, 24)}…` : text;
  for (const segment of segments) {
    const answer = answers.find((answer) => answer.id === segment.answer_id);
    const text = answer?.fill_text ?? answer?.text ?? segment.text ?? "";
    for (const format of segment.passageFormatting ?? []) {
      if (format.type !== "marker") continue;
      const key = `${format.id}:0`;
      const previous = options.get(key);
      options.set(key, { key, text: label((previous?.text ?? "") + markupPlainText(text)) });
    }
    function visit(nodes: MarkupNode[]) {
      for (const node of nodes) {
        if (node.type === "marker") {
          const key = `${segment.id}:${node.index}`;
          const content = (parts: MarkupNode[]): string => parts.map((part) =>
            part.type === "text" || part.type === "ruby" ? part.text : content(part.children)).join("");
          options.set(key, { key, text: label(content(node.children)) });
        }
        if (node.type === "marker" || node.type === "bold") visit(node.children);
      }
    }
    visit(parseMarkup(text));
  }
  return [...options.values()];
}

export default function Editor({
  question,
  answers,
  original,
  originalAnswers,
  markerChoices,
  onSave,
  onClose,
}: Props) {
  const [source] = useState(() => createEditorText(question, answers));
  const [fields, setFields] = useState(() =>
    Object.fromEntries(
      [...source.blocks].map(([id, block]) => [id, block.text]),
    ),
  );
  const [notes, setNotes] = useState(question.notes);
  const [images, setImages] = useState(question.supplementalImages ?? []);
  const [imageLoading, setImageLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importance, setImportance] = useState(question.importance_stars);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [readings, setReadings] = useState<Record<string, string>>({});
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  const [fullAnswers, setFullAnswers] = useState<Record<number, string>>({});
  const [markerChanges, setMarkerChanges] = useState<Record<string, string>>({});
  const [draftId] = useState(() => crypto.randomUUID());
  const colors = { ...markerChoices, ...markerChanges };
  const uid = (kind: string) => `${question.id}-${kind}-${crypto.randomUUID()}`;
  const blocks = useMemo(
    () => [
      { key: source.body, text: fields[source.body] ?? "", note: undefined },
      ...notes.map((note) => ({
        key: note.id,
        text: fields[note.id] ?? "",
        note,
      })),
    ],
    [fields, notes, source.body],
  );

  const compile = () => {
    let index = 0;
    return compileEditorText(source, blocks, question,
      (kind) => `${question.id}-${kind}-${draftId}-${index++}`, fullAnswers);
  };
  const preview = useMemo(() => {
    try {
      return compile();
    } catch {
      return undefined;
    }
  }, [source, blocks, question, draftId, fullAnswers]);

  function setText(id: string, text: string) {
    setFields((current) => ({ ...current, [id]: text }));
    setDirty(true);
    setError("");
  }

  function focusField(id: string, start?: number, end?: number) {
    requestAnimationFrame(() => {
      const field = inputs.current.get(id);
      field?.scrollIntoView({ block: "nearest" });
      field?.focus();
      if (field && start !== undefined)
        field.setSelectionRange(start, end ?? start);
    });
  }

  function addNote() {
    const id = uid("n");
    setNotes((current) => [
      ...current,
      {
        id,
        marker: "※",
        style: { size: "small" },
        order: (current.at(-1)?.order ?? 0) + 1,
        segments: [],
      },
    ]);
    setText(id, "");
    focusField(id, 0);
  }

  function editSelection(
    id: string,
    action: Kind | "plain" | "bold" | "marker" | "ruby",
  ) {
    const field = inputs.current.get(id);
    if (!field) return;
    const text = fields[id] ?? "";
    let start = field.selectionStart;
    let end = field.selectionEnd;
    let tokens;
    try {
      tokens = readCommands(text);
    } catch (problem) {
      setError((problem as Error).message);
      return;
    }
    const selected = tokens.find(
      (token) =>
        token.kind &&
        (start === end
          ? start > token.start && start < token.end
          : start >= token.start && end <= token.end),
    );
    const convert =
      action === "空" ||
      action === "赤" ||
      action === "書" ||
      action === "plain";
    const emphasis = action === "bold" || action === "marker";
    if (emphasis && start !== end) {
      for (const token of tokens) {
        if (!token.kind || start >= token.end || end <= token.start) continue;
        const bodyStart = token.start + text.slice(token.start, token.end).search(/[:：]/) + 1;
        if (start >= bodyStart && end <= token.end - 1) continue;
        start = Math.min(start, token.start);
        end = Math.max(end, token.end);
      }
    } else if (convert && selected) {
      start = selected.start;
      end = selected.end;
    } else if (
      tokens.some(
        (token) =>
          token.kind &&
          start < token.end &&
          end > token.start &&
          (start <
            token.start +
              (text.slice(token.start, token.end).search(/[:：]/) + 1) ||
            end > token.end - 1),
      )
    ) {
      setError(
        "記号の内側の文字を選択してください。種類を変えるときは、記号の内側にカーソルを置けます。",
      );
      return;
    }
    if (start === end && action !== "空" && action !== "赤") {
      setError("入力欄で変更したい文字を選択してください。");
      return;
    }
    const value =
      convert && selected ? selected.text : unescape(text.slice(start, end));
    let replacement: string;
    let caret: number | undefined;
    if (convert) {
      // Keep the reference for converted spans, including red → blank → red.
      const kind =
        action === "plain" && selected?.ref !== undefined ? "書" : action;
      replacement =
        kind === "plain"
          ? escape(value)
          : command(kind, value, selected?.ref, selected?.stars ?? 0);
      if (start === end) caret = start + replacement.length - 1;
    } else {
      const reading = readings[id]?.trim();
      if (
        action === "ruby" &&
        (!reading || /[{}|\r\n]/.test(value + reading))
      ) {
        setError(
          "ふりがなを入力し、記号や改行を含まない文字を選択してください。",
        );
        return;
      }
      const raw = text.slice(start, end);
      replacement = action === "ruby" ? escape(`{${value}|${reading}}`)
        : action === "bold" ? `*${raw}*` : `**${raw}**`;
    }
    setText(id, text.slice(0, start) + replacement + text.slice(end));
    focusField(id, caret ?? start, caret ?? start + replacement.length);
  }

  function changeAnswer(ref: number, value: string) {
    setFullAnswers((current) => ({ ...current, [ref]: value }));
    setDirty(true);
  }

  function changeFill(id: string, start: number, end: number, value: string) {
    const text = fields[id] ?? "";
    const token = readCommands(text).find(
      (token) => token.start === start && token.end === end,
    );
    if (!token) return;
    setText(
      id,
      text.slice(0, start) +
        command("空", value, token.ref, token.stars) +
        text.slice(end),
    );
  }

  async function save() {
    if (saving || imageLoading) return;
    setError("");
    setSaving(true);
    try {
      const { parsedBlocks, answers: nextAnswers } = compile();
      if (!parsedBlocks[0].length || !fields[source.body]?.trim()) {
        setError("問題文を入力してください。");
        return;
      }
      await onSave(
        {
          ...question,
          importance_stars: importance,
          segments: parsedBlocks[0],
          notes: notes.map((note, index) => ({
            ...note,
            segments: parsedBlocks[index + 1],
          })),
          ...(images.length || question.supplementalImages ? { supplementalImages: images } : {}),
          answer_ids: nextAnswers.map((answer) => answer.id),
        },
        nextAnswers,
        Object.fromEntries(parsedBlocks.flatMap((segments) => markerOptions(segments, nextAnswers))
          .filter(({ key }) => Object.hasOwn(markerChanges, key))
          .map(({ key }) => [key, markerChanges[key]])),
      );
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function close() {
    if (saving) return;
    if ((!dirty && !imageLoading) || window.confirm("未保存の編集を破棄して閉じますか？"))
      onClose();
  }

  function renderBlock(id: string, label: string, rows: number, index: number) {
    const markers = preview ? markerOptions(preview.parsedBlocks[index], preview.answers) : [];
    return (
      <>
        <label className="editor-text-label">
          {label}
          <textarea
            ref={(field) => {
              if (field) inputs.current.set(id, field);
              else inputs.current.delete(id);
            }}
            rows={rows}
            value={fields[id] ?? ""}
            onChange={(event) => setText(id, event.target.value)}
          />
        </label>
        <div
          className="editor-command-bar"
          role="group"
          aria-label={`${label}の書式`}
        >
          {(
            [
              ["赤", "赤字に"],
              ["空", "空欄に"],
              ["plain", "黒字に"],
              ["bold", "太字"],
              ["marker", "マーカー"],
            ] as const
          ).map(([key, name]) => (
            <button
              type="button"
              key={key}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editSelection(id, key)}
            >
              {name}
            </button>
          ))}
        </div>
        <details className="editor-inline-options">
          <summary>ふりがな・プレビュー・マーカーの色</summary>
          <div className="ruby-tools">
            <label>
              ふりがな
              <input
                aria-label={`${label}のふりがな`}
                value={readings[id] ?? ""}
                placeholder="ひらがな"
                onChange={(event) =>
                  setReadings((current) => ({
                    ...current,
                    [id]: event.target.value,
                  }))
                }
              />
            </label>
            <button type="button" onClick={() => editSelection(id, "ruby")}>
              選択文字に付ける
            </button>
          </div>
          {preview ? (
            <div className="editor-preview">
              {preview.parsedBlocks[index]?.map((segment) => {
                if (segment.type === "line_break" || segment.type === "break")
                  return <br key={segment.id} />;
                const answer = preview.answers.find(
                  (answer) => answer.id === segment.answer_id,
                );
                return (
                  <PassageFormatting
                    key={segment.id}
                    formatting={segment.passageFormatting}
                    colors={colors}
                  >
                    <span
                      className={
                        segment.type === "blank"
                          ? "editor-preview-blank"
                          : isRed(segment)
                            ? "editor-preview-red"
                            : undefined
                      }
                    >
                      <TextMarkup
                        text={answer ? (answer.fill_text ?? answer.text) : (segment.text ?? "")}
                        segmentId={segment.id}
                        markerColors={colors}
                        autoReadings={Boolean(answer) || isRed(segment)}
                      />
                      {answer && <small>★{segment.stars ?? 0}</small>}
                    </span>
                  </PassageFormatting>
                );
              })}
            </div>
          ) : (
            <p className="muted">
              記号と空欄の解答を入力するとプレビューを表示します。
            </p>
          )}
          {markers.map(({ key, text }, number) => (
            <label className="editor-marker-color" key={key}>
              {label}のマーカー{number + 1}の色{`（${text}）`}
              <select value={colors[key] ?? "yellow"} onChange={(event) => {
                const color = event.currentTarget.value;
                setMarkerChanges((current) => ({ ...current, [key]: color }));
                setDirty(true);
              }}>
                {markerColors.map((color) => <option key={color} value={color}>{markerColorNames[color]}</option>)}
              </select>
            </label>
          ))}
        </details>
      </>
    );
  }

  return (
    <Sheet
      title={`問題 ${question.printed_number} を編集`}
      className="editor continuous-editor"
      onClose={close}
      closeLabel="編集を閉じる"
      bodyInert={saving}
      footer={
        <>
          {error && (
            <p className="error save-error" role="alert">
              {error}
            </p>
          )}
          <button type="button" onClick={close} disabled={saving}>
            キャンセル
          </button>
          <button type="button" className="primary" onClick={save} disabled={imageLoading || saving}>
            {saving ? "保存中…" : "変更を保存"}
          </button>
        </>
      }
    >
      <div className="editor-top-actions">
        <button type="button" onClick={addNote}>
          <Plus size={16} aria-hidden="true" />
          補足説明を追加
        </button>
        <details className="editor-syntax">
          <summary>記号の使い方</summary>
          <p>
            <code>【赤:用語】</code>で赤字、<code>【空★2:解答】</code>
            で空欄。★は0〜3で指定します。
          </p>
          <p>
            既存の <code>【空1★2:解答】</code>{" "}
            などの番号は、元の解答や〇印との対応に使います。移動するときは記号ごと移し、複製するときは番号を外してください。
          </p>
          <p>
            <code>*太字*</code>、<code>**マーカー**</code>、
            <code>{"{漢字|かんじ}"}</code>も使えます。
            太字とマーカーは <code>**前の文【赤:用語】【空★2:解答】後の文**</code> のように、赤字や空欄をまとめて囲めます。
          </p>
        </details>
      </div>
      {renderBlock(source.body, "問題文", 4, 0)}
      <SupplementalImageEditor
        images={images}
        onLoading={setImageLoading}
        onChange={(update) => {
          setImages(update);
          setDirty(true);
        }}
      />
      {notes.length > 0 && (
        <div className="editor-note-list">
          {notes.map((note, index) => (
            <section className="note-editor" key={note.id}>
              <div className="editor-note-actions">
                <label>
                  記号
                  <input
                    aria-label={`補足説明${index + 1}の記号`}
                    value={note.marker ?? ""}
                    onChange={(event) => {
                      setNotes((rows) =>
                        rows.map((row) =>
                          row.id === note.id
                            ? { ...row, marker: event.target.value }
                            : row,
                        ),
                      );
                      setDirty(true);
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    setNotes((rows) =>
                      rows.filter((row) => row.id !== note.id),
                    );
                    setDirty(true);
                  }}
                >
                  補足を削除
                </button>
              </div>
              {renderBlock(note.id, `補足説明 ${index + 1}`, 3, index + 1)}
            </section>
          ))}
        </div>
      )}
      <details
        className="editor-details"
        onToggle={(event) => setAdvanced(event.currentTarget.open)}
      >
        <summary>問題の重要度・空欄の詳細</summary>
        <label>
          問題の重要度
          <select
            value={importance ?? ""}
            onChange={(event) => {
              setImportance(
                event.target.value === "" ? null : Number(event.target.value),
              );
              setDirty(true);
            }}
          >
            <option value="">未設定</option>
            {[0, 1, 2, 3].map((value) => (
              <option key={value} value={value}>
                ★{value}
              </option>
            ))}
          </select>
        </label>
        {advanced &&
          blocks.flatMap((block) => {
            try {
              return readCommands(block.text)
                .filter((token) => token.kind === "空")
                .map((token) => {
                  const answer =
                    token.ref === undefined
                      ? undefined
                      : source.references.get(token.ref)?.answer;
                  return (
                    <fieldset
                      className="editor-answer-details"
                      key={`${block.key}-${token.ref ?? token.start}`}
                    >
                      <legend>
                        空欄{token.ref ?? "（追加）"} · ★{token.stars ?? 0}
                      </legend>
                      <label>
                        空欄に入る文字
                        <textarea
                          rows={2}
                          value={token.text}
                          onChange={(event) =>
                            changeFill(
                              block.key,
                              token.start,
                              token.end,
                              event.target.value,
                            )
                          }
                        />
                      </label>
                      {answer && token.ref !== undefined && (
                        <label>
                          解答（原書の解答表記）
                          <textarea
                            rows={2}
                            value={fullAnswers[token.ref] ?? answer.text}
                            onChange={(event) =>
                              changeAnswer(token.ref!, event.target.value)
                            }
                          />
                        </label>
                      )}
                    </fieldset>
                  );
                });
            } catch {
              return [];
            }
          })}
      </details>
      <details className="original">
        <summary>原文と元の解答を確認</summary>
        <p>{originalText(original.segments, originalAnswers)}</p>
        {original.notes.map((note) => (
          <p key={note.id}>
            {note.marker} {originalText(note.segments, originalAnswers)}
          </p>
        ))}
      </details>
    </Sheet>
  );
}
