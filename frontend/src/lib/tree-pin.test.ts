// 숨은 줄을 켜고 끌 때의 기준 줄 - 문단 안에서 따로 고른 줄이 제 문단 행보다 먼저다(2026-12-29: 문단 행만 보아 고른 줄이 화면 밖으로 밀렸다)
import { beforeEach, describe, expect, it } from "vitest";

import { readTreePins, restoreTreePins } from "./tree-pin";

const VIEW = 200;
let tops: Record<string, number>;
let root: HTMLElement;

/** jsdom은 배치를 하지 않는다 - 줄마다 문서 안 자리를 주고 굴린 만큼 뺀다 */
function setUp(html: string) {
  root.innerHTML = `<div data-fold-motion>${html}</div>`;
  const body = root.firstElementChild as HTMLElement;
  const box = (top: number, height: number) => ({ top, bottom: top + height, height }) as DOMRect;
  body.getBoundingClientRect = () => box(0, VIEW);
  for (const el of body.querySelectorAll<HTMLElement>("[id]")) el.getBoundingClientRect = () => box(tops[el.id] - body.scrollTop, 20);
  return body;
}

describe("tree pins", () => {
  beforeEach(() => {
    root = document.createElement("div");
    document.body.replaceChildren(root);
  });

  const ROWS = '<div id="row" class="tree-row" data-cursor></div><div id="lines"><div id="line" class="asg-line" data-selected></div></div><div id="next" class="tree-row"></div>';

  it("keeps a picked line where it was, not the row of its paragraph", () => {
    tops = { row: 40, lines: 60, line: 120, next: 160 };
    const body = setUp(ROWS);
    const pins = readTreePins(root);
    tops = { row: 60, lines: 80, line: 260, next: 320 };
    restoreTreePins(pins, null);
    expect(body.scrollTop).toBe(140);
  });

  it("finds the picked line again when a table box draws it anew", () => {
    tops = { row: 40, lines: 60, line: 120, next: 160 };
    const body = setUp(ROWS.replace('id="line"', 'id="line" data-testid="assign-line-7"'));
    const pins = readTreePins(root);
    const line = body.querySelector<HTMLElement>("#line");
    const fresh = line?.cloneNode() as HTMLElement;
    fresh.getBoundingClientRect = line!.getBoundingClientRect;
    line?.replaceWith(fresh);
    tops = { row: 60, lines: 80, line: 260, next: 320 };
    restoreTreePins(pins, null);
    expect(body.scrollTop).toBe(140);
  });

  it("falls back to the paragraph row when the picked line is gone", () => {
    tops = { row: 40, lines: 60, line: 120, next: 160 };
    const body = setUp(ROWS);
    const pins = readTreePins(root);
    body.querySelector("#line")?.remove();
    tops = { row: 90, lines: 110, next: 120 };
    restoreTreePins(pins, null);
    expect(body.scrollTop).toBe(50);
  });

  it("uses the picked row that is on screen when the first one is above it", () => {
    tops = { far: -300, near: 100 };
    const body = setUp('<div id="far" class="tree-row" data-picked></div><div id="near" class="tree-row" data-picked></div>');
    const pins = readTreePins(root);
    tops = { far: -300, near: 400 };
    restoreTreePins(pins, null);
    expect(body.scrollTop).toBe(300);
  });
});
