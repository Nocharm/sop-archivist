import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { buildMultiPick, buildMultiPickSide, listPickGroups, readMultiPickShape, readSendBlock, SEND_LIMITS, type MultiPickGroup } from "./multi-pick-model";
import type { ParagraphIndex, ParagraphInfo } from "./paragraph-model";

function makeInfo(id: number, documentId: number, label: string, lines: { id: number; text: string; marker?: string; number?: string | null; is_content?: boolean }[] = []): ParagraphInfo {
  return {
    paragraph: { id, label, title: `Title ${id}`, head_line_id: null },
    document: { id: documentId, doc_no: `DOC-${documentId}`, title: "Doc" },
    lines: lines.map((line) => ({ id: line.id, text: line.text, marker: line.marker ?? "", number: line.number ?? null, is_content: line.is_content ?? true, hidden: false })),
  } as unknown as ParagraphInfo; // 이 모델이 읽는 칸만 채운 시험 자료
}

function makeGroups(n: number): MultiPickGroup[] {
  return [{ documentId: 1, documentName: "D", items: Array.from({ length: n }, (_, at) => ({ id: at + 1, kind: "paragraph" as const, label: "", title: "", within: "", nRest: null, isSent: at === 0 })) }];
}

describe("readMultiPickShape", () => {
  it("is null for one to one and nothing picked", () => {
    expect(readMultiPickShape(1, 1)).toBeNull();
    expect(readMultiPickShape(1, 0)).toBeNull();
    expect(readMultiPickShape(0, 5)).toBeNull();
  });
  it("names the four shapes", () => {
    expect(readMultiPickShape(1, 3)).toBe("one_many");
    expect(readMultiPickShape(5, 1)).toBe("many_one");
    expect(readMultiPickShape(5, 5)).toBe("many_many");
    expect(readMultiPickShape(5, 0)).toBe("many_none");
  });
  it("counts a whole table or a figure as one, so it never opens the pair dialog", () => {
    expect(readMultiPickShape(5, 3, { asis: true, tobe: false })).toBe("one_many");
    expect(readMultiPickShape(5, 3, { asis: false, tobe: true })).toBe("many_one");
    expect(readMultiPickShape(5, 3, { asis: false, tobe: false })).toBe("many_many");
    expect(readMultiPickShape(5, 0, { asis: true, tobe: false })).toBe("many_none");
  });
});

describe("listPickGroups", () => {
  const paragraph = (id: number) => ({ kind: "paragraph" as const, id });
  const line = (id: number) => ({ kind: "line" as const, id });
  const INDEX: ParagraphIndex = new Map([
    [1, makeInfo(1, 10, "7.1", [{ id: 5, text: "first", marker: "1)" }, { id: 6, text: "second", number: "7.1.1" }, { id: 7, text: "third" }])],
    [2, makeInfo(2, 10, "7.2", [{ id: 8, text: "fourth", marker: "2)" }, { id: 9, text: "figure", is_content: false }])],
    [3, makeInfo(3, 11, "1")],
  ]);

  it("groups picked paragraphs by document in the given order and marks sent ones", () => {
    const groups = listPickGroups([paragraph(1), paragraph(2), paragraph(3), paragraph(99)], INDEX, (source) => source.id === 2);
    expect(groups.map((group) => [group.documentName, group.items.map((item) => [item.label, item.isSent])])).toEqual([
      ["DOC-10", [["7.1", false], ["7.2", true]]],
      ["DOC-11", [["1", false]]],
    ]);
  });

  it("labels lines by marker, then number, and names their paragraph only when the pick spans several", () => {
    const [one] = listPickGroups([line(5), line(6), line(7)], INDEX, () => false);
    expect(one.items.map((item) => [item.id, item.label, item.within])).toEqual([[5, "1)", ""], [6, "7.1.1", ""], [7, "", ""]]);
    const [two] = listPickGroups([line(5), line(8)], INDEX, () => false);
    expect(two.items.map((item) => item.within)).toEqual(["7.1", "7.2"]);
  });

  it("counts the lines left for a paragraph picked together with some of its lines", () => {
    const [group] = listPickGroups([paragraph(1), line(5), paragraph(2), line(8)], INDEX, () => false);
    expect(group.items.map((item) => [item.kind, item.nRest])).toEqual([["paragraph", 2], ["line", null], ["paragraph", 0], ["line", null]]);
    expect(buildMultiPickSide([group])).toMatchObject({ n: 4, nLines: 2 });
  });
});

describe("buildMultiPickSide", () => {
  it("draws up to the cap across groups and counts the rest", () => {
    const groups: MultiPickGroup[] = [
      { documentId: 1, documentName: "A", items: makeGroups(3)[0].items },
      { documentId: 2, documentName: "B", items: makeGroups(4)[0].items },
    ];
    const side = buildMultiPickSide(groups, 5);
    expect(side.n).toBe(7);
    expect(side.groups.map((group) => group.items.length)).toEqual([3, 2]);
    expect(side.nMore).toBe(2);
  });
  it("draws two thousand picks fast and only the cap", () => {
    const started = performance.now();
    const side = buildMultiPickSide(makeGroups(2000));
    expect(performance.now() - started).toBeLessThan(50);
    expect(side.groups[0].items).toHaveLength(200);
    expect(side.nMore).toBe(1800);
  });
});

describe("buildMultiPick", () => {
  it("counts sent As-is over every pick, not only the drawn ones", () => {
    const pick = buildMultiPick(makeGroups(300), makeGroups(2));
    expect(pick?.shape).toBe("many_many");
    expect(pick?.nSent).toBe(1);
  });
  it("tells which side is a whole table, but not one figure line", () => {
    const lines = (n: number) => makeGroups(n).map((group) => ({ ...group, items: group.items.map((item) => ({ ...item, kind: "line" as const })) }));
    expect(buildMultiPick(makeGroups(1), lines(3), { asis: false, tobe: true })?.wholeTable).toEqual({ asis: false, tobe: true });
    expect(buildMultiPick(lines(1), makeGroups(2), { asis: true, tobe: false })?.wholeTable).toEqual({ asis: false, tobe: false });
  });
  it("is null for one to one", () => {
    expect(buildMultiPick(makeGroups(1), makeGroups(1))).toBeNull();
  });
});

describe("readSendBlock", () => {
  it("blocks every write past the As-is limit", () => {
    expect(readSendBlock(SEND_LIMITS.sources, 1)).toBeNull();
    expect(readSendBlock(SEND_LIMITS.sources + 1, 0)).toEqual({ kind: "asis_over", limit: SEND_LIMITS.sources });
  });
  it("blocks one As-is to more than 20 sections, but not several As-is (the pair dialog takes those)", () => {
    expect(readSendBlock(1, SEND_LIMITS.targets)).toBeNull();
    expect(readSendBlock(1, SEND_LIMITS.targets + 1)).toEqual({ kind: "tobe_over", limit: SEND_LIMITS.targets });
    expect(readSendBlock(2, 500)).toBeNull();
  });
  it("puts the block on the band", () => {
    expect(buildMultiPick(makeGroups(1), makeGroups(21))?.block?.kind).toBe("tobe_over");
    expect(buildMultiPick(makeGroups(3), makeGroups(3))?.block).toBeNull();
  });
});

describe("SEND_LIMITS", () => {
  // 화면이 미리 막는 수가 서버 상한과 어긋나면 막지 못한 보내기가 서버에서 거절된다 - 서버 값을 바꾸면 SEND_LIMITS도 같이
  it("matches the server's mapping save limits", () => {
    const server = readFileSync(resolve(__dirname, "../../../backend/app/sop/mappings.py"), "utf8");
    const read = (name: string) => Number(server.match(new RegExp(`^${name} = ([\\d_]+)`, "m"))?.[1].replaceAll("_", ""));
    expect({ sources: read("MAX_SOURCES"), targets: read("MAX_TARGETS"), pairRows: read("MAX_PAIR_ROWS") }).toEqual(SEND_LIMITS);
  });
});
