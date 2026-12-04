// 관리 > 정답표 씨앗 · 추천 점검의 표시 규칙 - 열 보기, 열 바꾸기, 문제 글, 비율

import { describe, expect, it } from "vitest";

import type { SeedLayout, SheetPreview } from "./api-seeds";
import { interpolateMessage } from "./i18n";
import { MESSAGES } from "./i18n-messages";
import { buildColumnOptions, describeIssue, formatOriginShares, formatRunShares, formatShare, listLayoutIssues, pickFirstValue, setRoleColumn } from "./seeds-model";

const en = (key: string, vars?: Record<string, string | number>) => interpolateMessage(MESSAGES.en[key] ?? key, vars);

const layout: SeedLayout = { header_row: 2, columns: { asis_doc: "A", asis_step: "G", tobe_doc: "J" }, step_more: ["E", "C"] };
const preview: SheetPreview = {
  file_name: "SYNTHETIC_answer_layoutD.xlsx",
  sha256: "x",
  layout,
  headers: { AA: "Extra", A: "문서번호", J: "신규 매핑", G: "3수준 번호" },
  preview: [{ row: 3, cells: { A: "SOP-QA-0114", J: "WI-QA-0201" } }],
  issues: [],
  required_roles: ["asis_doc", "tobe_doc", "tobe_step"],
  n_rows: 14,
};

describe("column choice", () => {
  it("lists no column first, then the header columns in sheet order", () => {
    expect(buildColumnOptions(preview.headers, en).map((option) => option.value)).toEqual(["", "A", "G", "J", "AA"]);
    expect(buildColumnOptions(preview.headers, en)[1].label).toBe("A · 문서번호");
  });

  it("sets or clears a role and drops the shallower step columns when the step column changes", () => {
    expect(setRoleColumn(layout, "tobe_step", "K").columns.tobe_step).toBe("K");
    expect(setRoleColumn(layout, "tobe_step", "K").step_more).toEqual(["E", "C"]);
    expect(setRoleColumn(layout, "asis_step", "E")).toEqual({ ...layout, columns: { ...layout.columns, asis_step: "E" }, step_more: [] });
    expect("asis_doc" in setRoleColumn(layout, "asis_doc", "").columns).toBe(false);
  });

  it("reads the first preview value of a role", () => {
    expect(pickFirstValue(preview, layout, "asis_doc")).toBe("SOP-QA-0114");
    expect(pickFirstValue(preview, layout, "asis_step")).toBe("");
    expect(pickFirstValue(preview, layout, "change")).toBe("");
  });

  it("names the server's issues", () => {
    expect(describeIssue("missing:tobe_step", en)).toContain("To-be step");
    expect(describeIssue("duplicate:C", en)).toContain("C");
    expect(describeIssue("no_header", en)).toBe(en("admin.seeds.issue.noHeader"));
  });
});

describe("shares", () => {
  it("rounds a share and shows a dash for nothing counted", () => {
    expect(formatShare(41, 100)).toBe("41%");
    expect(formatShare(1, 3)).toBe("33%");
    expect(formatShare(0, 0)).toBe("—");
  });

  it("formats a run and the adoption in ai / recommended / human / seed order", () => {
    const run = { id: 1, kind: "text" as const, n: 200, top1: 82, top3: 126, doc1: 156, started_at: "", finished_at: "", run_by: "x", state: "done" as const };

    expect(formatRunShares(run)).toEqual({ top1: "41%", top3: "63%", doc1: "78%" });
    expect(formatRunShares(undefined)).toEqual({ top1: "—", top3: "—", doc1: "—" });
    expect(formatOriginShares({ ai: 0, recommended: 14, human: 10, seed: 0 })).toBe("0 / 58% / 42% / 0");
  });
});

describe("layout issues", () => {
  it("drops the missing warning once the column is picked and keeps the server's no-header", () => {
    const empty: SeedLayout = { header_row: 1, columns: { asis_doc: "A" }, step_more: [] };
    const server = ["missing:tobe_doc", "missing:tobe_step"];
    expect(listLayoutIssues(empty, { ...preview, issues: server })).toEqual(["missing:tobe_doc", "missing:tobe_step"]);
    const picked = setRoleColumn(setRoleColumn(empty, "tobe_doc", "B"), "tobe_step", "C");
    expect(listLayoutIssues(picked, { ...preview, issues: server })).toEqual([]);
    expect(listLayoutIssues({ ...empty, header_row: null }, { ...preview, issues: ["no_header"] })).toEqual(["no_header"]);
  });

  it("counts the required roles the server sent", () => {
    const only: SeedLayout = { header_row: 1, columns: { asis_doc: "A" }, step_more: [] };
    expect(listLayoutIssues(only, { issues: [], required_roles: ["asis_doc", "change"] })).toEqual(["missing:change"]);
  });

  it("flags two roles on one column and clears it when one moves", () => {
    const same: SeedLayout = { header_row: 1, columns: { asis_doc: "A", tobe_doc: "A", tobe_step: "C" }, step_more: [] };
    expect(listLayoutIssues(same, preview)).toEqual(["duplicate:A"]);
    expect(listLayoutIssues(setRoleColumn(same, "tobe_doc", "B"), { ...preview, issues: ["duplicate:A"] })).toEqual([]);
  });
});
