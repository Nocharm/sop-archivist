// 굴림 상자를 끌어서 옮기는 공용 훅(손으로 종이 밀기) - 시트 미리보기의 넓은 표가 쓴다(사용자 요청 2026-12-12 H1). 상자 어디를 잡아도 되고(손잡이 없음),
// 글자 긁기는 Alt+끌기, 단추 · 링크 · 입력 위에서 누른 것은 끌기가 아니다. 문턱(DRAG_START_PX)을 넘기 전에 놓으면 그냥 누르기다 - 끈 뒤에 오는 click 하나만 삼킨다.
// 마우스만 - 터치 · 펜은 브라우저가 제 굴림으로 민다. 이펙트 · 타이머 없이 포인터 잡기(setPointerCapture)로만 돈다.
// pointerdown은 막지 않는다 - 막으면 mousedown이 오지 않아 바깥 누름으로 닫히는 메뉴 · 플라이아웃(document mousedown)이 열린 채 남는다. 글 긁힘은 누르는 동안 selectstart · dragstart를 막아 피한다(lib/box-drag.ts와 같은 길).
"use client";

import { useRef, type MouseEvent, type PointerEvent } from "react";

import { DRAG_START_PX } from "@/lib/use-pointer-drag";

const NOT_GRAB = "button:not([data-grab]), a, input, select, textarea, [role=button]"; // data-grab은 글쇠로만 누르는 단추 - 마우스로는 끈다

export interface GrabPanHandlers {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  onClickCapture: (event: MouseEvent<HTMLElement>) => void;
}

/** 넘치는 쪽이 있나 - 없으면 끌 것이 없어 누르기를 그대로 둔다 */
function isOverflowing(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
}

/** 누르는 동안 글 고르기 · 끌어 놓기(고른 글 · 그림)를 막는다. 어디서 놓든(상자 밖 포함) 창의 pointerup · pointercancel에 스스로 거두고, 거두는 함수도 돌려준다 */
function blockSelect(): () => void {
  const block = (event: Event) => event.preventDefault();
  const release = () => {
    window.removeEventListener("selectstart", block, true);
    window.removeEventListener("dragstart", block, true);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointercancel", release, true);
  };
  window.addEventListener("selectstart", block, true);
  window.addEventListener("dragstart", block, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  return release;
}

export function useGrabPan(): GrabPanHandlers {
  const dragRef = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const isClickSwallowed = useRef(false);
  const releaseSelectRef = useRef<(() => void) | null>(null);

  function releaseSelect() {
    releaseSelectRef.current?.();
    releaseSelectRef.current = null;
  }

  function end(event: PointerEvent<HTMLElement>) {
    releaseSelect();
    const drag = dragRef.current;
    if (drag === null) return;
    dragRef.current = null;
    delete event.currentTarget.dataset.panning;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    isClickSwallowed.current = drag.moved;
  }

  return {
    onPointerDown(event) {
      const box = event.currentTarget;
      // 창 밖에서 놓아 pointerup을 못 받은 지난 누름의 막음이 남았으면 거둔다 - Alt+끌기 글 긁기가 막히지 않게
      releaseSelect();
      if (event.pointerType !== "mouse" || event.button !== 0 || event.altKey) return;
      if (event.target instanceof Element && event.target.closest(NOT_GRAB) !== null) return;
      if (!isOverflowing(box)) return;
      dragRef.current = { x: event.clientX, y: event.clientY, left: box.scrollLeft, top: box.scrollTop, moved: false };
      isClickSwallowed.current = false;
      // 글이 긁히지 않게 - pointerup · pointercancel(end)에서 거둔다
      releaseSelectRef.current = blockSelect();
      box.focus({ preventScroll: true });
    },
    onPointerMove(event) {
      const drag = dragRef.current;
      if (drag === null) return;
      // 단추를 놓았는데 pointerup이 오지 않았다(창 밖에서 놓기) - 거기서 끝낸다
      if (event.buttons === 0) {
        end(event);
        return;
      }
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) <= DRAG_START_PX) return;
        drag.moved = true;
        // 문턱을 넘은 뒤에 잡는다 - 누르자마자 잡으면 그냥 누르기의 click이 상자로 옮겨 간다
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.dataset.panning = "";
      }
      event.currentTarget.scrollLeft = drag.left - dx;
      event.currentTarget.scrollTop = drag.top - dy;
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClickCapture(event) {
      // 글쇠로 누른 단추(detail 0)는 끌기와 상관없다 - 끈 뒤 click이 오지 않았어도 그것까지 삼키지 않는다
      if (!isClickSwallowed.current || event.detail === 0) return;
      isClickSwallowed.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
