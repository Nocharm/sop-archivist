// @vitest-environment node
// Shift 범위가 화면에 그린 줄만 담는가 - Tree와 범위가 같은 함수를 읽는다(찾기로 접힌 줄 · "+ n more"가 함께 보내지던 일, 2026-12-30)
import { describe, expect, it } from "vitest";

import { listPickRows, pickLines, pressRow } from "./assign-model";
import { buildParagraphIndex, listPickableLines } from "./paragraph-model";
import { makeLine, makeParagraph } from "./paragraph-test-data";
import { readShownLineIds, type TreeLinesView } from "./shown-lines";
import type { TreeItem } from "./tree-model";
import { parseSearchQuery } from "./tree-search";

const SHIFT = { shift: true, ctrl: false };
const HITS: ReadonlySet<number> = new Set([11, 14, 16]); // "deviation"이 든 줄

/** 줄이 n개인 문단 하나 - 줄 10은 제목, 11부터 본문 */
function build(n: number, hidden: readonly number[] = []) {
  const ids = Array.from({ length: n + 1 }, (_, at) => 10 + at);
  const lines = ids.map((id) => makeLine(id, 1, { text: HITS.has(id) ? `Report deviation ${id}.` : `Synthetic line ${id}.`, hidden: hidden.includes(id) }));
  const index = buildParagraphIndex([{ id: 9, side: "asis", doc_no: "SOP-QA-0900", title: "Synthetic", paragraphs: [makeParagraph({ id: 1, level: 1, label: "7.1", title: "One", lines: ids })], lines }]);
  const info = index.get(1)!;
  const item = (kind?: "exact"): TreeItem => ({ type: "paragraph", info, depth: 0, hasChildren: false, isFolded: false, kind });
  const view = (over: Partial<TreeLinesView> = {}): TreeLinesView => ({ openLines: new Set([1]), fullLines: new Set(), showHidden: false, search: null, ...over });
  const range = (from: number, to: number, items: readonly TreeItem[], shown: TreeLinesView) => pressRow(pickLines(1, [from]), listPickRows([1], index, readShownLineIds(items, shown)), 1, to, SHIFT).pick.lines;
  return { info, item, view, range };
}

describe("Shift range over the lines the Tree draws", () => {
  const { item, view, range } = build(6);
  const search = parseSearchQuery("deviation");

  it("takes only the find's hit lines while the rest are folded, and every line once a person opened them", () => {
    expect(range(11, 16, [item("exact")], view({ search }))).toEqual([11, 14, 16]);
    expect(range(11, 16, [item("exact")], view({ search, openLines: new Set() }))).toEqual([11, 14, 16]); // 닫힌 문단이라도 걸린 줄은 보인다
    expect(range(11, 16, [item("exact")], view({ search, fullLines: new Set([1]) }))).toEqual([11, 12, 13, 14, 15, 16]);
    expect(range(11, 16, [item()], view({ search }))).toEqual([11, 12, 13, 14, 15, 16]); // 찾기에 맞지 않고 남은 문단(커서)은 열린 그대로
  });

  it("stops at the lines a self-opened paragraph shows, counting hidden lines when they are drawn", () => {
    const long = build(25, [12, 13]);
    const shown = (over: Partial<TreeLinesView>) => [...readShownLineIds([long.item()], long.view(over))(long.info)];
    expect(shown({}).at(-1)).toBe(32); // 숨은 둘을 뺀 앞 20줄
    expect(shown({ showHidden: true }).at(-1)).toBe(30);
    expect(shown({ tobe: { pointedId: 1, reasonParagraphs: new Set(), pointedLines: [34] } }).at(-1)).toBe(35); // 근거 줄까지 늘려 그린다(숨은 줄까지 센 자리라 한두 줄 더)
    expect(long.range(30, 33, [long.item()], long.view())).toEqual([30, 31, 32, 33]); // 두 끝은 사람이 누른 것
    expect(long.range(30, 35, [long.item()], long.view())).toEqual([30, 31, 32, 35]);
    expect(listPickableLines(long.info)).not.toContain(12);
  });
});
