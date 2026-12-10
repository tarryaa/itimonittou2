import type { Dataset } from "./model";
import corrections from "./material-corrections.json" with { type: "json" };

type RecordChange<T> = { before: T | null; after: T };

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) &&
      a.length === b.length && a.every((value, index) => equal(value, b[index]));
  }
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && equal(left[key], right[key]));
}

function revise<T extends { id: string }>(records: T[], changes: RecordChange<T>[]) {
  const byId = new Map(records.map((record) => [record.id, record]));
  let changed = false;
  for (const { before, after } of changes) {
    if (!equal(byId.get(after.id) ?? null, before)) continue;
    byId.set(after.id, structuredClone(after));
    changed = true;
  }
  return changed ? [...byId.values()] : records;
}

/** Apply reviewed replacements only to the source edition they were checked against. */
export function applyMaterialCorrections(dataset: Dataset): Dataset {
  if (dataset.dataset_id !== corrections.dataset_id) return dataset;
  const { changes } = corrections;
  const sourceQuestions = new Map(dataset.questions.map((q) => [q.id, q]));
  const sourceAnswers = new Map(dataset.answers.map((a) => [a.id, a]));
  const sourcePages = new Set(dataset.pages.map((p) => p.id));
  const eligible = new Set<string>();
  const reviewedQuestions: RecordChange<Dataset["questions"][number]>[] = changes.questions;
  for (const { before, after } of reviewedQuestions) {
    const existing = sourceQuestions.get(after.id) ?? null;
    if (before === null && (!sourcePages.has(after.page_id) ||
      (after.parent_id && !sourceQuestions.has(after.parent_id)))) continue;
    if (equal(existing, before) || equal(existing, after)) eligible.add(after.id);
  }
  for (const { before, after } of changes.answers) {
    const existing = sourceAnswers.get(after.id) ?? null;
    if (!equal(existing, before) && !equal(existing, after)) {
      eligible.delete(after.question_id);
    }
  }
  const questions = revise(dataset.questions,
    reviewedQuestions.filter(({ after }) => eligible.has(after.id)),
  );
  const answers = revise(dataset.answers,
    changes.answers.filter(({ after }) => eligible.has(after.question_id)),
  );
  const addedByPage = new Map<string, string[]>();
  for (const { before, after } of reviewedQuestions) {
    if (before !== null || !eligible.has(after.id)) continue;
    const pending = addedByPage.get(after.page_id) ?? [];
    pending.push(after.id);
    addedByPage.set(after.page_id, pending);
  }
  let pages = dataset.pages;
  for (const [pageId, added] of addedByPage) {
    const index = pages.findIndex((page) => page.id === pageId);
    const page = pages[index];
    const missing = added.filter((id) => !page.question_ids.includes(id));
    if (!missing.length) continue;
    if (pages === dataset.pages) pages = [...pages];
    pages[index] = { ...page, question_ids: [...page.question_ids, ...missing] };
  }
  const originalTables = dataset.tables ?? [];
  const retired: Readonly<Record<string, string>> = corrections.retiredMarginIllustrations;
  const sourceTables = originalTables.some((table) =>
    table.illustration && retired[table.id] === table.illustration.asset
  ) ? originalTables.filter((table) =>
    !table.illustration || retired[table.id] !== table.illustration.asset
  ) : originalTables;
  const tables = revise(sourceTables,
    changes.tables.filter(({ after }) => eligible.has(after.related_question_id)),
  );
  return questions === dataset.questions && answers === dataset.answers &&
    pages === dataset.pages && tables === originalTables
    ? dataset
    : { ...dataset, pages, questions, answers, tables };
}
