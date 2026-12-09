// To-be 구조 고침의 메뉴 모델 - 항목이 켜지는지는 서버가 보낸 demote_into · edge · can_promote만 읽는다(사본 없음), 고침 입력 · 확인 창의 수.
import { describe, expect, it } from "vitest";

import type { TobeDocument, TobeLine, TobeNode } from "./api-assign";
import type { TobeMovedMapping } from "./api-tobe-edit";
import {
  buildDemoteInput,
  buildDropGroupInput,
  buildLangInput,
  buildMoveInput,
  buildPromoteInput,
  buildRelabelInput,
  buildStartGroupInput,
  countMovedSources,
  readInitialTitle,
  readLineMenu,
  readMoveTarget,
  readDemoteText,
  readNodeMenu,
  readStartGroupKey,
  readUndoItem,
  readVisibilityItem,
  replaceTobeDocument,
} from "./tobe-edit-model";

const node = (extra: Partial<TobeNode> = {}): TobeNode => ({
  id: 3, parent_id: null, path: "2", level: "clause", label: "2", title: "Scope", title_fallback: false, is_section: true, n_lines: 3, head_text: "", ...extra,
});
const line = (id: number, edge: TobeLine["edge"] = null, can_promote = true): TobeLine => ({ id, node_id: 3, lang: "en", kind: "sentence", text: `SYNTHETIC line ${id}`, icon_tokens: [], edge, can_promote, promote_reason: can_promote ? null : "first_line" });
const doc = (extra: Partial<TobeDocument> = {}): TobeDocument => ({ id: 50, doc_no: "SOP-QA-0101", version: "1.0", title: "Weighing", kind: "SOP", nodes: [node()], ...extra });
const moved = (source_id: number, mode: TobeMovedMapping["mode"] = "moved", source_kind: TobeMovedMapping["source_kind"] = "group"): TobeMovedMapping => ({ source_kind, source_id, from_node_id: 3, to_node_id: 2, mode });

describe("menu states come from the server's values", () => {
  it("merging is on only where the server sent where to merge, and names a parent section", () => {
    const previous = { node_id: 2, kind: "previous" } as const;
    const parent = { node_id: 1, kind: "parent" } as const;
    expect(readNodeMenu(node({ demote_into: previous })).demote).toEqual({ enabled: true, reason: null, into: previous });
    expect(readNodeMenu(node({ demote_into: null })).demote).toEqual({ enabled: false, reason: "assign.tobeEdit.demoteOff", into: null });
    expect(readDemoteText(readNodeMenu(node({ demote_into: previous })).demote)).toEqual({ key: "assign.tobeEdit.demote", intoId: null });
    expect(readDemoteText(readNodeMenu(node({ demote_into: parent })).demote)).toEqual({ key: "assign.tobeEdit.demoteParent", intoId: 1 });
    expect(readDemoteText(readNodeMenu(node()).demote).key).toBe("assign.tobeEdit.demote");
    expect(readNodeMenu(node()).demote.enabled).toBe(false); // 값이 없으면(옛 서버) 끈다
    expect(readNodeMenu(node()).relabel.enabled).toBe(true);
  });

  it("sending a line before or after follows its edge, a new section follows the server's can_promote with its reason", () => {
    const states = (edge: TobeLine["edge"], canPromote = true) => {
      const menu = readLineMenu(line(1, edge, canPromote));
      return [menu.promote.enabled, menu.movePrev.enabled, menu.moveNext.enabled];
    };
    expect(states("first", false)).toEqual([false, true, false]);
    expect(states("last")).toEqual([true, false, true]);
    expect(states(null)).toEqual([true, false, false]);
    expect(readLineMenu(line(1, null)).movePrev.reason).toBe("assign.tobeEdit.movePrevOff");
    expect(readLineMenu(line(1, null, false)).promote.reason).toBe("rule.tobe_promote_not_allowed.first_line");
    expect(readLineMenu({ ...line(1, null, false), promote_reason: "nested" }).promote.reason).toBe("rule.tobe_promote_not_allowed.nested");
  });

  it("starting a group follows the server's can_start_group with its reason, closing one follows starts_group (G2)", () => {
    expect(readLineMenu({ ...line(1), can_start_group: true, start_group_reason: null }).startGroup).toEqual({ enabled: true, reason: null });
    expect(readLineMenu({ ...line(1), can_start_group: false, start_group_reason: "lang" }).startGroup).toEqual({ enabled: false, reason: "rule.tobe_group_not_allowed.lang" });
    expect(readLineMenu(line(1)).startGroup).toEqual({ enabled: false, reason: "rule.tobe_group_not_allowed" }); // 값이 없으면(옛 서버) 끈다
    expect(readLineMenu({ ...line(1), starts_group: true }).dropGroup).toEqual({ enabled: true, reason: null });
    expect(readLineMenu(line(1)).dropGroup).toEqual({ enabled: false, reason: "assign.tobeEdit.notStartOff" });
  });

  it("the Start group key field starts with the server's front_key, or empty without one (G3)", () => {
    expect(readStartGroupKey({ ...line(1), text: "1.2. SYNTHETIC numbered line", front_key: "1.2" })).toBe("1.2");
    expect(readStartGroupKey({ ...line(1), text: "1) SYNTHETIC numbered line", front_key: null })).toBe("");
    expect(readStartGroupKey(line(1))).toBe(""); // 값이 없으면(옛 서버) 빈 칸 - 화면은 글에서 번호를 읽지 않는다
  });

  it("a line sent without can_promote (an older server) cannot start a section, with the general reason", () => {
    const old: TobeLine = { id: 9, node_id: 3, lang: "en", kind: "sentence", text: "SYNTHETIC line 9", icon_tokens: [] };
    expect(readLineMenu(old).promote).toEqual({ enabled: false, reason: "rule.tobe_promote_not_allowed" });
  });

  it("Hide line follows the server's can_hide with the refusal's reason, a hidden line offers Show line (C2 - same items as As-is)", () => {
    expect(readVisibilityItem({ ...line(1), can_hide: true })).toEqual({ isHidden: false, hide: { enabled: true, reason: null } });
    expect(readVisibilityItem({ ...line(1), can_hide: false })).toEqual({ isHidden: false, hide: { enabled: false, reason: "rule.tobe_line_hide_last" } });
    expect(readVisibilityItem(line(1)).hide.enabled).toBe(false); // 값이 없으면(옛 서버) 끈다
    expect(readVisibilityItem({ ...line(1), hidden: true }).isHidden).toBe(true);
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

  it("Hide line and Show line send that one line with the language to switch to", () => {
    expect(buildLangInput(50, 302, "ko")).toEqual({ document_id: 50, op: "lang", line_ids: [302], value: "ko" });
  });

  it("a group start carries the key cleaned like an As-is key, an empty key sends nothing, and a close carries the group", () => {
    expect(buildStartGroupInput(50, 302, "  Appendix   4 ")).toEqual({ document_id: 50, op: "start_group", line_ids: [302], key: "Appendix 4" });
    expect(buildStartGroupInput(50, 302, "   ")).toBeNull();
    expect(buildDropGroupInput(50, 9)).toEqual({ document_id: 50, op: "drop_group", node_id: 9 });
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
