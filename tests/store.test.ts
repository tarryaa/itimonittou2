import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dataset } from "../src/model";
import {
  EMERGENCY_JOURNAL_KEY,
  EMERGENCY_SLICE_KEYS,
  appendPublishedChapters,
  emptyState,
  emptyStudy,
  exportBackup,
  loadAppData,
  mergeDataset,
  recoverBeforeRestore,
  restoreBackup,
  saveState,
  validateBackup,
} from "../src/store";

const original = JSON.parse(
  readFileSync(
    new URL("../public/data/original.json", import.meta.url),
    "utf8",
  ),
) as Dataset;
function learned() {
  const state = emptyState();
  const id = original.questions[0].id;
  state.sessions.push({
    id: "s1",
    startedAt: "2026-10-27T00:00:00Z",
    viewed: [id],
  });
  state.mistakes.push({
    id: "m1",
    questionId: id,
    at: "2026-10-27T00:01:00Z",
    sessionId: "s1",
  });
  state.flags[id] = true;
  state.tags[id] = ["復習"];
  state.position = { id, offset: -18 };
  state.edits[id] = {
    question: structuredClone(original.questions[0]),
    answers: structuredClone(
      original.answers.filter((a) => a.question_id === id),
    ),
  };
  return state;
}
function personalized() {
  const state = learned();
  const question = original.questions[0];
  const blank = question.segments.find((segment) => segment.type === "blank")!;
  state.mistakes.push({
    ...state.mistakes[0],
    id: "m2",
    at: "2026-12-06T09:12:34+09:00",
  });
  state.settings.reveal = { red: "show", blanks: "line", line: 0.55 };
  state.study = {
    ...emptyStudy(),
    hidden: { [question.id]: "paused", [original.questions[1].id]: "mastered" },
    knownBlanks: { [blank.id]: true },
    forceHidden: { [question.notes[0].segments[0].id]: true },
    markerColors: { [`${question.segments[0].id}:0`]: "purple" },
  };
  state.searchReturn = {
    position: { id: original.questions[1].id, offset: -48 },
    filters: { ...state.filters },
  };
  state.filters.query = "人類";
  return state;
}

describe("backup protection and persistence", () => {
  it("loads a published-app state with all mistake IDs and dates intact", async () => {
    const legacy = learned();
    delete legacy.filters.importanceTarget;
    delete legacy.filters.hiddenMode;
    const restored = validateBackup(exportBackup(original, legacy));
    expect(restored.state.study).toBeUndefined();
    expect(restored.state.searchReturn).toBeUndefined();
    expect(restored.state.settings.reveal).toBeUndefined();
    await saveState(restored.state);
    const loaded = await loadAppData(original);
    expect(loaded.state.mistakes).toEqual(legacy.mistakes);
    expect(loaded.state.sessions).toEqual(legacy.sessions);
    expect(loaded.state.edits).toEqual(legacy.edits);
    expect(loaded.state.mistakes.filter((event) => event.questionId === legacy.mistakes[0].questionId)).toHaveLength(1);
  });
  it("roundtrips reveal rules, annotations and search return through restart, restore and undo", { timeout: 15000 }, async () => {
    const state = personalized();
    await saveState(state);
    const loaded = await loadAppData(original);
    expect(loaded.state).toEqual(state);
    const backup = exportBackup(original, loaded.state);
    expect(validateBackup(backup).state).toEqual(state);
    await restoreBackup(exportBackup(original, emptyState()));
    expect((await loadAppData(original)).state.study).toBeUndefined();
    await recoverBeforeRestore();
    expect((await loadAppData(original)).state).toEqual(state);
    await restoreBackup(backup);
    const restored = await loadAppData(original);
    expect(restored.state.study).toEqual(state.study);
    expect(restored.state.settings.reveal).toEqual(state.settings.reveal);
    expect(restored.state.searchReturn).toEqual(state.searchReturn);
    expect(restored.state.mistakes).toEqual(state.mistakes);
    expect(restored.state.mistakes.filter((event) => event.questionId === state.mistakes[0].questionId)).toHaveLength(2);
  });
  it("keeps annotation and mistake slices when saving only the search return preferences", async () => {
    const state = personalized();
    await saveState(state);
    state.searchReturn = undefined;
    state.position = { id: original.questions[2].id, offset: 32 };
    await saveState(state, { changed: ["preferences"] });
    const loaded = await loadAppData(original);
    expect(loaded.state.searchReturn).toBeUndefined();
    expect(loaded.state.position).toEqual(state.position);
    expect(loaded.state.study).toEqual(state.study);
    expect(loaded.state.mistakes).toEqual(state.mistakes);
  });
  it("retains annotations for tables, original and deleted editor-created segments", () => {
    const state = personalized();
    const id = original.questions[0].id;
    const deletedSegment = `${id}-t-deleted-edit`;
    state.study!.forceHidden[deletedSegment] = true;
    state.study!.markerColors[`${deletedSegment}:2`] = "blue";
    const tableSegment = `${original.tables![0].id}-row-0-1-answer`;
    state.study!.forceHidden[tableSegment] = true;
    state.study!.markerColors[`${tableSegment}:0`] = "green";
    expect(validateBackup(exportBackup(original, state)).state.study).toEqual(state.study);
  });
  it.each([
    (state: ReturnType<typeof personalized>) => { state.study!.hidden.missing = "paused"; },
    (state: ReturnType<typeof personalized>) => { state.study!.knownBlanks.missing = true; },
    (state: ReturnType<typeof personalized>) => { state.study!.markerColors[`${original.questions[0].segments[0].id}:0`] = "invalid"; },
    (state: ReturnType<typeof personalized>) => { state.study!.markerColors[`${original.questions[0].segments[0].id}:NaN`] = "green"; },
    (state: ReturnType<typeof personalized>) => { state.settings.reveal!.line = 1.1; },
    (state: ReturnType<typeof personalized>) => { state.searchReturn!.position.id = "missing"; },
  ])("rejects corrupted new preferences before restoring (%#)", (corrupt) => {
    const state = personalized();
    corrupt(state);
    expect(() => validateBackup(exportBackup(original, state))).toThrow();
  });
  it("roundtrips original, overlay, per-event history, filters and anchor", () => {
    const state = learned();
    const restored = validateBackup(exportBackup(original, state));
    expect(restored.dataset).toEqual(original);
    expect(restored.state).toEqual(state);
  });
  it.each(["1+", "2+", "2"])(
    "preserves importance %s in saved preferences and backup restoration",
    async (stars) => {
      const state = learned();
      state.filters.stars = stars;
      await saveState(state);
      expect((await loadAppData(original)).state.filters.stars).toBe(stars);
      const backup = exportBackup(original, state);
      expect(validateBackup(backup).state.filters.stars).toBe(stars);
      await restoreBackup(backup);
      expect((await loadAppData(original)).state.filters.stars).toBe(stars);
    },
  );
  it.each(["4+", "2-", "anything"])(
    "rejects invalid importance filter %s before restoring",
    (stars) => {
      const state = learned();
      state.filters.stars = stars;
      expect(() => validateBackup(exportBackup(original, state))).toThrow(
        "絞り込み条件",
      );
    },
  );
  it("defaults legacy backups to classic and rejects unknown themes", () => {
    const legacy = learned();
    delete legacy.settings.theme;
    expect(
      validateBackup(exportBackup(original, legacy)).state.settings.theme,
    ).toBe("classic");
    const invalid = JSON.parse(exportBackup(original, legacy));
    invalid.state.settings.theme = "unknown-theme";
    expect(() => validateBackup(invalid)).toThrow(/テーマ設定/);
  });

  it("keeps selected themes through preferences-only saves, restore and undo", async () => {
    const selected = learned();
    selected.settings.theme = "aqua-dark";
    await saveState(selected);
    const light = {
      ...selected,
      settings: { ...selected.settings, theme: "aqua-light" as const },
    };
    await saveState(light, { changed: ["preferences"] });
    const loaded = await loadAppData(original);
    expect(loaded.state.settings.theme).toBe("aqua-light");
    expect(loaded.state.mistakes).toEqual(selected.mistakes);
    const legacy = learned();
    delete legacy.settings.theme;
    await restoreBackup(exportBackup(original, legacy));
    expect((await loadAppData(original)).state.settings.theme).toBe("classic");
    await recoverBeforeRestore();
    expect((await loadAppData(original)).state.settings.theme).toBe(
      "aqua-light",
    );
  });

  it("restores Gothic typography from saved preferences and backups", async () => {
    const state = learned();
    expect(validateBackup(exportBackup(original, state)).state.settings.readingFont).toBeUndefined();
    state.settings.readingFont = "gothic";
    await saveState(state, { changed: ["preferences"] });
    expect((await loadAppData(original)).state.settings.readingFont).toBe("gothic");
    const backup = JSON.parse(exportBackup(original, state));
    expect(validateBackup(backup).state.settings.readingFont).toBe("gothic");
    backup.state.settings.readingFont = "unknown";
    expect(() => validateBackup(backup)).toThrow(/書体設定/);
  });

  it("preserves accent choices through preferences-only saves, restore and undo without changing mistake events", async () => {
    const selected = learned();
    selected.settings.accent = "rose";
    await saveState(selected);
    const changed = {
      ...selected,
      settings: { ...selected.settings, theme: "aqua-dark" as const, accent: "amber" as const },
    };
    await saveState(changed, { changed: ["preferences"] });
    const restarted = await loadAppData(original);
    expect(restarted.state.settings.accent).toBe("amber");
    expect(restarted.state.settings.theme).toBe("aqua-dark");
    expect(restarted.state.mistakes).toEqual(selected.mistakes);
    expect(validateBackup(exportBackup(original, changed)).state.settings.accent).toBe("amber");
    await restoreBackup(exportBackup(original, selected));
    expect((await loadAppData(original)).state.settings.accent).toBe("rose");
    await recoverBeforeRestore();
    const recovered = await loadAppData(original);
    expect(recovered.state.settings.accent).toBe("amber");
    expect(recovered.state.mistakes).toEqual(selected.mistakes);
  });

  it("accepts legacy preferences without an accent and rejects unsupported accent values before restore", () => {
    const legacy = learned();
    expect(validateBackup(exportBackup(original, legacy)).state.settings.accent).toBeUndefined();
    const invalid = JSON.parse(exportBackup(original, legacy));
    invalid.state.settings.accent = "neon-random";
    expect(() => validateBackup(invalid)).toThrow("アクセントカラー");
  });

  it("rejects an unrelated JSON document without writing", () => {
    expect(() => validateBackup(original)).toThrow("バックアップ形式");
  });
  it("rejects orphan mistake references and duplicate event IDs", () => {
    const state = learned();
    state.mistakes[0].questionId = "missing";
    expect(() => validateBackup(exportBackup(original, state))).toThrow(
      "間違い記録",
    );
    const duplicate = learned();
    duplicate.mistakes.push({ ...duplicate.mistakes[0] });
    expect(() => validateBackup(exportBackup(original, duplicate))).toThrow(
      "重複",
    );
  });
  it("rejects corrupted edited blank-to-answer references", () => {
    const state = learned();
    const edit = state.edits[original.questions[0].id];
    edit.answers = [];
    expect(() => validateBackup(exportBackup(original, state))).toThrow(
      "編集データ",
    );
  });
  it("rejects invalid edited importance and blank stars before restoring", () => {
    const state = learned();
    const edit = state.edits[original.questions[0].id];
    edit.question.importance_stars = 9;
    expect(() => validateBackup(exportBackup(original, state))).toThrow(
      "編集データ",
    );
    edit.question.importance_stars = 1;
    edit.question.segments.find((segment) => segment.type === "blank")!.stars =
      5;
    expect(() => validateBackup(exportBackup(original, state))).toThrow(
      "編集データ",
    );
  });
  it("persists separate original, edits, learning records and preferences", async () => {
    await loadAppData(original);
    const state = learned();
    await saveState(state);
    const loaded = await loadAppData(original);
    expect(loaded.dataset).toEqual(original);
    expect(loaded.state).toEqual(state);
  });
  it("snapshots calls immediately and orders rapid saves", async () => {
    const state = learned();
    const first = saveState(state);
    state.mistakes.push({ ...state.mistakes[0], id: "m2" });
    const second = saveState(state);
    state.mistakes.length = 0;
    await Promise.all([first, second]);
    expect((await loadAppData(original)).state.mistakes).toHaveLength(2);
  });
  it("atomically restores and retains recoverable data from before replacement", async () => {
    const before = learned();
    before.settings.fontSize = 20;
    await saveState(before);
    const replacement = emptyState();
    await restoreBackup(exportBackup(original, replacement));
    expect((await loadAppData(original)).state.mistakes).toHaveLength(0);
    await recoverBeforeRestore();
    expect((await loadAppData(original)).state).toEqual(before);
  });
});

describe("safe dataset imports", () => {
  it("adds published pages once to an older saved book without losing study data", async () => {
    const legacy: Dataset = {
      ...original,
      dataset_version: "0.8-draft",
      pages: original.pages.filter((p) => p.page_number < 160),
      questions: original.questions.slice(0, 1496),
      answers: original.answers.slice(0, 2092),
      tables: original.tables?.slice(0, 25),
    };
    const state = personalized();
    await restoreBackup(exportBackup(legacy, state));
    const updated = await loadAppData(original);
    expect(updated.dataset.questions).toEqual(original.questions);
    expect(updated.dataset.answers).toEqual(original.answers);
    expect(updated.dataset.tables).toEqual(original.tables);
    expect(updated.state.edits).toEqual(state.edits);
    expect(updated.state.mistakes).toEqual(state.mistakes);
    expect(updated.state.position).toEqual(state.position);
    expect(appendPublishedChapters(updated.dataset, original)).toBe(updated.dataset);
    expect((await loadAppData(legacy)).dataset.questions).toHaveLength(4073);
  });
  it.each([
    ["0.9", 232, 2473, 3358, 31, 116, 82, "jp-kana-001-p247-c82x-q13-s01"],
    ["0.10", 264, 2799, 3807, 34, 132, 93, "jp-kana-001-p281-c93-q25"],
  ] as const)("upgrades a saved %s book once while retaining progress at its end", async (
    version, pages, questions, answers, tables, sources, chapter, id,
  ) => {
    const legacy: Dataset = {
      ...original,
      dataset_version: version,
      pages: original.pages.slice(0, pages),
      questions: original.questions.slice(0, questions),
      answers: original.answers.slice(0, answers),
      tables: original.tables?.slice(0, tables),
      sources: Array.isArray(original.sources) ? original.sources.slice(0, sources) : [],
    };
    const state = personalized();
    state.position = { id, offset: -12 };
    state.study!.chapterStars = { [chapter]: 3 };
    await restoreBackup(exportBackup(legacy, state));
    const { dataset, state: saved } = await loadAppData(original);
    expect(dataset.dataset_version).toBe(original.dataset_version);
    expect(dataset.questions).toEqual(original.questions);
    expect(dataset.answers).toEqual(original.answers);
    expect(dataset.tables).toEqual(original.tables);
    expect(dataset.sources).toEqual(original.sources);
    expect(saved.position).toEqual(state.position);
    expect(saved.study?.chapterStars).toEqual({ [chapter]: 3 });
    expect(saved.edits).toEqual(state.edits);
    expect(saved.mistakes).toEqual(state.mistakes);
    expect(saved.filters).toEqual(state.filters);
    expect(appendPublishedChapters(dataset, original)).toBe(dataset);
  });
  it("identical reimport leaves the original and its metadata intact", () => {
    const result = mergeDataset(original, structuredClone(original));
    expect(result.added).toBe(0);
    expect(result.conflicts).toEqual([]);
    expect(result.dataset).toEqual(original);
  });
  it("reports conflicting question and answer IDs without overwriting them", () => {
    const incoming = structuredClone(original);
    incoming.questions[0].segments[0].text = "競合した新しい問題文";
    incoming.answers[0].text = "競合した解答";
    const result = mergeDataset(original, incoming);
    expect(result.conflicts).toContain(`questions:${original.questions[0].id}`);
    expect(result.conflicts).toContain(`answers:${original.answers[0].id}`);
    expect(result.dataset.questions[0]).toEqual(original.questions[0]);
    expect(result.dataset.answers[0]).toEqual(original.answers[0]);
  });
  it("adds independent new problem IDs with exact answer correspondence", () => {
    const incoming = structuredClone(original);
    const q = structuredClone(original.questions[0]);
    const oldId = q.id;
    q.id = `${oldId}-new`;
    q.answer_ids = [];
    q.segments = [{ id: `${q.id}-t`, type: "text", text: "追加された問題" }];
    q.notes = [];
    incoming.questions.push(q);
    incoming.pages.find((p) => p.id === q.page_id)!.question_ids.push(q.id);
    const result = mergeDataset(original, incoming);
    expect(result.added).toBe(1);
    expect(result.dataset.questions.at(-1)!.id).toBe(q.id);
    expect(
      result.dataset.pages.find((p) => p.id === q.page_id)!.question_ids,
    ).toContain(q.id);
    expect(result.dataset.questions.find((p) => p.id === oldId)).toEqual(
      original.questions[0],
    );
  });
});

it("reports conflicting source metadata and preserves unknown new metadata", () => {
  const incoming = structuredClone(original);
  incoming.quality_note = "更新された注記";
  incoming.new_metadata = { tags: ["追加"] };
  const result = mergeDataset(original, incoming);
  expect(result.conflicts).toContain("metadata:quality_note");
  expect(result.dataset.quality_note).toBe(original.quality_note);
  expect(result.dataset.new_metadata).toEqual({ tags: ["追加"] });
});

describe("synchronous recovery journal", () => {
  let values: Map<string, string>;
  let storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  beforeEach(async () => {
    values = new Map();
    storage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
      removeItem: (key) => {
        values.delete(key);
      },
    };
    vi.stubGlobal("localStorage", storage);
    await saveState(emptyState());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("writes a safety snapshot synchronously before the asynchronous commit", async () => {
    const state = learned();
    const saving = saveState(state);
    const journal = JSON.parse(storage.getItem(EMERGENCY_SLICE_KEYS.learning)!);
    expect(journal.value.mistakes).toEqual(state.mistakes);
    state.mistakes.length = 0;
    expect(journal.value.mistakes).toHaveLength(1);
    await saving;
    expect(storage.getItem(EMERGENCY_SLICE_KEYS.learning)).toBeNull();
  });
  it("recovers new study and display preferences together with exact mistake records", async () => {
    const pending = personalized();
    const saving = saveState(pending);
    const journals = Object.values(EMERGENCY_SLICE_KEYS).map(
      (key) => [key, storage.getItem(key)!] as const,
    );
    await saving;
    await saveState(emptyState());
    for (const [key, journal] of journals) storage.setItem(key, journal);
    const recovered = await loadAppData(original);
    expect(recovered.state.study).toEqual(pending.study);
    expect(recovered.state.searchReturn).toEqual(pending.searchReturn);
    expect(recovered.state.settings.reveal).toEqual(pending.settings.reveal);
    expect(recovered.state.mistakes).toEqual(pending.mistakes);
    expect(recovered.state.sessions).toEqual(pending.sessions);
  });

  it("recovers an uncommitted state on restart without changing the source", async () => {
    const pending = learned();
    pending.settings.fontSize = 22;
    const saved = saveState(pending);
    const journals = Object.values(EMERGENCY_SLICE_KEYS).map(
      (key) => [key, storage.getItem(key)!] as const,
    );
    await saved;
    await saveState(emptyState());
    // The old page closed with the database still old and this safety copy new.
    for (const [key, journal] of journals) storage.setItem(key, journal);
    const recovered = await loadAppData(original);
    expect(recovered.state).toEqual(pending);
    expect(recovered.dataset).toEqual(original);
    expect(storage.getItem(EMERGENCY_SLICE_KEYS.learning)).toBeNull();
    expect((await loadAppData(original)).state).toEqual(pending);
  });

  it("does not let an earlier queued commit erase a newer pending revision", async () => {
    const firstState = learned();
    const newer = learned();
    newer.mistakes.push({ ...newer.mistakes[0], id: "m2" });
    const first = saveState(firstState);
    const second = saveState(newer);
    const latestJournal = storage.getItem(EMERGENCY_SLICE_KEYS.learning);
    await first;
    expect(storage.getItem(EMERGENCY_SLICE_KEYS.learning)).toBe(latestJournal);
    await second;
    expect(storage.getItem(EMERGENCY_SLICE_KEYS.learning)).toBeNull();
    expect((await loadAppData(original)).state.mistakes).toHaveLength(2);
  });

  it("falls back to IDB when safety-copy quota is unavailable without replaying stale state", async () => {
    const saving = saveState(learned());
    const staleJournal = storage.getItem(EMERGENCY_SLICE_KEYS.learning)!;
    await saving;
    storage.setItem(EMERGENCY_SLICE_KEYS.learning, staleJournal);
    storage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    await saveState(emptyState());
    expect(storage.getItem(EMERGENCY_SLICE_KEYS.learning)).toBeNull();
    expect((await loadAppData(original)).state.mistakes).toHaveLength(0);
  });

  it("recovers a pending journal created by the previously published app", async () => {
    await saveState(emptyState());
    storage.setItem(
      EMERGENCY_JOURNAL_KEY,
      JSON.stringify({
        format: "itimonittou-pending-state",
        version: 1,
        revision: "old-app",
        state: learned(),
      }),
    );
    expect((await loadAppData(original)).state).toEqual(learned());
    expect(storage.getItem(EMERGENCY_JOURNAL_KEY)).toBeNull();
  });

  it("writes only preferences for position changes and preserves large learning/edit slices", async () => {
    const before = learned();
    await saveState(before);
    const transactions = vi.spyOn(IDBDatabase.prototype, "transaction");
    const clone = vi.spyOn(globalThis, "structuredClone");
    const next = {
      ...before,
      position: { id: before.position!.id, offset: -73 },
    };
    const saving = saveState(next, { changed: ["preferences"] });
    expect(storage.getItem(EMERGENCY_SLICE_KEYS.edits)).toBeNull();
    expect(storage.getItem(EMERGENCY_SLICE_KEYS.learning)).toBeNull();
    expect(
      JSON.parse(storage.getItem(EMERGENCY_SLICE_KEYS.preferences)!).value
        .position.offset,
    ).toBe(-73);
    expect(
      clone.mock.calls.every(
        ([value]) =>
          value !== before &&
          value !== before.mistakes &&
          value !== before.edits,
      ),
    ).toBe(true);
    next.position.offset = 999;
    await saving;
    const writes = transactions.mock.calls.filter(
      ([, mode]) => mode === "readwrite",
    );
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toEqual(["preferences"]);
    const loaded = await loadAppData(original);
    expect(loaded.state.position?.offset).toBe(-73);
    expect(loaded.state.mistakes).toEqual(before.mistakes);
    expect(loaded.state.edits).toEqual(before.edits);
  });

  it("keeps an uncommitted learning revision safe when a later position save completes", async () => {
    const before = learned();
    const saving = saveState(before);
    const learningJournal = storage.getItem(EMERGENCY_SLICE_KEYS.learning)!;
    await saving;
    // The previous process committed none of this learning copy.
    await saveState(emptyState());
    storage.setItem(EMERGENCY_SLICE_KEYS.learning, learningJournal);
    const position = { id: before.position!.id, offset: -99 };
    await saveState({ ...before, position }, { changed: ["preferences"] });
    expect(storage.getItem(EMERGENCY_SLICE_KEYS.learning)).toBe(
      learningJournal,
    );
    const loaded = await loadAppData(original);
    expect(loaded.state.mistakes).toEqual(before.mistakes);
    expect(loaded.state.position).toEqual(position);
  });

  it("retains session viewing progress after a preferences-only commit without leaking internal fields", async () => {
    const before = learned();
    await saveState(before);
    const added = original.questions[1].id;
    const updated = {
      ...before,
      sessions: [
        {
          ...before.sessions[0],
          viewed: [...before.sessions[0].viewed, added],
        },
      ],
    };
    await saveState(updated, { changed: ["preferences"] });
    const loaded = await loadAppData(original);
    expect(loaded.state.sessions[0].viewed).toContain(added);
    expect(loaded.state.mistakes).toEqual(before.mistakes);
    expect(loaded.state).not.toHaveProperty("sessionProgress");
    expect(
      JSON.parse(exportBackup(loaded.dataset, loaded.state)).state,
    ).not.toHaveProperty("sessionProgress");
    await restoreBackup(exportBackup(original, before));
    expect(
      (await loadAppData(original)).state.sessions[0].viewed,
    ).not.toContain(added);
    await recoverBeforeRestore();
    expect((await loadAppData(original)).state.sessions[0].viewed).toContain(
      added,
    );
  });

  it("recovers uncommitted preference viewing progress and rejects unknown question IDs", async () => {
    const before = learned();
    await saveState(before);
    const added = original.questions[1].id;
    const updated = {
      ...before,
      sessions: [
        {
          ...before.sessions[0],
          viewed: [...before.sessions[0].viewed, added],
        },
      ],
    };
    const saving = saveState(updated, { changed: ["preferences"] });
    const journal = storage.getItem(EMERGENCY_SLICE_KEYS.preferences)!;
    await saving;
    await saveState(before);
    storage.setItem(EMERGENCY_SLICE_KEYS.preferences, journal);
    expect((await loadAppData(original)).state.sessions[0].viewed).toContain(
      added,
    );
    await saveState(before);
    const invalid = JSON.parse(journal);
    invalid.value.sessionProgress.viewed.push("missing-question");
    storage.setItem(EMERGENCY_SLICE_KEYS.preferences, JSON.stringify(invalid));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(
      (await loadAppData(original)).state.sessions[0].viewed,
    ).not.toContain("missing-question");
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it("recovers a selected theme from an interrupted preferences save", async () => {
    const before = learned();
    await saveState(before);
    const selected = {
      ...before,
      settings: { ...before.settings, theme: "aqua-dark" as const },
    };
    const saving = saveState(selected, { changed: ["preferences"] });
    const journal = storage.getItem(EMERGENCY_SLICE_KEYS.preferences)!;
    await saving;
    await saveState(before);
    storage.setItem(EMERGENCY_SLICE_KEYS.preferences, journal);
    const recovered = await loadAppData(original);
    expect(recovered.state.settings.theme).toBe("aqua-dark");
    expect(recovered.state.mistakes).toEqual(before.mistakes);
  });

  it("ignores an invalid recovery copy and preserves the existing database", async () => {
    await saveState(learned());
    storage.setItem(EMERGENCY_JOURNAL_KEY, '{"format":"unrelated"}');
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const recovered = await loadAppData(original);
    expect(recovered.state).toEqual(learned());
    expect(recovered.dataset).toEqual(original);
    expect(console.warn).toHaveBeenCalledOnce();
  });
});
