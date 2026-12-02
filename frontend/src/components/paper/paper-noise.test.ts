// 저절로 삭제된 블록 - 종류마다 접힌 카드 하나, 접힌 채 보이는 두 단추, 표는 한 줄, 고른 줄만 삭제 취소가 펼친 채.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import type { DocumentView, ViewBlock, ViewUnit } from "@/lib/api-sop";
import { listHiddenLabels, markHiddenSections } from "@/lib/hidden-section-model";
import { LangProvider } from "@/lib/i18n";
import { buildPaperModel } from "@/lib/paper-model";

import { Paper } from "./paper";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

type Noise = NonNullable<NonNullable<Parameters<typeof Paper>[0]["strips"]>["noise"]>;

function makeBlock(id: number, text: string, extra: Partial<ViewBlock> = {}): ViewBlock {
  return {
    id, seq: id, text, part: "body", kind: "paragraph", page: 1, page_basis: "estimated", section_label: "", heading_level: null,
    table_id: null, row_index: null, col_index: null, grid_span: 1, row_span: 1, flags: [], has_image: false, part_group: "body", ...extra,
  };
}

function makeUnit(id: number, blockId: number, text: string, extra: Partial<ViewUnit> = {}): ViewUnit {
  return {
    id, display_id: `D-${id}`, kind: "sentence", spans: text === "" ? [] : [[blockId, 0, text.length]], text, lang: "ko", number: null, table_id: null, row_index: null, group_unit_id: null,
    status: "unassigned", pair_id: null, pos_seq: blockId, block_id: blockId, is_edited: false, can_unmerge: false, split_suggestion_id: null, ref: null, caption_refs: [], noise_reason: "", ...extra,
  };
}

// 표지 글 · 표(1×2) | 목차 | 본문 | 개정 이력
const VIEW: DocumentView = {
  document: {} as DocumentView["document"], extraction: null, has_number_ranges: false, pairs: [], part_groups: [], edits: { can_undo: false, can_redo: false },
  tables: [{ id: 7, table_index: 0, label: { kind: "table", number: "1", text: "Table 1", duplicate_index: 0 }, parent_table_id: null, part: "body", n_rows: 1, n_cols: 2, is_layout: false, is_band: false, anchor: null }],
  blocks: [
    makeBlock(1, "표지"), makeBlock(2, "가", { kind: "table_cell", table_id: 7, row_index: 0, col_index: 0 }), makeBlock(3, "나", { kind: "table_cell", table_id: 7, row_index: 0, col_index: 1 }),
    makeBlock(4, "1. 목적 .... 3"), makeBlock(5, "본문이다."), makeBlock(6, "개정 이력"),
  ],
  units: [
    makeUnit(11, 1, "표지", { noise_kind: "front" }),
    makeUnit(12, 2, "", { kind: "table", lang: "neutral", table_id: 7, noise_kind: "front" }),
    makeUnit(13, 2, "가", { kind: "cell_sentence", table_id: 7, row_index: 0, group_unit_id: 12, noise_kind: "front" }),
    makeUnit(14, 3, "나", { kind: "cell_sentence", table_id: 7, row_index: 0, group_unit_id: 12, noise_kind: "front" }),
    makeUnit(15, 4, "1. 목적 .... 3", { noise_kind: "toc" }),
    makeUnit(16, 5, "본문이다."),
    makeUnit(17, 6, "개정 이력", { noise_kind: "history", noise_reason: "다른 문서에 있다" }),
  ],
};

function render(over: Partial<Noise> = {}, view: DocumentView = VIEW): { host: HTMLElement; noise: Noise } {
  const noise: Noise = { canEdit: true, busy: false, onClear: vi.fn(), onReason: vi.fn(), open: new Set(), selected: null, onToggle: vi.fn(), onPick: vi.fn(), ...over };
  const host = document.createElement("div");
  document.body.appendChild(host);
  const props = { model: buildPaperModel(view), selectedId: null, onUnitClick: vi.fn(), testId: "p", strips: { noise } };
  act(() => createRoot(host).render(createElement(LangProvider, null, createElement(Paper, props))));
  return { host, noise };
}

const find = (host: HTMLElement, testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

describe("automatically deleted blocks in the paper", () => {
  it("folds one block per kind and keeps the buttons visible while folded", () => {
    const { host, noise } = render();
    const heads = Array.from(host.querySelectorAll('[data-testid^="p-noise-head-"]')).map((el) => el.textContent);
    expect(heads).toEqual([
      "DELETEDFront matter · 2 lines · Reason: Before chapter 1",
      "DELETEDContents · 1 lines · Reason: The app builds the new contents",
      "DELETEDChange history · 1 lines · Reason: 다른 문서에 있다",
    ]);
    expect(host.querySelectorAll('[data-testid^="p-noise-line-"]')).toHaveLength(0);
    expect(find(host, "p-piece-11")).toBeNull();
    expect(find(host, "p-piece-16")).not.toBeNull();

    act(() => find(host, "p-noise-clear-11")?.click());
    expect(noise.onClear).toHaveBeenCalledWith([11, 12]);
    act(() => find(host, "p-noise-reason-11")?.click());
    expect(noise.onReason).toHaveBeenCalledWith([11, 12]);
  });

  it("shows the table as one line and keeps Restore open on the picked line only", () => {
    const { host, noise } = render({ open: new Set([11]), selected: { key: 11, unitId: 12 } });
    expect(Array.from(host.querySelectorAll('[data-testid^="p-noise-line-"]')).map((el) => el.textContent)).toEqual(["표지", "Table 1 (1×2)"]);
    expect(Array.from(host.querySelectorAll(".mbtn.reveal")).map((el) => el.getAttribute("data-testid"))).toEqual(["p-noise-unit-clear-12"]);

    act(() => find(host, "p-noise-unit-clear-11")?.click());
    expect(noise.onClear).toHaveBeenCalledWith([11]);
    act(() => find(host, "p-noise-unit-reason-12")?.click());
    expect(noise.onReason).toHaveBeenCalledWith([12]);
  });

  it("picks the block or the line a button belongs to, so Enter cannot confirm the row picked before", () => {
    const { host, noise } = render({ open: new Set([11]) });
    for (const testId of ["p-noise-reason-11", "p-noise-clear-11", "p-noise-unit-reason-12", "p-noise-unit-clear-12"]) act(() => find(host, testId)?.click());
    expect(vi.mocked(noise.onPick).mock.calls).toEqual([[11, null], [11, null], [11, 12], [11, 12]]);
  });

  it("only folds and unfolds for a reader", () => {
    const { host } = render({ canEdit: false, open: new Set([11]) });
    expect(host.querySelectorAll('[data-testid^="p-noise-clear-"], [data-testid^="p-noise-reason-"], [data-testid^="p-noise-unit-"]')).toHaveLength(0);
  });
});

// New 문서의 용지(v1.6.50 F9 · D4) - 저절로 숨긴 줄과 손으로 숨긴 구역이 같은 "HIDDEN · 이름 · n문장" 블록이고 둘 다 숨김 풀기. Old는 위의 DELETED 그대로
describe("hidden blocks in a New paper", () => {
  // 1장(제목 21 · 문장 22) · 2장(제목 23 · 문장 24 · 표 25와 칸 26) - 2장을 손으로 숨겼다
  const NEW_VIEW: DocumentView = markHiddenSections({
    ...VIEW,
    document: { id: 9, side: "new" } as DocumentView["document"],
    tables: [{ id: 8, table_index: 0, label: { kind: "table", number: "1", text: "Table 1", duplicate_index: 0 }, parent_table_id: null, part: "body", n_rows: 1, n_cols: 1, is_layout: false, is_band: false, anchor: null }],
    blocks: [
      makeBlock(1, "목차 .... 1"), makeBlock(2, "1. Purpose", { heading_level: 1 }), makeBlock(3, "본문이다."), makeBlock(4, "2. Summary of Changes", { heading_level: 1 }),
      makeBlock(5, "요약이다."), makeBlock(6, "칸", { kind: "table_cell", table_id: 8, row_index: 0, col_index: 0 }),
    ],
    units: [
      makeUnit(20, 1, "목차 .... 1", { noise_kind: "toc", status: null }),
      makeUnit(21, 2, "1. Purpose", { kind: "heading", status: null }), makeUnit(22, 3, "본문이다.", { status: null }),
      makeUnit(23, 4, "2. Summary of Changes", { kind: "heading", status: null }), makeUnit(24, 5, "요약이다.", { status: null }),
      makeUnit(25, 6, "", { kind: "table", lang: "neutral", table_id: 8, status: null }), makeUnit(26, 6, "칸", { kind: "cell_sentence", table_id: 8, row_index: 0, group_unit_id: 25, status: null }),
    ],
    hidden_sections: [{ id: 70, heading_unit_id: 23, sentence_count: 2, unit_ids: [24, 25, 26] }],
  });
  const renderNew = (over: Partial<Noise> = {}) => {
    const onUnhide = vi.fn();
    const made = render({ tone: "hidden", hidden: { labels: listHiddenLabels(NEW_VIEW), onUnhide }, ...over }, NEW_VIEW);
    return { ...made, onUnhide };
  };

  it("draws the automatic block and the hand-hidden section in the same HIDDEN shape", () => {
    const { host } = renderNew();
    const heads = Array.from(host.querySelectorAll('[data-testid^="p-noise-head-"]')).map((el) => el.textContent);
    expect(heads).toEqual(["HIDDENContents · 1 sentences", "HIDDEN2. Summary of Changes · 2 sentences"]);
    expect(host.querySelectorAll(".deleted-tag")).toHaveLength(0);
    // 숨긴 구역의 제목 · 문장 · 표는 박스로 그려지지 않는다(끌어 놓을 자리가 없다) - 보이는 절은 그대로
    for (const id of [23, 24, 25]) expect(find(host, `p-piece-${id}`)).toBeNull();
    expect(find(host, "p-piece-22")).not.toBeNull();
  });

  it("unhides a hand-hidden section as a whole and an automatic block through the same restore edit", () => {
    const { host, noise, onUnhide } = renderNew({ open: new Set([20, 23]) });
    expect(find(host, "p-noise-unhide-23")?.textContent).toBe("Unhide");
    act(() => find(host, "p-noise-unhide-23")?.click());
    expect(onUnhide).toHaveBeenCalledWith(70);
    // 손으로 숨긴 구역은 줄 하나만 풀 수 없다 - 줄 끝 단추 · 사유 쓰기가 없다
    expect(Array.from(host.querySelectorAll('[data-testid^="p-noise-line-"]')).map((el) => el.textContent)).toEqual(["목차 .... 1", "2. Summary of Changes", "요약이다.", "Table 1 (1×1)"]);
    expect(host.querySelectorAll('[data-testid="p-noise-reason-23"], [data-testid="p-noise-clear-23"], [data-testid="p-noise-unit-clear-24"]')).toHaveLength(0);

    expect(find(host, "p-noise-clear-20")?.textContent).toBe("Unhide");
    act(() => find(host, "p-noise-clear-20")?.click());
    expect(noise.onClear).toHaveBeenCalledWith([20]);
    expect(find(host, "p-noise-unit-clear-20")?.getAttribute("aria-label")).toBe("Unhide");
  });

  it("gives a reader no Unhide", () => {
    const { host } = renderNew({ canEdit: false });
    expect(host.querySelectorAll('[data-testid^="p-noise-unhide-"], [data-testid^="p-noise-clear-"]')).toHaveLength(0);
  });
});
