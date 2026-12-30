import { memo, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { BookOpen, Bookmark, ChevronDown, ChevronRight, CircleAlert, Cloud, History, ListTree } from "lucide-react";
import type { StudyQuestion } from "./model";
import { chapterLabel } from "./dataset";
import { defaultFilters, type Filters } from "./filters";

const wide = window.matchMedia("(min-width: 1100px)");
function subscribe(listener: () => void) {
  wide.addEventListener("change", listener);
  return () => wide.removeEventListener("change", listener);
}
export function useDesktop() {
  return useSyncExternalStore(subscribe, () => wide.matches);
}

type Jump = (q: StudyQuestion) => void;
type IndexProps = {
  questions: StudyQuestion[];
  visible: StudyQuestion[];
  chapter?: number;
  ratings?: Record<number, number>;
  jump: Jump;
};

// Keep the chapter list independent of the book scroll and of individual
// question changes within a chapter.
export const DesktopIndex = memo(function DesktopIndex({
  questions, visible, chapter, ratings, jump,
}: IndexProps) {
  const scroll = useRef<HTMLDivElement>(null);
  const sections = useMemo(() => {
    const groups = new Map<string, Map<number, StudyQuestion>>();
    for (const q of questions) {
      if (!groups.has(q.era)) groups.set(q.era, new Map());
      const group = groups.get(q.era)!;
      if (!group.has(q.source.chapter_number)) group.set(q.source.chapter_number, q);
    }
    return Array.from(groups, ([era, chapters]) => ({ era, chapters: [...chapters.values()] }));
  }, [questions]);
  const first = useMemo(() => {
    const map = new Map<number, StudyQuestion>();
    for (const q of visible) {
      if (!map.has(q.source.chapter_number)) map.set(q.source.chapter_number, q);
    }
    return map;
  }, [visible]);

  function center() {
    const list = scroll.current;
    const row = list?.querySelector<HTMLElement>('[aria-current="location"]');
    if (row && list) list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
  }
  useLayoutEffect(() => {
    center();
    window.addEventListener("resize", center);
    return () => window.removeEventListener("resize", center);
  }, [chapter]);
  return (
    <>
      <div className="desk-brand"><BookOpen size={25} strokeWidth={1.7} />日本史の栞</div>
      <div className="desk-index-tools">
        <label>
          <ListTree size={17} />
          <select aria-label="目次で時代を選ぶ" value="" onChange={e => {
            const list = scroll.current;
            const heading = list?.querySelectorAll("h3")[Number(e.target.value)];
            if (!list || !heading) return;
            list.scrollTop = heading.offsetTop;
            heading.focus({ preventScroll: true });
          }}>
            <option disabled value="">時代から探す</option>
            {sections.map(({ era }, i) => <option key={era} value={i}>{era}</option>)}
          </select>
          <ChevronDown size={15} />
        </label>
        <button onClick={center} disabled={chapter == null} aria-label="目次を現在の章に戻す" title="現在の章に戻す">
          <Bookmark size={17} />
        </button>
      </div>
      <div className="desk-list" ref={scroll}>
        {sections.map(({ era, chapters }) => (
          <section key={era}>
            <h3 tabIndex={-1}>{era}</h3>
            {chapters.map(q => {
              const number = q.source.chapter_number;
              const target = first.get(number);
              const stars = ratings?.[number];
              return (
                <button key={q.id} disabled={!target} aria-current={number === chapter ? "location" : undefined}
                  title={target ? q.chapter : "表示条件に合う問題がありません"}
                  onClick={() => target && jump(target)}>
                  <small>{chapterLabel(q)}</small>
                  <span>{q.chapter}</span>
                  {!!stars && <em>★{stars}</em>}
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </>
  );
});

export function DesktopQuestions({ visible, current, counts, jump }: {
  visible: StudyQuestion[]; current?: StudyQuestion; counts: Map<string, number>; jump: Jump;
}) {
  const chapter = current?.source.chapter_number;
  const rows = useMemo(() => visible.filter(q => q.source.chapter_number === chapter), [visible, chapter]);
  const index = rows.findIndex(q => q.id === current?.id);
  // A button jumps to the first visible question of a family, even when
  // filtering leaves only one of its subquestions.
  const groups = new Map<string, StudyQuestion[]>();
  for (const q of rows) {
    const id = q.source.parent_id || q.id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(q);
  }
  const active = current?.source.parent_id || current?.id;
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = grid.current;
    const row = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list || !row) return;
    if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
    }
  }, [active]);
  if (!current) return null;
  const misses = rows.some(q => counts.has(q.id));
  return (
    <section className="desk-chapter" aria-label="章内の問題">
      <div className="desk-title">
        <h2>{chapterLabel(current)}の問題</h2>
        <span title="枝問を含む現在位置">{index + 1} / {rows.length} 問</span>
      </div>
      <div className="desk-progress"><span style={{ width: ((index + 1) / rows.length) * 100 + "%" }} /></div>
      <div className="desk-numbers" ref={grid}>
        {[...groups].map(([id, qs]) => {
          const source = qs[0].source;
          const number = source.parent_printed_number || source.printed_number;
          const missed = qs.some(q => counts.has(q.id));
          return (
            <button key={id} aria-label={`問${number}へ移動${missed ? "（間違いあり）" : ""}`}
              aria-current={active === id ? "step" : undefined}
              data-missed={missed} onClick={() => jump(qs[0])}>{number}</button>
          );
        })}
      </div>
      {(misses || rows.length > groups.size) && (
        <div className="desk-key">
          {misses && <small className="desk-legend">間違いあり</small>}
          {rows.length > groups.size && <small>問数は枝問を含む</small>}
        </div>
      )}
    </section>
  );
}

export function DesktopReview({ counts, flags, hidden, filters, apply, filtered }: {
  counts: Map<string, number>; flags: Record<string, boolean>; hidden?: Record<string, string>;
  filters: Filters; apply: (filters: Filters) => void; filtered: boolean;
}) {
  const presets = [
    { label: "間違えた問題", icon: History, filter: { minMistakes: 1 },
      count: [...counts.keys()].filter(id => !hidden?.[id]).length },
    { label: "注意マーク", icon: CircleAlert, filter: { flagMode: "only" as const },
      count: Object.keys(flags).filter(id => flags[id] && !hidden?.[id]).length },
  ];
  return (
    <section className="desk-review">
      <div className="desk-title">
        <h2>復習</h2>
        {filtered && <button onClick={() => apply({ ...defaultFilters })}>絞り込み解除</button>}
      </div>
      {presets.map(({label, icon: Icon, filter, count}) => {
        const next = { ...defaultFilters, ...filter };
        const active = (Object.keys(next) as (keyof Filters)[]).every(k => next[k] === filters[k]);
        return (
          <button key={label} aria-pressed={active} disabled={!count && !active}
            onClick={() => apply(active ? { ...defaultFilters } : next)}>
            <Icon size={16} />{label}<span>{count}問</span><ChevronRight size={14} />
          </button>
        );
      })}
    </section>
  );
}

export function DesktopSync({ message, open }: { message: string; open: () => void }) {
  return (
    <button className="desk-sync" onClick={open} title="スマホ・PCの同期">
      <Cloud size={18} /><span>{message}</span><ChevronRight size={15} />
    </button>
  );
}
