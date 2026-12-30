import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { commitSync, emptyState, emptyStudy, readSyncBase, type QuestionEdit } from "../src/store";
import { decodeBook, encodeBook, hasStudyRecords, mergeChanges, sharedState } from "../src/sync-data";

const event = (id: string) => ({ id, sessionId: "s", questionId: "q", at: "2026-01-01T10:00:00Z" });
const edit = (text: string): QuestionEdit => ({
  question: {
    id: "q", page_id: "p", printed_number: "1", kind: "main", chapter_number: 1,
    importance_stars: 3, answer_ids: [], notes: [], segments: [{ id: "s", type: "text", text }],
  }, answers: [],
});

describe("personal study sync", () => {
  it("does not offer a new PC with only a reading position as the first source", () => {
    const pc = emptyState();
    pc.position = { id: "q", offset: 35 };
    expect(hasStudyRecords(pc)).toBe(false);
    pc.study = { ...emptyStudy(), hidden: { q: "paused" } };
    expect(hasStudyRecords(pc)).toBe(true);
  });

  it("preserves independent offline events, annotations and a remote undo", () => {
    const base = sharedState({ ...emptyState(), mistakes: [event("old")] });
    const phone = structuredClone(base);
    const pc = structuredClone(base);
    phone.mistakes.push(event("phone"));
    phone.tags.q = ["復習"];
    phone.study = { ...emptyStudy(), hidden: { q: "mastered" }, knownBlanks: { b: true } };
    pc.mistakes = [event("pc")];
    pc.study = { ...emptyStudy(), chapterStars: { 4: 3 }, markerColors: { "q:1": "pink" } };
    pc.flags.q = true;
    const result = mergeChanges(base, phone, pc);
    expect(result.mistakes.map(m => m.id).sort()).toEqual(["pc", "phone"]);
    expect(result).toMatchObject({
      tags: phone.tags, flags: pc.flags,
      study: { hidden: { q: "mastered" }, knownBlanks: { b: true }, chapterStars: { 4: 3 }, markerColors: { "q:1": "pink" } },
    });
    expect(mergeChanges(base, phone, result)).toEqual(result);
  });

  it("keeps device presentation local and uses the new reading position", () => {
    const base = sharedState(emptyState());
    const phone = { ...base, position: { id: "q3", offset: 92 } };
    const pc = { ...base, settings: { fontSize: 35 }, flags: { q: true } };
    expect(mergeChanges(base, pc, phone).position).toEqual(phone.position);
    expect(mergeChanges(base, phone, pc).position).toEqual(phone.position);
    expect(sharedState(pc)).not.toHaveProperty("settings");
    expect(mergeChanges(base, phone, pc)).not.toHaveProperty("settings");
  });

  it("requires a choice on concurrent edits, including a reset", () => {
    const base = sharedState(emptyState());
    const a = { ...base, edits: { q: edit("スマホ") } };
    const b = { ...base, edits: { q: edit("PC") } };
    expect(() => mergeChanges(base, a, b)).toThrow("同じ問題");
    expect(() => mergeChanges(a, base, b)).toThrow("同じ問題");
    expect(mergeChanges(base, a, b, "local").edits).toEqual(a.edits);
    expect(mergeChanges(a, base, b, "cloud").edits).toEqual(b.edits);
  });

  it("reassembles multi-part edits with Unicode and updates only the changed part", () => {
    const state = sharedState(emptyState());
    state.edits.q = edit("歴史📚".repeat(200000));
    const parts = encodeBook(state);
    expect(parts.has("edits-2")).toBe(true);
    for (const value of parts.values()) {
      expect(new TextEncoder().encode(value).byteLength).toBeLessThan(1000000);
      expect(JSON.parse(JSON.stringify(value))).toBe(value);
    }
    const decoded = decodeBook(parts);
    expect(decoded).toEqual(state);
    decoded.mistakes.push(event("m"));
    const changed = [...encodeBook(decoded)].filter(([k, v]) => parts.get(k) !== v);
    expect(changed.map(([key]) => key)).toEqual(["mistakes-0"]);
  });

  it("stores the acknowledged copy independently of newer local changes", async () => {
    const base = emptyState();
    const next = { ...base, flags: { q: true } };
    await commitSync("test", base, next);
    expect(await readSyncBase("test")).toEqual(base);
    expect(await readSyncBase("other")).toBeUndefined();
  });
});
