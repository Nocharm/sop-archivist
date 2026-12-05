// 호버 연결의 짚기 - 0.12초 머문 뒤에 켜지고, 키보드 초점도 같은 짚기, 원본 종이(그림자 뿌리 안)의 문단도 같은 길, 종이 문단 누르기는 그 줄로(시안 3-8).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HoverSource } from "@/lib/hover-links";
import { useHoverSource } from "@/lib/use-hover-links";
import { HOVER_DWELL_MS } from "@/lib/use-link-lines";

// jsdom은 :focus-visible의 키보드 판단을 하지 않는다 - 키보드로 간 초점인지는 여기서 정한다
const keyboard = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/assign-keys", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/assign-keys")>()), hasKeyboardFocus: () => keyboard.on }));

let root: Root;
let host: HTMLElement;
let board: HTMLElement;
const picked: number[] = [];

/** 짚은 것을 DOM에 적는다 - 시험이 읽는다 */
function Probe({ el }: { el: HTMLElement }) {
  const source = useHoverSource(el, (lineId) => picked.push(lineId));
  return createElement("output", { "data-source": source === null ? "" : JSON.stringify(source) });
}

const readSeen = (): HoverSource | null => {
  const raw = host.querySelector("output")?.dataset.source ?? "";
  return raw === "" ? null : (JSON.parse(raw) as HoverSource);
};

const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
const over = (el: Element) => act(async () => el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, composed: true })));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  keyboard.on = true;
  picked.length = 0;
  board = document.createElement("div");
  board.innerHTML = `
    <div data-hv-pane="asis"><div data-hv="g:10" id="row"><span id="text">7.1</span><span data-hv="n:2,6" id="chip">1.1 +1</span></div><div id="blank"></div></div>
    <ol data-hv-pane="send"><li><button data-hv="n:3" id="card">1.2</button></li></ol>
    <section data-hv-pane="paper"><div id="paper-host"></div></section>
    <div data-hv="g:99" id="outside"></div>`;
  document.body.append(board);
  const shadow = board.querySelector("#paper-host")!.attachShadow({ mode: "open" });
  shadow.innerHTML = '<p data-hv="l:100" id="para"><span>Zero the balance.</span></p>';
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Probe, { el: board })));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  board.remove();
  vi.useRealTimers();
});

describe("useHoverSource", () => {
  it("points at a row only after the pointer rests for the dwell, at the innermost source, and lets go the same time after it leaves", async () => {
    await over(board.querySelector("#text")!);
    await wait(HOVER_DWELL_MS - 10);
    expect(readSeen()).toBeNull();
    await wait(10);
    expect(readSeen()).toEqual({ pane: "asis", kind: "g", ids: [10] });

    // 보낸 곳 칩 위 - 칩의 섹션을 짚고, 품은 묶음 줄도 함께 읽는다(선 띠의 회색 점선이 그 묶음 것으로 남는다)
    await over(board.querySelector("#chip")!);
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toEqual({ pane: "asis", kind: "n", ids: [2, 6], group: 10 });

    await over(board.querySelector("#blank")!);
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toBeNull();

    // 판(data-hv-pane) 밖의 data-hv는 짚지 않는다
    await over(board.querySelector("#outside")!);
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toBeNull();
  });

  it("moving inside the same row does not restart the dwell", async () => {
    await over(board.querySelector("#row")!);
    await wait(HOVER_DWELL_MS - 40);
    await over(board.querySelector("#text")!);
    await wait(40);
    expect(readSeen()).toEqual({ pane: "asis", kind: "g", ids: [10] });
  });

  it("gives keyboard focus the same pointing as the mouse", async () => {
    const card = board.querySelector<HTMLButtonElement>("#card")!;
    await act(async () => card.focus());
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toEqual({ pane: "send", kind: "n", ids: [3] });
    await act(async () => card.blur());
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toBeNull();
    // 마우스로 누른 단추의 초점은 짚기가 아니다
    keyboard.on = false;
    await act(async () => card.focus());
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toBeNull();
  });

  it("reads a paragraph on the paper inside its shadow root, and a click there picks its line", async () => {
    const para = (board.querySelector("#paper-host")!.shadowRoot!).querySelector("span")!;
    await over(para);
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toEqual({ pane: "paper", kind: "l", ids: [100] });
    await act(async () => para.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true })));
    expect(picked).toEqual([100]);
    // 종이 밖의 누르기는 줄을 고르지 않는다
    await act(async () => board.querySelector("#text")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(picked).toEqual([100]);
  });
});
