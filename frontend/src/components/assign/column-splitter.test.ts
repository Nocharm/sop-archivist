// Trees와 오른쪽 칸 사이의 경계 - 저장된 폭이 없어도(처음 · 기본으로 되돌린 뒤) 끄는 동안 칸 틀이 포인터를 따라오는지 본다.
// 칸 틀은 data-sized일 때만 --asg-right-w를 읽는다(styles/assign.css) - 끌기 시작 때 그것을 걸지 않으면 경계는 놓을 때에야 튄다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AssignColumns } from "@/components/assign/assign-columns";
import { readAssignLayout, setRightFolded, setRightWidth } from "@/lib/assign-layout";
import { LangProvider } from "@/lib/i18n";

let root: Root;
let host: HTMLElement;
const split = () => host.querySelector<HTMLElement>('[data-testid="assign-split"]')!;
const cols = () => split().parentElement!;
const liveWidth = () => cols().style.getPropertyValue("--asg-right-w");
// React는 pointer 이벤트를 종류 이름으로 듣는다 - jsdom의 MouseEvent로 좌표를 싣는다
const point = (type: string, clientX: number) => act(async () => split().dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX })));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom에는 포인터 잡기가 없다
  HTMLElement.prototype.setPointerCapture = () => {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root.render(createElement(LangProvider, null, createElement(AssignColumns, { trees: createElement("div", { className: "asg-trees" }), right: createElement("section", { "data-testid": "right" }) })));
  });
  // 기본 비율로 선 오른쪽 칸이 400px이라고 잰다(jsdom은 배치를 하지 않는다)
  host.querySelector<HTMLElement>('[data-testid="right"]')!.getBoundingClientRect = () => ({ width: 400 }) as DOMRect;
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  setRightWidth(null);
  setRightFolded(false);
});

describe("ColumnSplitter", () => {
  it("follows the pointer while dragging even when no width is stored, and stores it on release", async () => {
    expect(cols().hasAttribute("data-sized")).toBe(false);

    await point("pointerdown", 800);
    // 누르는 순간: 잰 폭 그대로 정한 폭이 된다(움직이지 않는다)
    expect([cols().hasAttribute("data-sized"), liveWidth()]).toEqual([true, "400px"]);

    await point("pointermove", 740); // 왼쪽으로 60px - 오른쪽 칸이 넓어진다
    expect([cols().hasAttribute("data-sized"), liveWidth()]).toEqual([true, "460px"]);
    expect(readAssignLayout().rightWidth).toBeNull(); // 끄는 동안은 저장하지 않는다

    await point("pointermove", 300); // 720px에서 멈춘다
    expect(liveWidth()).toBe("720px");

    await point("pointerup", 300);
    expect(readAssignLayout().rightWidth).toBe(720);
    expect([cols().hasAttribute("data-sized"), liveWidth()]).toEqual([true, "720px"]);
  });

  it("goes back to the default ratio when the border is pressed and released without moving", async () => {
    await point("pointerdown", 800);
    await point("pointerup", 800);

    expect([cols().hasAttribute("data-sized"), liveWidth()]).toEqual([false, ""]);
    expect(readAssignLayout().rightWidth).toBeNull();
  });

  it("keeps a stored width when pressed without moving, and a double-click forgets it", async () => {
    await act(async () => setRightWidth(500));
    expect([cols().hasAttribute("data-sized"), liveWidth()]).toEqual([true, "500px"]);

    await point("pointerdown", 800);
    await point("pointerup", 800);
    expect([cols().hasAttribute("data-sized"), liveWidth(), readAssignLayout().rightWidth]).toEqual([true, "500px", 500]);

    await point("dblclick", 800);
    expect([cols().hasAttribute("data-sized"), readAssignLayout().rightWidth]).toEqual([false, null]);
  });
});
