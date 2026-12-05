// @vitest-environment node
import { describe, expect, it } from "vitest";

import { AUTO_OPEN_LINES, NO_LINES_OPEN, closeLinesByPerson, isLinesOpen, listOpenLines, openLinesByPerson, pickAutoOpen, readLineLimit, settleClosing } from "./lines-open";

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
