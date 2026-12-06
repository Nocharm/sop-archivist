// To-be 구조 고침의 메뉴 모델 - 항목이 켜지는지는 서버가 보낸 can_demote · edge와 글 차례만 읽는다(사본 없음), 고침 입력 · 확인 창의 수.
import { describe, expect, it } from "vitest";

import type { TobeDocument, TobeLine, TobeNode } from "./api-assign";
import type { TobeMovedMapping } from "./api-tobe-edit";
import {
  buildDemoteInput,
  buildMoveInput,
  buildPromoteInput,
  buildRelabelInput,
  countMovedSources,
  isSectionFirstLine,
  readInitialTitle,
  readLineMenu,
  readMoveTarget,
  readNodeMenu,
  readUndoItem,
  replaceTobeDocument,
} from "./tobe-edit-model";

const node = (extra: Partial<TobeNode> = {}): TobeNode => ({
  id: 3, parent_id: null, path: "2", level: "clause", label: "2", title: "Scope", title_fallback: false, is_section: true, n_lines: 3, head_text: "", ...extra,
});
const line = (id: number, edge: TobeLine["edge"] = null): TobeLine => ({ id, node_id: 3, lang: "en", kind: "sentence", text: `SYNTHETIC line ${id}`, icon_tokens: [], edge });
const doc = (extra: Partial<TobeDocument> = {}): TobeDocument => ({ id: 50, doc_no: "SOP-QA-0101", version: "1.0", title: "Weighing", kind: "SOP", nodes: [node()], ...extra });
const moved = (source_id: number, mode: TobeMovedMapping["mode"] = "moved", source_kind: TobeMovedMapping["source_kind"] = "group"): TobeMovedMapping => ({ source_kind, source_id, from_node_id: 3, to_node_id: 2, mode });

describe("menu states come from the server's values", () => {
  it("merging is on only where the server sent can_demote", () => {
    expect(readNodeMenu(node({ can_demote: true })).demote).toEqual({ enabled: true, reason: null });
    expect(readNodeMenu(node({ can_demote: false })).demote).toEqual({ enabled: false, reason: "assign.tobeEdit.demoteOff" });
    expect(readNodeMenu(node()).demote.enabled).toBe(false); // 값이 없으면(옛 서버) 끈다
    expect(readNodeMenu(node()).relabel.enabled).toBe(true);
  });

  it("sending a line before or after follows its edge, a new section waits for a line past the first", () => {
    const states = (edge: TobeLine["edge"], isFirst = false) => {
      const menu = readLineMenu(line(1, edge), isFirst);
      return [menu.promote.enabled, menu.movePrev.enabled, menu.moveNext.enabled];
    };
    expect(states("first", true)).toEqual([false, true, false]);
    expect(states("last")).toEqual([true, false, true]);
    expect(states("both", true)).toEqual([false, true, true]);
    expect(states(null)).toEqual([true, false, false]);
    expect(readLineMenu(line(1, null), false).movePrev.reason).toBe("assign.tobeEdit.movePrevOff");
    expect(readLineMenu(line(1, null), true).promote.reason).toBe("assign.tobeEdit.promoteOff");
  });

  it("the first line is the first one the server sent, figures included", () => {
    const lines = [line(9), line(10), line(11)];
    expect(isSectionFirstLine(lines, 9)).toBe(true);
    expect(isSectionFirstLine(lines, 10)).toBe(false);
    expect(isSectionFirstLine([], 9)).toBe(false);
  });

  it("undo is on once the document has a structure fix", () => {
    expect(readUndoItem(doc()).enabled).toBe(false);
    expect(readUndoItem(doc({ last_edit: { id: 4, actor: "qa.member", at: "2026-12-06T10:00:00+09:00", op: "promote" } }))).toEqual({ enabled: true, reason: null });
  });
});

describe("edit inputs", () => {
  it("move, promote and merge carry what the server asks for", () => {
    expect(buildMoveInput(50, 301, "prev")).toEqual({ document_id: 50, op: "move_lines", line_ids: [301], direction: "prev" });
    expect(buildPromoteInput(50, 302, "  2.9 ")).toEqual({ document_id: 50, op: "promote", line_ids: [302], label: "2.9" });
    expect(buildPromoteInput(50, 302, "  ")).toEqual({ document_id: 50, op: "promote", line_ids: [302] }); // 서버가 줄 앞 번호를 읽는다
    expect(buildDemoteInput(50, 3)).toEqual({ document_id: 50, op: "demote", node_id: 3 });
  });

  it("relabel sends only what changed, and only the output language title", () => {
    expect(buildRelabelInput(50, node(), { label: "2.1", title: "Scope" }, "en")).toEqual({ document_id: 50, op: "relabel", node_id: 3, label: "2.1" });
    expect(buildRelabelInput(50, node(), { label: "2", title: " Purpose " }, "ko")).toEqual({ document_id: 50, op: "relabel", node_id: 3, title_ko: "Purpose" });
    expect(buildRelabelInput(50, node(), { label: " 2 ", title: "Scope " }, "en")).toBeNull();
    expect(buildRelabelInput(50, node(), { label: "", title: "Scope" }, "en")).toBeNull(); // 번호를 비워도 지우지 않는다
  });

  it("a title shown in the other language starts empty, so typing one adds the output language title", () => {
    const fallback = node({ title: "범위", title_fallback: true });
    expect(readInitialTitle(fallback)).toBe("");
    expect(buildRelabelInput(50, fallback, { label: "2", title: "Scope" }, "en")).toEqual({ document_id: 50, op: "relabel", node_id: 3, title_en: "Scope" });
    expect(buildRelabelInput(50, fallback, { label: "2", title: "" }, "en")).toBeNull();
  });
});

describe("the confirm dialog reads the server's moved mappings", () => {
  it("counts each As-is source once and names the receiving section", () => {
    expect(countMovedSources([moved(7), moved(8, "same"), moved(7)])).toBe(2);
    expect(countMovedSources([moved(7), moved(7, "moved", "line")])).toBe(2);
    expect(readMoveTarget([moved(7)])).toBe(2);
    expect(readMoveTarget([])).toBeNull();
  });

  it("an edit's tree replaces only its document", () => {
    const other = doc({ id: 51 });
    const changed = doc({ title: "Weighing (fixed)" });
    expect(replaceTobeDocument([doc(), other], changed)).toEqual([changed, other]);
  });
});
