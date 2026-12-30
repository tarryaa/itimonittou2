import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BookOpen,
  SlidersHorizontal,
  Eye,
  EyeOff,
  History,
  Settings,
  Plus,
  Minus,
  Ellipsis,
  X,
  Download,
  Upload,
  Search,
  ChevronRight,
  Bookmark,
  Check,
  Lock,
  RotateCcw,
} from "lucide-react";
import type {
  Dataset,
  StudyQuestion,
  Question,
  Answer,
  PageExtra,
} from "./model";
import { chapterLabel, hasPhotoReview, isLearningHint, normalizeDataset, parseDataset, validateDataset } from "./dataset";
import { applyMaterialCorrections } from "./material-corrections";
import readingChecks from "./reading-checks.generated.json";
import {
  emptyStudy,
  AUTO_SCROLL_SPEEDS,
  DEFAULT_COMPLETED_DIMMING,
  appendPublishedChapters,
  loadAppData,
  readSyncBackup,
  saveState,
  saveDataset,
  exportBackup,
  validateBackup,
  restoreBackup,
  mergeDataset,
  recoverBeforeRestore,
} from "./store";
import type { UserState, Position, AppData, AppTheme } from "./store";
import { defaultFilters, filterQuestions, formatJapaneseDate } from "./filters";
import type { Filters } from "./filters";
import Editor from "./Editor";
import SearchSheet from "./SearchSheet";
import { ContentsSheet, FilterSheet } from "./StudySheets";
import { Segments } from "./Segments";
import { registerPwa } from "./pwa";
import TableContent from "./TableContent";
import VirtualBook, { type BookHandle } from "./VirtualBook";
import Modal from "./Sheet";
import ThemePicker from "./ThemePicker";
import { applyTheme, resolveAccent } from "./theme";
import AccentPicker from "./AccentPicker";
import { readingBoundary } from "./reading-position";
import { StudyDisplayProvider, useStudyDisplay } from "./RevealContext";
import { DesktopIndex, DesktopQuestions, DesktopReview, DesktopSync, useDesktop } from "./DesktopStudy";
import { useSync } from "./use-sync";
import { hasStudyRecords } from "./sync-data";
import DisplaySettings from "./DisplaySettings";
import type { StudyState, RevealSettings, ReadingFont } from "./store";
import { useAutoScroll } from "./auto-scroll";
import { SupplementalFigure } from "./SupplementalImages";

const uid = () => crypto.randomUUID();
const autoScrollLabels = {
  off: { status: "OFF", action: "自動送り OFF。タップで開始" },
  on: { status: "ON", action: "自動送り ON。もう一度タップして固定" },
  locked: {
    status: "固定",
    action: "自動送り 固定。画面をタップしても続行。もう一度タップして停止",
  },
};
function documentPosition(): Position | undefined {
  const elements = document.querySelectorAll<HTMLElement>("[data-qid]");
  if (!elements.length) return;
  const boundary = readingBoundary();
  let l = 0,
    r = elements.length - 1;
  while (l < r) {
    const m = Math.floor((l + r) / 2);
    if (elements[m].getBoundingClientRect().bottom < boundary) l = m + 1;
    else r = m;
  }
  const e = elements[l];
  return { id: e.dataset.qid!, offset: e.getBoundingClientRect().top };
}
function textValue(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(textValue).join("・");
  if (typeof v === "object")
    return Object.entries(v)
      .map(([k, x]) => `${k}: ${textValue(x)}`)
      .join(" / ");
  return String(v);
}

function ExtraContent({ extra, all }: { extra: PageExtra; all: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const [revealed, setRevealed] = useState(new Set<string>());
  useEffect(() => {
    if (!all) setRevealed((old) => (old.size ? new Set() : old));
  }, [all]);
  useEffect(() => {
    if (all || !revealed.size) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) setRevealed(new Set());
      },
      { rootMargin: "650px 0px" },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [all, revealed.size]);
  return (
    <aside ref={ref} className="page-extra">
      <strong>{extra.heading || extra.title || "学習のヒント"}</strong>
      {extra.segments && (
        <Segments
          segments={extra.segments}
          answers={[]}
          allVisible={all}
          revealed={revealed}
          onToggle={(id) =>
            setRevealed((p) => {
              const n = new Set(p);
              n.has(id) ? n.delete(id) : n.add(id);
              return n;
            })
          }
        />
      )}
      {extra.summary && <p>{extra.summary}</p>}
      {typeof extra.note === "string" && <small>{extra.note}</small>}
    </aside>
  );
}
interface CardProps {
  item: StudyQuestion;
  edit?: { question: Question; answers: Answer[] };
  count: number;
  flagged: boolean;
  all: boolean;
  onAction: (action: string, id: string) => void;
}
const QuestionCard = memo(function QuestionCard({
  item,
  edit,
  count,
  flagged,
  all,
  onAction,
}: CardProps) {
  const ref = useRef<HTMLElement>(null);
  const [revealed, setRevealed] = useState(new Set<string>());
  const q = edit?.question ?? item.source;
  const answers = edit?.answers ?? item.answers;
  const branch = q.kind === "subquestion";
  const { study } = useStudyDisplay();
  const visibleNotes = useMemo(
    () => q.notes.filter((note) => note.kind !== "table_caption" || !item.tables.length),
    [q.notes, item.tables.length],
  );
  const blanks = useMemo(
    () => [...q.segments, ...visibleNotes.flatMap((note) => note.segments)]
      .filter((segment) => segment.type === "blank"),
    [q.segments, visibleNotes],
  );
  const completed = blanks.length > 0 &&
    blanks.every((segment) => study?.knownBlanks[segment.id]);
  const planBlanks = new Map(item.tables.flatMap((table) =>
    [...(table.temple_plans ?? []), ...(table.city_plan?.markers ?? [])].flatMap(({ blank_id, answer_id }) => {
      const segment = q.segments.find((s) =>
        s.id === blank_id && s.type === "blank" && s.answer_id === answer_id,
      );
      return segment && answers.some((a) => a.id === answer_id && a.blank_id === blank_id)
        ? [[blank_id, segment] as const]
        : [];
    }),
  ));
  useEffect(() => {
    if (!all) setRevealed((old) => (old.size ? new Set() : old));
  }, [all, edit]);
  useEffect(() => {
    if (all || !revealed.size) return;
    const observer = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) setRevealed(new Set());
      },
      { rootMargin: "650px 0px 650px 0px" },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [all, revealed.size]);
  const toggle = (id: string) =>
    setRevealed((old) => {
      const next = new Set(old);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  return (
    <article
      ref={ref}
      data-qid={q.id}
      className={`question study-question${branch ? " subquestion" : ""}${completed ? " is-completed" : ""}`}
    >
      <div className="question-meta">
        <span className="q-number">
          {branch && (
            <span className="parent-number">問{q.parent_printed_number}</span>
          )}
          <span className="number-label">{branch ? "枝問" : "問"}</span>
          <b>{q.printed_number}</b>
        </span>
        {q.importance_stars != null && (
          <span className="stars" aria-label={`重要度 ${q.importance_stars}`}>
            <span aria-hidden="true">
              {"★".repeat(q.importance_stars)}
              <span className="unfilled-stars">
                {"☆".repeat(3 - q.importance_stars)}
              </span>
            </span>
          </span>
        )}
        {edit && <span className="edited">編集済</span>}
        {completed && <span className="question-completed">全空欄に○</span>}
        <span className="page-number">p.{item.pageNumber}</span>
        <button
          type="button"
          className="more-button"
          aria-label="問題の編集とタグ"
          onClick={() => onAction("menu", q.id)}
        >
          <Ellipsis size={19} aria-hidden="true" />
        </button>
      </div>
      <div className="question-text">
        <Segments
          segments={planBlanks.size ? q.segments.filter((s) => !planBlanks.has(s.id)) : q.segments}
          answers={answers}
          allVisible={all}
          revealed={revealed}
          onToggle={toggle}
        />
        {q.source_label && <small className="exam-source">（{q.source_label}）</small>}
      </div>
      {visibleNotes.map((note) => (
        <div
          className="note"
          key={note.id}
          style={{
            fontSize: note.style?.size === "body" ? "1em" : undefined,
            paddingLeft: note.style?.indent
              ? `${note.style.indent}em`
              : undefined,
          }}
        >
          <span className="note-marker">{note.marker || "補足"}</span>
          <span>
            <Segments
              segments={note.segments}
              answers={answers}
              allVisible={all}
              revealed={revealed}
              onToggle={toggle}
            />
            {note.source_label && <small className="exam-source">（{note.source_label}）</small>}
          </span>
        </div>
      ))}
      {q.supplementalImages?.map((image, index) => (
        <SupplementalFigure key={image.id} image={image} number={index + 1} />
      ))}
      {item.tables.map((t) => (
        <TableContent
          key={t.id}
          table={t}
          all={all}
          answers={answers}
          renderPlanBlank={(blankId) => {
            const segment = planBlanks.get(blankId);
            return segment && (
              <Segments
                segments={[segment]}
                answers={answers}
                allVisible={all}
                revealed={revealed}
                onToggle={toggle}
              />
            );
          }}
        />
      ))}
      {item.extras.map((e) => (
        <ExtraContent key={e.id} extra={e} all={all} />
      ))}
      <div className="question-actions">
        <button
          type="button"
          className={`flag${flagged ? " active" : ""}`}
          aria-label="注意マーク"
          aria-pressed={flagged}
          onClick={() => onAction("flag", q.id)}
        >
          <span className="flag-symbol" aria-hidden="true">
            !
          </span>
          {flagged ? "注意済" : "注意"}
        </button>
        <div className="counter" role="group" aria-label="間違いの記録">
          <button
            type="button"
            className="count-value"
            aria-label="間違い履歴を開く"
            onClick={() => onAction("history", q.id)}
          >
            <History size={15} aria-hidden="true" />
            {count}
          </button>
          <button
            type="button"
            className="undo-mistake"
            aria-label="間違いを1回取り消す"
            disabled={!count}
            onClick={() => onAction("minus", q.id)}
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            className="add-mistake"
            aria-label="間違いを1回記録"
            onClick={() => onAction("plus", q.id)}
          >
            <Plus size={16} aria-hidden="true" />
            間違えた
          </button>
        </div>
      </div>
    </article>
  );
});
function download(name: string, content: string) {
  const u = URL.createObjectURL(
    new Blob([content], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 10000);
}
function newSession(state: UserState): UserState {
  const now = new Date().toISOString();
  return {
    ...state,
    sessions: [
      // The last session is local. Other devices can still be studying.
      ...state.sessions.map((s, i) => (i === state.sessions.length - 1 && !s.endedAt ? { ...s, endedAt: now } : s)),
      { id: uid(), startedAt: now, viewed: [] },
    ],
  };
}

export default function App() {
  const desktop = useDesktop();
  const [sourceData, setSourceData] = useState<Dataset>();
  const data = useMemo(
    () => sourceData && applyMaterialCorrections(sourceData),
    [sourceData],
  );
  const [state, setState] = useState<UserState>();
  const stateRef = useRef<UserState | undefined>(undefined);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const lookupQuery = useRef("");
  const [lookup, setLookup] = useState<{ id: string; origin?: Position }>();
  const lookupRef = useRef(lookup);
  useLayoutEffect(() => { lookupRef.current = lookup; }, [lookup]);
  const [panel, setPanel] = useState("");
  const [target, setTarget] = useState("");
  const [all, setAll] = useState(false);
  const [current, setCurrent] = useState("");
  const pending = useRef<Position | undefined>(undefined);
  const alignToBar = useRef(false);
  const book = useRef<BookHandle>(null);
  const autoScrollControls = useRef<HTMLDivElement>(null);
  const editReturn = useRef<Position | undefined>(undefined);
  const filterReturn = useRef<Position | undefined>(undefined);
  const published = useRef<Dataset | undefined>(undefined);
  const initialized = useRef(false);
  const [draftFilters, setDraftFilters] = useState<Filters>({
    ...defaultFilters,
  });
  const [importPreview, setImportPreview] = useState<{
    kind: "backup" | "dataset";
    value: AppData;
    conflicts: string[];
    added: number;
  }>();
  const [update, setUpdate] = useState<() => void>();
  const importing = useRef(false);
  const [importBusy, setImportBusy] = useState(false);
  const sessionId = useRef("");
  const sync = useSync(data, () => stateRef.current!, next => {
    const before = stateRef.current!;
    const moved = next.position?.id !== before.position?.id ||
      JSON.stringify(next.filters) !== JSON.stringify(before.filters);
    if (moved) {
      pending.current = next.position;
      alignToBar.current = Boolean(next.position);
      setLookup(undefined);
    } else {
      pending.current = documentPosition();
    }
    stateRef.current = next;
    setState(next);
  }, Boolean(importBusy || importPreview || (panel && panel !== "settings" && panel !== "sync")), panel === "sync");
  const notifySync = useRef(sync.changed);
  notifySync.current = sync.changed;
  const updateState = useCallback((fn: (s: UserState) => UserState) => {
    const old = stateRef.current;
    if (!old) return;
    const next = fn(old);
    stateRef.current = next;
    // Journal synchronously before rendering confirmation, then commit to IndexedDB.
    const changed: ("edits" | "learning" | "preferences")[] = [];
    if (next.edits !== old.edits) changed.push("edits");
    if (
      next.mistakes !== old.mistakes ||
      next.flags !== old.flags ||
      next.tags !== old.tags ||
      next.study !== old.study ||
      next.sessions !== old.sessions
    )
      changed.push("learning");
    if (
      next.position !== old.position ||
      next.filters !== old.filters ||
      next.settings !== old.settings ||
      next.searchReturn !== old.searchReturn
    )
      changed.push("preferences");
    if (changed.length)
      void saveState(next, { changed }).catch((e) =>
        setError(`保存できませんでした: ${e}`),
      );
    setState(next);
    notifySync.current();
  }, []);
  useLayoutEffect(() => {
    if (state)
      applyTheme(state.settings.theme ?? "classic", state.settings.accent);
  }, [!!state, state?.settings.theme, state?.settings.accent]);
  useEffect(() => {
    let live = true;
    fetch(`${import.meta.env.BASE_URL}data/original.json`)
      .then((r) => {
        if (!r.ok) throw new Error("教材の読み込みに失敗しました");
        return r.json();
      })
      .then(parseDataset)
      .then((initial) => {
        published.current = initial;
        return loadAppData(initial);
      })
      .then((result) => {
        if (!live) return;
        const s = newSession(result.state);
        sessionId.current = s.sessions.at(-1)!.id;
        pending.current = s.position;
        stateRef.current = s;
        void saveState(s).catch((e) => setError(`保存できませんでした: ${e}`));
        setSourceData(result.dataset);
        setState(s);
        initialized.current = true;
      })
      .catch((e) => setError(String(e)));
    registerPwa((apply) => setUpdate(() => apply));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const flush = () => {
      if (importing.current) return;
      if (stateRef.current) {
        stateRef.current = {
          ...stateRef.current,
          position: lookupRef.current ? lookupRef.current.origin : documentPosition() ?? stateRef.current.position,
        };
        notifySync.current(true);
        void saveState(stateRef.current, { changed: ["preferences"] }).catch((e) =>
          setError(`保存できませんでした: ${e}`),
        );
      }
    };
    window.addEventListener("pagehide", flush);
    const visibility = () => {
      if (document.hidden) flush();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(timer);
  }, [toast]);
  const questions = useMemo(() => (data ? normalizeDataset(data) : []), [data]);
  const matches = useMemo(
    () => (state ? filterQuestions(questions, state) : []),
    [
      questions,
      state?.filters,
      state?.mistakes,
      state?.flags,
      state?.tags,
      state?.edits,
      state?.sessions,
      state?.study?.hidden,
      state?.study?.chapterStars,
    ],
  );
  const filtered = useMemo(() => {
    if (!lookup || matches.some(q => q.id === lookup.id)) return matches;
    return questions.filter(q => q.id === lookup.id);
  }, [questions, matches, lookup]);
  const autoScrollSpeed = state?.settings.autoScrollSpeed ?? 1;
  const autoScroll = useAutoScroll({
    book,
    controls: autoScrollControls,
    speed: autoScrollSpeed,
    suspended: Boolean(panel || importPreview || !filtered.length),
  });
  const autoScrollLabel = autoScrollLabels[autoScroll.mode];
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of state?.mistakes ?? [])
      m.set(e.questionId, (m.get(e.questionId) ?? 0) + 1);
    return m;
  }, [state?.mistakes]);
  const currentQ = filtered.find((q) => q.id === current) ?? filtered[0];
  const selected = questions.find((q) => q.id === target);
  const activeQ =
    selected && (state?.edits[target]?.question ?? selected.source);
  const activeAnswers =
    selected && (state?.edits[target]?.answers ?? selected.answers);
  const capture = useCallback(
    (): Position | undefined =>
      documentPosition() ?? stateRef.current?.position,
    [],
  );
  useLayoutEffect(() => {
    if (!data || !state || !pending.current) return;
    const anchor = pending.current;
    pending.current = undefined;
    let id = anchor.id;
    if (!filtered.some((q) => q.id === id)) {
      const index = questions.findIndex((q) => q.id === id);
      id = filtered.reduce(
        (best, q) =>
          Math.abs(q.order - index) < Math.abs(best.order - index) ? q : best,
        filtered[0] ?? ({ order: 0, id: "" } as StudyQuestion),
      ).id;
    }
    // Measure after the search return controls have appeared or disappeared.
    // Keep the preceding row clear of the reading boundary even with
    // fractional browser pixels after a desktop jump.
    const offset = alignToBar.current ? readingBoundary() - (desktop ? 2 : 0) : anchor.offset;
    alignToBar.current = false;
    book.current?.restore({ id, offset: id === anchor.id ? offset : 150 });
    setCurrent(id);
  }, [
    filtered,
    lookup,
    state?.position,
    data,
    state?.settings.fontSize,
    state?.settings.readingFont,
    state?.settings.theme,
    state?.filters,
    state?.edits,
  ]);
  useEffect(() => {
    if (!initialized.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      // Continuous scrolling must still advance the page number and save progress.
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        const p = capture();
        if (!p) return;
        if (book.current?.isRestoring()) return;
        setCurrent(p.id);
        const s = stateRef.current;
        if (!s) return;
        const next = {
          ...s,
          position: lookupRef.current ? lookupRef.current.origin : p,
          sessions: s.sessions.map((session) =>
            session.id === sessionId.current && !session.viewed.includes(p.id)
              ? { ...session, viewed: [...session.viewed, p.id] }
              : session,
          ),
        };
        stateRef.current = next;
        if (s.position?.id !== next.position?.id || s.sessions.at(-1)?.viewed !== next.sessions.at(-1)?.viewed) notifySync.current();
        // Scrolling saves only the small preference record, without rendering the app.
        void saveState(next, { changed: ["preferences"] }).catch((e) =>
          setError(`保存できませんでした: ${e}`),
        );
      }, 180);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("bookpositionchange", onScroll);
    onScroll();
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("bookpositionchange", onScroll);
    };
  }, [!!state, capture, updateState]);
  const action = useCallback(
    (type: string, id: string) => {
      if (["plus", "minus", "flag"].includes(type))
        pending.current = documentPosition();
      if (type === "plus")
        updateState((s) => ({
          ...s,
          mistakes: [
            ...s.mistakes,
            {
              id: uid(),
              questionId: id,
              at: new Date().toISOString(),
              sessionId: sessionId.current,
            },
          ],
        }));
      if (type === "minus")
        updateState((s) => {
          let last = -1;
          for (let i = s.mistakes.length - 1; i >= 0; i--) {
            if (s.mistakes[i].questionId === id) {
              last = i;
              break;
            }
          }
          return { ...s, mistakes: s.mistakes.filter((_, i) => i !== last) };
        });
      if (type === "flag")
        updateState((s) => ({
          ...s,
          flags: { ...s.flags, [id]: !s.flags[id] },
        }));
      if (["history", "menu"].includes(type)) {
        editReturn.current = documentPosition();
        setTarget(id);
        setPanel(type);
      }
    },
    [updateState],
  );
  function applyFilters(f: Filters) {
    setLookup(undefined);
    const before = stateRef.current!;
    const position =
      panel === "filters" ? (filterReturn.current ?? capture()) : capture();
    const startingSearch =
      !before.filters.query.trim() && Boolean(f.query.trim());
    const endingSearch =
      Boolean(before.filters.query.trim()) && !f.query.trim();
    pending.current = endingSearch
      ? (before.searchReturn?.position ?? position)
      : position;
    updateState((s) => ({
      ...s,
      filters: f,
      position: pending.current,
      searchReturn:
        startingSearch && position
          ? { position, filters: { ...before.filters } }
          : endingSearch
            ? undefined
            : s.searchReturn,
    }));
    setPanel("");
  }
  const changeStudy = useCallback(
    (patch: Partial<StudyState>) => {
      if (patch.hidden) pending.current = documentPosition();
      updateState((s) => ({
        ...s,
        study: { ...emptyStudy(), ...s.study, ...patch },
      }));
    },
    [updateState],
  );
  function restoreEditorPosition() {
    const position = editReturn.current;
    setPanel("");
    if (position) requestAnimationFrame(() => book.current?.restore(position));
  }
  async function readFile(file: File, kind: "backup" | "dataset") {
    try {
      const content = JSON.parse(await file.text());
      if (kind === "backup") {
        const value = validateBackup(content);
        value.dataset = appendPublishedChapters(value.dataset, published.current);
        setImportPreview({ kind, value, conflicts: [], added: 0 });
      } else {
        const incoming = parseDataset(content);
        const result = mergeDataset(sourceData!, incoming);
        setImportPreview({
          kind,
          value: { dataset: result.dataset, state: state! },
          conflicts: result.conflicts,
          added: result.added,
        });
      }
    } catch (e) {
      setError(String(e));
    }
  }
  async function acceptImport() {
    if (!importPreview || importing.current) return;
    importing.current = true;
    setImportBusy(true);
    try {
      await saveState(stateRef.current!);
      let result = importPreview.value;
      if (importPreview.kind === "backup") {
        result = await restoreBackup(
          exportBackup(result.dataset, result.state),
        );
        result = { ...result, state: newSession(result.state) };
        sessionId.current = result.state.sessions.at(-1)!.id;
      } else {
        await saveDataset(result.dataset);
        result = { ...result, state: stateRef.current! };
      }
      setLookup(undefined);
      pending.current = result.state.position;
      stateRef.current = result.state;
      await saveState(result.state);
      setSourceData(result.dataset);
      setState(result.state);
      setImportPreview(undefined);
      setAll(false);
      setToast("データを保存しました");
    } catch (e) {
      setError(String(e));
    } finally {
      importing.current = false;
      setImportBusy(false);
    }
  }
  async function undoRestore() {
    if (
      importing.current ||
      !confirm("復元を取り消し、復元直前のデータに戻しますか？")
    )
      return;
    importing.current = true;
    setImportBusy(true);
    try {
      await saveState(stateRef.current!);
      const result = await recoverBeforeRestore();
      const next = newSession(result.state);
      sessionId.current = next.sessions.at(-1)!.id;
      stateRef.current = next;
      await saveState(next);
      setLookup(undefined);
      pending.current = next.position;
      setSourceData(result.dataset);
      setState(next);
      setAll(false);
      setToast("復元前のデータに戻しました");
    } catch (e) {
      setError(String(e));
    } finally {
      importing.current = false;
      setImportBusy(false);
    }
  }

  const activeFilter = useMemo(
    () =>
      state
        ? Object.entries(state.filters).filter(
            ([k, v]) => v !== defaultFilters[k as keyof Filters],
          ).length
        : 0,
    [state?.filters],
  );
  const pageExtras = useMemo(() => data?.page_extras?.filter((extra) => !isLearningHint(extra)) ?? [], [data]);
  const emptyPages = useMemo(() => {
    if (!data) return [];
    const occupied = new Set(data.questions.map((q) => q.page_id));
    const supplementalPages = new Set([...pageExtras, ...(data.tables ?? [])].map((extra) => extra.page_id));
    return data.pages.filter((p) => !occupied.has(p.id) &&
      (p.content_type !== "learning_hint" || supplementalPages.has(p.id)));
  }, [data, pageExtras]);
  const renderRow = useCallback(
    (q: StudyQuestion, i: number) => {
      if (!state || !data) return null;
      return (
        <>
          {(!i || q.chapter !== filtered[i - 1].chapter) && (
            <div className="chapter-opening">
              <div>
                <span className="chapter-era">{q.era}</span>
                <h2 className="chapter-heading">
                  <span>{chapterLabel(q)}</span>
                  {q.chapter}
                </h2>
              </div>
              <img
                src={`${import.meta.env.BASE_URL}art/chapter-landscape.webp`}
                alt=""
                width="220"
                height="110"
              />
            </div>
          )}
          <QuestionCard
            item={q}
            edit={state.edits[q.id]}
            count={counts.get(q.id) ?? 0}
            flagged={!!state.flags[q.id]}
            all={all}
            onAction={action}
          />
          {!activeFilter &&
            (!filtered[i + 1] || filtered[i + 1].pageNumber > q.pageNumber) &&
            emptyPages
              .filter(
                (p) =>
                  p.page_number > q.pageNumber &&
                  p.page_number < (filtered[i + 1]?.pageNumber ?? Infinity),
              )
              .map((p) => (
                <section key={p.id} className="empty-page">
                  <h3>
                    p.{p.page_number} {p.chapter}
                  </h3>
                  {pageExtras
                    ?.filter((e) => e.page_id === p.id)
                    .map((e) => (
                      <ExtraContent extra={e} key={e.id} all={all} />
                    ))}
                  {data.tables
                    ?.filter((t) => t.page_id === p.id)
                    .map((t) => (
                      <TableContent
                        table={t}
                        key={t.id}
                        all={all}
                        answers={data.answers}
                      />
                    ))}
                  {!pageExtras.some((e) => e.page_id === p.id) &&
                    !data.tables?.some((t) => t.page_id === p.id) && (
                    <p className="muted">
                      このページの本文は教材JSONに収録されていません。
                    </p>
                  )}
                </section>
              ))}
        </>
      );
    },
    [
      data,
      filtered,
      state?.edits,
      state?.flags,
      counts,
      all,
      action,
      activeFilter,
      emptyPages,
      pageExtras,
    ],
  );
  const jumpToQuestion = useCallback((q: StudyQuestion) => {
    alignToBar.current = true;
    const position = { id: q.id, offset: readingBoundary() };
    pending.current = position;
    setLookup(undefined);
    updateState((s) => ({ ...s, position }));
    setPanel("");
  }, [updateState]);
  const audit = useMemo(
    () => (data && panel === "audit" ? validateDataset(data) : undefined),
    [data, panel],
  );
  if (!state || !data)
    return (
      <div className="loading">
        <BookOpen size={42} />
        <h1>日本史の栞</h1>
        <p>{error || "教材と学習記録を読み込んでいます…"}</p>
      </div>
    );
  return (
    <>
      {desktop && (
        <aside className="desk-index" aria-label="章の目次">
          <DesktopIndex questions={questions} visible={matches} chapter={currentQ?.source.chapter_number}
            ratings={state.study?.chapterStars} jump={jumpToQuestion} />
          <DesktopSync message={sync.status.step === "active" ? sync.status.message :
            sync.status.step === "conflict" || sync.status.step === "error" ? "同期を確認" : "スマホ・PCの同期"}
            open={() => setPanel("sync")} />
        </aside>
      )}
      <main
        className="app-main"
        data-reading-font={state.settings.readingFont ?? "mixed"}
        style={
          {
            "--study-font": `${state.settings.fontSize}px`,
            "--completed-dimming": `${state.settings.completedDimming ?? DEFAULT_COMPLETED_DIMMING}%`,
          } as React.CSSProperties
        }
      >
        <div className={lookup ? "reading-bar has-lookup" : "reading-bar"}>
          <button
            onClick={() => {
              if (!book.current?.isRestoring()) {
                const position = documentPosition();
                if (position) setCurrent(position.id);
              }
              setPanel("contents");
            }}
            aria-label="時代・章を選ぶ"
          >
            <Bookmark size={17} />
            <span>
              <small>
                {currentQ?.era} · {chapterLabel(currentQ)}
                {currentQ && !!state.study?.chapterStars?.[currentQ.source.chapter_number] &&
                  ` ★${state.study.chapterStars[currentQ.source.chapter_number]}`}
              </small>
              <b>{currentQ?.chapter || "目次"}</b>
            </span>
            <ChevronRight size={16} />
          </button>
          <div className="reading-count">
            <div className="reading-progress">
              {currentQ && <span>p.{currentQ.pageNumber}</span>}
              <small className="study-status">
                {filtered.length.toLocaleString()} /{" "}
                {questions.length.toLocaleString()} 問
              </small>
            </div>
            <div className="auto-scroll-controls" ref={autoScrollControls}>
              <button
                type="button"
                data-mode={autoScroll.mode}
                aria-label={autoScrollLabel.action}
                title={autoScrollLabel.action}
                onClick={autoScroll.cycle}
                disabled={!filtered.length}
              >
                自動送り {autoScrollLabel.status}
                {autoScroll.mode === "locked" && <Lock size={12} aria-hidden="true" />}
              </button>
              <select
                aria-label="自動送りの速度"
                value={autoScrollSpeed}
                onChange={(event) => {
                  const selectedSpeed = Number(event.currentTarget.value);
                  const autoScrollSpeed = AUTO_SCROLL_SPEEDS.find((speed) => speed === selectedSpeed);
                  if (autoScrollSpeed === undefined) return;
                  updateState((s) => ({ ...s, settings: { ...s.settings, autoScrollSpeed } }));
                }}
              >
                {AUTO_SCROLL_SPEEDS.map((speed) => (
                  <option key={speed} value={speed}>{speed}×</option>
                ))}
              </select>
            </div>
          </div>
          {lookup && (
            <div className="lookup-strip">
              <button onClick={() => setPanel("search")}>検索結果に戻る</button>
              {filtered !== matches && <span>絞り込み対象外</span>}
              <button onClick={() => {
                pending.current = lookup.origin;
                setLookup(undefined);
              }}>検索前に戻る</button>
            </div>
          )}
        </div>
        <aside className="era-rail" aria-label="現在の時代と章">
          <span>{currentQ?.era}</span>
          <small>
            {chapterLabel(currentQ)} · {currentQ?.chapter}
          </small>
        </aside>
        {!lookup && state.filters.query && (
          <div className="search-status">
            <span>「{state.filters.query}」の検索結果</span>
            <button
              onClick={() => applyFilters({ ...state.filters, query: "" })}
            >
              検索前に戻る
              <X size={14} />
            </button>
          </div>
        )}
        {!filtered.length && (
          <div className="empty">
            <Search />
            <h2>該当する問題がありません</h2>
            <p>条件を少し広げてみましょう。</p>
            <button
              className="primary"
              onClick={() => applyFilters({ ...defaultFilters })}
            >
              絞り込みを解除
            </button>
          </div>
        )}
        <StudyDisplayProvider
          settings={
            state.settings.reveal ?? { red: "tap", blanks: "tap", line: 0.5 }
          }
          study={state.study}
          onStudyChange={changeStudy}
        >
          <VirtualBook
            ref={book}
            items={filtered}
            renderRow={renderRow}
            layoutKey={`${state.settings.fontSize}:${state.settings.theme ?? "classic"}:${state.settings.readingFont ?? "mixed"}`}
          />
        </StudyDisplayProvider>
      </main>
      {!all &&
        (state.settings.reveal?.red === "line" ||
          state.settings.reveal?.blanks === "line") && (
          <div
            className="reveal-guide"
            style={{ top: `${state.settings.reveal.line * 100}dvh` }}
            aria-hidden="true"
          >
            <span>ここより上を表示</span>
          </div>
        )}
      <nav className="bottom-nav" aria-label="学習操作">
        {desktop && (
          <>
            <DesktopQuestions visible={filtered} current={currentQ} counts={counts} jump={jumpToQuestion} />
            <h2>学習操作</h2>
          </>
        )}
        <button
          onClick={() => {
            filterReturn.current = capture();
            setDraftFilters({ ...state.filters });
            setPanel("filters");
          }}
          className={activeFilter ? "active" : ""}
        >
          <SlidersHorizontal size={21} />
          <span>絞り込み{activeFilter ? ` · ${activeFilter}` : ""}</span>
        </button>
        <button className={lookup ? "active" : ""} onClick={() => setPanel("search")}>
          <Search size={21} />
          <span>検索</span>
        </button>
        <button
          className={all ? "active" : ""}
          onClick={() => {
            if (all)
              updateState((s) => ({
                ...s,
                settings: {
                  ...s.settings,
                  reveal: {
                    ...s.settings.reveal,
                    line: s.settings.reveal?.line ?? 0.5,
                    red: "tap",
                    blanks: "tap",
                  },
                },
              }));
            setAll(!all);
          }}
        >
          {all ? <EyeOff size={22} /> : <Eye size={22} />}
          <span>{all ? "すべて隠す" : "すべて表示"}</span>
        </button>
        <button
          onClick={() => setPanel("display")}
          aria-label="赤字と空欄の表示設定"
        >
          <Settings size={21} />
          <span>表示設定</span>
        </button>
        <button
          onClick={() => {
            setTarget("");
            setState(stateRef.current);
            setPanel("history");
          }}
        >
          <History size={22} />
          <span>学習履歴</span>
        </button>
        {desktop && <DesktopReview counts={counts} flags={state.flags} hidden={state.study?.hidden}
          filtered={!!activeFilter} filters={state.filters} apply={applyFilters} />}
      </nav>
      {toast && (
        <div role="status" className="toast">
          <Check size={17} />
          {toast}
        </div>
      )}
      {!panel && !error && (sync.status.step === "conflict" || sync.status.step === "error") && (
        <div role="alert" className="error-banner">
          <span>同期が停止しています。学習内容は端末に保存されます。</span>
          <button onClick={() => setPanel("sync")}>同期を確認</button>
        </div>
      )}
      {error && (
        <div role="alert" className="error-banner">
          <span>{error}</span>
          <button onClick={() => setError("")}>閉じる</button>
        </div>
      )}
      {update && (
        <div className="update-banner">
          新しいバージョンがあります
          <button
            onClick={async () => {
              await saveState(stateRef.current!);
              update();
            }}
          >
            保存して更新
          </button>
          <button
            aria-label="更新通知を閉じる"
            onClick={() => setUpdate(undefined)}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {panel === "display" && (
        <Modal title="赤字と空欄の表示設定" onClose={() => setPanel("")}>
          <DisplaySettings
            value={
              state.settings.reveal ?? { red: "tap", blanks: "tap", line: 0.5 }
            }
            onChange={(reveal: RevealSettings) => {
              setAll(false);
              updateState((s) => ({
                ...s,
                settings: { ...s.settings, reveal },
              }));
            }}
          />
          <h3>アクセントカラー</h3>
          <AccentPicker
            value={resolveAccent(
              state.settings.theme ?? "classic",
              state.settings.accent,
            )}
            onChange={(accent) =>
              updateState((s) => ({
                ...s,
                settings: { ...s.settings, accent },
              }))
            }
          />
          <div className="display-settings-footer">
            <button
              className="wide-button"
              onClick={() => setPanel("settings")}
            >
              <Settings size={18} />
              設定・データ管理
              <ChevronRight size={18} />
            </button>
          </div>
        </Modal>
      )}
      {panel === "hidden" && (
        <Modal title="非表示の問題" onClose={() => setPanel("")}>
          <p className="muted">一時非表示・習得済みの問題を学習に戻せます。</p>
          {!Object.keys(state.study?.hidden ?? {}).length && (
            <p className="empty">非表示の問題はありません。</p>
          )}
          {Object.entries(state.study?.hidden ?? {}).map(([id, level]) => {
            const q = questions.find((item) => item.id === id);
            return (
              <div className="hidden-row" key={id}>
                <span>
                  <small>
                    {chapterLabel(q)} · p.{q?.pageNumber} · 問
                    {q?.source.printed_number}
                  </small>
                  <b>{q?.chapter}</b>
                  <small>
                    {level === "paused" ? "一時非表示" : "習得済み"}
                  </small>
                </span>
                <button
                  onClick={() => {
                    const hidden = { ...state.study?.hidden };
                    delete hidden[id];
                    changeStudy({ hidden });
                  }}
                >
                  学習に戻す
                </button>
              </div>
            );
          })}
        </Modal>
      )}
      {panel === "search" && (
        <Modal title="教材を検索" className="lookup-sheet" onClose={() => setPanel("")}>
          <SearchSheet questions={questions} state={state} initialQuery={lookupQuery.current}
            change={(value) => { lookupQuery.current = value; }} previous={lookup?.id}
            jump={(q) => {
              alignToBar.current = true;
              pending.current = { id: q.id, offset: readingBoundary() };
              setLookup({ id: q.id, origin: lookup ? lookup.origin : capture() });
              setPanel("");
            }} />
        </Modal>
      )}
      {panel === "filters" && (
        <Modal title="問題を絞り込む" onClose={() => setPanel("")}>
          <FilterSheet
            questions={questions}
            state={state}
            draft={draftFilters}
            change={setDraftFilters}
            apply={applyFilters}
          />
        </Modal>
      )}
      {panel === "contents" && (
        <Modal title="時代・章から探す" onClose={() => setPanel("")}>
          <ContentsSheet
            questions={questions}
            current={currentQ}
            visible={matches}
            ratings={state.study?.chapterStars}
            rate={(number, stars) => {
              if (state.filters.chapterStars) pending.current = capture();
              changeStudy({ chapterStars: { ...state.study?.chapterStars, [number]: stars } });
            }}
            jump={jumpToQuestion}
          />
        </Modal>
      )}
      {panel === "menu" && selected && (
        <Modal
          title={`p.${selected.pageNumber} · 問題の管理`}
          onClose={() => setPanel("")}
        >
          <p className="muted">
            {chapterLabel(selected)} · {selected.chapter} · 問
            {selected.source.printed_number}
          </p>
          <label>
            この問題の表示
            <select
              aria-label="この問題の表示"
              value={state.study?.hidden[target] ?? "visible"}
              onChange={(e) => {
                const hidden = { ...state.study?.hidden };
                if (e.target.value === "visible") delete hidden[target];
                else hidden[target] = e.target.value as "paused" | "mastered";
                changeStudy({ hidden });
              }}
            >
              <option value="visible">学習に表示</option>
              <option value="paused">一時非表示</option>
              <option value="mastered">習得済みとして非表示</option>
            </select>
          </label>
          <details className="term-overrides">
            <summary>常時表示でも隠す赤字を選ぶ</summary>
            <p className="muted">選んだ赤字はタップするまで隠れます。</p>
            {[
              ...(activeQ?.segments ?? []),
              ...(activeQ?.notes ?? []).flatMap((n) => n.segments),
            ]
              .filter(
                (seg) =>
                  seg.type === "red_text" ||
                  (seg.style?.color === "red" && seg.type !== "blank"),
              )
              .map((seg) => (
                <label key={seg.id}>
                  <input
                    type="checkbox"
                    checked={Boolean(state.study?.forceHidden[seg.id])}
                    onChange={(e) =>
                      changeStudy({
                        forceHidden: {
                          ...state.study?.forceHidden,
                          [seg.id]: e.target.checked,
                        },
                      })
                    }
                  />
                  {seg.text}
                </label>
              ))}
          </details>
          <button
            className="wide-button primary"
            onClick={() => {
              editReturn.current ??= capture();
              setPanel("edit");
            }}
          >
            問題文・赤字・空欄・解答を編集
          </button>
          <button className="wide-button" onClick={() => setPanel("history")}>
            この問題の間違い履歴
          </button>
          <label>
            タグ（カンマ区切り）
            <input
              defaultValue={(state.tags[target] ?? []).join(", ")}
              onBlur={(e) => {
                const tags = [
                  ...new Set(
                    e.target.value
                      .split(/[,、]/)
                      .map((t) => t.trim())
                      .filter(Boolean),
                  ),
                ];
                updateState((s) => ({
                  ...s,
                  tags: { ...s.tags, [target]: tags },
                }));
              }}
            />
          </label>
          <p className="muted">
            タグは入力欄から離れると保存され、絞り込みに使えます。
          </p>
          {Boolean(activeAnswers?.length) && (
            <details className="answer-list">
              <summary>解答一覧（全文）</summary>
              <p className="muted">
                本文の空欄には、文章につながる部分を表示します。
              </p>
              <ol>
                {activeAnswers?.map((answer) => (
                  <li key={answer.id}>
                    <strong>{answer.text}</strong>
                    {answer.fill_text !== undefined &&
                      answer.fill_text !== answer.text && (
                        <small>空欄に入る文字：{answer.fill_text}</small>
                      )}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </Modal>
      )}
      {panel === "edit" && selected && activeQ && activeAnswers && (
        <Editor
          question={activeQ}
          answers={activeAnswers}
          original={selected.source}
          originalAnswers={selected.answers}
          markerChoices={state.study?.markerColors ?? {}}
          onClose={restoreEditorPosition}
          onSave={async (question, answers, markerChanges) => {
            const hasMarkerChanges = Object.keys(markerChanges).length > 0;
            const applyEdit = (s: UserState): UserState => ({
              ...s,
              edits: { ...s.edits, [target]: { question, answers } },
              ...(hasMarkerChanges && {
                study: {
                  ...emptyStudy(), ...s.study,
                  markerColors: { ...s.study?.markerColors, ...markerChanges },
                },
              }),
            });
            try {
              await saveState(applyEdit(stateRef.current!), {
                changed: hasMarkerChanges ? ["edits", "learning"] : ["edits"],
                discardFailedWrite: true,
              });
            } catch (error) {
              throw new Error(`編集を保存できませんでした。${error}`);
            }
            pending.current = editReturn.current;
            const saved = applyEdit(stateRef.current!);
            stateRef.current = saved;
            setState(saved);
            notifySync.current();
            restoreEditorPosition();
            setToast("変更を保存しました");
          }}
        />
      )}
      {panel === "history" && (
        <Modal
          title={target ? "この問題の間違い履歴" : "学習履歴"}
          onClose={() => setPanel("")}
        >
          <p className="muted">日時はすべて日本時間（JST）です。</p>
          {!target && (
            <>
              <div className="stats-grid">
                <div>
                  <b>{state.mistakes.length}</b>
                  <small>間違い記録</small>
                </div>
                <div>
                  <b>{state.sessions.length}</b>
                  <small>学習セッション</small>
                </div>
                <div>
                  <b>{Object.values(state.flags).filter(Boolean).length}</b>
                  <small>注意マーク</small>
                </div>
              </div>
              <div className="period-buttons">
                {[
                  ["today", "今日"],
                  ["previous", "前回"],
                  ["7", "7日間"],
                  ["30", "30日間"],
                  ["all", "全期間"],
                ].map(([v, t]) => (
                  <button
                    key={v}
                    onClick={() =>
                      applyFilters({
                        ...defaultFilters,
                        period: v as Filters["period"],
                      })
                    }
                  >
                    {t}の復習
                  </button>
                ))}
              </div>
              <details>
                <summary>セッション一覧</summary>
                {[...state.sessions].reverse().map((s) => (
                  <div key={s.id} className="session-row">
                    <b>{formatJapaneseDate(s.startedAt)}</b>
                    <small>
                      {s.endedAt
                        ? `終了 ${formatJapaneseDate(s.endedAt)}`
                        : "学習中"}{" "}
                      · 閲覧 {s.viewed.length}問 · 間違い{" "}
                      {
                        state.mistakes.filter((m) => m.sessionId === s.id)
                          .length
                      }
                      回
                    </small>
                  </div>
                ))}
                <button
                  onClick={() => {
                    const s = newSession(stateRef.current!);
                    sessionId.current = s.sessions.at(-1)!.id;
                    updateState(() => s);
                    setToast("新しい学習セッションを始めました");
                  }}
                >
                  新しいセッションを始める
                </button>
              </details>
              <hr />
            </>
          )}
          {!state.mistakes.filter((m) => !target || m.questionId === target)
            .length && <p className="empty">まだ間違いの記録がありません。</p>}
          {[...state.mistakes]
            .reverse()
            .filter((m) => !target || m.questionId === target)
            .map((m) => {
              const q = questions.find((q) => q.id === m.questionId);
              return (
                <div className="history-row" key={m.id}>
                  <button
                    className="history-link"
                    onClick={() => {
                      setLookup(undefined);
                      pending.current = {
                        id: m.questionId,
                        offset: readingBoundary(),
                      };
                      updateState((s) => ({
                        ...s,
                        filters: {
                          ...defaultFilters,
                          hiddenMode: s.study?.hidden[m.questionId]
                            ? "all"
                            : "visible",
                        },
                        searchReturn: undefined,
                      }));
                      setPanel("");
                    }}
                  >
                    <small>
                      {chapterLabel(q)} · p.{q?.pageNumber} · 問
                      {q?.source.printed_number}
                    </small>
                    <b>{formatJapaneseDate(m.at)}</b>
                  </button>
                  <label className="date-edit">
                    日時を編集
                    <input
                      aria-label="記録日時"
                      type="datetime-local"
                      step="1"
                      defaultValue={new Date(Date.parse(m.at) + 9 * 3600000)
                        .toISOString()
                        .slice(0, 19)}
                      onBlur={(e) => {
                        const date = new Date(`${e.target.value}+09:00`);
                        if (Number.isFinite(+date))
                          updateState((s) => ({
                            ...s,
                            mistakes: s.mistakes.map((x) =>
                              x.id === m.id
                                ? { ...x, at: date.toISOString() }
                                : x,
                            ),
                          }));
                        else setError("日時を正しく入力してください");
                      }}
                    />
                  </label>
                  <button
                    className="danger"
                    onClick={() => {
                      if (confirm("この1回の間違い記録を削除しますか？"))
                        updateState((s) => ({
                          ...s,
                          mistakes: s.mistakes.filter((x) => x.id !== m.id),
                        }));
                    }}
                  >
                    削除
                  </button>
                </div>
              );
            })}
        </Modal>
      )}
      {panel === "sync" && (
        <Modal title="スマホ・PCの同期" onClose={() => setPanel("settings")}>
          <div className="notice" role="status">
            <b>{sync.status.message}</b>
            <p>この端末　間違い {state.mistakes.length}件・編集 {Object.keys(state.edits).length}問・非表示 {Object.keys(state.study?.hidden ?? {}).length}問</p>
          </div>
          {sync.status.step === "login" && (
            <>
              <p>まず学習記録のあるスマホでログインします。初回保存が終わったら、PCでも同じGoogleアカウントでログインしてください。</p>
              <button className="wide-button primary" onClick={sync.login}>Googleでログイン</button>
            </>
          )}
          {sync.status.step === "create" && (
            hasStudyRecords(state) ? (
              <button className="wide-button primary" onClick={() => {
                if (confirm("この端末の編集内容と学習記録を最初のデータとしてクラウドに保存しますか？"))
                  sync.start("create");
              }}>この端末から初回保存</button>
            ) : (
              <p>ここには間違いや編集などの記録がまだありません。いつも使っているスマホのアプリで初回保存すると、この画面に受け取りボタンが表示されます。</p>
            )
          )}
          {sync.status.step === "receive" && (
            <>
              <p>受け取ると、この端末の編集・学習記録をクラウドの内容に置き換えます。今のデータは端末に退避します。</p>
              <button className="wide-button primary" onClick={() => {
                if (confirm("クラウドの内容でこの端末の学習データを置き換え、同期を始めますか？"))
                  sync.start("receive");
              }}>クラウドから受け取る</button>
            </>
          )}
          {sync.status.step === "conflict" && (
            <>
              <p>両方で編集した問題に使う内容を選択します。</p>
              <button className="wide-button" onClick={() => sync.start("local")}>この端末の編集を使う</button>
              <button className="wide-button" onClick={() => sync.start("cloud")}>クラウドの編集を使う</button>
            </>
          )}
          {sync.status.step === "active" && (
            <button className="wide-button" onClick={() => sync.changed(true)}>今すぐ同期</button>
          )}
          {sync.status.step === "error" && (
            <button className="wide-button" onClick={sync.retry}>再試行</button>
          )}
          <p className="muted">
            初回の保存・受け取り後は、編集内容、学習記録、絞り込み、最後に読んだ問題を自動同期します。文字サイズやテーマは端末ごとに設定できます。
          </p>
          <p className="muted">端末を切り替えるときは「同期済み」を確認してください。オフライン中の変更は再接続後に反映します。</p>
          {sync.status.signedIn && (
            <button className="wide-button" onClick={() => {
              if (confirm("この端末の自動同期を停止します。学習記録は端末に残ります。ログアウトしますか？"))
                void sync.logout();
            }}>同期を停止してログアウト</button>
          )}
          <button className="wide-button" onClick={async () => {
            try {
              const backup = await readSyncBackup();
              if (!backup) return setToast("初回同期前のデータはまだありません");
              download("日本史の栞-同期前.json", exportBackup(backup.dataset, backup.state));
            } catch { setError("同期前のデータを開けませんでした。"); }
          }}>初回同期前のデータを書き出す</button>
        </Modal>
      )}
      {panel === "settings" && (
        <Modal title="設定・データ管理" onClose={() => setPanel("")}>
          <button className="wide-button" aria-label="スマホ・PCの同期" onClick={() => setPanel("sync")}>
            スマホ・PCの同期
            <small>{sync.status.step === "active" ? sync.status.message :
              sync.status.step === "error" || sync.status.step === "conflict" ? "要確認" : ""}</small>
            <ChevronRight size={18} />
          </button>
          <button className="wide-button" onClick={() => setPanel("display")}>
            赤字・空欄・ラインの表示設定
            <ChevronRight size={18} />
          </button>
          <button className="wide-button" onClick={() => setPanel("hidden")}>
            非表示の問題を管理
            <ChevronRight size={18} />
          </button>
          <h3>表示テーマ</h3>
          <ThemePicker
            value={state.settings.theme ?? "classic"}
            onChange={(theme: AppTheme) => {
              pending.current = capture();
              updateState((s) => ({
                ...s,
                settings: { ...s.settings, theme },
              }));
            }}
          />
          <h3>読みやすさ</h3>
          <fieldset className="reading-font-options">
            <legend>本文の書体</legend>
            {([
              ["mixed", "明朝体＋ゴシック体"],
              ["gothic", "ゴシック体で統一"],
            ] as [ReadingFont, string][]).map(([font, label]) => (
              <label key={font}>
                <input
                  type="radio"
                  name="reading-font"
                  checked={(state.settings.readingFont ?? "mixed") === font}
                  onChange={() => {
                    pending.current = capture();
                    updateState((s) => ({
                      ...s,
                      settings: { ...s.settings, readingFont: font },
                    }));
                  }}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <label>
            本文の文字サイズ <b>{state.settings.fontSize}px</b>
            <input
              type="range"
              min="14"
              max="24"
              value={state.settings.fontSize}
              onChange={(e) => {
                pending.current = capture();
                updateState((s) => ({
                  ...s,
                  settings: { ...s.settings, fontSize: Number(e.target.value) },
                }));
              }}
            />
          </label>
          <label>
            全空欄に○が付いた問題の薄さ
            <output htmlFor="completed-dimming">{state.settings.completedDimming ?? DEFAULT_COMPLETED_DIMMING}%</output>
            <input
              id="completed-dimming"
              aria-label="全空欄に○が付いた問題の薄さ"
              type="range"
              min="0"
              max="100"
              step="5"
              value={state.settings.completedDimming ?? DEFAULT_COMPLETED_DIMMING}
              onChange={(event) => {
                const completedDimming = Number(event.currentTarget.value);
                updateState((s) => ({
                  ...s,
                  settings: { ...s.settings, completedDimming },
                }));
              }}
            />
          </label>
          <h3>バックアップ</h3>
          <p className="muted">
            学習記録と編集内容を含む、この端末のデータを保存できます。
          </p>
          <button
            className="wide-button primary"
            onClick={() =>
              download(
                `日本史の栞-backup-${new Date().toISOString().slice(0, 10)}.json`,
                exportBackup(data, stateRef.current!),
              )
            }
          >
            <Download size={18} /> 全データをJSONで保存
          </button>
          <label className="file-button">
            <Upload size={18} /> バックアップから復元
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                if (e.target.files?.[0])
                  void readFile(e.target.files[0], "backup");
                e.target.value = "";
              }}
            />
          </label>
          <button
            className="wide-button"
            disabled={importBusy}
            onClick={() => void undoRestore()}
          >
            <RotateCcw size={16} /> 直前の復元を取り消す
          </button>
          <h3>教材の追加・再取り込み</h3>
          <p className="muted">
            同じIDの内容が異なる場合は、現在の教材を保持して競合を報告します。編集と学習履歴は保持します。
          </p>
          <label className="file-button">
            <Upload size={18} /> 教材JSONを選ぶ
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                if (e.target.files?.[0])
                  void readFile(e.target.files[0], "dataset");
                e.target.value = "";
              }}
            />
          </label>
          <button
            className="wide-button"
            onClick={() =>
              download("教材原本.json", JSON.stringify(sourceData, null, 2))
            }
          >
            現在の教材原本を保存
          </button>
          <button className="wide-button" onClick={() => setPanel("audit")}>
            教材の収録状況・要確認事項
          </button>
          <h3>iPhoneでアプリとして使う</h3>
          <p>
            Safariで開き、共有ボタン
            →「ホーム画面に追加」→「追加」。一度オンラインで読み込むと、オフラインでも学習できます。
          </p>
          <button
            className="wide-button"
            onClick={async () => {
              const granted = await navigator.storage?.persist?.();
              setToast(
                granted
                  ? "永続ストレージの使用が許可されました"
                  : "保存保護の可否はブラウザが管理します",
              );
            }}
          >
            ブラウザに保存領域の保護をリクエスト
          </button>
          <p className="muted">
            日本史の栞 v2.8.0 · 教材{" "}
            {data.dataset_version || data.schema_version}
          </p>
        </Modal>
      )}
      {panel === "audit" && (
        <Modal title="教材の収録状況" onClose={() => setPanel("")}>
          <div className="notice">
            {hasPhotoReview(data) ? (
              <>
                <b>問題文を写真と照合しました</b>
                {(data.dataset_version === "0.9" || data.dataset_version === "0.10" || data.dataset_version === "0.11") && <p>{data.quality_note}</p>}
              </>
            ) : (
              <>
                <b>原本との照合が未完了の教材です</b>
                <p>{data.quality_note}</p>
              </>
            )}
          </div>
          <p>
            {data.pages.length}ページ / {questions.length}問 /{" "}
            {data.answers.length}解答 / {data.tables?.length ?? 0}図表
          </p>
          {data.dataset_id === "jp-kana-001" && data.dataset_version === "0.11" && (
            readingChecks.length === 0 ? (
              <p>確認待ちのふりがなはありません。</p>
            ) : (
              <details className="reading-checks">
                <summary>確認待ちのふりがな（{readingChecks.length}か所）</summary>
                <p>写真の小さな文字や読み分けに不確かさが残る箇所です。教材の仮の読みを表示しています。自分で編集した読みが優先されます。</p>
                {readingChecks.map(({ id, label, term, reading, note }) => (
                  <div className="audit-issue" key={id}>
                    <span className="muted">{label}</span>
                    <p><b>{term}</b>　{reading}</p>
                    <span>確認候補　{note}</span>
                  </div>
                ))}
              </details>
            )
          )}
          <h3>解析で検出した事項</h3>
          {audit?.errors.map((e, i) => (
            <p className="error" key={i}>
              {e}
            </p>
          ))}
          {audit?.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
          <h3>教材原本に記録された要確認事項（{data.review_issues?.length}件）</h3>
          {data.review_issues?.map((issue) => (
            <div className="audit-issue" key={issue.id}>
              <small>
                {issue.page_id} {issue.severity}
              </small>
              <p>{issue.reason || textValue(issue)}</p>
            </div>
          ))}
        </Modal>
      )}
      {importPreview && (
        <Modal
          title={
            importPreview.kind === "backup"
              ? "バックアップ復元の確認"
              : "教材取り込みの確認"
          }
          onClose={() => setImportPreview(undefined)}
        >
          <p>
            {importPreview.value.dataset.questions.length}問 /{" "}
            {importPreview.value.state.mistakes.length}件の間違い記録
          </p>
          {importPreview.kind === "backup" ? (
            <div className="notice">
              現在の教材・編集・学習記録を置き換えます。復元直前のデータは自動退避され、「直前の復元を取り消す」で戻せます。
            </div>
          ) : (
            <p>
              追加 {importPreview.added}件、競合{" "}
              {importPreview.conflicts.length}
              件。競合したデータは上書きしません。
            </p>
          )}
          {importPreview.conflicts.length > 0 && (
            <>
              <button
                onClick={() =>
                  download(
                    "教材取り込み-競合一覧.json",
                    JSON.stringify(importPreview.conflicts, null, 2),
                  )
                }
              >
                競合一覧を保存
              </button>
              <div className="conflict-list">
                {importPreview.conflicts.map((c, i) => (
                  <p key={i}>{c}</p>
                ))}
              </div>
            </>
          )}
          <div className="modal-actions">
            <button onClick={() => setImportPreview(undefined)}>
              キャンセル
            </button>
            <button
              className="primary"
              disabled={importBusy}
              onClick={() => void acceptImport()}
            >
              {importPreview.kind === "backup"
                ? "この内容で復元する"
                : "競合を保持して取り込む"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
