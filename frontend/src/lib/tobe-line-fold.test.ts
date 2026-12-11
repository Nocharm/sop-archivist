import { describe, expect, it } from "vitest";

import type { IconToken } from "./api-icons";
import { FOLD_MIN_PIECES, FOLD_SHOW_PIECES, foldLongLine } from "./tobe-line-fold";

const pieces = (n: number) => Array.from({ length: n }, (_, index) => `SYNTHETIC piece ${index + 1}`);
const token = (at: number): IconToken => ({ at, md5: "0".repeat(32), name: null });

describe("folding a long To-be cell", () => {
  it("leaves a cell of eight pieces as it is", () => {
    expect(foldLongLine(pieces(FOLD_MIN_PIECES - 1).join("\n"), [])).toBeNull();
  });

  it("shows six pieces of a nine-piece cell and counts three more", () => {
    const folded = foldLongLine(pieces(9).join("\n"), []);

    expect(folded).toEqual({ text: pieces(FOLD_SHOW_PIECES).join("\n"), tokens: [], more: 3 });
  });

  it("does not count blank pieces", () => {
    const text = ["a", "", "  ", "b", "c", "d", "e", "f", "g", "h"].join("\n"); // 글 있는 조각 여덟

    expect(foldLongLine(text, [])).toBeNull();
    expect(foldLongLine(`${text}\ni`, [])?.text).toBe(["a", "", "  ", "b", "c", "d", "e", "f"].join("\n"));
  });

  it("keeps only the icons inside the shown text", () => {
    const text = pieces(10).join("\n");
    const shownLength = pieces(FOLD_SHOW_PIECES).join("\n").length;

    const folded = foldLongLine(text, [token(0), token(shownLength), token(shownLength + 2)]);

    expect(folded?.tokens.map((one) => one.at)).toEqual([0, shownLength]);
    expect(folded?.more).toBe(4);
  });
});
