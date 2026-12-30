// 포커스가 있는 칸이 먹는 글쇠(assign-keys isKeyTaken) - Batch 체크박스를 누른 뒤 Enter · Ctrl+Z가 듣지 않던 일(2026-12-30)
import { afterEach, describe, expect, it } from "vitest";

import { isKeyTaken } from "./assign-keys";

const at = (html: string) => {
  document.body.innerHTML = html;
  const target = document.querySelector("[data-at]");
  return (key: string) => isKeyTaken({ key, target });
};

afterEach(() => {
  document.body.innerHTML = "";
});

describe("isKeyTaken", () => {
  it("leaves a checkbox only its Space", () => {
    const isTaken = at('<input type="checkbox" data-at>');
    expect([" ", "Enter", "z", "b", "Escape"].map(isTaken)).toEqual([true, false, false, false, false]);
  });

  it("leaves a radio and a slider the keys they use themselves", () => {
    const radio = at('<input type="radio" data-at>');
    expect([" ", "ArrowDown", "Enter"].map(radio)).toEqual([true, true, false]);
    const slider = at('<input type="range" data-at>');
    expect(["ArrowLeft", "Home", "PageUp", "Enter", "z", " "].map(slider)).toEqual([true, true, true, false, false, false]);
  });

  it("gives every key to a field that takes text, and none to a plain element", () => {
    for (const html of ['<input data-at>', '<input type="search" data-at>', "<textarea data-at></textarea>", "<select data-at></select>"]) expect(["Enter", "z", " "].map(at(html))).toEqual([true, true, true]);
    expect(["Enter", "z", " "].map(at("<button data-at>Go</button>"))).toEqual([false, false, false]);
  });

  it("keeps every key inside the Ask the manual window, which is not a modal", () => {
    expect(["Enter", " ", "z"].map(at('<section class="mchat"><input type="checkbox" data-at></section>'))).toEqual([true, true, true]);
    expect(["Enter", "j"].map(at('<section class="mchat"><button data-at>Ask</button></section>'))).toEqual([true, true]);
  });
});
