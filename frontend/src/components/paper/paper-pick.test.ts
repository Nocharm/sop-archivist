// 고름 두 겹(11-23 명세 C1) - 누른 조각은 진하게(data-sel), 그것이 든 짝 카드 · 표는 얇은 테(data-group)와 꼬리표 하나
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { DocumentView, ViewBlock, ViewUnit } from "@/lib/api-sop";
import type { DeletedFold } from "@/lib/deleted-fold-model";
import { interpolateMessage, LangProvider } from "@/lib/i18n";
import { MESSAGES } from "@/lib/i18n-messages";
import { buildPaperModel } from "@/lib/paper-model";
import { buildPickScope } from "@/lib/pick-scope-model";

import { Paper } from "./paper";

/** 화면 문구(en) - 꼬리표의 표 이름이 i18n을 거친다(F10) */
const t = (key: string, vars?: Record<string, string | number>) => interpolateMessage(MESSAGES.en[key] ?? key, vars);

type PaperProps = Parameters<typeof Paper>[0];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function block(id: number, text: string, extra: Partial<ViewBlock> = {}): ViewBlock {
  return {
    id, seq: id, text, part: "body", kind: "paragraph", page: 1, page_basis: "estimated", section_label: "", heading_level: null,
    table_id: null, row_index: null, col_index: null, grid_span: 1, row_span: 1, flags: [], has_image: false, part_group: "body", ...extra,
  };
}
function u(id: number, text: string, extra: Partial<ViewUnit> = {}): ViewUnit {
  return {
    id, display_id: `D-${id}`, kind: "sentence", spans: text === "" ? [] : [[id, 0, text.length]], text, lang: "ko", number: null, table_id: null, row_index: null, group_unit_id: null,
    status: "unassigned", pair_id: null, pos_seq: id, block_id: id, is_edited: false, can_unmerge: false, split_suggestion_id: null, ref: null, caption_refs: [], ...extra,
  };
}
function view(blocks: ViewBlock[], units: ViewUnit[]): DocumentView {
  return {
    document: {} as DocumentView["document"], extraction: null, has_number_ranges: false, pairs: [], part_groups: [], edits: { can_undo: false, can_redo: false },
    tables: [{ id: 10, table_index: 1, label: { kind: "table", number: "2", text: "Table 2", duplicate_index: 0 }, parent_table_id: null, part: "body", n_rows: 1, n_cols: 1, is_layout: false, is_band: false, anchor: null }],
    blocks, units,
  };
}

// 표 2(표 id 10, 묶음 단위 1)의 칸 문장 2 "온도" · 이웃한 짝 5/6 · 외톨이 줄 8
const tableModel = buildPaperModel(view(
  [block(50, "Before"), block(60, "온도", { kind: "table_cell", table_id: 10, row_index: 0, col_index: 0 })],
  [u(50, "Before"), u(1, "", { kind: "table", table_id: 10, pos_seq: 60, block_id: 60, lang: "neutral" }), u(2, "온도", { kind: "cell_sentence", table_id: 10, row_index: 0, group_unit_id: 1, spans: [[60, 0, 2]], pos_seq: 60, block_id: 60 })],
));
const pairModel = buildPaperModel(view(
  [block(5, "탱크를 비운다."), block(6, "Empty the tank."), block(8, "Alone.")],
  [u(5, "탱크를 비운다.", { pair_id: 3 }), u(6, "Empty the tank.", { lang: "en", pair_id: 3 }), u(8, "Alone.", { lang: "en" })],
));
const tableFold: DeletedFold = { rowKey: "u1", remark: "", kind: "table", lang: "neutral", text: "온도" };

const cellPick: Partial<PaperProps> = { model: tableModel, selectedId: 2, highlightIds: new Set([1]), scope: buildPickScope(2, [1], tableModel.units, tableModel.tables, t) };
const pairPick: Partial<PaperProps> = { model: pairModel, selectedId: 5, highlightIds: new Set([5, 6]), scope: buildPickScope(5, [5, 6], pairModel.units, pairModel.tables, t) };
const lonePick: Partial<PaperProps> = { model: pairModel, selectedId: 8, highlightIds: new Set([8]), scope: buildPickScope(8, [8], pairModel.units, pairModel.tables, t) };
const deletedCellPick: Partial<PaperProps> = { ...cellPick, strips: { deleted: { folds: new Map([[1, tableFold]]) } } };

function html(over: Partial<PaperProps>): string {
  const props: PaperProps = { ...cellPick, model: tableModel, selectedId: null, onUnitClick: () => undefined, testId: "assign-paper", strips: {}, ...over };
  return renderToStaticMarkup(createElement(LangProvider, null, createElement(Paper, props)));
}

describe("a two-level pick on the paper", () => {
  it("marks the pressed cell and only thinly rings its table", () => {
    const h = html(cellPick);
    expect(h).toMatch(/class="cell-piece"[^>]*data-strip-unit="2"[^>]*data-sel=""/);
    expect(h).toMatch(/data-group="table"[^>]*data-testid="assign-paper-piece-1"/);
    expect(h).not.toMatch(/data-sel=""[^>]*data-testid="assign-paper-piece-1"/);
    expect(h).toContain("Table 2 (assigned as a whole)");
  });

  it("marks one half of a pair card and tags the card once", () => {
    const h = html(pairPick);
    expect(h.match(/data-group="pair"/g)).toHaveLength(2);
    expect(h.match(/group-tag/g)).toHaveLength(1);
    expect(h).not.toMatch(/data-testid="assign-paper-piece-6"[^>]*data-sel=""/);
  });

  it("rings a lone line with no tag", () => expect(html(lonePick)).not.toContain("group-tag"));

  it("keeps a deleted table open while its cell is picked", () => expect(html(deletedCellPick)).toContain('data-testid="assign-paper-piece-1"'));

  it("draws the same markup without a scope", () => expect(html({ scope: null })).toBe(html({ scope: undefined })));
});

// 여럿 고른 표시(11-25 명세 §9) - 외톨이 줄 1 · 2 · 3 · 4
const runModel = buildPaperModel(view(
  [block(1, "One."), block(2, "Two."), block(3, "Three."), block(4, "Four.")],
  [u(1, "One."), u(2, "Two."), u(3, "Three."), u(4, "Four.")],
));
const rowsOf = (ids: number[]) => new Map(ids.map((id) => [id, `r${id}`] as const));

describe("rows picked together on the paper", () => {
  it("draws one tag per run and a check on every row", () => {
    const h = html({ model: runModel, checkedRows: rowsOf([1, 2, 3]) });
    expect(h.match(/check-tag/g)).toHaveLength(1);
    expect(h).toContain('data-testid="assign-check-run-1"');
    expect(h).toContain("3 rows picked");
    expect(h.match(/data-check="(top|middle|bottom)"/g)).toHaveLength(3);
    expect(h.match(/strip-check/g)).toHaveLength(3);
    expect(h.match(/data-check="gap"/g)).toHaveLength(2);
  });

  it("tags each run apart when the rows are not neighbours", () => {
    const h = html({ model: runModel, checkedRows: rowsOf([1, 3]) });
    expect(h.match(/check-tag/g)).toHaveLength(2);
    expect(h.match(/data-check="only"/g)).toHaveLength(2);
    expect(h).not.toContain('data-check="gap"');
  });

  it("draws no mark without checks", () => {
    expect(html({ model: runModel, checkedRows: new Map() })).not.toContain("data-check");
    expect(html({ model: runModel })).not.toContain("check-tag");
  });

  it("counts a pair card as one row and gives the tag the place of the group tag", () => {
    const h = html({ ...pairPick, checkedRows: new Map([[5, "p"], [6, "p"]]) });
    expect(h).toContain("1 rows picked");
    expect(h.match(/check-tag/g)).toHaveLength(1);
    expect(h).not.toContain("group-tag");
    expect(h.match(/strip-check/g)).toHaveLength(2);
    // 카드의 윗 가장자리는 첫 줄만, 아랫 가장자리는 끝 줄만
    expect(h.match(/data-check="top"/g)).toHaveLength(1);
    expect(h.match(/data-check="bottom"/g)).toHaveLength(1);
  });

  it("marks a folded deleted line the same way", () => {
    const h = html({ ...deletedCellPick, selectedId: null, scope: null, checkedRows: new Map([[1, "u1"]]) });
    expect(h).toMatch(/class="deleted-line"[^>]*data-check="only"/);
  });
});

describe("several picked rows (F3)", () => {
  it("shows the link order number in the check slot of a numbered row, and the plain check on a row without one", () => {
    const h = html({ model: pairModel, checkedRows: new Map([[5, "r5"], [6, "r5"], [8, "r8"]]), checkNumbers: new Map([[8, 2]]) });
    expect(h).toMatch(/data-testid="assign-paper-check-no-8">2</);
    expect(h).toMatch(/aria-label="Link order 2"[^>]*data-testid="assign-paper-check-8"/);
    expect(h).toMatch(/aria-label="Picked together"[^>]*data-testid="assign-paper-check-5"/);
    expect(h).not.toContain("assign-paper-check-no-5");
  });

  it("still stops the browser's own Shift+mousedown on a box where Shift+click picks rows - a plain, Ctrl or Cmd press is left alone", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const props: PaperProps = { model: pairModel, selectedId: null, onUnitClick: () => undefined, testId: "assign-paper", strips: {}, shiftClickPicks: true };
    act(() => root.render(createElement(LangProvider, null, createElement(Paper, props))));
    const text = host.querySelector('.su[data-unit="8"]');
    const isStopped = (init: MouseEventInit) => {
      const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true, detail: 1, ...init });
      text?.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(text).not.toBeNull();
    expect([isStopped({ shiftKey: true }), isStopped({}), isStopped({ ctrlKey: true }), isStopped({ metaKey: true })]).toEqual([true, false, false, false]);
    act(() => root.unmount());
    host.remove();
  });
});
