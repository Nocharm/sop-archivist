// 그림 · 표 줄 짚기(사용자 요청 2026-12-06)의 순수 셈 - 언제 끝나나 · 어느 판에 어떻게 얹나. 무엇을 짚을지는 문단 나무(paragraph-tree.tsx)가 서버 자리로 정한다.
import { describe, expect, it } from "vitest";

import { buildParagraphIndex } from "./paragraph-model";
import { makeDocument } from "./paragraph-test-data";
import { applyAsisJump, applyTobeJump, formatJumpBasis, pickActiveJump, type PreviewJump } from "./preview-jump-model";
import { buildTobePaint } from "./tobe-original-model";

const asisDoc = (id: number) => makeDocument(id, "asis", `SOP-QA-01${id}`, []);
const jump = (extra: Partial<PreviewJump> = {}): PreviewJump => ({ side: "asis", documentId: 1, path: "document/body/p[4]", nodeId: null, seq: 3, basis: "7||-|-", ...extra });

describe("when a jump ends", () => {
  it("lives while the pick stays the same and only on its own pane", () => {
    const basis = formatJumpBasis({ cursor: 7, lines: [] }, null, null);
    const live = jump({ basis });

    expect(pickActiveJump(live, "asis", basis)).toBe(live);
    expect(pickActiveJump(live, "tobe", basis)).toBeNull();
    expect(pickActiveJump(live, "asis", formatJumpBasis({ cursor: 8, lines: [] }, null, null))).toBeNull(); // 다른 문단을 골랐다
    expect(pickActiveJump(live, "asis", formatJumpBasis({ cursor: 7, lines: [71] }, null, null))).toBeNull(); // 줄을 골랐다
    expect(pickActiveJump(live, "asis", formatJumpBasis({ cursor: 7, lines: [] }, 12, null))).toBeNull(); // To-be 문단을 골랐다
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
  // SOP 50: 3(1) · 6(2) / 51(번호 없음 - 제목 Cleaning): 4(9)
  const index = buildParagraphIndex([
    makeDocument(50, "tobe", "SOP-QA-0101", [{ id: 1, level: 1, label: "3" }, { id: 2, level: 1, label: "6" }]),
    { ...makeDocument(51, "tobe", "", [{ id: 9, level: 1, label: "4" }]), title: "Cleaning" },
  ]);
  const target = { paragraphId: 1, documentLabel: "SOP-QA-0101", paragraphLabel: "3", isSent: true };
  const paint = buildTobePaint(index.get(1)!, [10], []);
  const tobeJump = (documentId: number, nodeId: number | null) => jump({ side: "tobe", documentId, nodeId, path: "document/body/tbl[4]" });

  it("keeps the paint and goes to the table in the shown document", () => {
    expect(applyTobeJump(target, paint, tobeJump(50, 2), index)).toEqual({ target, paint: { ...paint, jump: { path: "document/body/tbl[4]", seq: 3 } } });
  });

  it("names the line's paragraph and opens its document without paint when another document is shown", () => {
    const moved = applyTobeJump(target, paint, tobeJump(51, 9), index);

    expect(moved.target).toEqual({ paragraphId: 9, documentLabel: "Cleaning", paragraphLabel: "4", isSent: false });
    expect(moved.paint).toMatchObject({ documentId: 51, leadId: 90, strongIds: [], softIds: [], jump: { path: "document/body/tbl[4]", seq: 3 } });
    expect(applyTobeJump(null, null, tobeJump(51, 9), index).paint?.documentId).toBe(51);
  });

  it("leaves the pane alone without a jump or with a paragraph it does not know", () => {
    expect(applyTobeJump(target, paint, null, index)).toEqual({ target, paint });
    expect(applyTobeJump(target, paint, tobeJump(51, 99), index)).toEqual({ target, paint });
    expect(applyTobeJump(target, paint, tobeJump(51, 1), index)).toEqual({ target, paint }); // 그 문단이 그 문서의 것이 아니다
  });
});
