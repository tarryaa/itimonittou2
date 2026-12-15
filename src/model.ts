/** Source records remain lossless. User changes live in a separate IndexedDB store. */
export interface Style {
  color?: string;
  size?: string;
  bold?: boolean;
  underline?: boolean;
  indent?: number | string;
  [key: string]: unknown;
}
export interface Segment {
  id: string;
  type: string;
  text?: string;
  stars?: number;
  answer_id?: string;
  style?: Style;
  passageFormatting?: { type: "bold" | "marker"; id: string }[];
  [key: string]: unknown;
}
export interface Note {
  id: string;
  segments: Segment[];
  marker?: string;
  style?: Style;
  order?: number;
  kind?: string;
  source_label?: string;
  [key: string]: unknown;
}
export interface Answer {
  id: string;
  question_id: string;
  blank_id: string;
  text: string;
  fill_text?: string;
  display_order?: number;
  style?: Style;
  [key: string]: unknown;
}
export interface SupplementalImage {
  id: string;
  title: string;
  src: string;
  pixelWidth: number;
  pixelHeight: number;
  width: number;
  crop: { top: number; right: number; bottom: number; left: number };
}
export interface Question {
  id: string;
  page_id: string;
  printed_number: string;
  kind: string;
  parent_id?: string | null;
  parent_printed_number?: string | null;
  chapter_number: number;
  importance_stars: number | null;
  order?: number;
  segments: Segment[];
  notes: Note[];
  supplementalImages?: SupplementalImage[];
  answer_ids: string[];
  source_label?: string;
  [key: string]: unknown;
}
export interface Page {
  id: string;
  page_number: number;
  era?: string;
  chapter?: string;
  section?: string;
  question_ids: string[];
  chapter_candidates?: { number: number; title: string }[];
  [key: string]: unknown;
}
export interface DiagramCell {
  text: string;
  row: number;
  column: number;
  width: number;
  height?: number;
  red?: boolean;
  marker?: boolean;
  parts?: { text: string; red?: boolean }[];
}
export interface SourceDiagram {
  layout?: "map" | "hierarchy" | "territory" | "sengoku";
  panels: { title: string; cells: DiagramCell[]; columns?: number; rows?: number }[];
  note?: string;
  legend?: string[];
}
export interface SourceTreeNode {
  text: string;
  parts?: { text: string; red?: boolean }[];
  later?: boolean;
  children?: SourceTreeNode[];
}
export interface TemplePlan {
  label: string;
  blank_id: string;
  answer_id: string;
  ground: { top: number; bottom: number; divider?: number };
  buildings: {
    kind: "lecture" | "main" | "tower" | "gate";
    text: string;
    row: number;
    column: number;
  }[];
}
export interface CityPlanMarker {
  label: string;
  blank_id: string;
  answer_id: string;
  x: number;
  y: number;
  suffix?: string;
  hint?: string;
}
export interface SourceTable {
  id: string;
  page_id: string;
  related_question_id?: string | null;
  heading?: string;
  title?: string;
  columns?: string[];
  column_groups?: { text: string; span: number }[];
  rows?: unknown[][];
  illustration?: { asset: string; alt: string };
  diagram?: SourceDiagram;
  tree?: { root: SourceTreeNode; note?: string };
  temple_plans?: TemplePlan[];
  city_plan?: { layout?: "heian"; markers: CityPlanMarker[]; note?: string };
  [key: string]: unknown;
}
export interface PageExtra {
  id: string;
  page_id: string;
  heading?: string;
  title?: string;
  segments?: Segment[];
  summary?: string;
  [key: string]: unknown;
}
export interface ReviewIssue {
  id: string;
  page_id?: string;
  question_id?: string;
  reason?: string;
  severity?: string;
  [key: string]: unknown;
}
export interface Dataset {
  schema_version: string;
  dataset_id: string;
  dataset_version?: string;
  pages: Page[];
  questions: Question[];
  answers: Answer[];
  tables?: SourceTable[];
  page_extras?: PageExtra[];
  review_issues?: ReviewIssue[];
  ready_for_production?: boolean;
  quality_note?: string;
  [key: string]: unknown;
}
export interface StudyQuestion {
  id: string;
  pageId: string;
  pageNumber: number;
  era: string;
  chapter: string;
  section: string;
  order: number;
  source: Question;
  answers: Answer[];
  tables: SourceTable[];
  extras: PageExtra[];
}
