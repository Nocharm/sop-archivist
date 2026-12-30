// 호버 연결의 짚기 - 0.12초 머문 뒤에 켜지고, 키보드 초점도 같은 짚기, 원본 종이(그림자 뿌리 안)의 문단도 같은 길, 종이 문단 누르기는 그 줄로(시안 3-8).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HoverSource } from "@/lib/hover-links";
import { useHoverEdge, useHoverSource } from "@/lib/use-hover-links";
import { HOVER_DWELL_MS } from "@/lib/use-link-lines";

// jsdom은 :focus-visible의 키보드 판단을 하지 않는다 - 키보드로 간 초점인지는 여기서 정한다
const keyboard = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/assign-keys", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/assign-keys")>()), hasKeyboardFocus: () => keyboard.on }));

let root: Root;
let host: HTMLElement;
let board: HTMLElement;
const picked: number[] = [];
const pickedPanes: string[] = [];

/** 짚은 것을 DOM에 적는다 - 시험이 읽는다 */
function Probe({ el }: { el: HTMLElement }) {
  const source = useHoverSource(el, (pane, lineId) => {
    picked.push(lineId);
    pickedPanes.push(pane);
  });
  return createElement("output", { "data-source": source === null ? "" : JSON.stringify(source) });
}

const readSeen = (): HoverSource | null => {
  const raw = host.querySelector("output")?.dataset.source ?? "";
  return raw === "" ? null : (JSON.parse(raw) as HoverSource);
};

/** 지워진 초점 요소의 focusout을 막는다 - 그런 브라우저에서도 짚기가 풀리는지 본다 */
const stopFocusOut = (event: Event) => event.stopImmediatePropagation();

const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
const over = (el: Element) => act(async () => el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, composed: true })));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  keyboard.on = true;
  picked.length = 0;
  pickedPanes.length = 0;
  board = document.createElement("div");
  board.innerHTML = `
    <div data-hv-pane="asis"><div data-hv="g:10" id="row"><span id="text">7.1</span><span data-hv="n:2,6" id="chip">1.1 +1</span></div><div id="blank"></div></div>
    <ol data-hv-pane="send"><li><button data-hv="n:3" id="card">1.2</button></li></ol>
    <section data-hv-pane="paper"><div id="paper-host"></div></section>
    <section data-hv-pane="tobepaper"><div id="tobe-host"></div></section>
    <div data-hv="g:99" id="outside"></div>`;
  document.body.append(board);
  const shadow = board.querySelector("#paper-host")!.attachShadow({ mode: "open" });
  shadow.innerHTML = '<p data-hv="l:100" id="para"><span>Zero the balance.</span></p>';
  board.querySelector("#tobe-host")!.attachShadow({ mode: "open" }).innerHTML = '<p data-hv="l:20"><span>Check the level.</span></p>';
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Probe, { el: board })));
});

afterEach(async () => {
  board.removeEventListener("focusout", stopFocusOut, true);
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

    // 보낸 곳 칩 위 - 칩의 To-be 문단을 짚고, 품은 As-is 문단 줄도 함께 읽는다(선 띠의 회색 점선이 그 문단 것으로 남는다)
    await over(board.querySelector("#chip")!);
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toEqual({ pane: "asis", kind: "n", ids: [2, 6], paragraph: 10 });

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

  it("lets go of a focused card that is taken off the page, even with no focusout", async () => {
    const card = board.querySelector<HTMLButtonElement>("#card")!;
    await act(async () => card.focus());
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toEqual({ pane: "send", kind: "n", ids: [3] });
    // 보낸 뒤 카드가 사라진다 - 브라우저가 focusout을 보내지 않는 경우를 흉내 낸다
    board.removeEventListener("focusout", stopFocusOut, true);
    board.addEventListener("focusout", stopFocusOut, true);
    await act(async () => card.closest("li")!.remove());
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
    // 글자를 끌어 고른 뒤의 누르기는 커서를 옮기지 않는다
    const range = document.createRange();
    range.selectNodeContents(board.querySelector("#text")!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await act(async () => para.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true })));
    window.getSelection()!.removeAllRanges();
    expect(picked).toEqual([100]);
    expect(pickedPanes).toEqual(["paper"]);
  });

  it("a click on the To-be paper picks its line on that pane", async () => {
    const para = board.querySelector("#tobe-host")!.shadowRoot!.querySelector("span")!;
    await over(para);
    await wait(HOVER_DWELL_MS);
    expect(readSeen()).toEqual({ pane: "tobepaper", kind: "l", ids: [20] });
    await act(async () => para.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true })));
    expect(picked).toEqual([20]);
    expect(pickedPanes).toEqual(["tobepaper"]);
  });
});

describe("useHoverEdge", () => {
  /** 요소마다 정한 상자 - jsdom은 배치를 하지 않는다 */
  const boxes = new Map<Element, { top: number; bottom: number }>();
  let restore: () => void;
  let edgeHost: HTMLElement;
  let edgeRoot: Root;

  function EdgeProbe({ anchor }: { anchor: HTMLElement }) {
    const edge = useHoverEdge(anchor, ".scroller", LINKS);
    return createElement("output", { "data-edge": JSON.stringify(edge) });
  }
  const LINKS: ReadonlySet<number> = new Set([1]);
  const readEdge = () => JSON.parse(edgeHost.querySelector("output")!.dataset.edge!) as { down: number; bottom: number };
  const frame = () => act(async () => vi.advanceTimersByTime(20));

  beforeEach(() => {
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const box = boxes.get(this) ?? { top: 0, bottom: 0 };
      return { ...box, left: 0, right: 1000, x: 0, y: box.top, width: 1000, height: box.bottom - box.top, toJSON: () => box } as DOMRect;
    };
    restore = () => {
      Element.prototype.getBoundingClientRect = original;
    };
    edgeHost = document.createElement("div");
    document.body.append(edgeHost);
    edgeRoot = createRoot(edgeHost);
  });

  afterEach(async () => {
    await act(async () => edgeRoot.unmount());
    edgeHost.remove();
    boxes.clear();
    restore();
  });

  it("counts a paragraph drawn in two pieces as one", async () => {
    const surface = document.createElement("div");
    surface.className = "asg-board";
    surface.innerHTML = '<section id="pane"><span id="anchor"></span><div class="scroller"><p data-linked data-ov-part="1"></p><p data-linked data-ov-part="1"></p></div></section>';
    board.append(surface);
    boxes.set(surface.querySelector("#pane")!, { top: 0, bottom: 800 });
    boxes.set(surface.querySelector(".scroller")!, { top: 0, bottom: 800 });
    const [first, rest] = surface.querySelectorAll("p");
    boxes.set(first, { top: 900, bottom: 940 });
    boxes.set(rest, { top: 1000, bottom: 1040 });
    await act(async () => edgeRoot.render(createElement(EdgeProbe, { anchor: surface.querySelector<HTMLElement>("#anchor")! })));
    await frame();
    expect(readEdge().down).toBe(1);
  });

  it("counts a pointed row the bottom sheet covers as out of view and stands the count above the sheet, again when the sheet opens or closes", async () => {
    const surface = document.createElement("div");
    surface.className = "asg-board";
    surface.innerHTML = '<section id="pane"><span id="anchor"></span><div class="scroller"><div data-linked id="linked"></div></div></section>';
    board.append(surface);
    const pane = surface.querySelector("#pane")!;
    boxes.set(pane, { top: 0, bottom: 800 });
    boxes.set(surface.querySelector(".scroller")!, { top: 0, bottom: 800 });
    boxes.set(surface.querySelector("#linked")!, { top: 600, bottom: 620 });
    await act(async () => edgeRoot.render(createElement(EdgeProbe, { anchor: surface.querySelector<HTMLElement>("#anchor")! })));
    await frame();
    expect(readEdge().down).toBe(0);

    // 시트가 열린다 - 붙고 배정 화면에 --bsh-h가 선다. 시트 밑의 줄은 판 밖이고, 아래 표시는 시트 위(판 아래 끝에서 시트 높이 + 틈)
    const sheet = document.createElement("section");
    sheet.className = "bsh";
    boxes.set(sheet, { top: 500, bottom: 800 });
    await act(async () => {
      surface.append(sheet);
      surface.style.setProperty("--bsh-h", "300px");
    });
    await frame();
    expect(readEdge()).toMatchObject({ down: 1, bottom: 306 });

    // 시트를 낮추면(배정 화면의 --bsh-h가 바뀐다) 다시 잰다
    boxes.set(sheet, { top: 700, bottom: 800 });
    await act(async () => surface.style.setProperty("--bsh-h", "100px"));
    await frame();
    expect(readEdge().down).toBe(0);

    await act(async () => {
      sheet.remove();
      surface.style.removeProperty("--bsh-h");
    });
    await frame();
    expect(readEdge().down).toBe(0);
  });
});
