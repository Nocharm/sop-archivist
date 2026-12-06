import { describe, expect, it } from "vitest";

import type { GroupState, TobeNode } from "./api-assign";
import { buildNodeIndex } from "./assign-model";
import { findPlaceId } from "./original-place-model";
import { readTobePreviewTarget } from "./preview-model";
import { readTobeOriginalPlaces, readTobePaint } from "./tobe-original-model";

describe("readTobeOriginalPlaces", () => {
  it("puts the numbered paragraphs first with their server numbers, then the sections", () => {
    const read = readTobeOriginalPlaces({
      document_id: 50,
      places: [
        { node_id: 2, xml_paths: ["document/body/tbl[8]/tr[4]/tc[1]", "document/body/tbl[8]/tr[5]/tc[1]"] },
        { node_id: 3, xml_paths: [] },
      ],
      numbers: [{ xml_path: "document/body/tbl[8]/tr[4]/tc[1]", number: "1.1." }],
      line_paths: [],
    });

    // 번호 자리가 앞이라 같은 문단을 마디 자리보다 먼저 짝짓는다 - 그리개는 먼저 짝지은 자리의 번호를 건다
    expect(read.places).toEqual([
      { id: -1, paths: ["document/body/tbl[8]/tr[4]/tc[1]"] },
      { id: 2, paths: ["document/body/tbl[8]/tr[4]/tc[1]", "document/body/tbl[8]/tr[5]/tc[1]"] },
    ]);
    expect([...read.numbers]).toEqual([[-1, "1.1."]]);
  });

  it("adds the figure and table line places after the sections, each found by its own path", () => {
    const read = readTobeOriginalPlaces({
      document_id: 50,
      places: [{ node_id: 2, xml_paths: ["document/body/tbl[7]/tr[1]/tc[1]", "document/body/tbl[7]/tr[2]/tc[1]/p[1]"] }],
      numbers: [{ xml_path: "document/body/p[3]", number: "6." }],
      line_paths: ["document/body/tbl[7]", "document/body/tbl[7]/tr[2]/tc[1]/p[1]"],
    });

    // 번호 자리(-1) 다음 음수 id - 마디 id와 겹치지 않고 번호 짝짓기(앞 자리부터)를 흔들지 않게 맨 뒤
    expect(read.places.slice(2)).toEqual([
      { id: -2, paths: ["document/body/tbl[7]"] },
      { id: -3, paths: ["document/body/tbl[7]/tr[2]/tc[1]/p[1]"] },
    ]);
    // 마디 자리에도 든 그림 문단이지만 짚기는 그 경로 하나만 가진 자리로 간다
    expect(findPlaceId(read.places, "document/body/tbl[7]/tr[2]/tc[1]/p[1]")).toBe(-3);
    expect(findPlaceId(read.places, "document/body/tbl[99]")).toBeUndefined();
  });
});

describe("readTobePaint", () => {
  const node = (id: number, label: string): TobeNode => ({ id, parent_id: null, path: label, level: "step", label, title: label, title_fallback: false, is_section: true, n_lines: 1, head_text: "" });
  const index = buildNodeIndex([
    { id: 50, doc_no: "WI-QA-0201", version: "1.0", title: "Balance", kind: "WI", nodes: [node(1, "1.1"), node(2, "1.2"), node(3, "2.1")] },
    { id: 51, doc_no: "SOP-QA-0101", version: "1.0", title: "Weighing", kind: "SOP", nodes: [node(9, "6.1")] },
  ]);
  const sentTo = (...ids: number[]): GroupState => ({ id: 7, document_id: 1, state: "assigned", targets: ids.map((nodeId, i) => ({ kind: "node", node_id: nodeId, via: "group", mapping_id: i + 1 })), line_targets: null });

  it("paints the sent sections of the shown document strong and goes to the one the pane names", () => {
    const state = sentTo(2, 9);
    const target = readTobePreviewTarget(state, null, index);

    // 다른 문서(SOP)로 보낸 곳은 이 원본에 없으니 칠하지 않는다
    expect(readTobePaint(target, state, null, null, index)).toEqual({ documentId: 50, leadId: 2, strongIds: [2], softIds: [] });
  });

  it("paints the pointed suggestion and the picked section soft, and the sent one stays strong", () => {
    const state = sentTo(2);

    expect(readTobePaint(readTobePreviewTarget(state, 3, index), state, 3, null, index)).toEqual({ documentId: 50, leadId: 2, strongIds: [2], softIds: [3] });
    // 나무에서 고른 마디가 먼저 짚힌다(지휘자 결정 2026-12-05) - 고른 마디와 가리킨 추천은 옅게, 보낸 곳은 진하게
    expect(readTobePaint(readTobePreviewTarget(state, 2, index, 1), state, 2, 1, index)).toEqual({ documentId: 50, leadId: 1, strongIds: [2], softIds: [1] });
  });

  it("follows a pointed suggestion of a group not sent yet, and nothing when there is nothing to show", () => {
    expect(readTobePaint(readTobePreviewTarget(undefined, 9, index), undefined, 9, null, index)).toEqual({ documentId: 51, leadId: 9, strongIds: [], softIds: [9] });
    expect(readTobePaint(null, undefined, null, null, index)).toBeNull();
    expect(readTobePaint({ nodeId: 99, documentLabel: "", nodeLabel: "", isSent: false }, undefined, null, null, index)).toBeNull();
  });
});
