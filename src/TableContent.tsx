import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import type { Answer, Segment, SourceTable, SourceTreeNode } from "./model";
import { Segments } from "./Segments";

type Props = {
  table: SourceTable;
  all: boolean;
  answers: Answer[];
  renderPlanBlank?: (blankId: string, answerId: string) => ReactNode;
};
const metadata = new Set([
  "id",
  "page_id",
  "related_question_id",
  "heading",
  "title",
  "status",
  "type",
  "source_image",
  "page_side",
  "source_area",
  "blank_id",
  "answer_id",
  "figure_id",
  "illustration",
  "diagram",
  "tree",
  "temple_plans",
  "city_plan",
  "column_groups",
  "col_span",
  "row_span",
]);
const labels: Record<string, string> = {
  cells: "図中の項目",
  items: "図中の項目",
  labels: "用語",
  features: "特徴",
  note: "注記",
  answer: "解答",
  label: "記号",
  key: "記号",
  text: "本文",
  summary: "補足",
};
const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Render all supplied textual content; hide explicit answers without inventing answer links. */
export default function TableContent({ table, all, answers, renderPlanBlank }: Props) {
  const root = useRef<HTMLDetailsElement>(null);
  const [revealed, setRevealed] = useState(new Set<string>());
  useEffect(() => {
    if (!all) setRevealed(new Set());
  }, [all, table]);
  useEffect(() => {
    if (all || !revealed.size) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) setRevealed(new Set());
      },
      { rootMargin: "650px 0px 650px 0px" },
    );
    if (root.current) observer.observe(root.current);
    return () => observer.disconnect();
  }, [all, revealed.size]);
  const toggle = (id: string) =>
    setRevealed((old) => {
      const next = new Set(old);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const renderSegments = (segments: Segment[], matching: Answer[] = []) => (
    <Segments
      segments={segments}
      answers={matching}
      allVisible={all}
      revealed={revealed}
      onToggle={toggle}
    />
  );
  const red = (value: unknown, path: string) =>
    renderSegments([
      {
        id: `${table.id}-${path}`,
        type: "red_text",
        text: String(value ?? ""),
        style: { color: "red" },
      },
    ]);
  const value = (v: unknown, path: string, mask = false): ReactNode => {
    if (v === null || v === undefined) return null;
    if (
      typeof v === "string" ||
      typeof v === "number" ||
      typeof v === "boolean"
    )
      return mask ? red(v, path) : String(v);
    if (Array.isArray(v))
      return (
        <div className="table-items">
          {v.map((item, i) => (
            <div key={i} className="table-item">
              {value(item, `${path}-${i}`, mask)}
            </div>
          ))}
        </div>
      );
    if (!isRecord(v)) return String(v);
    if (Array.isArray(v.parts))
      return (
        <>
          {v.parts.map((part, i) => isRecord(part) && typeof part.text === "string"
            ? <span key={i}>{part.red === true ? red(part.text, `${path}-part-${i}`) : part.text}</span>
            : null)}
        </>
      );
    // Explicit IDs are the only permissible link between a table cell and an answer.
    const linked =
      typeof v.answer_id === "string" && typeof v.blank_id === "string"
        ? answers.find((a) => a.id === v.answer_id && a.blank_id === v.blank_id)
        : undefined;
    const hasAnswer = Object.hasOwn(v, "answer");
    return (
      <div className="table-cell-content">
        {(v.label !== undefined || v.key !== undefined) && (
          <strong>{String(v.label ?? v.key)}　</strong>
        )}
        {linked
          ? renderSegments(
              [
                {
                  id: linked.blank_id,
                  type: "blank",
                  answer_id: linked.id,
                  stars: 0,
                  style: { box: true },
                },
              ],
              [linked],
            )
          : hasAnswer
            ? red(v.answer, `${path}-answer`)
            : null}
        {linked && hasAnswer && String(v.answer) !== linked.text && (
          <div>図の記載：{red(v.answer, `${path}-source-answer`)}</div>
        )}
        {Object.entries(v)
          .filter(
            ([k]) =>
              !metadata.has(k) && !["label", "key", "answer"].includes(k),
          )
          .map(([k, item]) => (
            <div key={k} className="table-field">
              <span>{labels[k] ?? k}：</span>
              {value(item, `${path}-${k}`, mask || /^\d+$/.test(k))}
            </div>
          ))}
      </div>
    );
  };
  const treeNode = (node: SourceTreeNode, path: string): ReactNode => (
    <li key={path}>
      <div className={node.later ? "source-tree-node is-later" : "source-tree-node"}>
        {node.parts ? value(node, path) : node.text}
      </div>
      {!!node.children?.length && (
        <ul>{node.children.map((child, index) => treeNode(child, `${path}-${index}`))}</ul>
      )}
    </li>
  );
  const wideTable = (table.column_groups?.reduce((count, group) => count + group.span, 0) ??
    table.columns?.length ?? 0) >= 6;
  const heian = table.city_plan?.layout === "heian";
  const contentKeys = Object.keys(table).filter(
    (k) => !metadata.has(k) && !["columns", "rows"].includes(k),
  );
  const hasContent =
    !!table.illustration || !!table.diagram || !!table.tree || !!table.temple_plans || !!table.city_plan || !!table.rows?.length ||
    !!table.columns?.length || contentKeys.length > 0;
  return (
    <details className="source-table" ref={root} open={!table.illustration}>
      <summary>{table.heading || table.title || "図表の文字情報"}</summary>
      {table.illustration && (
        <img
          className="source-illustration"
          src={`${import.meta.env.BASE_URL}data/figures/${table.illustration.asset}.webp`}
          alt={table.illustration.alt}
          loading="lazy"
        />
      )}
      {table.title && table.heading && table.title !== table.heading && (
        <p>{table.title}</p>
      )}
      {table.tree && (
        <figure className="source-tree" aria-label={table.heading || table.title || "系統図"}>
          <ul>{treeNode(table.tree.root, "tree")}</ul>
          {table.tree.note && <figcaption>{table.tree.note}</figcaption>}
        </figure>
      )}
      {table.diagram && (
        <figure
          className={`source-diagram${table.diagram.layout ? ` is-${table.diagram.layout}` : ""}`}
          aria-label={table.heading || table.title || "関係図"}
        >
          <div className={`source-diagram-panels${table.diagram.panels.length === 3 ? " has-three-panels" : ""}`}>
            {table.diagram.panels.map((panel, panelIndex) => (
              <Fragment key={panel.title}>
                {panelIndex > 0 && table.diagram?.layout !== "map" &&
                  <span className="source-diagram-arrow" aria-hidden="true">→</span>}
                <div className="source-diagram-panel" role="group" aria-label={panel.title}>
                  {table.diagram?.layout !== "hierarchy" && table.diagram?.layout !== "territory" &&
                    table.diagram?.layout !== "sengoku" && <strong>{panel.title}</strong>}
                  <div className="source-diagram-grid" style={{
                    gridTemplateColumns: `repeat(${panel.columns ?? 4}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${panel.rows ?? 4}, minmax(24px, auto))`,
                  }}>
                    {table.diagram?.layout === "sengoku" && (
                      <span className="sengoku-islands" aria-hidden="true">
                        <span className="honshu" /><span className="shikoku" /><span className="kyushu" />
                      </span>
                    )}
                    {panel.cells.map((cell, cellIndex) => (
                      <span
                        key={cellIndex}
                        className={`source-diagram-cell${cell.marker ? " is-marker" : ""}`}
                        data-row={cell.row}
                        data-column={cell.column}
                        style={{
                          gridColumn: `${cell.column} / span ${cell.width}`,
                          gridRow: `${cell.row} / span ${cell.height ?? 1}`,
                        }}
                      >
                        {table.diagram?.layout === "sengoku" ? <span>{cell.text}</span> : cell.parts
                          ? <span>{value(cell, `diagram-${panelIndex}-${cellIndex}`)}</span>
                          : cell.red
                          ? red(cell.text, `diagram-${panelIndex}-${cellIndex}`)
                          : cell.text}
                      </span>
                    ))}
                  </div>
                </div>
              </Fragment>
            ))}
          </div>
          {table.diagram.legend && (
            <ul className="source-diagram-legend" aria-label="凡例">
              {table.diagram.legend.map((entry) => <li key={entry}>{entry}</li>)}
            </ul>
          )}
          {table.diagram.note && <figcaption>{table.diagram.note}</figcaption>}
        </figure>
      )}
      {table.temple_plans && (
        <div className="temple-plans">
          {table.temple_plans.map((plan) => {
            const { top, bottom, divider } = plan.ground;
            return (
              <figure className="temple-plan" key={plan.label} aria-label={`配置図 ${plan.label}`}>
                <div className="temple-plan-grid" role="group" aria-label="建物の配置">
                  <span aria-hidden="true" className="temple-plan-ground" style={{ gridRow: `${top} / ${bottom + 1}` }} />
                  {divider && <span aria-hidden="true" className="temple-plan-divider" style={{ gridRow: divider }} />}
                  {plan.buildings.map(({ kind, text, row, column }) => (
                    <span
                      className={`temple-plan-building ${kind}`}
                      key={`${row}-${column}`}
                      style={{ gridRow: row, gridColumn: column }}
                    >
                      <span aria-hidden="true" />
                      {text}
                    </span>
                  ))}
                </div>
                <figcaption>
                  <span>({plan.label})</span>
                  {renderPlanBlank?.(plan.blank_id, plan.answer_id)}
                  <span>寺式</span>
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
      {table.city_plan && (
        <figure className="city-plan">
          <div className={`city-plan-map${heian ? " is-heian" : ""}`} role="img" aria-label={heian
            ? "平安京の配置。北に1、西側に2と4、東側に3と5。中央の南北軸に6、その南端に7。北東に現在の京都御所。"
            : "平城京の配置。北に1、北東の張り出しに2。西側に3と5、東側に4と6。中央の南北軸に7、その南端に8。"}>
            <span className="city-plan-grid city-plan-center" />
            {heian ? (
              <span className="city-plan-kyoto-palace"><span>現在の京都御所</span></span>
            ) : (
              <>
                <span className="city-plan-grid city-plan-northwest" />
                <span className="city-plan-grid city-plan-east" />
                <span className="city-plan-north-edge">北辺</span>
              </>
            )}
            <span className="city-plan-palace" />
            <span className="city-plan-axis" />
            <span className="city-plan-north">↑ 北</span>
            {table.city_plan.markers.map((marker) => (
              <span className="city-plan-marker" key={marker.label}
                style={{ left: `${marker.x}%`, top: `${marker.y}%` }}>{marker.label}</span>
            ))}
          </div>
          <ol className="city-plan-answers" aria-label="図の空欄">
            {table.city_plan.markers.map((marker) => (
              <li key={marker.label} aria-label={`図の空欄 ${marker.label}`}>
                <span className="city-plan-index" aria-hidden="true">{marker.label}</span>
                <span>
                  {renderPlanBlank?.(marker.blank_id, marker.answer_id)}{marker.suffix}
                  {marker.hint && <small className="city-plan-hint">{marker.hint}</small>}
                </span>
              </li>
            ))}
          </ol>
          {table.city_plan.note && <figcaption>{table.city_plan.note}</figcaption>}
        </figure>
      )}
      {(table.rows || table.columns) && (
        <div
          className="source-table-scroll"
          role={wideTable ? "region" : undefined}
          aria-label={wideTable ? (table.heading || table.title || "図表") : undefined}
          tabIndex={wideTable ? 0 : undefined}
        >
        <table className={wideTable ? "wide-table" : undefined}>
          <thead>
            {table.column_groups && (
              <tr>
                {table.column_groups.map((group, i) => (
                  <th key={i} scope="colgroup" colSpan={group.span}>{group.text}</th>
                ))}
              </tr>
            )}
            {table.columns?.length ? <tr>
              {table.columns?.map((c, i) => (
                <th key={i}>{value(c, `column-${i}`)}</th>
              ))}
            </tr> : null}
          </thead>
          <tbody>
            {table.rows?.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j} colSpan={
                    isRecord(cell) && Number.isInteger(cell.col_span) && Number(cell.col_span) > 1
                      ? Number(cell.col_span) : undefined
                  } rowSpan={
                    isRecord(cell) && Number.isInteger(cell.row_span) && Number(cell.row_span) > 1
                      ? Number(cell.row_span) : undefined
                  }>{value(cell, `row-${i}-${j}`)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {contentKeys.map((k) => (
        <div key={k} className="table-field">
          <span>{labels[k] ?? k}：</span>
          {value(table[k], k)}
        </div>
      ))}
      {!hasContent && (
        <p className="muted">
          この図表は表題のみ収録されています。図や文字情報の転記は未完了です。
        </p>
      )}
    </details>
  );
}
