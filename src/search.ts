import type { Segment, StudyQuestion } from "./model";
import type { UserState } from "./store";
import { markupPlainText } from "./text-markup";
import { chapterLabel } from "./dataset";

// Use the base spelling of ruby, including markup pasted from the editor.
export function searchableText(text: string): string {
  return markupPlainText(text.normalize("NFKC").replace(/【[赤空書改]\d*(?:★[0-3])?:/gu, ""))
    .replace(/[【】{}|*]/gu, "").replace(/\s+/gu, " ").trim();
}

export function searchTerms(query: string): string[] {
  return [...new Set(searchableText(query).toLowerCase().split(" ").filter(Boolean))];
}

// Only collect visible table labels and cells, never IDs, coordinates or sources.
function tableText(value: unknown): string[] {
  if (typeof value === "string" || typeof value === "number") return [String(value)];
  if (Array.isArray(value)) return value.flatMap(tableText);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) => {
    if (key === "parts") return [tableText(item).join("")];
    return /^(heading|title|columns|column_groups|rows|cells|items|labels|features|note|answer|label|text|summary|diagram|panels|legend|tree|root|children|temple_plans|buildings|city_plan|markers|suffix|hint|alt|illustration|\d+)$/.test(key)
      ? tableText(item) : [];
  });
}

type SearchState = Pick<UserState, "edits" | "tags">;
export function indexQuestion(item: StudyQuestion, state: SearchState) {
  const edit = state.edits[item.id];
  const q = edit?.question ?? item.source;
  const answers = edit?.answers ?? item.answers;
  const fills = new Map(answers.map(a => [a.id, a.fill_text?.trim() ? a.fill_text : a.text]));
  const passage = (segments: Segment[]) => segments.map(s =>
    s.type === "blank" ? fills.get(s.answer_id!) ?? s.text : s.text,
  ).join("");
  const fields: { label: string; text: string; key: string }[] = [];
  function add(label: string, value?: string) {
    if (!value) return;
    const text = searchableText(value);
    if (text) fields.push({ label, text, key: text.toLowerCase() });
  }
  add("問題", passage(q.segments));
  for (const note of q.notes) add("補足", passage(note.segments));
  for (const answer of answers) {
    add("解答", answer.text);
    if (answer.fill_text !== answer.text) add("解答", answer.fill_text);
  }
  for (const extra of item.extras) {
    add("補足", extra.heading ?? extra.title);
    add("補足", extra.summary);
    if (typeof extra.note === "string") add("補足", extra.note);
    if (extra.segments) add("補足", passage(extra.segments));
  }
  for (const table of item.tables) add("図表", tableText(table).join(" ・ "));
  for (const image of q.supplementalImages ?? []) add("図", image.title);
  for (const tag of state.tags[item.id] ?? []) add("タグ", tag);
  if (Array.isArray(q.tags)) for (const tag of q.tags) if (typeof tag === "string") add("タグ", tag);
  add("章", [item.era, chapterLabel(item), item.chapter, item.section === item.chapter ? "" : item.section].join(" "));
  add("ページ", "p." + item.pageNumber);
  return { item, fields };
}

export type SearchEntry = ReturnType<typeof indexQuestion>;
export function matchesSearch(entry: SearchEntry, terms: string[]) {
  return terms.every(term => entry.fields.some(field => field.key.includes(term)));
}
