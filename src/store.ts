import { openDB, type IDBPDatabase } from "idb";
import type { Answer, Dataset, Question } from "./model";
import { parseDataset, validateDataset } from "./dataset";
import { defaultFilters, type Filters } from "./filters";
import { isAccentColor, type AccentColor } from "./theme";
export type { AccentColor } from "./theme";

export interface Mistake {
  id: string;
  questionId: string;
  at: string;
  sessionId: string;
}
export interface Session {
  id: string;
  startedAt: string;
  endedAt?: string;
  viewed: string[];
}
export interface QuestionEdit {
  question: Question;
  answers: Answer[];
}
export interface Position {
  id: string;
  offset: number;
}
export type AppTheme = "classic" | "aqua-dark" | "aqua-light";
export type ReadingFont = "mixed" | "gothic";
export const DEFAULT_COMPLETED_DIMMING = 65;
export const DEFAULT_READING_FONT_SIZE = 15;
export const AUTO_SCROLL_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
export type AutoScrollSpeed = (typeof AUTO_SCROLL_SPEEDS)[number];
export type RevealMode = "tap" | "show" | "line";
export interface RevealSettings {
  red: RevealMode;
  blanks: RevealMode;
  line: number;
}
export interface StudyState {
  chapterStars?: Record<number, number>;
  hidden: Record<string, "paused" | "mastered">;
  knownBlanks: Record<string, boolean>;
  forceHidden: Record<string, boolean>;
  markerColors: Record<string, string>;
}
export function emptyStudy(): StudyState {
  return { hidden: {}, knownBlanks: {}, forceHidden: {}, markerColors: {} };
}
export interface UserState {
  mistakes: Mistake[];
  flags: Record<string, boolean>;
  tags: Record<string, string[]>;
  sessions: Session[];
  filters: Filters;
  position?: Position;
  settings: {
    fontSize: number;
    readingFont?: ReadingFont;
    completedDimming?: number;
    autoScrollSpeed?: AutoScrollSpeed;
    theme?: AppTheme;
    reveal?: RevealSettings;
    accent?: AccentColor;
  };
  edits: Record<string, QuestionEdit>;
  study?: StudyState;
  searchReturn?: { position: Position; filters: Filters };
}
export interface AppData {
  dataset: Dataset;
  state: UserState;
}
export const DB_NAME = "itimonittou-learning";
export const DB_VERSION = 2;
export const BACKUP_FORMAT = "itimonittou-backup";
export const BACKUP_VERSION = 1;
export const EMERGENCY_JOURNAL_KEY = "itimonittou-pending-state-v1";

export type StateSlice = "edits" | "learning" | "preferences";
export const EMERGENCY_SLICE_KEYS: Record<StateSlice, string> = {
  edits: "itimonittou-pending-edits-v2",
  learning: "itimonittou-pending-learning-v2",
  preferences: "itimonittou-pending-preferences-v2",
};
const stateSlices: StateSlice[] = ["edits", "learning", "preferences"];
export interface SaveOptions {
  changed: StateSlice[];
  discardFailedWrite?: boolean;
}

function readJournal(key: string): string | undefined {
  try {
    return typeof localStorage === "undefined"
      ? undefined
      : (localStorage.getItem(key) ?? undefined);
  } catch {
    return;
  }
}
function clearJournal(key: string, journal: string | undefined): void {
  if (!journal) return;
  try {
    // Only this revision can be removed. A newer synchronous save may be waiting.
    if (localStorage.getItem(key) === journal) localStorage.removeItem(key);
  } catch {
    /* An already committed copy can safely be replayed at startup. */
  }
}
function writeJournal(slice: StateSlice, value: unknown): string | undefined {
  try {
    if (typeof localStorage === "undefined") return;
    const journal = JSON.stringify({
      format: "itimonittou-pending-slice",
      version: 2,
      revision: `${Date.now()}-${Math.random()}`,
      slice,
      value,
    });
    localStorage.setItem(EMERGENCY_SLICE_KEYS[slice], journal);
    return journal;
  } catch {
    return; /* The IndexedDB write still proceeds if quota is unavailable. */
  }
}
function sliceValue(state: UserState, slice: StateSlice): unknown {
  if (slice === "edits") return state.edits;
  if (slice === "learning")
    return {
      mistakes: state.mistakes,
      sessions: state.sessions,
      flags: state.flags,
      tags: state.tags,
      ...(state.study !== undefined ? { study: state.study } : {}),
    };
  return {
    filters: state.filters,
    position: state.position,
    settings: state.settings,
    searchReturn: state.searchReturn,
    // This bounded copy protects newly viewed questions without rewriting mistakes.
    sessionProgress: state.sessions.length
      ? {
          id: state.sessions[state.sessions.length - 1].id,
          viewed: state.sessions[state.sessions.length - 1].viewed,
        }
      : undefined,
  };
}
function applyPreferences(
  state: UserState,
  value: unknown,
  questionIds?: Set<string>,
): UserState {
  check(object(value), "保存設定の形式が不正です。");
  const next: UserState = {
    ...state,
    filters: value.filters ?? state.filters,
    settings: value.settings
      ? { theme: "classic", ...value.settings }
      : state.settings,
    ...(Object.hasOwn(value, "position") ? { position: value.position } : {}),
    ...(Object.hasOwn(value, "searchReturn")
      ? { searchReturn: value.searchReturn }
      : {}),
  };
  const progress = value.sessionProgress;
  if (progress !== undefined) {
    check(
      object(progress) &&
        typeof progress.id === "string" &&
        Array.isArray(progress.viewed) &&
        progress.viewed.every(
          (id: unknown) =>
            typeof id === "string" && (!questionIds || questionIds.has(id)),
        ),
      "閲覧履歴の形式または問題IDが不正です。",
    );
    check(
      next.sessions.some((session) => session.id === progress.id),
      "閲覧履歴のセッションがありません。",
    );
    next.sessions = next.sessions.map((session) =>
      session.id === progress.id
        ? {
            ...session,
            viewed: [...new Set([...session.viewed, ...progress.viewed])],
          }
        : session,
    );
  }
  return next;
}
function applySlice(
  state: UserState,
  slice: StateSlice,
  value: unknown,
): UserState {
  if (slice === "edits")
    return { ...state, edits: value as UserState["edits"] };
  if (slice === "preferences") return applyPreferences(state, value);
  return { ...state, ...(value as object) };
}

export function emptyState(): UserState {
  return {
    mistakes: [],
    flags: {},
    tags: {},
    sessions: [],
    filters: { ...defaultFilters },
    settings: { fontSize: DEFAULT_READING_FONT_SIZE, theme: "classic" },
    edits: {},
  };
}

let dbPromise: Promise<IDBPDatabase> | undefined;
function database() {
  dbPromise ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      // All upgrades are additive. Existing originals, overlays, and records survive.
      if (oldVersion < 1) {
        db.createObjectStore("originals");
        db.createObjectStore("edits");
        db.createObjectStore("learning");
        db.createObjectStore("preferences");
      }
      if (oldVersion < 2) db.createObjectStore("snapshots");
    },
    blocking() {
      dbPromise?.then((db) => db.close());
      dbPromise = undefined;
    },
    terminated() {
      dbPromise = undefined;
    },
  });
  return dbPromise;
}

let writeQueue: Promise<unknown> = Promise.resolve();
function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.catch(() => undefined).then(operation);
  writeQueue = result;
  return result;
}

async function putSlices(
  db: IDBPDatabase,
  values: Partial<Record<StateSlice, unknown>>,
) {
  const slices = stateSlices.filter((slice) => Object.hasOwn(values, slice));
  if (!slices.length) return;
  const tx = db.transaction(slices, "readwrite");
  await Promise.all(
    slices.map((slice) => tx.objectStore(slice).put(values[slice], "current")),
  );
  await tx.done;
}
async function putState(db: IDBPDatabase, state: UserState) {
  await putSlices(
    db,
    Object.fromEntries(
      stateSlices.map((slice) => [slice, sliceValue(state, slice)]),
    ),
  );
}

/** Add the continuation to the bundled edition, keeping local imports and edits. */
export function appendPublishedChapters(current: Dataset, published?: Dataset): Dataset {
  if (!published || current.dataset_id !== "jp-kana-001" ||
      current.dataset_id !== published.dataset_id ||
      !current.questions.some((q) => q.id === "jp-kana-001-p157-c50-q18"))
    return current;

  const pages = published.pages.filter((p) => p.page_number >= 160);
  const pageIds = new Set(pages.map((p) => p.id));
  const questions = published.questions.filter((q) => pageIds.has(q.page_id));
  const existing = new Set(current.questions.map((q) => q.id));
  if (questions.every((q) => existing.has(q.id))) return current;

  const ids = new Set(questions.map((q) => q.id));
  const { dataset } = mergeDataset(current, {
    schema_version: published.schema_version,
    dataset_id: published.dataset_id,
    pages,
    questions,
    answers: published.answers.filter((a) => ids.has(a.question_id)),
    tables: published.tables?.filter((t) => pageIds.has(t.page_id)),
    sources: Array.isArray(published.sources)
      ? published.sources.filter((s) => s.id?.startsWith("photo-p"))
      : [],
  });
  if (current.dataset_version === "0.8-draft" || current.dataset_version === "0.9" || current.dataset_version === "0.10") {
    dataset.dataset_version = published.dataset_version;
    dataset.quality_note = published.quality_note;
    dataset.extraction_summary = published.extraction_summary;
  }
  return dataset;
}

export async function loadAppData(initial: Dataset): Promise<AppData> {
  await writeQueue.catch(() => undefined);
  const db = await database();
  const [stored, edits, learning, preferences] = await Promise.all([
    db.get("originals", "current"),
    db.get("edits", "current"),
    db.get("learning", "current"),
    db.get("preferences", "current"),
  ]);
  const dataset = stored ? appendPublishedChapters(stored, initial) : initial;
  if (dataset !== stored) await db.put("originals", dataset, "current");
  let state: UserState = {
    ...emptyState(),
    ...learning,
    edits: edits ?? {},
    filters: { ...defaultFilters, ...preferences?.filters },
    settings: { fontSize: DEFAULT_READING_FONT_SIZE, theme: "classic", ...preferences?.settings },
    ...(preferences?.position !== undefined
      ? { position: preferences.position }
      : {}),
    ...(preferences?.searchReturn !== undefined
      ? { searchReturn: preferences.searchReturn }
      : {}),
  };
  const mergeStoredProgress = (candidate: UserState): UserState => {
    if (preferences?.sessionProgress === undefined) return candidate;
    try {
      return applyPreferences(
        candidate,
        { sessionProgress: preferences.sessionProgress },
        new Set(dataset.questions.map((q) => q.id)),
      );
    } catch (error) {
      console.warn("閲覧履歴を検証できませんでした", error);
      return candidate;
    }
  };
  // Version 1 saved a complete state. Upgrade it without altering the original.
  const legacy = readJournal(EMERGENCY_JOURNAL_KEY);
  const pendingSlices = stateSlices.map((slice) => ({
    slice,
    journal: readJournal(EMERGENCY_SLICE_KEYS[slice]),
  }));
  let recovered = state;
  let hasRecovery = false;
  try {
    if (legacy) {
      const pending = JSON.parse(legacy);
      check(
        object(pending) &&
          pending.format === "itimonittou-pending-state" &&
          pending.version === 1 &&
          typeof pending.revision === "string",
        "緊急保存データの形式が不正です。",
      );
      recovered = validateBackup({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        dataset,
        state: pending.state,
      }).state;
      hasRecovery = true;
    }
    for (const { slice, journal } of pendingSlices) {
      if (!journal) continue;
      const pending = JSON.parse(journal);
      check(
        object(pending) &&
          pending.format === "itimonittou-pending-slice" &&
          pending.version === 2 &&
          pending.slice === slice &&
          typeof pending.revision === "string",
        "緊急保存データの形式が不正です。",
      );
      recovered = applySlice(recovered, slice, pending.value);
      hasRecovery = true;
    }
    if (hasRecovery) {
      recovered = mergeStoredProgress(recovered);
      recovered = validateBackup({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        dataset,
        state: recovered,
      }).state;
      await enqueue(async () => putState(db, recovered));
      clearJournal(EMERGENCY_JOURNAL_KEY, legacy);
      for (const { slice, journal } of pendingSlices)
        clearJournal(EMERGENCY_SLICE_KEYS[slice], journal);
      return { dataset, state: recovered };
    }
  } catch (error) {
    // Invalid recovery must never replace existing source or learning records.
    console.warn("緊急保存データを検証できませんでした", error);
  }
  return { dataset, state: mergeStoredProgress(state) };
}

/** Explicit changed slices let high-frequency position saves avoid cloning history and edits.
 * Without options every field is snapshotted, including mutable callers supported by backups. */
export function saveState(
  state: UserState,
  options?: SaveOptions,
): Promise<void> {
  const changed = options ? [...new Set(options.changed)] : stateSlices;
  const values: Partial<Record<StateSlice, unknown>> = {};
  const journals: Array<{
    slice: StateSlice;
    previous?: string;
    written?: string;
  }> = [];
  for (const slice of changed) {
    values[slice] = structuredClone(sliceValue(state, slice));
    const previous = readJournal(EMERGENCY_SLICE_KEYS[slice]);
    journals.push({
      slice,
      previous,
      written: writeJournal(slice, values[slice]),
    });
  }
  const legacy =
    changed.length === stateSlices.length
      ? readJournal(EMERGENCY_JOURNAL_KEY)
      : undefined;
  return enqueue(async () => {
    try {
      await putSlices(await database(), values);
    } catch (error) {
      if (options?.discardFailedWrite)
        for (const { slice, written } of journals) clearJournal(EMERGENCY_SLICE_KEYS[slice], written);
      throw error;
    }
    for (const { slice, previous, written } of journals)
      clearJournal(EMERGENCY_SLICE_KEYS[slice], written ?? previous);
    // A committed complete state supersedes any pending copy from the old app.
    clearJournal(EMERGENCY_JOURNAL_KEY, legacy);
  });
}

export function saveDataset(dataset: Dataset): Promise<void> {
  const snapshot = structuredClone(dataset);
  return enqueue(async () => {
    await (await database()).put("originals", snapshot, "current");
  });
}

export function exportBackup(dataset: Dataset, state: UserState): string {
  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: new Date().toISOString(),
      dataset,
      state,
    },
    null,
    2,
  );
}

function object(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function validDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
function uniqueIds(values: Array<{ id: string }>, name: string) {
  check(
    new Set(values.map((value) => value.id)).size === values.length,
    `${name}のIDが重複しています。`,
  );
}
function validateFilters(value: unknown): asserts value is Filters {
  check(
    object(value) &&
      ["era", "chapter", "section", "stars", "tag", "query"].every(
        (key) => typeof value[key] === "string",
      ) &&
      ["", "0", "1", "2", "3", "1+", "2+"].includes(value.stars) &&
      (value.chapterStars === undefined || ["", "0", "1", "2", "3", "1+", "2+"].includes(value.chapterStars)) &&
      Number.isInteger(value.minMistakes) &&
      value.minMistakes >= 0 &&
      ["", "today", "previous", "7", "30", "all"].includes(value.period) &&
      ["", "only", "include"].includes(value.flagMode) &&
      (value.importanceTarget === undefined ||
        ["question", "blank"].includes(value.importanceTarget)) &&
      (value.hiddenMode === undefined ||
        ["visible", "all", "paused", "mastered"].includes(value.hiddenMode)),
    "絞り込み条件が不正です。",
  );
}
function validatePosition(
  value: unknown,
  questionIds: Set<string>,
): asserts value is Position {
  check(
    object(value) && questionIds.has(value.id) && Number.isFinite(value.offset),
    "閲覧位置が不正です。",
  );
}
function validateStudy(
  value: unknown,
  dataset: Dataset,
  edits: Map<string, Question>,
  questionIds: Set<string>,
) {
  check(object(value), "個別の学習設定が不正です。");
  for (const key of ["hidden", "knownBlanks", "forceHidden", "markerColors"])
    check(
      object(value[key]) && Object.keys(value[key]).length <= 100000,
      "個別の学習設定が不正です。",
    );
  if (value.chapterStars !== undefined) {
    const chapters = new Set(dataset.questions.map(q => String(q.chapter_number)));
    check(object(value.chapterStars) && Object.entries(value.chapterStars).every(
      ([key, stars]) => chapters.has(key) && [0, 1, 2, 3].includes(stars as number),
    ), "章の重要度が不正です。");
  }
  const segmentIds = new Set<string>();
  for (const question of [...dataset.questions, ...edits.values()]) {
    for (const segment of [
      ...question.segments,
      ...question.notes.flatMap((note) => note.segments),
    ])
      segmentIds.add(segment.id);
  }
  for (const answer of dataset.answers) segmentIds.add(answer.blank_id);
  for (const extra of dataset.page_extras ?? [])
    for (const segment of extra.segments ?? []) segmentIds.add(segment.id);
  const prefixes = [
    ...questionIds,
    ...(dataset.tables ?? []).map((table) => table.id),
  ].map((id) => `${id}-`);
  // The editor creates question-prefixed IDs. Retain their annotations after a
  // segment is deleted, so saving a later edit never makes a backup unrestorable.
  // TableContent also derives stable segment IDs from the original table ID.
  const validSegmentId = (id: string) =>
    id.length > 0 &&
    id.length <= 512 &&
    (segmentIds.has(id) || prefixes.some((prefix) => id.startsWith(prefix)));
  for (const [id, level] of Object.entries(value.hidden))
    check(
      questionIds.has(id) && ["paused", "mastered"].includes(level as string),
      "非表示設定の問題IDまたは段階が不正です。",
    );
  for (const key of ["knownBlanks", "forceHidden"])
    for (const [id, enabled] of Object.entries(value[key]))
      check(
        validSegmentId(id) && typeof enabled === "boolean",
        "空欄・赤字の学習設定が不正です。",
      );
  const colors = ["yellow", "green", "blue", "pink", "purple", "orange"];
  for (const [id, color] of Object.entries(value.markerColors)) {
    const divider = id.lastIndexOf(":");
    const index = id.slice(divider + 1);
    check(
      divider > 0 &&
        validSegmentId(id.slice(0, divider)) &&
        /^\d{1,5}$/.test(index) &&
        colors.includes(color as string),
      "マーカーの参照先または色が不正です。",
    );
  }
}

export function validateBackup(input: unknown): AppData {
  const data = typeof input === "string" ? JSON.parse(input) : input;
  check(
    object(data) &&
      data.format === BACKUP_FORMAT &&
      data.version === BACKUP_VERSION,
    "対応するアプリのバックアップ形式ではありません。",
  );
  const dataset = parseDataset(data.dataset);
  const report = validateDataset(dataset);
  check(
    report.errors.length === 0,
    `教材の整合性エラー: ${report.errors.join(" / ")}`,
  );
  return structuredClone({ dataset, state: validateUserState(dataset, data.state) });
}

export function validateUserState(dataset: Dataset, s: unknown, validatedEdits?: UserState["edits"]): UserState {
  check(object(s), "学習データがありません。");
  check(
    Array.isArray(s.mistakes) &&
      Array.isArray(s.sessions) &&
      object(s.flags) &&
      object(s.tags) &&
      object(s.edits),
    "学習データの構造が不正です。",
  );
  const questionIds = new Set(dataset.questions.map((q) => q.id));
  const sessions = new Set<string>();
  for (const session of s.sessions) {
    check(
      object(session) &&
        typeof session.id === "string" &&
        session.id &&
        validDate(session.startedAt) &&
        (!session.endedAt || validDate(session.endedAt)) &&
        Array.isArray(session.viewed),
      "セッション記録が不正です。",
    );
    check(
      session.viewed.every(
        (id: unknown) => typeof id === "string" && questionIds.has(id),
      ),
      "セッションが存在しない問題を参照しています。",
    );
    sessions.add(session.id);
  }
  uniqueIds(s.sessions, "セッション");
  for (const mistake of s.mistakes) {
    check(
      object(mistake) &&
        typeof mistake.id === "string" &&
        mistake.id &&
        questionIds.has(mistake.questionId) &&
        validDate(mistake.at) &&
        sessions.has(mistake.sessionId),
      "間違い記録の日時または参照先が不正です。",
    );
  }
  uniqueIds(s.mistakes, "間違い記録");
  for (const [id, flag] of Object.entries(s.flags))
    check(
      questionIds.has(id) && typeof flag === "boolean",
      "注意マークの参照先が不正です。",
    );
  for (const [id, tags] of Object.entries(s.tags))
    check(
      questionIds.has(id) &&
        Array.isArray(tags) &&
        tags.every((t) => typeof t === "string"),
      "タグが不正です。",
    );
  const editedQuestions = new Map<string, Question>();
  const editedAnswers = new Map<string, Answer[]>();
  for (const [id, edit] of Object.entries(s.edits)) {
    check(
      questionIds.has(id) &&
        object(edit) &&
        object(edit.question) &&
        edit.question.id === id &&
        Array.isArray(edit.answers),
      "編集データの問題IDが不正です。",
    );
    const original = dataset.questions.find((q) => q.id === id)!;
    check(
      edit.question.page_id === original.page_id,
      "編集で元のページ参照が変更されています。",
    );
    editedQuestions.set(id, edit.question as Question);
    editedAnswers.set(id, edit.answers as Answer[]);
  }
  if (editedQuestions.size && validatedEdits !== s.edits) {
    try {
      parseDataset({
        ...dataset,
        questions: dataset.questions.map((q) => editedQuestions.get(q.id) ?? q),
        answers: [
          ...dataset.answers.filter((a) => !editedQuestions.has(a.question_id)),
          ...[...editedAnswers.values()].flat(),
        ],
      });
    } catch (error) {
      throw new Error(
        `編集データが不正です: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  validateFilters(s.filters);
  if (s.study !== undefined)
    validateStudy(s.study, dataset, editedQuestions, questionIds);
  check(
    object(s.settings) &&
      Number.isFinite(s.settings.fontSize) &&
      s.settings.fontSize >= 10 &&
      s.settings.fontSize <= 40,
    "文字サイズ設定が不正です。",
  );
  check(
    s.settings.theme === undefined ||
      ["classic", "aqua-dark", "aqua-light"].includes(s.settings.theme),
    "テーマ設定が不正です。",
  );
  check(
    s.settings.readingFont === undefined ||
      s.settings.readingFont === "mixed" || s.settings.readingFont === "gothic",
    "書体設定が不正です。",
  );
  check(
    s.settings.completedDimming === undefined ||
      (Number.isInteger(s.settings.completedDimming) &&
        s.settings.completedDimming >= 0 && s.settings.completedDimming <= 100),
    "全空欄に○が付いた問題の薄さの設定が不正です。",
  );
  check(
    s.settings.accent === undefined || isAccentColor(s.settings.accent),
    "アクセントカラー設定が不正です。",
  );
  check(
    s.settings.autoScrollSpeed === undefined ||
      AUTO_SCROLL_SPEEDS.some((speed) => speed === s.settings.autoScrollSpeed),
    "自動送りの速度設定が不正です。",
  );
  if (s.settings.reveal !== undefined) {
    const reveal = s.settings.reveal;
    check(
      object(reveal) &&
        ["tap", "show", "line"].includes(reveal.red) &&
        ["tap", "show", "line"].includes(reveal.blanks) &&
        Number.isFinite(reveal.line) &&
        reveal.line >= 0.2 &&
        reveal.line <= 0.8,
      "赤字・空欄の表示設定が不正です。",
    );
  }
  if (s.position !== undefined) validatePosition(s.position, questionIds);
  if (s.searchReturn !== undefined) {
    check(object(s.searchReturn), "検索前の位置設定が不正です。");
    validatePosition(s.searchReturn.position, questionIds);
    validateFilters(s.searchReturn.filters);
  }
  return {
    ...s,
    settings: { ...s.settings, theme: s.settings.theme ?? "classic" },
  } as unknown as UserState;
}

/** The UI must display a preview and ask the user to confirm before calling this. */
export function restoreBackup(input: unknown): Promise<AppData> {
  const checked = validateBackup(input);
  const beforeJournals = [
    EMERGENCY_JOURNAL_KEY,
    ...Object.values(EMERGENCY_SLICE_KEYS),
  ].map((key) => ({ key, journal: readJournal(key) }));
  return enqueue(async () => {
    const db = await database();
    // Retain the previous complete state in the same transaction as replacement.
    const tx = db.transaction(
      ["originals", "edits", "learning", "preferences", "snapshots"],
      "readwrite",
    );
    const originals = tx.objectStore("originals");
    const edits = tx.objectStore("edits");
    const learning = tx.objectStore("learning");
    const preferences = tx.objectStore("preferences");
    const previous = {
      dataset: await originals.get("current"),
      edits: await edits.get("current"),
      learning: await learning.get("current"),
      preferences: await preferences.get("current"),
    };
    await tx.objectStore("snapshots").put(previous, "beforeRestore");
    const s = checked.state;
    await Promise.all([
      originals.put(checked.dataset, "current"),
      edits.put(s.edits, "current"),
      learning.put(
        {
          mistakes: s.mistakes,
          sessions: s.sessions,
          flags: s.flags,
          tags: s.tags,
          ...(s.study !== undefined ? { study: s.study } : {}),
        },
        "current",
      ),
      preferences.put(
        {
          filters: s.filters,
          position: s.position,
          settings: s.settings,
          searchReturn: s.searchReturn,
        },
        "current",
      ),
    ]);
    await tx.done;
    for (const { key, journal } of beforeJournals) clearJournal(key, journal);
    return checked;
  });
}

/** Keep every existing record. Conflicting IDs are reported, never overwritten. */
export function mergeDataset(
  current: Dataset,
  incoming: Dataset,
): { dataset: Dataset; conflicts: string[]; added: number } {
  const errors = validateDataset(incoming).errors;
  check(
    errors.length === 0,
    `取り込む教材に整合性エラーがあります: ${errors.join(" / ")}`,
  );
  const conflicts: string[] = [];
  const next = structuredClone(current) as Dataset & Record<string, any>;
  let added = 0;
  // Merge question/answer groups atomically: a changed answer cannot silently be
  // paired with a newly imported blank, or vice versa.
  const currentQuestions = new Map(current.questions.map((q) => [q.id, q]));
  const currentAnswers = new Map(current.answers.map((a) => [a.id, a]));
  const incomingQuestions = new Map(incoming.questions.map((q) => [q.id, q]));
  const rejectedQuestions = new Set<string>();
  for (const q of incoming.questions) {
    const old = currentQuestions.get(q.id);
    if (old && stable(old) !== stable(q)) {
      conflicts.push(`questions:${q.id}`);
      rejectedQuestions.add(q.id);
    }
    for (const answer of incoming.answers.filter(
      (a) => a.question_id === q.id,
    )) {
      const oldAnswer = currentAnswers.get(answer.id);
      if (oldAnswer && stable(oldAnswer) !== stable(answer)) {
        conflicts.push(`answers:${answer.id}`);
        rejectedQuestions.add(q.id);
      }
    }
  }
  for (const q of incoming.questions) {
    if (!currentQuestions.has(q.id) && !rejectedQuestions.has(q.id)) {
      next.questions.push(structuredClone(q));
      added++;
    }
  }
  for (const answer of incoming.answers) {
    if (
      !currentAnswers.has(answer.id) &&
      !rejectedQuestions.has(answer.question_id) &&
      incomingQuestions.has(answer.question_id)
    )
      next.answers.push(structuredClone(answer));
  }
  for (const key of [
    "pages",
    "tables",
    "page_extras",
    "review_issues",
    "sources",
  ] as const) {
    const before: any[] = (current as any)[key] ?? [];
    const after: any[] = (incoming as any)[key] ?? [];
    const index = new Map(before.map((v) => [v.id ?? v.file, v]));
    const records = structuredClone(before);
    for (const item of after) {
      const id = item.id ?? item.file;
      const old = index.get(id);
      if (!old) {
        if (key === "pages")
          records.push({
            ...structuredClone(item),
            question_ids: (item.question_ids ?? []).filter(
              (qid: string) => !rejectedQuestions.has(qid),
            ),
          });
        else records.push(structuredClone(item));
      } else if (stable(old) !== stable(item)) {
        if (key === "pages") {
          // Append newly accepted questions to an existing page, retaining metadata.
          const page = records.find((p) => p.id === id);
          page.question_ids = [
            ...new Set([
              ...(page.question_ids ?? []),
              ...(item.question_ids ?? []).filter(
                (qid: string) => !rejectedQuestions.has(qid),
              ),
            ]),
          ];
          const { question_ids: oldIds, ...oldMeta } = old;
          const { question_ids: newIds, ...newMeta } = item;
          if (stable(oldMeta) !== stable(newMeta))
            conflicts.push(`${key}:${id}`);
        } else conflicts.push(`${key}:${id}`);
      }
    }
    (next as any)[key] = records;
  }
  const mergedCollections = new Set([
    "questions",
    "answers",
    "pages",
    "tables",
    "page_extras",
    "review_issues",
    "sources",
  ]);
  for (const [key, value] of Object.entries(incoming)) {
    if (mergedCollections.has(key)) continue;
    if (!Object.hasOwn(current, key)) next[key] = structuredClone(value);
    else if (stable(current[key]) !== stable(value))
      conflicts.push(`metadata:${key}`);
  }
  const mergedErrors = validateDataset(next).errors;
  check(
    mergedErrors.length === 0,
    `既存教材と安全に統合できません: ${mergedErrors.join(" / ")}`,
  );
  return { dataset: next, conflicts: [...new Set(conflicts)], added };
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (object(value))
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(value[k])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

export async function recoverBeforeRestore(): Promise<AppData> {
  const db = await database();
  const snapshot = await db.get("snapshots", "beforeRestore");
  check(snapshot?.dataset, "復元前のデータがありません。");
  const base = {
    ...emptyState(),
    ...snapshot.learning,
    edits: snapshot.edits ?? {},
  };
  const state = applyPreferences(
    base,
    snapshot.preferences ?? {},
    new Set((snapshot.dataset as Dataset).questions.map((q) => q.id)),
  );
  return restoreBackup({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    dataset: snapshot.dataset,
    state,
  });
}

export function readSyncBase(uid: string): Promise<UserState | undefined> {
  return enqueue(async () => (await database()).get("snapshots", "sync:" + uid));
}

// Commit downloaded changes and their merge baseline atomically. Local saves
// queued after this operation take precedence, including edits made offline.
export function commitSync(uid: string, base: UserState, next?: UserState) {
  return enqueue(async () => {
    const db = await database();
    const tx = db.transaction(next ? ["snapshots", ...stateSlices] : ["snapshots"], "readwrite");
    await tx.objectStore("snapshots").put(base, "sync:" + uid);
    if (next) {
      for (const slice of stateSlices)
        await tx.objectStore(slice).put(sliceValue(next, slice), "current");
    }
    await tx.done;
  });
}

export function saveSyncBackup(data: AppData) {
  return enqueue(async () => {
    const db = await database();
    const tx = db.transaction("snapshots", "readwrite");
    if (!await tx.store.getKey("beforeSync")) await tx.store.add(data, "beforeSync");
    await tx.done;
  });
}

export async function readSyncBackup(): Promise<AppData | undefined> {
  return (await database()).get("snapshots", "beforeSync");
}
