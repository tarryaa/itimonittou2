import type { Answer, Dataset, PageExtra, SourceTable } from "./model";
import corrections from "./material-corrections.json" with { type: "json" };

type RecordChange<T> = { before: T | null; after: T };
type RecordRemoval<T> = { before: T; after: null };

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

function revise<T extends { id: string }>(
  records: T[],
  changes: (RecordChange<T> | RecordRemoval<T>)[],
) {
  const byId = new Map(records.map((record) => [record.id, record]));
  let changed = false;
  for (const change of changes) {
    const id = (change.after ?? change.before)?.id;
    if (!id || !equal(byId.get(id) ?? null, change.before)) continue;
    // An unchanged question can serve as a guard for answer-only corrections.
    if (equal(change.before, change.after)) continue;
    if (change.after) byId.set(id, structuredClone(change.after));
    else byId.delete(id);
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
  const reviewedAnswers: (RecordChange<Answer> | RecordRemoval<Answer>)[] = changes.answers;
  for (const { before, after } of reviewedQuestions) {
    const existing = sourceQuestions.get(after.id) ?? null;
    if (!sourcePages.has(after.page_id) ||
      (after.parent_id && !sourceQuestions.has(after.parent_id))) continue;
    if (equal(existing, before) || equal(existing, after)) eligible.add(after.id);
  }
  for (const change of reviewedAnswers) {
    const { before, after } = change;
    const identity = change.after === null ? change.before : change.after;
    const existing = sourceAnswers.get(identity.id) ?? null;
    if (!equal(existing, before) && !equal(existing, after)) {
      eligible.delete(identity.question_id);
    }
  }
  const questions = revise(dataset.questions,
    reviewedQuestions.filter(({ after }) => eligible.has(after.id)),
  );
  const answers = revise<Answer>(dataset.answers,
    reviewedAnswers.filter((change) =>
      eligible.has((change.after === null ? change.before : change.after).question_id),
    ),
  );
  const addedByPage = new Map<string, string[]>();
  const removedByPage = new Map<string, Set<string>>();
  for (const { before, after } of reviewedQuestions) {
    if (before?.page_id === after.page_id || !eligible.has(after.id)) continue;
    const pending = addedByPage.get(after.page_id) ?? [];
    pending.push(after.id);
    addedByPage.set(after.page_id, pending);
    if (before) {
      const removed = removedByPage.get(before.page_id) ?? new Set<string>();
      removed.add(after.id);
      removedByPage.set(before.page_id, removed);
    }
  }
  let pages = dataset.pages;
  for (const pageId of new Set([...addedByPage.keys(), ...removedByPage.keys()])) {
    const index = pages.findIndex((page) => page.id === pageId);
    if (index === -1) continue;
    const page = pages[index];
    const removed = removedByPage.get(pageId);
    const retained = removed ? page.question_ids.filter((id) => !removed.has(id)) : page.question_ids;
    const added = (addedByPage.get(pageId) ?? []).filter((id) => !retained.includes(id));
    if (!added.length && retained.length === page.question_ids.length) continue;
    if (pages === dataset.pages) pages = [...pages];
    pages[index] = { ...page, question_ids: [...retained, ...added] };
  }
  const originalTables = dataset.tables ?? [];
  const retired: Readonly<Record<string, string>> = corrections.retiredMarginIllustrations;
  const sourceTables = originalTables.some((table) =>
    table.illustration && retired[table.id] === table.illustration.asset
  ) ? originalTables.filter((table) =>
    !table.illustration || retired[table.id] !== table.illustration.asset
  ) : originalTables;
  // JSON imports widen the checked diagram building kinds to string.
  const reviewedTables = changes.tables as (RecordChange<SourceTable> | RecordRemoval<SourceTable>)[];
  const tables = revise<SourceTable>(sourceTables,
    reviewedTables.filter((change) => {
      const table = change.after ?? change.before;
      return !!table?.related_question_id && eligible.has(table.related_question_id) &&
        sourcePages.has(table.page_id);
    }),
  );
  const originalExtras = dataset.page_extras ?? [];
  const extraChanges: (RecordChange<PageExtra> | RecordRemoval<PageExtra>)[] = changes.page_extras;
  const extras = revise(originalExtras, extraChanges.filter((change) =>
    sourcePages.has((change.after === null ? change.before : change.after).page_id),
  ));
  return questions === dataset.questions && answers === dataset.answers &&
    pages === dataset.pages && tables === originalTables && extras === originalExtras
    ? dataset
    : { ...dataset, pages, questions, answers, tables, page_extras: extras };
}
