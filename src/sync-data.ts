import { emptyStudy, type Session, type UserState } from "./store";

export type SharedState = Omit<UserState, "settings">;

export function hasStudyRecords(state: SharedState) {
  return state.mistakes.length > 0 ||
    [state.edits, state.tags, state.flags, ...Object.values(state.study ?? {})]
      .some(map => map && Object.keys(map).length > 0);
}

export function sharedState(state: SharedState): SharedState {
  return {
    edits: state.edits, flags: state.flags, tags: state.tags,
    mistakes: state.mistakes, sessions: state.sessions,
    filters: state.filters, searchReturn: state.searchReturn,
    position: state.position, study: state.study ?? emptyStudy(),
  };
}

function same(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function mergeMap<T>(
  base: Record<string, T>, local: Record<string, T>, remote: Record<string, T>,
  conflict?: (mine: T | undefined, theirs: T | undefined) => T | undefined,
) {
  const merged = new Map(Object.entries(remote));
  for (const id of new Set([...Object.keys(base), ...Object.keys(local)])) {
    if (same(local[id], base[id])) continue;
    const value = conflict && !same(remote[id], base[id]) && !same(local[id], remote[id])
      ? conflict(local[id], remote[id])
      : local[id];
    if (value === undefined) merged.delete(id);
    else merged.set(id, value);
  }
  return Object.fromEntries(merged);
}

function byId<T extends { id: string }>(rows: T[]) {
  return Object.fromEntries(rows.map(row => [row.id, row]));
}

function combineSessions(a?: Session, b?: Session) {
  if (!a || !b) return a ?? b;
  return { ...a, endedAt: a.endedAt ?? b.endedAt, viewed: [...new Set([...a.viewed, ...b.viewed])] };
}

// Compare against the last acknowledged copy, so a stale device cannot re-add
// a deleted event or clear an unrelated edit made on another device.
export function mergeChanges(base: SharedState, local: SharedState, remote: SharedState, prefer?: "local" | "cloud"): SharedState {
  const sessions = mergeMap(byId(base.sessions), byId(local.sessions), byId(remote.sessions), combineSessions);
  const mistakes = mergeMap(byId(base.mistakes), byId(local.mistakes), byId(remote.mistakes));
  const study = (s: SharedState) => s.study ?? emptyStudy();
  const [b, l, r] = [study(base), study(local), study(remote)];
  const moved = local.position?.id !== base.position?.id;
  const filtersChanged = !same(local.filters, base.filters);
  const useLocalView = filtersChanged || (moved && same(remote.filters, base.filters) &&
    remote.position?.id === base.position?.id);
  return {
    edits: mergeMap(base.edits, local.edits, remote.edits, (mine, theirs) => {
      if (prefer) return prefer === "local" ? mine : theirs;
      throw new Error("同じ問題を両端末で編集したため、同期を一時停止しました。");
    }),
    flags: mergeMap(base.flags, local.flags, remote.flags),
    tags: mergeMap(base.tags, local.tags, remote.tags),
    sessions: Object.values(sessions).sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    mistakes: Object.values(mistakes).sort((a, b) => a.at.localeCompare(b.at)),
    study: {
      hidden: mergeMap(b.hidden, l.hidden, r.hidden),
      knownBlanks: mergeMap(b.knownBlanks, l.knownBlanks, r.knownBlanks),
      forceHidden: mergeMap(b.forceHidden, l.forceHidden, r.forceHidden),
      markerColors: mergeMap(b.markerColors, l.markerColors, r.markerColors),
      chapterStars: mergeMap(b.chapterStars ?? {}, l.chapterStars ?? {}, r.chapterStars ?? {}),
    },
    position: useLocalView ? local.position : remote.position,
    filters: useLocalView ? local.filters : remote.filters,
    searchReturn: useLocalView ? local.searchReturn : remote.searchReturn,
  };
}

// The active session and reading position change much more often than edits.
// Split UTF-8 payloads below the Firestore document limit, including large photos.
export function encodeBook(state: SharedState) {
  const { position, filters, searchReturn, sessions, edits, mistakes, ...study } = sharedState(state);
  const parts = new Map<string, string>();
  function put(key: string, value: unknown) {
    const json = JSON.stringify(value);
    let start = 0;
    let part = 0;
    while (start < json.length) {
      let end = Math.min(start + 240000, json.length);
      if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1])) end--;
      parts.set(key + "-" + part++, json.slice(start, end));
      start = end;
    }
  }
  put("view", { position, filters, searchReturn });
  put("edits", edits);
  put("mistakes", mistakes);
  put("study", study);
  put("sessions", sessions.slice(0, -1));
  put("recent", sessions.slice(-1));
  return parts;
}

export function decodeBook(parts: Map<string, string>): SharedState {
  function read(key: string) {
    let json = "";
    for (let i = 0; parts.has(key + "-" + i); i++) json += parts.get(key + "-" + i);
    return JSON.parse(json);
  }
  return {
    ...read("study"), ...read("view"), edits: read("edits"), mistakes: read("mistakes"),
    sessions: [...read("sessions"), ...read("recent")],
  };
}
