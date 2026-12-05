// 손잡이 끌기 훅 - 문턱을 넘어야 끌기이고, 놓기(pointerup) 없이 단추가 풀린 움직임(잡기를 잃음)도 마지막 자리에서 끝낸다.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePointerDrag } from "./use-pointer-drag";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const onMove = vi.fn<(dx: number, dy: number) => void>();
const onEnd = vi.fn<(dx: number, dy: number, moved: boolean) => void>();

function Handle() {
  return createElement("div", { "data-testid": "handle", ...usePointerDrag({ onMove, onEnd }) });
}

let host: HTMLDivElement;
let root: Root;

// jsdom에는 PointerEvent · 포인터 잡기가 없다 - 같은 이름의 마우스 이벤트로 React의 포인터 처리기를 부른다
const fire = (type: string, init: MouseEventInit) =>
  act(async () => {
    host.querySelector("[data-testid=handle]")?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
  });

beforeEach(async () => {
  onMove.mockReset();
  onEnd.mockReset();
  HTMLElement.prototype.setPointerCapture = () => {};
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Handle)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("usePointerDrag", () => {
  it("drags past the threshold and ends on release", async () => {
    await fire("pointerdown", { button: 0, buttons: 1, clientX: 10, clientY: 10 });
    await fire("pointermove", { buttons: 1, clientX: 12, clientY: 10 }); // 3px 안 - 아직 누르기
    expect(onMove).not.toHaveBeenCalled();
    await fire("pointermove", { buttons: 1, clientX: 40, clientY: 30 });
    expect(onMove).toHaveBeenLastCalledWith(30, 20);
    await fire("pointerup", { button: 0, buttons: 0, clientX: 40, clientY: 30 });
    expect(onEnd).toHaveBeenCalledWith(30, 20, true);
  });

  it("ends at the last place when the button came up without a pointerup (lost capture)", async () => {
    await fire("pointerdown", { button: 0, buttons: 1, clientX: 10, clientY: 10 });
    await fire("pointermove", { buttons: 1, clientX: 60, clientY: 10 });
    await fire("pointermove", { buttons: 0, clientX: 80, clientY: 10 }); // 단추는 이미 풀렸다
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledWith(70, 0, true);
    expect(host.querySelector<HTMLElement>("[data-testid=handle]")?.dataset.dragging).toBeUndefined();

    await fire("pointermove", { buttons: 0, clientX: 90, clientY: 10 }); // 끝난 뒤의 움직임은 끌기가 아니다
    expect(onMove).toHaveBeenCalledTimes(1);
  });
});
