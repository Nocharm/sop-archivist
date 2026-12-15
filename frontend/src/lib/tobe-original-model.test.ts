// To-be Preview 판의 칠 셈 - 짚은 To-be 문단의 문서 · 굴려 갈 줄 · 진한(보낸 곳) · 옅은(가리킨 추천 · 고른 문단) 줄. 자리 짓기는 original-place-model readSidePaper.
import { describe, expect, it } from "vitest";

import type { ParagraphState } from "./api-assign";
import { readSidePaper } from "./original-place-model";
import { buildParagraphIndex } from "./paragraph-model";
import { makeDocument, makeLine } from "./paragraph-test-data";
import { readTobePreviewTarget } from "./preview-model";
import { readLeadLineId, readTobePaint } from "./tobe-original-model";

// WI 50: 1.1(1 - 줄 10 · 11) · 1.2(2 - 줄 20 · 21) · 2.1(3 - 줄 30) / SOP 51: 6.1(9 - 줄 90). 자리는 대표 줄에만
const WI = makeDocument(50, "tobe", "WI-QA-0201", [
  { id: 1, level: 1, label: "1.1", lines: [10, 11] },
  { id: 2, level: 1, label: "1.2", lines: [20, 21] },
  { id: 3, level: 1, label: "2.1", lines: [30] },
]);
const SOP = makeDocument(51, "tobe", "SOP-QA-0101", [{ id: 9, level: 1, label: "6.1", lines: [90] }]);
const withPaths = (document: typeof WI) => ({ ...document, lines: document.lines.map((line) => ({ ...line, xml_path: line.is_head ? `document/body/p[${line.id}]` : "" })) });
const index = buildParagraphIndex([withPaths(WI), withPaths(SOP)]);
const sentTo = (...ids: number[]): ParagraphState => ({
  id: 7, document_id: 1, state: "assigned", hidden: false, targets: ids.map((paragraphId, i) => ({ kind: "paragraph", paragraph_id: paragraphId, via: "paragraph", mapping_id: i + 1 })), line_targets: null, cards: [],
});
const pick = (paint: ReturnType<typeof readTobePaint>) => (paint === null ? null : { documentId: paint.documentId, leadId: paint.leadId, strongIds: paint.strongIds, softIds: paint.softIds });

describe("readLeadLineId", () => {
  it("goes to the head line when it has a place, else to the first line with a place, else to the head", () => {
    const head = makeLine(1, 1, { is_head: true, xml_path: "document/body/p[1]" });
    const body = makeLine(2, 1, { xml_path: "document/body/p[2]" });
    const bare = makeLine(3, 1, { is_head: true });

    expect(readLeadLineId({ head, lines: [head, body] })).toBe(1);
    expect(readLeadLineId({ head: bare, lines: [bare, body] })).toBe(2);
    expect(readLeadLineId({ head: bare, lines: [bare] })).toBe(3);
  });
});

describe("readTobePaint", () => {
  it("paints the lines of the sent paragraphs of the shown document strong and goes to the one the pane names", () => {
    const state = sentTo(2, 9);
    const target = readTobePreviewTarget(state, null, index);

    // 다른 문서(SOP)로 보낸 곳은 이 원본에 없으니 칠하지 않는다
    expect(pick(readTobePaint(target, state, null, null, index))).toEqual({ documentId: 50, leadId: 20, strongIds: [20, 21], softIds: [] });
  });

  it("paints the pointed suggestion and the picked paragraph soft, and the sent one stays strong", () => {
    const state = sentTo(2);

    expect(pick(readTobePaint(readTobePreviewTarget(state, 3, index), state, 3, null, index))).toEqual({ documentId: 50, leadId: 20, strongIds: [20, 21], softIds: [30] });
    // 나무에서 고른 문단이 먼저 짚힌다(지휘자 결정 2026-12-05) - 고른 문단과 가리킨 추천은 옅게, 보낸 곳은 진하게
    expect(pick(readTobePaint(readTobePreviewTarget(state, 2, index, 1), state, 2, 1, index))).toEqual({ documentId: 50, leadId: 10, strongIds: [20, 21], softIds: [10, 11] });
  });

  it("paints only the reason lines of the pointed suggestion, and the sent paragraph stays whole", () => {
    // 근거 줄(사용자 결정 2026-12-15 줄 추천 Q2) - 가리킨 1.1은 줄 11만 옅게, 보낸 1.2는 문단째 진하게
    expect(pick(readTobePaint(readTobePreviewTarget(sentTo(2), 1, index), sentTo(2), 1, null, index, [11]))).toEqual({ documentId: 50, leadId: 20, strongIds: [20, 21], softIds: [11] });
    // 근거 줄이 그 문단의 줄이 아니면 문단째
    expect(pick(readTobePaint(readTobePreviewTarget(undefined, 1, index), undefined, 1, null, index, [30]))).toEqual({ documentId: 50, leadId: 10, strongIds: [], softIds: [10, 11] });
  });

  it("follows a pointed suggestion of a paragraph not sent yet, and nothing when there is nothing to show", () => {
    expect(pick(readTobePaint(readTobePreviewTarget(undefined, 9, index), undefined, 9, null, index))).toEqual({ documentId: 51, leadId: 90, strongIds: [], softIds: [90] });
    expect(readTobePaint(null, undefined, null, null, index)).toBeNull();
    expect(readTobePaint({ paragraphId: 99, documentLabel: "", paragraphLabel: "", isSent: false }, undefined, null, null, index)).toBeNull();
  });

  it("hands the shown document to the pane so it reads the places from its lines", () => {
    const paint = readTobePaint(readTobePreviewTarget(sentTo(2), null, index), sentTo(2), null, null, index);

    expect(paint?.document.id).toBe(50);
    expect(readSidePaper(paint!.document).places.map((place) => place.id)).toEqual([10, 20, 30]);
  });
});
