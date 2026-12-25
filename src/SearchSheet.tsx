import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { chapterLabel } from "./dataset";
import type { StudyQuestion } from "./model";
import type { UserState } from "./store";
import { indexQuestion, matchesSearch, searchTerms, type SearchEntry } from "./search";

const pageSize = 40;

function MatchText({ entry, terms }: { entry: SearchEntry; terms: string[] }) {
  const remaining = new Set(terms);
  const lines = [];
  for (const { label, text, key } of entry.fields) {
    const matches = [...remaining].map(term => ({ term, at: key.indexOf(term) }))
      .filter(m => m.at >= 0).sort((a, b) => a.at - b.at);
    if (!matches.length) continue;
    let cursor = Math.max(0, matches[0].at - 22);
    const pieces = [<span key="start">{cursor ? "…" : ""}</span>];
    for (const { term, at } of matches) {
      remaining.delete(term);
      const end = at + term.length;
      if (end <= cursor) continue;
      if (at > cursor) pieces.push(
        <span key={at}>{at - cursor > 52 ? text.slice(cursor, cursor + 18) + "…" + text.slice(at - 18, at) : text.slice(cursor, at)}</span>
      );
      pieces.push(<mark key={"match" + term}>{text.slice(Math.max(cursor, at), end)}</mark>);
      cursor = end;
    }
    lines.push(
      <span className="hit-line" key={lines.length}>
        {label !== "問題" && <small>{label}</small>}
        {pieces}{text.slice(cursor, cursor + 42)}{text.length > cursor + 42 && "…"}
      </span>,
    );
    if (!remaining.size) break;
  }
  return lines;
}

export default function SearchSheet({ questions, state, initialQuery, change, jump, previous }: {
  questions: StudyQuestion[];
  state: UserState;
  initialQuery: string;
  change: (text: string) => void;
  jump: (item: StudyQuestion) => void;
  previous?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const index = useMemo(() => questions.map(q => indexQuestion(q, state)), [questions, state.edits, state.tags]);
  const terms = useMemo(() => searchTerms(query), [query]);
  const results = useMemo(() => terms.length ? index.filter(entry => matchesSearch(entry, terms)) : [], [index, terms]);
  const [limit, setLimit] = useState(() => Math.max(pageSize, results.findIndex(e => e.item.id === previous) + 1));
  useEffect(() => {
    const selected = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (selected) selected.scrollIntoView({ block: "center" });
    else input.current?.focus({ preventScroll: true });
  }, []);
  function update(text: string) {
    setQuery(text);
    change(text);
    setLimit(pageSize);
    if (list.current) list.current.scrollTop = 0;
  }
  return (
    <>
      <div className="lookup-field">
        <Search size={19} aria-hidden />
        <input type="search" aria-label="教材を検索" ref={input} value={query}
          placeholder="用語・問題文・解答・補足など"
          onChange={e => update(e.currentTarget.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) input.current?.blur();
          }} />
        {query && <button aria-label="検索語を消去" onClick={() => { update(""); input.current?.focus(); }}>
          <X size={18} />
        </button>}
      </div>
      <div className="lookup-count" role="status">
        <span>教材全体から検索</span>
        <b>{terms.length ? results.length.toLocaleString() + "件" : "全" + questions.length.toLocaleString() + "問"}</b>
      </div>
      <div ref={list} className="lookup-results">
        {!terms.length ? (
          <div className="lookup-help">
            <p>スペースで区切ると、すべての語を含む問題を探せます。</p>
            <button onClick={() => update("徳川吉宗 享保")}><Search size={15} />徳川吉宗 享保</button>
          </div>
        ) : !results.length ? (
          <div className="lookup-help"><b>該当する問題がありません</b><p>検索語を短くするか、語数を減らしてみてください。</p></div>
        ) : results.slice(0, limit).map(entry => {
          const { item: q } = entry;
          const number = q.source.parent_id ? q.source.parent_printed_number + " 枝問" : "";
          return (
            <button className="lookup-hit" key={q.id} aria-current={q.id === previous ? "true" : undefined}
              onClick={() => jump(q)}>
              <span>
                <span className="hit-title">{chapterLabel(q)}　{q.chapter}　p.{q.pageNumber}　問{number}{q.source.printed_number}</span>
                <MatchText entry={entry} terms={terms} />
              </span>
              <ChevronRight size={17} aria-hidden />
            </button>
          );
        })}
        {results.length > limit && <button className="wide-button" onClick={() => setLimit(limit + pageSize)}>
          次の{Math.min(pageSize, results.length - limit)}件を表示
        </button>}
      </div>
    </>
  );
}
