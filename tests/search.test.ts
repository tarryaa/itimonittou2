import { describe, expect, it } from "vitest";
import { filterQuestions } from "../src/filters";
import type { StudyQuestion } from "../src/model";
import { indexQuestion, matchesSearch, searchTerms } from "../src/search";
import { emptyState, emptyStudy } from "../src/store";

const q: StudyQuestion = {
  id: "q", pageId: "p", pageNumber: 184, chapter: "江戸初期の外交",
  section: "外交", era: "江戸時代", order: 1,
  source: {
    id: "q", page_id: "p", printed_number: "1", kind: "question",
    source_label: "慶應大", chapter_number: 60, importance_stars: 3,
    segments: [
      { id:"1", type:"text", text:"徳" },
      { id:"2", type:"red", text:"*川*" },
      { id:"3", type:"blank", answer_id:"a" },
      { id:"4", type:"text", text:"**康**" },
    ],
    notes: [{id:"n", source_label:"東大", segments:[
      {id:"5", type:"text", text:"征夷"},
      {id:"6", type:"blank", answer_id:"b"},
    ]}],
    answer_ids: ["a","b"],
  },
  answers: [
    {id:"a", question_id:"q", blank_id:"3", text:"初代将軍", fill_text:"{家|いえ}"},
    {id:"b", question_id:"q", blank_id:"6", text:"大将軍"},
  ],
  tables: [{id:"t", page_id:"p", rows:[["幕府成立"]]}],
  extras: [{id:"e", page_id:"p", summary:"1603年"}],
};

describe("independent textbook search", () => {
  const entry = indexQuestion(q, emptyState());
  it("joins blanks to their surroundings in questions and notes", () => {
    expect(matchesSearch(entry, searchTerms("徳川家康　征夷大将軍  初代将軍"))).toBe(true);
    expect(matchesSearch(entry, searchTerms("徳【赤:川】【空1★2:{家|いえ}】**康**"))).toBe(true);
    expect(matchesSearch(entry, searchTerms("幕府成立 １６０３年"))).toBe(true);
    expect(matchesSearch(entry, searchTerms("徳川家康 吉宗"))).toBe(false);
  });
  it("excludes source labels and uses the edited answer and tags", () => {
    for (const label of ["慶應大","東大"]) expect(matchesSearch(entry, searchTerms(label))).toBe(false);
    const state = emptyState();
    state.tags.q = ["見直し"];
    state.edits.q = {question:q.source, answers:[{...q.answers[0], text:"大御所", fill_text:"家"}]};
    const edited = indexQuestion(q, state);
    expect(matchesSearch(edited, searchTerms("大御所 見直し"))).toBe(true);
    expect(matchesSearch(edited, searchTerms("初代将軍"))).toBe(false);
  });
  it("defaults chapter ratings to zero and combines them with question filters", () => {
    const state = emptyState();
    state.filters.chapterStars = "0";
    expect(filterQuestions([q], state)).toEqual([q]);
    state.study = {...emptyStudy(), chapterStars:{60:2}};
    expect(filterQuestions([q], state)).toEqual([]);
    state.filters.chapterStars = "2+";
    state.filters.stars = "3";
    expect(filterQuestions([q], state)).toEqual([q]);
    state.filters.stars = "2";
    expect(filterQuestions([q], state)).toEqual([]);
  });
});
