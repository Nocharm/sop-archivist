// 숨긴 New 구역(F9)의 화면 모델 - 서버가 보낸 구역을 흐린 블록 한 줄로 접게 표시하고, 숨길 수 있는 제목과 확인 창의 이음 수를 읽는다.
import { describe, expect, it } from "vitest";

import { ApiError } from "./api";
import type { DocumentView, ViewUnit } from "./api-sop";
import { canHideSection, listHiddenLabels, markHiddenSections, readHiddenLinkCount } from "./hidden-section-model";
import { listNoiseBlocks } from "./toc-block-model";

function unit(id: number, kind: ViewUnit["kind"], text: string, extra: Partial<ViewUnit> = {}): ViewUnit {
  return {
    id, display_id: `N-${id}`, kind, spans: [[id, 0, text.length]], text, lang: "ko", number: null, table_id: null, row_index: null, group_unit_id: null, status: null,
    pair_id: null, pos_seq: id, block_id: id, is_edited: false, can_unmerge: false, split_suggestion_id: null, ref: null, caption_refs: [], ...extra,
  } as ViewUnit;
}

// 1장(제목 1 · 문장 2 · 하위 제목 3 · 문장 4 · 표 5와 칸 6) · 2장(제목 7 · 문장 8)
const UNITS = [
  unit(1, "heading", "1. Summary of Changes"), unit(2, "sentence", "요약 문장"), unit(3, "heading", "1.1 Details"), unit(4, "sentence", "하위 문장"),
  unit(5, "table", ""), unit(6, "cell_sentence", "칸", { group_unit_id: 5 }), unit(7, "heading", "2. Body"), unit(8, "sentence", "본문 문장"),
];

function view(sections: DocumentView["hidden_sections"], units: ViewUnit[] = UNITS): DocumentView {
  return { document: { id: 9, side: "new" }, units, hidden_sections: sections } as unknown as DocumentView;
}

describe("markHiddenSections", () => {
  it("returns the same view when nothing is hidden, so the paper does not rebuild", () => {
    const plain = view([]);
    expect(markHiddenSections(plain)).toBe(plain);
    const old = { document: { id: 1 }, units: UNITS } as unknown as DocumentView;
    expect(markHiddenSections(old)).toBe(old);
  });

  it("marks the heading and everything the server listed under it as one hidden block", () => {
    const marked = markHiddenSections(view([{ id: 40, heading_unit_id: 1, sentence_count: 3, unit_ids: [2, 3, 4, 5, 6] }]));
    expect(marked.units.map((item) => item.noise_kind ?? null)).toEqual(["hidden", "hidden", "hidden", "hidden", "hidden", "hidden", null, null]);
    expect(new Set(marked.units.slice(0, 6).map((item) => item.hidden_section_id))).toEqual(new Set([40]));
    // 표 · 그림은 한 줄이고 칸은 줄이 없다 - 저절로 삭제된 줄의 블록과 같은 규칙
    expect(listNoiseBlocks(marked.units)).toEqual([{ key: 1, kind: "hidden", sectionId: 40, unitIds: [1, 2, 3, 4, 5] }]);
  });

  it("folds a section hidden inside another into the outer one", () => {
    const marked = markHiddenSections(view([
      { id: 41, heading_unit_id: 3, sentence_count: 2, unit_ids: [4, 5, 6] },
      { id: 40, heading_unit_id: 1, sentence_count: 3, unit_ids: [2, 3, 4, 5, 6] },
    ]));
    expect(listNoiseBlocks(marked.units).map((block) => [block.key, block.sectionId])).toEqual([[1, 40]]);
    expect([...listHiddenLabels(marked).keys()]).toEqual([40]);
  });

  it("keeps two hidden sections side by side as two blocks", () => {
    const marked = markHiddenSections(view([
      { id: 40, heading_unit_id: 3, sentence_count: 2, unit_ids: [4, 5, 6] },
      { id: 42, heading_unit_id: 7, sentence_count: 1, unit_ids: [8] },
    ]));
    expect(listNoiseBlocks(marked.units).map((block) => [block.key, block.sectionId, block.unitIds])).toEqual([[3, 40, [3, 4, 5]], [7, 42, [7, 8]]]);
  });

  it("covers a line the app hid on its own inside a hidden section, and gives it back when unhidden", () => {
    const units = UNITS.map((item) => (item.id === 2 ? { ...item, noise_kind: "toc" as const } : item));
    const marked = markHiddenSections(view([{ id: 40, heading_unit_id: 1, sentence_count: 2, unit_ids: [2, 3, 4, 5, 6] }], units));
    expect(marked.units[1].noise_kind).toBe("hidden");
    expect(units[1].noise_kind).toBe("toc");
  });

  it("names a block by its heading and the server's sentence count", () => {
    const labels = listHiddenLabels(markHiddenSections(view([{ id: 40, heading_unit_id: 1, sentence_count: 3, unit_ids: [2, 3, 4, 5, 6] }])));
    expect(labels.get(40)).toEqual({ id: 40, title: "1. Summary of Changes", sentenceCount: 3 });
  });
});

describe("canHideSection", () => {
  it("offers hiding on a body heading of a New document only", () => {
    expect(canHideSection(UNITS[0], "body", "new")).toBe(true);
    expect(canHideSection(UNITS[0], "body", "old")).toBe(false);
    expect(canHideSection(UNITS[0], "header", "new")).toBe(false);
    expect(canHideSection(UNITS[1], "body", "new")).toBe(false);
    expect(canHideSection({ ...UNITS[0], noise_kind: "front" }, "body", "new")).toBe(false);
  });
});

describe("readHiddenLinkCount", () => {
  it("reads how many links the section has when the server asks first", () => {
    const asked = new ApiError(409, "");
    asked.rule = { code: "hidden_section_has_links", link_count: 3 };
    expect(readHiddenLinkCount(asked)).toBe(3);
    const other = new ApiError(409, "");
    other.rule = { code: "revision_conflict" };
    expect(readHiddenLinkCount(other)).toBeNull();
    expect(readHiddenLinkCount(new Error("x"))).toBeNull();
  });
});
