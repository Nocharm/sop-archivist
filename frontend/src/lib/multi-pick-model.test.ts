import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { buildMultiPick, buildMultiPickSide, listLineGroups, listParagraphGroups, readMultiPickShape, readSendBlock, SEND_LIMITS, type MultiPickGroup } from "./multi-pick-model";
import type { ParagraphIndex, ParagraphInfo } from "./paragraph-model";

function makeInfo(id: number, documentId: number, label: string, lines: { id: number; text: string; marker?: string; number?: string | null }[] = []): ParagraphInfo {
  return {
    paragraph: { id, label, title: `Title ${id}` },
    document: { id: documentId, doc_no: `DOC-${documentId}`, title: "Doc" },
    lines: lines.map((line) => ({ id: line.id, text: line.text, marker: line.marker ?? "", number: line.number ?? null })),
  } as unknown as ParagraphInfo; // 이 모델이 읽는 칸만 채운 시험 자료
}

function makeGroups(n: number): MultiPickGroup[] {
  return [{ documentId: 1, documentName: "D", items: Array.from({ length: n }, (_, at) => ({ id: at + 1, label: "", title: "", isSent: at === 0 })) }];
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
});

describe("listParagraphGroups", () => {
  it("groups picked paragraphs by document in the given order and marks sent ones", () => {
    const index: ParagraphIndex = new Map([
      [1, makeInfo(1, 10, "7.1")],
      [2, makeInfo(2, 10, "7.2")],
      [3, makeInfo(3, 11, "1")],
    ]);
    const groups = listParagraphGroups([1, 2, 3, 99], index, (id) => id === 2);
    expect(groups.map((group) => [group.documentName, group.items.map((item) => [item.label, item.isSent])])).toEqual([
      ["DOC-10", [["7.1", false], ["7.2", true]]],
      ["DOC-11", [["1", false]]],
    ]);
  });
});

describe("listLineGroups", () => {
  it("keeps line order and labels lines by marker, then number", () => {
    const info = makeInfo(1, 10, "7.1", [
      { id: 5, text: "first", marker: "1)" },
      { id: 6, text: "second", number: "7.1.1" },
      { id: 7, text: "third" },
    ]);
    const [group] = listLineGroups(info, [7, 5, 6], () => false);
    expect(group.items.map((item) => [item.id, item.label])).toEqual([[5, "1)"], [6, "7.1.1"], [7, ""]]);
  });
  it("is empty without the paragraph or a matching line", () => {
    expect(listLineGroups(undefined, [1], () => false)).toEqual([]);
    expect(listLineGroups(makeInfo(1, 10, "7.1"), [1], () => false)).toEqual([]);
  });
});

describe("buildMultiPickSide", () => {
  it("draws up to the cap across groups and counts the rest", () => {
    const groups: MultiPickGroup[] = [
      { documentId: 1, documentName: "A", items: makeGroups(3)[0].items },
      { documentId: 2, documentName: "B", items: makeGroups(4)[0].items },
    ];
    const side = buildMultiPickSide("paragraph", groups, 5);
    expect(side.n).toBe(7);
    expect(side.groups.map((group) => group.items.length)).toEqual([3, 2]);
    expect(side.nMore).toBe(2);
  });
  it("draws two thousand picks fast and only the cap", () => {
    const started = performance.now();
    const side = buildMultiPickSide("paragraph", makeGroups(2000));
    expect(performance.now() - started).toBeLessThan(50);
    expect(side.groups[0].items).toHaveLength(200);
    expect(side.nMore).toBe(1800);
  });
});

describe("buildMultiPick", () => {
  it("counts sent As-is over every pick, not only the drawn ones", () => {
    const pick = buildMultiPick("paragraph", makeGroups(300), "paragraph", makeGroups(2));
    expect(pick?.shape).toBe("many_many");
    expect(pick?.nSent).toBe(1);
  });
  it("is null for one to one", () => {
    expect(buildMultiPick("paragraph", makeGroups(1), "paragraph", makeGroups(1))).toBeNull();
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
    expect(buildMultiPick("paragraph", makeGroups(1), "paragraph", makeGroups(21))?.block?.kind).toBe("tobe_over");
    expect(buildMultiPick("paragraph", makeGroups(3), "paragraph", makeGroups(3))?.block).toBeNull();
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
