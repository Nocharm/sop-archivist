// 그림 · 표 줄 짚기(사용자 요청 2026-12-06)의 순수 셈 - 어느 줄이 짚을 수 있나 · 표지를 어디에 다나 · 언제 끝나나 · 어느 판에 어떻게 얹나.
import { describe, expect, it } from "vitest";

import type { AsisDocument, TobeLine, TobeNode } from "./api-assign";
import { buildNodeIndex } from "./assign-model";
import {
  applyAsisJump,
  applyTobeJump,
  formatJumpBasis,
  isShownTobeLine,
  listTobeJumpMarks,
  pickActiveJump,
  readAsisFigurePath,
  readAsisTablePath,
  readTobeLinePath,
  type PreviewJump,
} from "./preview-jump-model";

const tobeLine = (id: number, place: TobeLine["place"], text = `SYNTHETIC line ${id}`): Pick<TobeLine, "id" | "text" | "place"> => ({ id, text, place });
const table = (path: string) => ({ kind: "table" as const, xml_path: path });
const figure = (path: string) => ({ kind: "figure" as const, xml_path: path });
const asisDoc = (id: number): AsisDocument => ({ id, doc_no: `SOP-QA-01${id}`, version: "1.0", title: "Weighing", last_edit_id: null, tables: [], groups: [] });
const jump = (extra: Partial<PreviewJump> = {}): PreviewJump => ({ side: "asis", documentId: 1, path: "document/body/p[4]", nodeId: null, seq: 3, basis: "7||-|-", ...extra });

describe("which rows can jump - only places the server sent", () => {
  it("reads an As-is figure line and a table head, and nothing without a place", () => {
    expect(readAsisFigurePath({ kind: "figure", xml_path: "document/body/p[4]" })).toBe("document/body/p[4]");
    expect(readAsisFigurePath({ kind: "figure", xml_path: "" })).toBeNull();
    expect(readAsisFigurePath({ kind: "caption", xml_path: "document/body/p[5]" })).toBeNull(); // 캡션은 글 줄이다
    expect(readAsisTablePath({ xml_path: "document/body/tbl[2]" })).toBe("document/body/tbl[2]");
    expect(readAsisTablePath({ xml_path: "" })).toBeNull();
  });

  it("reads a To-be line place and keeps an empty figure line visible only when it has a place", () => {
    expect(readTobeLinePath(tobeLine(1, table("document/body/tbl[4]")))).toBe("document/body/tbl[4]");
    expect(readTobeLinePath(tobeLine(2, null))).toBeNull();
    expect(readTobeLinePath({ place: undefined })).toBeNull();
    expect(isShownTobeLine(tobeLine(3, figure("document/body/p[9]"), ""))).toBe(true);
    expect(isShownTobeLine(tobeLine(4, null, ""))).toBe(false);
    expect(isShownTobeLine(tobeLine(5, null))).toBe(true);
  });
});

describe("listTobeJumpMarks", () => {
  it("marks every figure and only the first line of each table run", () => {
    const lines = [
      tobeLine(1, null),
      tobeLine(2, table("document/body/tbl[4]")),
      tobeLine(3, table("document/body/tbl[4]")),
      tobeLine(4, figure("document/body/tbl[4]/tr[2]/tc[1]/p[1]"), ""),
      tobeLine(5, table("document/body/tbl[4]")), // 그림 뒤에 같은 표가 이어지면 다시 단다 - 줄 차례에서 표가 끊겼다
      tobeLine(6, table("document/body/tbl[5]")),
      tobeLine(7, null),
      tobeLine(8, table("document/body/tbl[5]")),
    ];

    expect([...listTobeJumpMarks(lines)]).toEqual([2, 4, 5, 6, 8]);
    expect(listTobeJumpMarks([tobeLine(1, null), tobeLine(2, { kind: "table", xml_path: "" })]).size).toBe(0);
  });
});

describe("when a jump ends", () => {
  it("lives while the pick stays the same and only on its own pane", () => {
    const basis = formatJumpBasis({ cursor: 7, lines: [] }, null, null);
    const live = jump({ basis });

    expect(pickActiveJump(live, "asis", basis)).toBe(live);
    expect(pickActiveJump(live, "tobe", basis)).toBeNull();
    expect(pickActiveJump(live, "asis", formatJumpBasis({ cursor: 8, lines: [] }, null, null))).toBeNull(); // 다른 묶음을 골랐다
    expect(pickActiveJump(live, "asis", formatJumpBasis({ cursor: 7, lines: [71] }, null, null))).toBeNull(); // 줄을 골랐다
    expect(pickActiveJump(live, "asis", formatJumpBasis({ cursor: 7, lines: [] }, 12, null))).toBeNull(); // 섹션을 골랐다
    expect(pickActiveJump(live, "asis", formatJumpBasis({ cursor: 7, lines: [] }, null, 12))).toBeNull(); // 추천을 가리켰다
    expect(pickActiveJump(null, "asis", basis)).toBeNull();
  });
});

describe("applyAsisJump", () => {
  const docs = [asisDoc(1), asisDoc(2)];

  it("keeps the picked lines painted and adds the jump in the same document", () => {
    expect(applyAsisJump({ document: docs[0], lineIds: [11, 12] }, jump(), docs)).toEqual({ document: docs[0], lineIds: [11, 12], jump: { path: "document/body/p[4]", seq: 3 } });
  });

  it("opens the other document without paint when the figure is in a document not picked", () => {
    expect(applyAsisJump({ document: docs[0], lineIds: [11] }, jump({ documentId: 2 }), docs)).toEqual({ document: docs[1], lineIds: [], jump: { path: "document/body/p[4]", seq: 3 } });
    expect(applyAsisJump(null, jump({ documentId: 2 }), docs)?.document.id).toBe(2);
  });

  it("follows the pick alone without a jump or with a jump to a document no longer there", () => {
    expect(applyAsisJump({ document: docs[0], lineIds: [11] }, null, docs)).toEqual({ document: docs[0], lineIds: [11], jump: null });
    expect(applyAsisJump(null, null, docs)).toBeNull();
    expect(applyAsisJump({ document: docs[0], lineIds: [11] }, jump({ documentId: 9 }), docs)?.jump).toBeNull();
  });
});

describe("applyTobeJump", () => {
  const node = (id: number, label: string): TobeNode => ({ id, parent_id: null, path: label, level: "clause", label, title: label, title_fallback: false, is_section: true, n_lines: 1, head_text: "" });
  const index = buildNodeIndex([
    { id: 50, doc_no: "SOP-QA-0101", version: "1.0", title: "Weighing", kind: "SOP", nodes: [node(1, "3"), node(2, "6")] },
    { id: 51, doc_no: "", version: "1.0", title: "Cleaning", kind: "SOP", nodes: [node(9, "4")] },
  ]);
  const target = { nodeId: 1, documentLabel: "SOP-QA-0101", nodeLabel: "3", isSent: true };
  const paint = { documentId: 50, leadId: 1, strongIds: [1], softIds: [] };
  const tobeJump = (documentId: number, nodeId: number | null) => jump({ side: "tobe", documentId, nodeId, path: "document/body/tbl[4]" });

  it("keeps the paint and goes to the table in the shown document", () => {
    expect(applyTobeJump(target, paint, tobeJump(50, 2), index)).toEqual({ target, paint: { ...paint, jump: { path: "document/body/tbl[4]", seq: 3 } } });
  });

  it("names the line's section and opens its document without paint when another document is shown", () => {
    expect(applyTobeJump(target, paint, tobeJump(51, 9), index)).toEqual({
      target: { nodeId: 9, documentLabel: "Cleaning", nodeLabel: "4", isSent: false },
      paint: { documentId: 51, leadId: 9, strongIds: [], softIds: [], jump: { path: "document/body/tbl[4]", seq: 3 } },
    });
    expect(applyTobeJump(null, null, tobeJump(51, 9), index).paint?.documentId).toBe(51);
  });

  it("leaves the pane alone without a jump or with a section it does not know", () => {
    expect(applyTobeJump(target, paint, null, index)).toEqual({ target, paint });
    expect(applyTobeJump(target, paint, tobeJump(51, 99), index)).toEqual({ target, paint });
    expect(applyTobeJump(target, paint, tobeJump(51, 1), index)).toEqual({ target, paint }); // 섹션이 그 문서의 것이 아니다
  });
});
