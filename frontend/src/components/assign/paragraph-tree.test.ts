// 두 기둥 공용 문단 나무(components/assign/paragraph-tree.tsx) - To-be 흐림 · 따라온 번호 · 추천 차례(D11), 줄 글로 찾은 문단의 줄(사용자 요청 2026-12-06),
// 두 쪽 같은 문단 메뉴(한 문단 모델 §6 - 켜짐은 서버 can_*), 숨은 문단은 숨은 줄 보기에서만 흐리게, 번호 튐 ⚠는 툴팁만.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ParagraphTree, type ParagraphTreeProps } from "@/components/assign/paragraph-tree";
import type { ParagraphState } from "@/lib/api-assign";
import type { Side, SideDocument } from "@/lib/api-paragraphs";
import { LangProvider } from "@/lib/i18n";
import { NO_LINKS, buildTobeShown, planTobeLinks, type TobeLinkView } from "@/lib/link-lines";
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
// As-is - 7.1(줄 셋, 둘째 줄은 위 문단에 붙일 수 있다) · 숨은 7.2 · 번호가 튄 7.3
const ASIS: SideDocument = (() => {
  const doc = makeDocument(10, "asis", "SOP-QA-0101", [
    { id: 71, level: 1, label: "7.1", lines: [710, 711, 712], extra: { can_attach_up: true } },
    { id: 72, level: 1, label: "7.2", extra: { hidden: true } },
    { id: 73, level: 1, label: "7.3", extra: { order_break: true } },
  ]);
  return { ...doc, lines: doc.lines.map((line) => (line.id === 711 ? { ...line, can_attach_up: true, can_send_down: false, can_start: true } : line)) };
})();
const TOBE_INDEX = buildParagraphIndex([TOBE]);
const ASIS_INDEX = buildParagraphIndex([ASIS]);
const NO_FOLDS = { paragraphs: new Set<number>(), documents: new Set<number>() };
const TOBE_PLAN = planParagraphRows([TOBE], TOBE_INDEX, { folds: NO_FOLDS, keep: null, showHidden: false });
const SHOWN = buildTobeShown(TOBE_PLAN.items, false);
const sent = (targetId: number): ParagraphState => ({ id: 71, document_id: 10, state: "assigned", hidden: false, targets: [{ kind: "paragraph", paragraph_id: targetId, via: "paragraph", mapping_id: 1 }], line_targets: null });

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
    bundleId: 1,
    plan: planParagraphRows(documents, index, { folds: NO_FOLDS, keep: null, showHidden: extra.showHidden ?? false }),
    nDocuments: 1,
    total: index.size,
    nMatches: null,
    resetKey: "",
    search: null,
    noResultText: null,
    onClearSearch: noop,
    onOpenGap: noop,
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
    pickedLines: [],
    armedLineId: null,
    onParagraphClick: noop,
    onOpenPreview: noop,
    onJump: noop,
    onEdit: noop,
    ...extra,
  };
}

async function render(side: Side, extra: Partial<ParagraphTreeProps> = {}) {
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(ParagraphTree, buildProps(side, extra))));
  });
}

async function renderTobe(links: TobeLinkView, extra: Partial<ParagraphTreeProps> = {}) {
  await render("tobe", { tobe: { counts: new Map(), fromKeys: new Map(), links, pointedId: null }, ...extra });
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
  const filter: TreeFilterView = { matches: new Set([2]), openedGaps: new Set(), hits: new Map([[2, "exact"]]) };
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
    await render("tobe", { openLines: new Set([2]), tobe: { counts: new Map(), fromKeys: new Map(), links: NO_LINKS, pointedId: null } });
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
    await render("tobe", { tobe: { counts: new Map(), fromKeys: new Map(), links: NO_LINKS, pointedId: null } });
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

    expect(mark?.dataset.tip).toBeTruthy();
    expect(mark?.tagName).toBe("SPAN");
    expect(find("assign-para-71-break")).toBeNull();
  });
});
