// 손잡이 하나를 포인터로 끄는 공용 훅 - 누른 자리에서 움직인 거리(dx, dy)를 넘기고, 놓을 때 한 번 더 알린다. 끄는 동안의 모양은 부르는 쪽이 DOM에 바로 걸고(다시 그리지 않게) 놓을 때 저장한다.
// Preview의 위아래 손잡이 · 떠 있는 창의 머리 막대와 모서리가 쓴다(components/assign/preview-split.tsx · preview-float.tsx). 이펙트 없이 포인터 잡기(setPointerCapture)로만 돈다.
"use client";

import { useRef, type PointerEvent } from "react";

export const DRAG_START_PX = 3; // px - 이만큼 넘게 움직여야 끌기다. 손 떨림 몇 px는 누르기(두 번 누르기 포함)로 둔다

export interface PointerDragOptions {
  /** 누른 것을 끌기로 받지 않는다(머리 막대 안의 단추) - 참이면 아무것도 하지 않는다 */
  isGuarded?: (target: EventTarget) => boolean;
  /** 문턱을 넘은 뒤 움직일 때마다 - 누른 자리에서의 거리 */
  onMove: (dx: number, dy: number) => void;
  /** 놓았다 · 잡기가 끊겼다 - moved는 문턱을 넘어 끈 것이고 끊긴 것이 아닐 때만 참 */
  onEnd: (dx: number, dy: number, moved: boolean) => void;
}

export interface PointerDragHandlers {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
}

export function usePointerDrag({ isGuarded, onMove, onEnd }: PointerDragOptions): PointerDragHandlers {
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  function end(event: PointerEvent<HTMLElement>, isCancelled: boolean) {
    const drag = dragRef.current;
    if (drag === null) return;
    dragRef.current = null;
    delete event.currentTarget.dataset.dragging;
    onEnd(event.clientX - drag.x, event.clientY - drag.y, drag.moved && !isCancelled);
  }

  return {
    onPointerDown(event) {
      if (event.button !== 0 || isGuarded?.(event.target)) return;
      dragRef.current = { x: event.clientX, y: event.clientY, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      // 끄는 동안 옆 글이 긁히지 않게, 누르기로 포커스를 옮기지 않게(포커스가 남으면 다음 Enter · Space가 그 손잡이의 것이 된다)
      event.preventDefault();
    },
    onPointerMove(event) {
      const drag = dragRef.current;
      if (drag === null) return;
      // 단추를 놓았는데 pointerup이 오지 않았다(잡기를 잃었다 - 창 밖에서 놓기 · 다른 창으로 옮기기). 마지막 자리에서 끝낸다
      if (event.buttons === 0) {
        end(event, false);
        return;
      }
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) <= DRAG_START_PX) return;
        drag.moved = true;
        event.currentTarget.dataset.dragging = "";
      }
      onMove(dx, dy);
    },
    onPointerUp: (event) => end(event, false),
    onPointerCancel: (event) => end(event, true),
  };
}
