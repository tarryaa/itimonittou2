import { chapterLabel } from "./dataset";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  CalendarDays,
  Check,
  ChevronRight,
  CircleAlert,
  RotateCcw,
  Search,
  Star,
} from "lucide-react";
import type { Filters } from "./filters";
import { defaultFilters, effectiveTags, filterQuestions } from "./filters";
import type { StudyQuestion } from "./model";
import type { UserState } from "./store";
import "./study-sheets.css";

const scopeFields = [
  ["era", "時代"],
  ["chapter", "章"],
  ["section", "節"],
] as const;

export function FilterSheet({
  questions,
  state,
  draft,
  change,
  apply,
}: {
  questions: StudyQuestion[];
  state: UserState;
  draft: Filters;
  change: (filters: Filters) => void;
  apply: (filters: Filters) => void;
}) {
  const count = useMemo(
    () => filterQuestions(questions, { ...state, filters: draft }).length,
    [questions, state, draft],
  );
  const tags = useMemo(
    () => [...new Set(questions.flatMap((q) => effectiveTags(q, state)))],
    [questions, state],
  );
  const scopeOptions = useMemo(() => {
    const era = new Set<string>(),
      chapter = new Set<string>(),
      section = new Set<string>();
    for (const q of questions) {
      if (q.era) era.add(q.era);
      if (draft.era && q.era !== draft.era) continue;
      if (q.chapter) chapter.add(q.chapter);
      if (draft.chapter && q.chapter !== draft.chapter) continue;
      if (q.section) section.add(q.section);
    }
    return { era, chapter, section };
  }, [questions, draft.era, draft.chapter]);
  function setScope(key: "era" | "chapter" | "section", value: string) {
    const next = { ...draft, [key]: value };
    if (key === "era") next.chapter = "";
    if (key !== "section") next.section = "";
    change(next);
  }

  return (
    <form
      className="study-filters"
      onSubmit={(e) => {
        e.preventDefault();
        apply(draft);
      }}
    >
      <div className="filters-scroll">
        <section className="filter-group">
          <h3>よく使う条件</h3>
          <div className="filter-shortcuts">
            {(
              [
                ["stars", "2+", "★2以上", Star],
                ["period", "today", "今日の間違い", CalendarDays],
                ["flagMode", "only", "注意マーク", CircleAlert],
              ] as const
            ).map(([key, value, label, Icon]) => {
              const selected = draft[key] === value;
              const Symbol = selected ? Check : Icon;
              return (
                <button
                  type="button"
                  key={key}
                  aria-pressed={selected}
                  onClick={() =>
                    change({ ...draft, [key]: selected ? "" : value })
                  }
                >
                  <Symbol size={15} aria-hidden />
                  {label}
                </button>
              );
            })}
          </div>
        </section>
        <label className="filter-search">
          <span>キーワード</span>
          <span className="filter-search-field">
            <Search size={17} aria-hidden />
            <input
              type="search"
              value={draft.query}
              placeholder="問題文・解答・ページ番号"
              onChange={(e) => change({ ...draft, query: e.target.value })}
            />
          </span>
        </label>
        <section className="filter-group">
          <h3>学習記録・重要度</h3>
          <div className="filter-fields">
            <label className="filter-wide">
              重要度の対象
              <select
                aria-label="重要度の対象"
                value={draft.importanceTarget ?? "question"}
                onChange={(e) =>
                  change({
                    ...draft,
                    importanceTarget: e.target
                      .value as Filters["importanceTarget"],
                  })
                }
              >
                <option value="question">問題全体の★</option>
                <option value="blank">空欄ボックスの★</option>
              </select>
              <small>
                {draft.importanceTarget === "blank"
                  ? "指定した★の空欄を1つ以上含む問題を表示します。"
                  : "枝問で未設定の場合は親の問題の★を使います。"}
              </small>
            </label>
            <label>
              重要度
              <select
                aria-label="重要度"
                value={draft.stars}
                onChange={(e) => change({ ...draft, stars: e.target.value })}
              >
                <option value="">すべて</option>
                <option value="1+">★1以上（★1・★2・★3）</option>
                <option value="2+">★2以上（★2・★3）</option>
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    ★{n}のみ
                  </option>
                ))}
              </select>
            </label>
            <label>
              間違い回数（以上）
              <input
                type="number"
                min="0"
                inputMode="numeric"
                value={draft.minMistakes}
                onChange={(e) =>
                  change({
                    ...draft,
                    minMistakes: Math.max(
                      0,
                      Math.floor(Number(e.target.value) || 0),
                    ),
                  })
                }
              />
            </label>
            <label>
              間違えた期間
              <select
                aria-label="間違えた期間"
                value={draft.period}
                onChange={(e) =>
                  change({
                    ...draft,
                    period: e.target.value as Filters["period"],
                  })
                }
              >
                <option value="">指定なし</option>
                <option value="today">今日（日本時間）</option>
                <option value="previous">前回の学習セッション</option>
                <option value="7">過去7日間</option>
                <option value="30">過去30日間</option>
                <option value="all">全期間</option>
              </select>
            </label>
            <label>
              注意マーク「！」
              <select
                aria-label="注意マーク「！」"
                value={draft.flagMode}
                onChange={(e) =>
                  change({
                    ...draft,
                    flagMode: e.target.value as Filters["flagMode"],
                  })
                }
              >
                <option value="">指定なし</option>
                <option value="only">マーク付きのみ</option>
                <option value="include">回数・期間を問わず含む</option>
              </select>
            </label>
          </div>
        </section>
        <section className="filter-group">
          <h3>教材の範囲</h3>
          <div className="filter-fields">
            <label className="filter-wide">
              章の重要度
              <select aria-label="章の重要度" value={draft.chapterStars ?? ""}
                onChange={e => change({ ...draft, chapterStars: e.target.value })}>
                <option value="">すべて</option>
                <option value="1+">★1以上</option>
                <option value="2+">★2以上</option>
                {[0, 1, 2, 3].map(n => <option key={n} value={n}>{n ? "★" : "☆"}{n}のみ</option>)}
              </select>
              <small>上のバーから章を開いて設定できます。</small>
            </label>
            {scopeFields.map(([key, label]) => (
              <label key={key}>
                {label}
                <select
                  aria-label={label}
                  value={draft[key]}
                  onChange={(e) => setScope(key, e.target.value)}
                >
                  <option value="">すべて</option>
                  {[...scopeOptions[key]].map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              タグ
              <select
                aria-label="タグ"
                value={draft.tag}
                onChange={(e) => change({ ...draft, tag: e.target.value })}
              >
                <option value="">すべて</option>
                {tags.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="filter-wide">
              非表示にした問題
              <select
                aria-label="非表示にした問題"
                value={draft.hiddenMode ?? "visible"}
                onChange={(e) =>
                  change({
                    ...draft,
                    hiddenMode: e.target.value as Filters["hiddenMode"],
                  })
                }
              >
                <option value="visible">学習する問題だけ</option>
                <option value="all">非表示を含むすべて</option>
                <option value="paused">学習中は隠す設定の問題</option>
                <option value="mastered">習得済みとして隠した問題</option>
              </select>
            </label>
          </div>
        </section>
      </div>
      <div className="filters-footer">
        <button
          type="button"
          className="filter-reset"
          aria-label="条件をリセット"
          onClick={() => change({ ...defaultFilters })}
        >
          <RotateCcw size={16} aria-hidden />
          リセット
        </button>
        <button
          className="primary filter-apply"
          type="submit"
          aria-label="この条件で表示"
        >
          <span aria-live="polite" aria-atomic="true">
            {count.toLocaleString()} 問を表示
          </span>
          <ArrowRight size={17} aria-hidden />
        </button>
      </div>
    </form>
  );
}

export function ContentsSheet({
  questions,
  current,
  visible,
  ratings,
  rate,
  jump,
}: {
  questions: StudyQuestion[];
  current?: StudyQuestion;
  visible: StudyQuestion[];
  ratings?: Record<number, number>;
  rate: (chapter: number, stars: number) => void;
  jump: (q: StudyQuestion) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const currentChapter = current?.source.chapter_number;
  useLayoutEffect(() => {
    const list = scroll.current;
    const row = list?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!list || !row) return;
    const rowBounds = row.getBoundingClientRect();
    const rowTop = rowBounds.top - list.getBoundingClientRect().top;
    const centeredTop = (list.clientHeight - rowBounds.height) / 2;
    list.scrollTop += rowTop - centeredTop;
  }, [currentChapter]);
  const filtered = visible.length !== questions.length;
  const matches = useMemo(() => {
    const groups = new Map<number, { first: StudyQuestion; count: number }>();
    for (const q of visible) {
      const number = q.source.chapter_number;
      const found = groups.get(number);
      if (found) found.count++;
      else groups.set(number, { first: q, count: 1 });
    }
    return groups;
  }, [visible]);
  const sections = useMemo(() => {
    const eras: { era: string; chapters: StudyQuestion[] }[] = [];
    let group: (typeof eras)[number] | undefined;
    for (const q of questions) {
      if (q.era !== group?.era || !group) {
        group = { era: q.era, chapters: [] };
        eras.push(group);
      }
      if (group.chapters.at(-1)?.source.chapter_number !== q.source.chapter_number) group.chapters.push(q);
    }
    return eras;
  }, [questions]);
  function jumpToEra(index: number) {
    const list = scroll.current;
    const section = list?.querySelector<HTMLElement>(
      `[data-era-index="${index}"]`,
    );
    if (!section || !list) return;
    list.scrollTop += section.getBoundingClientRect().top - list.getBoundingClientRect().top;
    section.querySelector("h3")?.focus({ preventScroll: true });
  }
  return (
    <div className="chapter-index">
      <div className="chapter-tools">
        {filtered && <p>絞り込み中です。条件に合う各章の最初の問題へ移動します。</p>}
        <label>
          <BookOpen size={17} aria-hidden />
          <select
            aria-label="時代の見出しへ移動"
            value=""
            onChange={(e) => {
              if (e.target.value !== "") jumpToEra(Number(e.target.value));
            }}
          >
            <option value="" disabled>
              時代を選んで移動
            </option>
            {sections.map(({ era }, i) => (
              <option key={i} value={i}>
                {era || "時代未設定"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="chapter-scroll" ref={scroll}>
        {sections.map(({ era, chapters }, i) => (
          <section className="chapter-section" key={chapters[0].id} data-era-index={i}>
            <h3 tabIndex={-1}>
              {era || "時代未設定"}
            </h3>
            {chapters.map((q) => {
              const number = q.source.chapter_number;
              const here = number === currentChapter;
              const match = matches.get(number);
              const stars = ratings?.[number] ?? 0;
              return (
                <div className="chapter-entry" key={q.id}>
                <button
                  disabled={!match}
                  type="button"
                  className="contents-row"
                  aria-current={here ? "location" : undefined}
                  onClick={() => match && jump(match.first)}
                >
                  <span className="chapter-page">p.{q.pageNumber}</span>
                  <span className="chapter-name">
                    <small>{chapterLabel(q)}{filtered && ` · ${match?.count ?? 0}問`}</small>
                    {q.chapter || "章未設定"}
                  </span>
                  {here ? (
                    <Bookmark size={17} aria-label="閲覧中" />
                  ) : (
                    <ChevronRight size={16} aria-hidden />
                  )}
                </button>
                <select className="chapter-rating" aria-label={chapterLabel(q) + " " + q.chapter + " の重要度"}
                  value={stars} data-rated={stars > 0}
                  onChange={e => rate(number, Number(e.target.value))}>
                  <option value={0}>☆0</option>
                  {[1,2,3].map(n => <option value={n} key={n}>★{n}</option>)}
                </select>
                </div>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
