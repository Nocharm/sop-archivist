// 두 기둥 공용 문단 나무(components/assign/paragraph-tree.tsx) - To-be 흐림 · 따라온 번호 · 추천 차례(D11), 줄 글로 찾은 문단의 줄(사용자 요청 2026-12-06),
// 두 쪽 같은 문단 메뉴(한 문단 모델 §6 - 켜짐은 서버 can_*), 숨은 문단은 숨은 줄 보기에서만 흐리게, 번호 튐 ⚠ · 남은 제목 표시는 툴팁만.
import { act, createElement, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ParagraphTree, type ParagraphTreeProps } from "@/components/assign/paragraph-tree";
import * as treeRow from "@/components/ui/tree-row";
import type { ParagraphState } from "@/lib/api-assign";
import type { Side, SideDocument } from "@/lib/api-paragraphs";
import { LangProvider } from "@/lib/i18n";
import { NO_LINKS, buildTobeShown, planTobeLinks, type TobeLinkView } from "@/lib/link-lines";
import type { CoverageView } from "@/lib/assign-model";
import { buildParagraphIndex } from "@/lib/paragraph-model";
import { makeDocument } from "@/lib/paragraph-test-data";
import { planParagraphRows, type TreeFilterView } from "@/lib/tree-model";
import { parseSearchQuery } from "@/lib/tree-search";

// To-be WI - Chapter 1 › 1.1 · 1.2, Chapter 2. 1.1은 줄이 넷(대표 줄 20)
const TOBE: SideDocument = (() => {
  const doc = makeDocument(50, "tobe", "WI-QA-0201", [
    { id: 1, level: 1, label: "Chapter 1" },
    { id: 2, level: 2, label: "1.1", lines: [20, 201, 202, 203], extra: { can_attach_up: true } },
    { id: 3, level: 2, label: "1.2", extra: { can_send_down: true } },
    { id: 4, level: 1, label: "Chapter 2" },
  ]);
  const texts: Record<number, string> = { 201: "Tare the balance.", 202: "Close the door.", 203: "Tare it again after cleaning." };
  return { ...doc, lines: doc.lines.map((line) => (texts[line.id] === undefined ? line : { ...line, text: texts[line.id] })) };
})();
// As-is - 7.1(줄 셋, 둘째 줄은 위 문단에 붙일 수 있다, 아래 영어 때문에 남은 제목) · 숨은 7.2 · 번호가 튄 7.3
const ASIS: SideDocument = (() => {
  const doc = makeDocument(10, "asis", "SOP-QA-0101", [
    { id: 71, level: 1, label: "7.1", lines: [710, 711, 712], extra: { can_attach_up: true, kept_by_below: { labels: ["7.1.1", "7.1.2", "7.1.3"], more: true } } },
    { id: 72, level: 1, label: "7.2", extra: { hidden: true } },
    { id: 73, level: 1, label: "7.3", extra: { order_break: true, order_break_from: "8.1" } },
  ]);
  return { ...doc, lines: doc.lines.map((line) => (line.id === 711 ? { ...line, can_attach_up: true, can_send_down: false, can_start: true } : line)) };
})();
const TOBE_INDEX = buildParagraphIndex([TOBE]);
const ASIS_INDEX = buildParagraphIndex([ASIS]);
const NO_FOLDS = { paragraphs: new Set<number>(), documents: new Set<number>() };
const TOBE_PLAN = planParagraphRows([TOBE], TOBE_INDEX, { folds: NO_FOLDS, keep: null, showHidden: false });
const SHOWN = buildTobeShown(TOBE_PLAN.items, false);
const sent = (targetId: number): ParagraphState => ({ id: 71, document_id: 10, state: "assigned", hidden: false, targets: [{ kind: "paragraph", paragraph_id: targetId, via: "paragraph", mapping_id: 1 }], line_targets: null, cards: [] });

// 문단 행이 다시 그려진 수(testid마다) - TreeRow는 ParagraphRow가 그릴 때마다 한 번 불린다. memo가 깨지면 상관없는 행도 센다
const rowRenders = new Map<string, number>();
vi.mock("@/components/ui/tree-row", async (importOriginal) => {
  const actual = await importOriginal<typeof treeRow>();
  const Counted = (props: ComponentProps<typeof actual.TreeRow>) => {
    const testId = (props as { "data-testid"?: string })["data-testid"] ?? "";
    rowRenders.set(testId, (rowRenders.get(testId) ?? 0) + 1);
    return createElement(actual.TreeRow, props);
  };
  return { ...actual, TreeRow: Counted };
});

let root: Root;
let host: HTMLElement;
const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const isOff = (paragraphId: number) => find(`assign-para-${paragraphId}`)?.dataset.off !== undefined;
const noop = () => {};
const NO_IDS = new Set<number>();

function buildProps(side: Side, extra: Partial<ParagraphTreeProps>): ParagraphTreeProps {
  const documents = side === "asis" ? [ASIS] : [TOBE];
  const index = side === "asis" ? ASIS_INDEX : TOBE_INDEX;
  return {
    side,
    documents,
    bundleId: 1,
    plan: planParagraphRows(documents, index, { folds: NO_FOLDS, keep: null, showHidden: extra.showHidden ?? false }),
    nDocuments: 1,
    total: index.size,
    nMatches: null,
    resetKey: "",
    search: null,
    empty: null,
    onClearSearch: noop,
    onOpenGap: noop,
    onCloseGap: noop,
    showHidden: false,
    canWrite: true,
    openLines: NO_IDS,
    fullLines: NO_IDS,
    onShowAllLines: noop,
    onToggleLines: noop,
    onFold: noop,
    onFoldDocument: noop,
    cursorId: null,
    selected: NO_IDS,
    ancestors: NO_IDS,
    pickedLines: new Map(),
    nPicked: 0,
    armedLineId: null,
    onParagraphClick: noop,
    onOpenPreview: noop,
    onJump: noop,
    onEdit: noop,
    onAsk: noop,
    ...extra,
  };
}

const NO_COVERAGE: CoverageView = { documents: new Map(), marks: new Map() };

async function render(side: Side, extra: Partial<ParagraphTreeProps> = {}) {
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(ParagraphTree, buildProps(side, extra))));
  });
}

async function renderTobe(links: TobeLinkView, extra: Partial<ParagraphTreeProps> = {}) {
  await render("tobe", { tobe: { counts: new Map(), fromKeys: new Map(), links, pointedId: null, pointedLines: [], reasonTag: null, reasonParagraphs: new Set<number>(), coverage: NO_COVERAGE, newLines: new Map() }, ...extra });
}

/** 줄의 ⋯을 눌러 연 메뉴의 문단 항목 - [op, 켜짐] */
async function readLineMenu(lineId: number): Promise<[string, boolean][]> {
  await act(async () => find(`assign-line-${lineId}-menu`)?.click());
  const query = () => [...document.querySelectorAll<HTMLButtonElement>(`[data-testid^="assign-menu-line-${lineId}-para-"]`)];
  // 메뉴는 document.body로 portal - 그려질 때까지 기다린다(전체 시험이 바쁠 때 한 번 비어 읽혔다)
  await vi.waitFor(() => expect(query().length).toBeGreaterThan(0));
  const items = query();
  const read = items.map((item): [string, boolean] => [item.dataset.testid?.replace(`assign-menu-line-${lineId}-para-`, "") ?? "", !item.disabled]);
  await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  return read;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom에는 scrollIntoView가 없다 - 메뉴가 자리 잡은 뒤(다음 프레임) 첫 항목을 보이게 할 때 부른다
  Element.prototype.scrollIntoView = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.replaceChildren();
});

describe("To-be links", () => {
  it("dims nothing without a cursor paragraph", async () => {
    await renderTobe(NO_LINKS);
    expect([1, 2, 3, 4].map(isOff)).toEqual([false, false, false, false]);
    expect(host.querySelector("[data-follow]")).toBeNull();
  });

  it("keeps the sent paragraph, its parent and the suggestion bright, marks the sent one with the cursor number and the suggestion with its rank", async () => {
    await renderTobe(planTobeLinks({ cursorParagraphId: 71, cursorKey: "7.1", state: sent(3), candidates: [{ paragraph_id: 4, basis: ["text"] }], pickedTargetId: null, index: TOBE_INDEX, shown: SHOWN }));
    expect([1, 2, 3, 4].map(isOff)).toEqual([false, true, false, false]);
    expect(find("assign-para-3")?.dataset.follow).toBe("");
    expect(find("assign-para-3-follow")?.textContent).toBe("← 7.1");
    expect(find("assign-para-4-suggest")?.textContent).toBe("1");
  });

  it("an unsent cursor paragraph lights only its suggestions", async () => {
    await renderTobe(planTobeLinks({ cursorParagraphId: 71, cursorKey: "7.1", state: undefined, candidates: [{ paragraph_id: 2, basis: ["text"] }], pickedTargetId: null, index: TOBE_INDEX, shown: SHOWN }));
    expect([1, 2, 3, 4].map(isOff)).toEqual([true, false, true, true]);
    expect(host.querySelector("[data-follow]")).toBeNull();
  });
});

describe("find by paragraph lines (사용자 요청 2026-12-06)", () => {
  const filter: TreeFilterView = { matches: new Set([2]), openedGaps: new Map(), hits: new Map([[2, "exact"]]) };
  const searching = (): Partial<ParagraphTreeProps> => ({
    plan: planParagraphRows([TOBE], TOBE_INDEX, { folds: NO_FOLDS, keep: null, showHidden: false, filter }),
    search: parseSearchQuery("tare"),
  });

  it("opens a paragraph found by its lines to only the hit lines, painted with their kind, and the rest is one + n more row", async () => {
    await renderTobe(NO_LINKS, searching());

    expect(find("assign-para-2-lines")?.dataset.searchLines).toBe("");
    expect([...host.querySelectorAll<HTMLElement>(".asg-line")].map((row) => [row.dataset.testid, row.dataset.searchHit])).toEqual([["assign-line-201", "exact"], ["assign-line-203", "exact"]]);
    expect(find("assign-line-201")?.querySelector('mark.tree-mark[data-kind="exact"]')?.textContent).toBe("Tare");
    expect(find("assign-para-2-lines-more")?.dataset.count).toBe("1");
  });

  it("puts the paragraph back as it was (closed) when the find bar is cleared", async () => {
    await renderTobe(NO_LINKS, searching());
    await renderTobe(NO_LINKS);

    expect(find("assign-para-2-lines")).toBeNull();
    expect(host.querySelector(".asg-line")).toBeNull();
  });
});

describe("one paragraph menu for both columns", () => {
  it("gives an As-is line and a To-be line the same paragraph items, turned on only by the server's can_*", async () => {
    await render("tobe", { openLines: new Set([2]), tobe: { counts: new Map(), fromKeys: new Map(), links: NO_LINKS, pointedId: null, pointedLines: [], reasonTag: null, reasonParagraphs: new Set<number>(), coverage: NO_COVERAGE, newLines: new Map() } });
    const tobeItems = await readLineMenu(201);
    // 다른 기둥은 새 뿌리에 - 앞 메뉴 상태가 이어지지 않게
    await act(async () => root.unmount());
    root = createRoot(host);
    await render("asis", { openLines: new Set([71]) });
    const asisItems = await readLineMenu(711);

    expect(asisItems.map(([op]) => op)).toEqual(tobeItems.map(([op]) => op));
    expect(asisItems.map(([op]) => op)).toEqual(["new_paragraph", "attach_up", "send_down", "hide", "split_line", "join_next"]);
    // 711은 서버가 붙이기 · 새 문단을 켰고 보내기는 껐다, 201은 셋 다 껐다(makeLine 기본값 없음 = 꺼짐)
    expect(Object.fromEntries(asisItems)).toMatchObject({ new_paragraph: true, attach_up: true, send_down: false });
    expect(Object.fromEntries(tobeItems)).toMatchObject({ new_paragraph: false, attach_up: false, send_down: false });
  });

  it("disables New paragraph here on a paragraph row and reads Attach up from the paragraph's can_attach_up", async () => {
    await render("tobe", { tobe: { counts: new Map(), fromKeys: new Map(), links: NO_LINKS, pointedId: null, pointedLines: [], reasonTag: null, reasonParagraphs: new Set<number>(), coverage: NO_COVERAGE, newLines: new Map() } });
    await act(async () => find("assign-para-2-menu")?.click());

    expect(find("assign-menu-paragraph-2-para-new_paragraph")?.hasAttribute("disabled")).toBe(true);
    expect(find("assign-menu-paragraph-2-para-attach_up")?.hasAttribute("disabled")).toBe(false);
    expect(find("assign-menu-paragraph-2-para-send_down")?.hasAttribute("disabled")).toBe(true);
    expect(find("assign-menu-paragraph-2-para-hide")).not.toBeNull();
  });

  it("sends the line's ids with the picked op", async () => {
    const edits: unknown[] = [];
    await render("asis", { openLines: new Set([71]), onEdit: (side, input) => edits.push([side, input]) });
    await act(async () => find("assign-line-711-menu")?.click());
    await act(async () => find("assign-menu-line-711-para-attach_up")?.click());

    expect(edits).toEqual([["asis", { op: "attach_up", document_id: 10, line_ids: [711] }]]);
  });
});

describe("To-be-only marks", () => {
  it("tags a paragraph put in Excel or left out, and counts the received paragraphs on the document row", async () => {
    const coverage: CoverageView = { documents: new Map([[50, { received: 1, total: 3 }]]), marks: new Map([[2, "added" as const]]) };
    await render("tobe", { tobe: { counts: new Map(), fromKeys: new Map(), links: NO_LINKS, pointedId: null, pointedLines: [], reasonTag: null, newLines: new Map(), reasonParagraphs: new Set<number>(), coverage } });

    expect(find("assign-para-2-mark")?.dataset.mark).toBe("added");
    expect(find("assign-doc-50-received")?.textContent).toBe("1 / 3 received");
  });
});

describe("render cost and stale menus (step-5 review)", () => {
  it("does not draw a row again when the cursor moves between two other rows", async () => {
    const decor = { counts: new Map<number, number>(), fromKeys: new Map<number, string>(), links: NO_LINKS, pointedId: null, pointedLines: [], reasonTag: null, reasonParagraphs: new Set<number>(), coverage: NO_COVERAGE, newLines: new Map() };
    // 언어 제공자는 화면처럼 한 번만 그린다(다시 그리면 t가 새 함수라 모든 행이 바뀐 것으로 보인다) - 나무만 새 props로
    let setTreeProps: (props: ParagraphTreeProps) => void = noop;
    const first = buildProps("tobe", { tobe: decor, cursorId: 2, selected: new Set([2]) });
    function Harness() {
      const [props, setProps] = useState(first);
      setTreeProps = setProps;
      return createElement(ParagraphTree, props);
    }
    await act(async () => root.render(createElement(LangProvider, null, createElement(Harness))));
    const before = rowRenders.get("assign-para-4") ?? 0;
    await act(async () => setTreeProps({ ...first, cursorId: 3, selected: new Set([3]) }));
    expect(before).toBeGreaterThan(0);
    expect(rowRenders.get("assign-para-4")).toBe(before);
    expect(rowRenders.get("assign-para-3")).toBeGreaterThan(before - 1);
  });

  it("closes an open menu when the documents change under it", async () => {
    const open = new Set([71]);
    await render("asis", { openLines: open });
    await act(async () => find("assign-line-711-menu")?.click());
    await vi.waitFor(() => expect(find("assign-menu-line-711")).not.toBeNull());
    await render("asis", { openLines: open, documents: [{ ...ASIS }] });
    expect(find("assign-menu-line-711")).toBeNull();
  });
});

describe("both columns pick lines and dim only what is not content (step-5 review)", () => {
  it("lets a To-be content line be picked for the menu and dims only hidden or non-content lines", async () => {
    const onLineClick = vi.fn();
    const withFigure: SideDocument = { ...TOBE, lines: TOBE.lines.map((line) => (line.id === 203 ? { ...line, kind: "figure", text: "", is_content: false } : line)) };
    const index = buildParagraphIndex([withFigure]);
    await render("tobe", { documents: [withFigure], plan: planParagraphRows([withFigure], index, { folds: NO_FOLDS, keep: null, showHidden: false }), openLines: new Set([2]), onLineClick, pickedLines: new Map([[2, [201]]]) });
    expect(find("assign-line-201")?.dataset.dim).toBeUndefined();
    expect(find("assign-line-201")?.dataset.selected).toBe("");
    expect(find("assign-line-203")?.dataset.dim).toBe("");
    await act(async () => find("assign-line-202")?.click());
    expect(onLineClick).toHaveBeenCalledWith(2, 202, expect.objectContaining({ shift: false }), { isDirect: false });
  });

  it("opens one menu on several picked paragraphs - only Hide is on", async () => {
    await render("asis", { cursorId: 71, selected: new Set([71, 73]) });
    await act(async () => find("assign-para-71-menu")?.click());
    const query = () => [...document.querySelectorAll<HTMLButtonElement>('[data-testid^="assign-menu-paragraph-71-para-"]')];
    await vi.waitFor(() => expect(query().length).toBeGreaterThan(0));
    expect(query().map((item) => `${item.dataset.testid?.replace("assign-menu-paragraph-71-para-", "")}:${item.disabled ? "off" : "on"}`)).toEqual([
      "new_paragraph:off", "attach_up:off", "send_down:off", "hide:on", "split_line:off", "join_next:off",
    ]);
  });
});

describe("hidden paragraphs and order breaks", () => {
  it("draws a hidden paragraph only in the hidden view, dimmed", async () => {
    await render("asis");
    expect(find("assign-para-72")).toBeNull();

    await render("asis", { showHidden: true });
    expect(find("assign-para-72")?.dataset.hidden).toBe("");
    expect(find("assign-para-72")?.dataset.dim).toBe("");
  });

  it("shows the order break as a tooltip mark only", async () => {
    await render("asis");
    const mark = find("assign-para-73-break");

    expect(mark?.dataset.tip).toContain("8.1 → 7.3"); // 서버가 견준 앞 번호 → 이 번호
    expect(mark?.tagName).toBe("SPAN");
    expect(find("assign-para-71-break")).toBeNull();
  });

  it("marks a title kept by the English below with the server's labels in the tooltip only", async () => {
    await render("asis");
    const mark = find("assign-para-71-kept");

    expect(mark?.dataset.tip).toContain("(7.1.1, 7.1.2, 7.1.3 …)"); // 서버가 보낸 앞 셋 + 더 있음
    expect(mark?.tagName).toBe("SPAN");
    expect(find("assign-para-73-kept")).toBeNull();
  });
});


describe("table boxes", () => {
  // 7.1 = 글 줄 하나 + 2×2 격자 표(칸 줄 넷). 표 머리는 서버 n_rows, 격자 여부는 서버 grid
  const TABLED: SideDocument = (() => {
    const doc = makeDocument(10, "asis", "SOP-QA-0101", [{ id: 71, level: 1, label: "7.1", lines: [710, 711, 712, 713, 714, 715] }]);
    const cells: Record<number, [number, number]> = { 712: [0, 0], 713: [0, 1], 714: [1, 0], 715: [1, 1] };
    return {
      ...doc,
      lines: doc.lines.map((line) => (cells[line.id] === undefined ? line : { ...line, kind: "cell" as const, table_index: 0, row_index: cells[line.id][0], col_index: cells[line.id][1], text: `Cell ${line.id}` })),
      tables: [{ index: 0, parent_index: null, n_rows: 2, n_cols: 2, read_as: "paragraphs" as const, read_as_auto: "paragraphs" as const, is_frame: false, head_line_id: 712, box_index: 0, grid: true }],
    };
  })();

  async function renderTabled(onLineClick = vi.fn()) {
    const index = buildParagraphIndex([TABLED]);
    await render("asis", {
      documents: [TABLED],
      plan: planParagraphRows([TABLED], index, { folds: NO_FOLDS, keep: null, showHidden: false }),
      total: index.size,
      openLines: new Set([71]),
      onLineClick,
    });
    return onLineClick;
  }

  it("wraps the table lines in a box with the server row count and grid cells", async () => {
    await renderTabled();
    const box = find("assign-table-box-71-0");
    expect(box?.textContent).toContain("Table · 2 rows");
    const grid = find("assign-table-box-71-0-grid");
    expect([...(grid?.querySelectorAll(".asg-tcell") ?? [])].map((cell) => cell.textContent)).toEqual(["Cell 712", "Cell 713", "Cell 714", "Cell 715"]);
    expect(find("assign-line-711")?.closest(".asg-tbox")).toBeNull(); // 표 밖 줄은 상자 밖
  });

  it("lets a grid cell line be picked like any line", async () => {
    const onLineClick = await renderTabled();
    await act(async () => find("assign-line-714")?.click());
    expect(onLineClick).toHaveBeenCalledWith(71, 714, expect.anything(), { isDirect: false });
  });

  it("folds the box to its head", async () => {
    await renderTabled();
    await act(async () => find("assign-table-box-71-0-toggle")?.click());
    expect(find("assign-table-box-71-0")?.dataset.folded).toBe("");
    expect(find("assign-table-box-71-0-toggle")?.getAttribute("aria-expanded")).toBe("false");
    await act(async () => find("assign-table-box-71-0-toggle")?.click());
    expect(find("assign-table-box-71-0")?.dataset.folded).toBeUndefined();
  });
});


describe("naming a numberless paragraph at its number spot (line-target design L-name)", () => {
  const doc = makeDocument(10, "tobe", "WI-QA-0201", [
    { id: 71, level: 1, label: "7.1", lines: [710] },
    { id: 72, level: 2, label: "", lines: [720], extra: { can_name: true, name: "" } },
    { id: 73, level: 2, label: "", lines: [730], extra: { can_name: true, name: "Sample prep" } },
    { id: 74, level: 2, label: "", lines: [740] },
  ]);
  const index = buildParagraphIndex([doc]);
  const base = { documents: [doc], total: index.size, plan: planParagraphRows([doc], index, { folds: NO_FOLDS, keep: null, showHidden: false }) };
  const typeName = async (input: HTMLInputElement, value: string, key: string) => {
    await act(async () => {
      input.value = value;
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
  };

  it("shows a button only on can_name paragraphs, · when empty and ✎ name when named", async () => {
    const naming: unknown[] = [];
    await render("tobe", { ...base, onNaming: (side, id) => naming.push([side, id]) });

    expect(find("assign-para-72-name")?.textContent).toBe("·");
    expect(find("assign-para-73-name")?.textContent).toBe("Sample prep");
    expect(find("assign-para-73-name")?.querySelector("svg")).not.toBeNull();
    expect(find("assign-para-71-name")).toBeNull();
    expect(find("assign-para-74-name")).toBeNull();
    await act(async () => find("assign-para-72-name")?.click());
    expect(naming).toEqual([["tobe", 72]]);
  });

  it("Enter sends rename, Esc sends nothing, an empty name clears", async () => {
    const edits: unknown[] = [];
    const ends: unknown[] = [];
    const extra = { ...base, onEdit: (side: Side, input: unknown) => edits.push([side, input]), onNaming: (_side: Side, id: number | null) => ends.push(id) };
    await render("tobe", { ...extra, namingId: 72 });
    await typeName(find("assign-para-72-name-input") as HTMLInputElement, " Sample prep ", "Enter");
    await render("tobe", { ...extra, namingId: 72 });
    await typeName(find("assign-para-72-name-input") as HTMLInputElement, "Ignored", "Escape");
    await render("tobe", { ...extra, namingId: 73 });
    await typeName(find("assign-para-73-name-input") as HTMLInputElement, "", "Enter");

    expect(edits).toEqual([
      ["tobe", { op: "rename", document_id: 10, line_ids: [720], payload: { name: "Sample prep" } }],
      ["tobe", { op: "rename", document_id: 10, line_ids: [730], payload: { name: "" } }],
    ]);
    expect(ends.filter((id) => id === null).length).toBeGreaterThanOrEqual(3);
  });

  it("does not save on an Enter that ends Korean composition (IME)", async () => {
    const edits: unknown[] = [];
    await render("tobe", { ...base, namingId: 72, onEdit: (side, input) => edits.push([side, input]), onNaming: noop });
    const input = find("assign-para-72-name-input") as HTMLInputElement;
    await act(async () => {
      input.value = "시료 준비";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
    });

    expect(edits).toEqual([]);
    expect(find("assign-para-72-name-input")).not.toBeNull();
  });

  it("only shows the name when the user cannot write", async () => {
    await render("tobe", { ...base, canWrite: false, onNaming: noop });

    expect(find("assign-para-72-name")).toBeNull();
    expect(find("assign-para-73-name")?.tagName).toBe("SPAN");
  });
});

describe("object rows (tables and figures)", () => {
  it("draws an object with its icon and name, the caption beside it, one step under its paragraph on both sides", async () => {
    for (const side of ["asis", "tobe"] as const) {
      const doc = makeDocument(10, side, "SOP-QA-0101", [
        { id: 71, level: 1, label: "7.1", lines: [710, 711] },
        { id: 75, level: 2, label: "", lines: [750, 751], extra: { label_kind: "table", name: "Table 1", title: "Table 1. Limits" } },
        { id: 76, level: 2, label: "", lines: [760], extra: { label_kind: "figure", name: "Figure 2", title: "Figure 2" } },
      ]);
      const index = buildParagraphIndex([doc]);
      await render(side, { documents: [doc], total: index.size, plan: planParagraphRows([doc], index, { folds: NO_FOLDS, keep: null, showHidden: false }) });
      const table = find("assign-para-75");
      expect(find("assign-para-75-object")?.dataset.kind).toBe("table");
      expect(find("assign-para-75-object")?.textContent).toBe("Table 1");
      expect(table?.textContent).toContain("Table 1. Limits");
      expect(table?.style.getPropertyValue("--d")).toBe(String(Number(find("assign-para-71")?.style.getPropertyValue("--d")) + 1));
      expect(find("assign-para-76-object")?.dataset.kind).toBe("figure");
      expect(find("assign-para-76")?.textContent?.match(/Figure 2/g)).toHaveLength(1);  // 캡션이 없으면 이름 한 번
    }
  });
});

describe("table box head (object start)", () => {
  it("opens the hidden table line's menu from the box head, where New paragraph here makes an object", async () => {
    const base = makeDocument(10, "asis", "SOP-QA-0101", [{ id: 71, level: 1, label: "7.1", lines: [710, 711, 712, 713] }]);
    const doc: SideDocument = {
      ...base,
      lines: base.lines.map((line) =>
        line.id === 711 ? { ...line, kind: "table", text: "", hidden: true, is_content: false, table_index: 0, object: { kind: "table", can_make: true, refusal: null } }
        : line.id === 712 || line.id === 713 ? { ...line, kind: "cell", table_index: 0, row_index: 0, col_index: line.id - 712 }
        : line),
      tables: [{ index: 0, parent_index: null, n_rows: 1, n_cols: 2, read_as: "paragraphs", read_as_auto: "paragraphs", is_frame: false, head_line_id: 712, box_index: 0 }],
    };
    const index = buildParagraphIndex([doc]);
    const onOpenObject = vi.fn();
    await render("asis", { documents: [doc], total: index.size, openLines: new Set([71]), onOpenObject, plan: planParagraphRows([doc], index, { folds: NO_FOLDS, keep: null, showHidden: false }) });
    await act(async () => find("assign-table-box-71-0-menu")?.click());
    const item = find("assign-menu-line-711-para-make_object");
    expect(item?.textContent).toContain("New paragraph here");
    await act(async () => item?.click());
    expect(onOpenObject).toHaveBeenCalledWith("asis", expect.objectContaining({ kind: "line", line: expect.objectContaining({ id: 711 }) }), "create");
  });

  it("offers only Ask about this paragraph to someone who can only read", async () => {
    const asked: unknown[] = [];
    await render("asis", { canWrite: false, onAsk: (side, subject, row) => asked.push([side, subject.info.paragraph.id, row.getAttribute("data-testid")]) });

    await act(async () => find("assign-para-71-menu")?.click());

    expect([...document.querySelectorAll("[role=menuitem]")].map((item) => item.textContent)).toEqual(["Ask about this paragraph…"]);
    await act(async () => document.querySelector<HTMLElement>("[role=menuitem]")?.click());
    expect(asked).toEqual([["asis", 71, "assign-para-71"]]);
    expect(document.querySelector("[role=menu]")).toBeNull();
  });
});
