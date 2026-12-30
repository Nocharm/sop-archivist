// @vitest-environment jsdom
// 입력 칸이 옮겨 가는 움직임 - 새 칸이 앞 칸의 자리와 굴림에서 떠나는가. 자리 셈은 cell-glide.test.ts
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useCellGlide, type CellGlide } from "./use-cell-glide";

const rectOf = (top: number) => ({ left: 0, top, width: 200, height: 40, right: 200, bottom: top + 40, x: 0, y: top, toJSON: () => null });
let glide: CellGlide;
let step: FrameRequestCallback;

function Probe({ onRender }: { onRender: (glide: CellGlide) => void }) {
  onRender(useCellGlide());
  return null;
}

/** 굴림 안쪽 top 자리에 선 입력 칸 - 화면 자리는 표가 굴러간 만큼 올라간다 */
function buildEditor(frame: HTMLElement, top: number): HTMLElement {
  const editor = document.createElement("div");
  editor.className = "sv-ed";
  editor.innerHTML = '<div class="sv-ed-box"><textarea class="sv-ed-area"></textarea></div>';
  const box = editor.firstElementChild as HTMLElement;
  box.getBoundingClientRect = () => rectOf(top - frame.scrollTop);
  return editor;
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => ((step = callback), 1));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  await act(async () => createRoot(document.createElement("div")).render(createElement(Probe, { onRender: (value) => void (glide = value) })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("starts from the cell left and scrolls along, also when the box before had nothing to move", () => {
  document.body.innerHTML = '<div class="sv-frame"><table><tbody><tr><td data-edit></td></tr><tr><td data-edit></td></tr></tbody></table></div>';
  const frame = document.querySelector<HTMLElement>(".sv-frame")!;
  const [first, second] = document.querySelectorAll("td");
  frame.getBoundingClientRect = () => rectOf(0);
  const before = buildEditor(frame, 100);
  glide.depart();
  first.append(before);
  expect(glide.arrive(before)).toBeUndefined(); // 제자리에서 연 쓴 칸 - 움직일 것이 없다

  glide.depart();
  before.remove();
  glide.arrive(null); // 정리 함수가 없던 ref는 떼일 때 null로 불린다
  const after = buildEditor(frame, 300);
  second.append(after);
  frame.scrollTop = 80; // 포커스가 새 칸을 보이게 굴렸다
  glide.arrive(after);

  expect(frame.scrollTop).toBe(0);
  expect(after.style.transform).toBe("translate(0px, -200px)");
  step(0);
  step(1000);
  expect(frame.scrollTop).toBe(80);
  expect(after.style.transform).toBe("");
  expect(after.dataset.gliding).toBeUndefined();
});
