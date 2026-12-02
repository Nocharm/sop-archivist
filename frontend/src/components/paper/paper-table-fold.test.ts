// 표 탭 · 본문 표 접기(11-23 명세 E2) - 표 탭은 표만 자리 머리와 함께 그리고 본문과 같은 표 도구를 둔다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DocumentView, TableCounterpart, TableFollow, ViewBlock, ViewTable, ViewUnit } from "@/lib/api-sop";
import { LangProvider } from "@/lib/i18n";
import { buildPaperModel } from "@/lib/paper-model";
import type { TableFollowStrip } from "@/lib/use-table-follow";

import { Paper } from "./paper";

type Strips = NonNullable<Parameters<typeof Paper>[0]["strips"]>;

function block(id: number, text: string, extra: Partial<ViewBlock> = {}): ViewBlock {
  return {
    id, seq: id, text, part: "body", kind: "paragraph", page: 1, page_basis: "estimated", section_label: "", heading_level: null,
    table_id: null, row_index: null, col_index: null, grid_span: 1, row_span: 1, flags: [], has_image: false, part_group: "body", ...extra,
  };
}
function cell(id: number, tableId: number, row: number, col: number, section: string, text: string): ViewBlock {
  return block(id, text, { kind: "table_cell", table_id: tableId, row_index: row, col_index: col, section_label: section });
}
function unit(id: number, text: string, extra: Partial<ViewUnit> = {}): ViewUnit {
  return {
    id, display_id: `D-${id}`, kind: "sentence", spans: text === "" ? [] : [[id, 0, text.length]], text, lang: "en", number: null, table_id: null, row_index: null, group_unit_id: null,
    status: "unassigned", pair_id: null, pos_seq: id, block_id: id, is_edited: false, can_unmerge: false, split_suggestion_id: null, ref: null, caption_refs: [], ...extra,
  };
}
function table(id: number, index: number, rows: number, cols: number, extra: Partial<ViewTable> = {}): ViewTable {
  return { id, table_index: index, label: { kind: "table", number: String(index + 1), text: `Table ${index + 1}`, duplicate_index: 0 }, parent_table_id: null, part: "body", n_rows: rows, n_cols: cols, is_layout: false, is_band: false, anchor: null, ...extra };
}

// 본문 문장 · 캡션 "배양 조건" · 표 2(표 번호 2, 4×2, §5, 아직 표 - 칸 문장 21 · 22) · 다음 문장 · 영어 표 5(3×3, §6, 벗김 - 줄 31 · 32 · 33)
const view: DocumentView = {
  document: {} as DocumentView["document"], extraction: null, has_number_ranges: false, pairs: [], part_groups: [], edits: { can_undo: false, can_redo: false },
  blocks: [
    block(10, "본문 문장", { section_label: "5" }),
    block(11, "배양 조건", { section_label: "5" }),
    cell(12, 2, 0, 0, "5", "Temp"), cell(13, 2, 0, 1, "5", "37 C"),
    block(14, "다음 문장", { section_label: "6" }),
    cell(15, 5, 0, 0, "6", "line one"), cell(16, 5, 1, 0, "6", "line two"), cell(17, 5, 2, 0, "6", "line three"),
  ],
  units: [
    unit(10, "본문 문장"),
    unit(11, "배양 조건", { kind: "caption", group_unit_id: 20 }),
    unit(20, "", { kind: "table", table_id: 2, block_id: 12, pos_seq: 12 }),
    unit(21, "Temp", { kind: "cell_sentence", table_id: 2, group_unit_id: 20, spans: [[12, 0, 4]], block_id: 12, pos_seq: 12 }),
    unit(22, "37 C", { kind: "cell_sentence", table_id: 2, group_unit_id: 20, spans: [[13, 0, 4]], block_id: 13, pos_seq: 13 }),
    unit(14, "다음 문장"),
    unit(31, "line one", { kind: "cell_sentence", table_id: 5, spans: [[15, 0, 8]], block_id: 15, pos_seq: 15 }),
    unit(32, "line two", { kind: "cell_sentence", table_id: 5, spans: [[16, 0, 8]], block_id: 16, pos_seq: 16 }),
    unit(33, "line three", { kind: "cell_sentence", table_id: 5, spans: [[17, 0, 10]], block_id: 17, pos_seq: 17 }),
  ],
  tables: [table(2, 1, 4, 2), table(5, 4, 3, 3, { is_layout: true, lang: "en" })],
};
const model = buildPaperModel(view);

const noop = () => undefined;
const answer: TableCounterpart = { table_no: 5, status: "ambiguous", source_table_id: null, decided: false, candidates: [{ table_id: 9, table_no: 3, score: 0.5 }] };
const followPlan: TableFollow = { source_table_id: 9, mode: "rule", items: [{ unit_ids: [32], order: 1, number: null, indent: false, indent_shift: null, delete: false }], count: 1, lines: [31, 32, 33] };
function makeFollow(onApply: TableFollowStrip["onApply"] = noop): NonNullable<NonNullable<Strips["unwrap"]>["follow"]> {
  const plan: TableFollowStrip = { plans: new Map([[5, followPlan]]), each: new Set(), onApply, onEach: noop, onKeep: noop, reload: noop, ai: { enabled: true, asks: new Set(), busy: new Set(), onAsk: noop } };
  return { answers: new Map([[5, answer]]), onPick: noop, plan };
}

interface Options {
  tableRows?: "all" | "only";
  strips?: Strips;
  selectedId?: number | null;
}
function html({ tableRows, strips = {}, selectedId = null }: Options = {}): string {
  const paper = createElement(Paper, { model, items: model.body, selectedId, onUnitClick: noop, testId: "assign-paper", tableRows, strips });
  return renderToStaticMarkup(createElement(LangProvider, null, paper));
}

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});
async function draw(props: Options): Promise<HTMLElement> {
  if (!host) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  const paper = createElement(Paper, { model, items: model.body, selectedId: props.selectedId ?? null, onUnitClick: noop, testId: "assign-paper", tableRows: props.tableRows, strips: props.strips ?? {} });
  await act(async () => root?.render(createElement(LangProvider, null, paper)));
  return host;
}
const mount = draw;
async function press(testId: string): Promise<void> {
  await act(async () => host?.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)?.click());
}
/** 접기 단추를 뺀 마크업 - 접은 것이 없으면 줄은 그대로다 */
function stripFold(markup: string): string {
  return markup.replace(/<button[^>]*data-testid="assign-table-fold-\d+"[^>]*>[^<]*<\/button>/g, "");
}
const fold = (ids: number[], more: Partial<NonNullable<Strips["tables"]>> = {}): NonNullable<Strips["tables"]> => ({ folded: new Set(ids), onToggle: noop, ...more });

describe("tables tab", () => {
  it("draws tables only, each under its place", () => {
    const h = html({ tableRows: "only" });
    expect(h).toContain("§5");
    expect(h).toMatch(/data-testid="assign-table-place-2"[^>]*>[\s\S]*?Under §5/);
    expect(h).toMatch(/data-testid="assign-table-place-5"[^>]*>[\s\S]*?Under §6/);
    expect(h).not.toContain("본문 문장");
    expect(h).not.toContain("다음 문장");
    expect(h).toContain("assign-paper-piece-21");
    expect(h).toContain("assign-paper-piece-32");
  });

  it("puts no place on the body", () => expect(html()).not.toContain("assign-table-place-"));

  it("gives each table the same tools as the body - counterpart pick, follow plan and rewrap", () => {
    const unwrap: Strips["unwrap"] = { canRewrap: true, busy: false, onRewrap: noop, follow: makeFollow() };
    for (const h of [html({ strips: { unwrap } }), html({ tableRows: "only", strips: { unwrap } })]) {
      expect(h).toContain('data-testid="assign-follow-pick-5"');
      expect(h).toContain('data-testid="assign-follow-apply-5"');
      expect(h).toContain('data-testid="assign-paper-rewrap-5"');
      expect(h).toContain('data-testid="assign-follow-chips-32"');
    }
  });

  it("applies the follow plan from the tables tab as from the body", async () => {
    const onApply = vi.fn();
    const shown = await mount({ tableRows: "only", strips: { unwrap: { canRewrap: true, busy: false, onRewrap: noop, follow: makeFollow(onApply) } } });
    await act(async () => shown.querySelector<HTMLButtonElement>('[data-testid="assign-follow-apply-5"]')?.click());
    expect(onApply).toHaveBeenCalledWith(5);
  });

  it("never joins across two tables on the tables tab", () => {
    const join: Strips["join"] = { busy: false, plan: () => ({ kind: "merge" }), onJoin: noop };
    // 본문에서는 표 5 첫 줄 위가 문장이라 합치기가 있고, 표 탭에서는 그 위가 다른 표라 없다
    expect(html({ selectedId: 31, strips: { join } })).toContain('data-testid="assign-paper-join-14-31"');
    expect(html({ selectedId: 31, tableRows: "only", strips: { join } })).not.toMatch(/assign-paper-join-\d+-31"/);
  });
});

describe("folding a body table", () => {
  const unwrap: Strips["unwrap"] = { canRewrap: true, busy: false, onRewrap: noop };

  it("folds a table into one line and opens on press", async () => {
    const h = html({ strips: { tables: fold([2]) } });
    expect(h).toContain("▸ Table 2 · 배양 조건 · 4 x 2");
    expect(h).not.toContain("assign-paper-piece-21");
    const onToggle = vi.fn();
    await mount({ strips: { tables: fold([2], { onToggle }) } });
    await press("assign-table-folded-2");
    expect(onToggle).toHaveBeenCalledWith(2);
  });

  it("folds an unwrapped table and its head into one line", () => {
    const h = html({ strips: { unwrap, tables: fold([5]) } });
    expect(h).toContain("▸ Table 5 · 3 x 3");
    expect(h).not.toContain("assign-paper-piece-31");
    expect(h).not.toContain("assign-paper-unwrap-head-5");
    expect(h).toContain("assign-paper-piece-14");
  });

  it("a folded New table tells its linked cells", () => expect(html({ strips: { tables: fold([2], { links: new Map([[2, { linked: 1, total: 4 }]]) }) } })).toContain("1 of 4"));

  it("draws the same markup when nothing is folded", () => expect(stripFold(html({ strips: { unwrap, tables: fold([]) } }))).toBe(html({ strips: { unwrap } })));

  it("puts Collapse on both heads, even with no rewrap, and none on the tables tab", () => {
    expect(html({ strips: { unwrap, tables: fold([]) } })).toMatch(/assign-table-fold-2[\s\S]*assign-table-fold-5/);
    expect(html({ strips: { unwrap: { ...unwrap, canRewrap: false }, tables: fold([]) } })).toContain('data-testid="assign-table-fold-5"');
    const tab = html({ tableRows: "only", strips: { unwrap, tables: fold([2]) } });
    expect(tab).not.toContain("assign-table-fold-");
    expect(tab).toContain("assign-paper-piece-21");
  });

  it("keeps the table of the picked unit open", () => {
    const h = html({ selectedId: 21, strips: { tables: fold([2]) } });
    expect(h).toContain("assign-paper-piece-21");
    expect(h).not.toContain("assign-table-folded-2");
  });

  it("keeps the table of a row picked together open", () => {
    const h = renderToStaticMarkup(createElement(LangProvider, null, createElement(Paper, { model, items: model.body, selectedId: null, checkedRows: new Map([[21, "r21"]]), onUnitClick: noop, testId: "assign-paper", strips: { tables: fold([2]) } })));
    expect(h).toContain("assign-paper-piece-21");
    expect(h).not.toContain("assign-table-folded-2");
  });

  it("collapses a picked table on Collapse, also one the pick had opened", async () => {
    const onToggle = vi.fn();
    await draw({ selectedId: 21, strips: { tables: fold([], { onToggle }) } });
    await press("assign-table-fold-2");
    expect(onToggle).toHaveBeenCalledWith(2);
    const shown = await draw({ selectedId: 21, strips: { tables: fold([2], { onToggle }) } });
    expect(shown.querySelector('[data-testid="assign-table-folded-2"]')).not.toBeNull();
    // 접힌 채 고른 표(고름이 펼친 것)는 접기를 누르면 저장은 그대로 두고 다시 접힌다
    onToggle.mockClear();
    await draw({ selectedId: 22, strips: { tables: fold([2], { onToggle }) } });
    await press("assign-table-fold-2");
    expect(onToggle).not.toHaveBeenCalled();
    expect(shown.querySelector('[data-testid="assign-table-folded-2"]')).not.toBeNull();
  });
});

describe("table names (F10)", () => {
  // 표 2의 캡션 번호가 "Table 5"이고 문서에 같은 번호가 또 있다 - 둘째라 " (2)"와 겹침 점
  const repeated = buildPaperModel({ ...view, tables: [table(2, 1, 4, 2, { label: { kind: "table", number: "5", text: "Table 5", duplicate_index: 2 } }), view.tables[1]] });
  const render = (strips: Strips = {}) => renderToStaticMarkup(createElement(LangProvider, null, createElement(Paper, { model: repeated, items: repeated.body, selectedId: null, onUnitClick: noop, testId: "assign-paper", strips })));

  // 이름은 좁은 용지에서 말줄임하는 Truncate 안에 있다(접기 단추가 상자 밖으로 밀리지 않게)
  it("puts the server name on the table head with a dot for a repeated number", () => {
    const h = render();
    expect(h).toMatch(/data-testid="assign-paper-table-name-20"[^>]*><span[^>]*>Table 5 \(2\)<\/span><span[^>]*data-tip="Another table in the document has the same number"/);
    expect(h).toContain('data-testid="assign-paper-table-repeat-2"');
    expect(h).not.toContain('data-testid="assign-paper-table-repeat-5"');
  });

  it("folds a repeated table into a line with the same name", () => expect(render({ tables: fold([2]) })).toContain("▸ Table 5 (2) · 배양 조건 · 4 x 2"));

  // 번호 없는 이름은 앱 라벨이라 화면 언어로 - 영어 화면에 서버의 한글 기본값("번호 없는 표 1")이 보이지 않는다
  it("writes an unnumbered table and figure in the screen language on their heads", () => {
    const unnumbered = { kind: "table" as const, number: null, text: "번호 없는 표 1", duplicate_index: 0, unnumbered_index: 1 };
    const figureLabel = { kind: "figure" as const, number: "3", text: "Figure 3", duplicate_index: 0 };
    const named = buildPaperModel({
      ...view,
      blocks: [...view.blocks, block(18, "", { kind: "figure" })],
      units: [...view.units, unit(40, "", { kind: "figure", block_id: 18, pos_seq: 18, figure_label: figureLabel })],
      tables: [table(2, 1, 4, 2, { label: unnumbered }), view.tables[1]],
    });
    const h = renderToStaticMarkup(createElement(LangProvider, null, createElement(Paper, { model: named, items: named.body, selectedId: null, onUnitClick: noop, testId: "assign-paper", strips: {} })));
    expect(h).toMatch(/data-testid="assign-paper-table-name-20"[^>]*><span[^>]*>Unnumbered table 1</);
    expect(h).not.toContain("번호 없는 표");
    expect(h).toMatch(/data-testid="assign-paper-figure-name-40"[^>]*><span[^>]*>Figure 3</);
  });
});
