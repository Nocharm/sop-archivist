// @vitest-environment node
import { describe, expect, it } from "vitest";

import { AUTO_OPEN_LINES, NO_LINES_OPEN, closeLinesByPerson, hasGroupLinesBelow, hasNodeLinesBelow, isLinesOpen, listOpenLines, openLinesByPerson, pickAutoOpen, planShownLines, readLineLimit, settleClosing } from "./lines-open";

describe("pickAutoOpen", () => {
  it("opens the picked row's content by itself", () => {
    const next = pickAutoOpen(NO_LINES_OPEN, 3);

    expect(next.auto).toBe(3);
    expect(isLinesOpen(next, 3)).toBe(true);
  });

  it("keeps only one auto-opened row per Tree - the one before closes (it lingers while it closes)", () => {
    const next = pickAutoOpen(pickAutoOpen(NO_LINES_OPEN, 3), 5);

    expect(next.auto).toBe(5);
    expect(next.closing).toBe(3);
    expect([...listOpenLines(settleClosing(next, 3))]).toEqual([5]);
  });

  it("does not touch rows the person opened", () => {
    const opened = openLinesByPerson(NO_LINES_OPEN, 3);

    const next = pickAutoOpen(pickAutoOpen(opened, 5), 7);

    expect([...listOpenLines(settleClosing(next, 5))].sort()).toEqual([3, 7]);
  });

  it("does nothing when the row is already the auto one or already opened by the person", () => {
    const auto = pickAutoOpen(NO_LINES_OPEN, 3);
    const opened = openLinesByPerson(NO_LINES_OPEN, 3);

    expect(pickAutoOpen(auto, 3)).toBe(auto);
    expect(pickAutoOpen(opened, 3)).toBe(opened);
  });

  it("does not open a row with nothing below - it only closes the row opened before", () => {
    const next = pickAutoOpen(pickAutoOpen(NO_LINES_OPEN, 3), 5, false);

    expect(next.auto).toBe(null);
    expect(next.closing).toBe(3);
    expect(isLinesOpen(settleClosing(next, 3), 5)).toBe(false);
  });

  it("knows when a row has nothing to open - a group of its heading line alone, a section without text", () => {
    // 머리 글 줄은 서버가 짚어 보낸다(heading_line_id) - 묶음 행이 보이니 펼칠 것이 아니다
    const line = (id: number, hidden?: true) => ({ id, kind: "sentence" as const, lang: "en" as const, text: "x", number: null, icon_tokens: [], block_seq: id, xml_path: "", hidden });

    expect(hasGroupLinesBelow({ lines: [line(1)], heading_line_id: 1 }, [])).toBe(false);
    expect(hasGroupLinesBelow({ lines: [line(1), line(2, true)], heading_line_id: 1 }, [])).toBe(false);
    expect(hasGroupLinesBelow({ lines: [line(1), line(2)], heading_line_id: 1 }, [])).toBe(true);
    expect(hasGroupLinesBelow({ lines: [line(1)], heading_line_id: null }, [])).toBe(true); // 머리 글이 자른 긴 줄은 줄 목록에 남는다
    expect(hasGroupLinesBelow({ lines: [line(1), { ...line(2), kind: "figure", text: "" }] }, [])).toBe(true); // 그림 줄은 제목이 아니다
    expect(hasGroupLinesBelow({ lines: [{ ...line(1), kind: "figure", text: "" }] }, [])).toBe(true);
    // 표 칸 줄 하나뿐이어도 펼치면 표 머리 줄이 선다 - 제목 줄로 읽는 표는 아니다
    expect(hasGroupLinesBelow({ lines: [{ ...line(1), kind: "cell", table_index: 0 }] }, [{ index: 0, read_as: "paragraphs" }])).toBe(true);
    expect(hasGroupLinesBelow({ lines: [{ ...line(1), kind: "cell", table_index: 0 }], heading_line_id: 1 }, [{ index: 0, read_as: "heading" }])).toBe(false);
    expect(hasGroupLinesBelow({ lines: [{ ...line(1), kind: "cell", table_index: 0 }], heading_line_id: 1 }, [{ index: 0, read_as: "paragraphs" }])).toBe(true); // 머리 글 줄의 표 머리 줄
    expect(hasNodeLinesBelow({ n_lines: 0 })).toBe(false);
    expect(hasNodeLinesBelow({ n_lines: 2 })).toBe(true);
  });

  it("closes the auto row when the person's row is picked", () => {
    const state = pickAutoOpen(openLinesByPerson(NO_LINES_OPEN, 3), 5);

    const next = pickAutoOpen(state, 3);

    expect(next.auto).toBe(null);
    expect(next.closing).toBe(5);
  });
});

describe("person opening and closing", () => {
  it("→ on the auto row keeps it - it becomes the person's and the next pick leaves it open", () => {
    const kept = openLinesByPerson(pickAutoOpen(NO_LINES_OPEN, 3), 3);

    expect(kept.auto).toBe(null);
    expect(isLinesOpen(settleClosing(pickAutoOpen(kept, 5), 3), 3)).toBe(true);
  });

  it("← closes the row, and it opens again only when picked again", () => {
    const closed = closeLinesByPerson(pickAutoOpen(NO_LINES_OPEN, 3), 3);

    expect(isLinesOpen(closed, 3)).toBe(false);
    expect(isLinesOpen(pickAutoOpen(closed, 3), 3)).toBe(true);
  });
});

describe("readLineLimit", () => {
  it("shows the first lines of an auto-opened row only, like the Send tab's text box", () => {
    expect(readLineLimit(pickAutoOpen(NO_LINES_OPEN, 3).manual, 3)).toBe(AUTO_OPEN_LINES);
    expect(readLineLimit(openLinesByPerson(NO_LINES_OPEN, 3).manual, 3)).toBe(null);
  });
});

describe("listOpenLines", () => {
  it("returns the person's set itself when nothing else is open - rows do not redraw", () => {
    const opened = openLinesByPerson(NO_LINES_OPEN, 3);

    expect(listOpenLines(opened)).toBe(opened.manual);
  });
});

describe("planShownLines", () => {
  const rows = ["t0", 1, 2, 3, 4, 5].map((id) => (typeof id === "number" ? { type: "line" as const, id } : { type: "table" as const, id: -1 }));
  const readId = (row: (typeof rows)[number]) => (row.type === "line" ? row.id : null);

  it("draws nothing for a closed row with no search hit, and the first lines for an auto-opened row", () => {
    expect(planShownLines(rows, readId, { isOpen: false, lineLimit: 2, revealed: [] })).toEqual({ rows: [], more: 0, isHitView: false });
    expect(planShownLines(rows, readId, { isOpen: true, lineLimit: 2, revealed: [] })).toEqual({ rows: rows.slice(0, 2), more: 4, isHitView: false });
  });

  it("shows only the hit lines of a closed row while searching - the rest is one + n more row", () => {
    const plan = planShownLines(rows, readId, { isOpen: false, lineLimit: 2, revealed: [4, 2] });

    expect(plan.rows.map(readId)).toEqual([2, 4]);
    expect(plan.more).toBe(4);
    expect(plan.isHitView).toBe(true);
  });

  it("shows the hit lines in place of the first lines of an auto-opened row, so a hit past the limit is not cut", () => {
    const plan = planShownLines(rows, readId, { isOpen: true, lineLimit: 2, revealed: [5] });

    expect(plan.rows.map(readId)).toEqual([5]);
    expect(plan.isHitView).toBe(true);
  });

  it("keeps every line of a row the person opened", () => {
    expect(planShownLines(rows, readId, { isOpen: true, lineLimit: null, revealed: [5] })).toEqual({ rows, more: 0, isHitView: false });
  });
});
