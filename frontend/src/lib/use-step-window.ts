// Step 창의 자리(시안 2026-12-30) - Step No. 칸의 오른쪽 옆(미리 보는 필과 이웃 필을 덮지 않게), 좁으면 왼쪽, 둘 다 좁으면 고른 필 아래. 머리를 끌어 옮기면 다음에도 그 자리에서 열되 고른 필을 덮으면 옆으로 비킨다.
// 머리를 두 번 누르면 제자리로. 바깥 누르기 · Esc로 닫는다(use-dismiss.ts) - 필과 머리 단추를 누르는 것은 다른 것을 여는 것이라 바깥이 아니다.
"use client";

import { useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";

import { useDismiss } from "./use-dismiss";

const EDGE = 8; // 화면 가장자리와의 틈(px)
const GAP = 12; // 고른 필과 창 사이(px)
const HEAD = 46; // 창이 첫 필보다 이만큼 위에서 시작한다 - 선택지가 필과 나란히 선다(px)
const KEEP_OPEN = "[data-pill], [data-step-head]";

export interface Point {
  left: number;
  top: number;
}

interface Edges {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

let moved: Point | null = null; // 끌어 옮긴 자리 - 새로 고칠 때까지

function clamp(point: Point, size: { width: number; height: number }): Point {
  return {
    left: Math.max(EDGE, Math.min(point.left, window.innerWidth - size.width - EDGE)),
    top: Math.max(EDGE, Math.min(point.top, window.innerHeight - size.height - EDGE)),
  };
}

/** 고른 필들(anchors - 화면에 보이는 것)을 덮지 않는 자리 */
export function placeStepWindow(anchor: Edges, size: { width: number; height: number }, saved: Point | null): Point {
  const fitsRight = window.innerWidth - anchor.right >= size.width + GAP + EDGE;
  const fitsLeft = anchor.left >= size.width + GAP + EDGE;
  const right = anchor.right + GAP;
  const left = anchor.left - size.width - GAP;
  if (saved !== null) {
    const at = clamp(saved, size);
    const isOver = at.left < anchor.right && at.left + size.width > anchor.left && at.top < anchor.bottom && at.top + size.height > anchor.top;
    if (!isOver || (!fitsRight && !fitsLeft)) return at;
    const prefersRight = saved.left + size.width / 2 > (anchor.left + anchor.right) / 2;
    return clamp({ left: (prefersRight && fitsRight) || !fitsLeft ? right : left, top: at.top }, size);
  }
  if (fitsRight) return clamp({ left: right, top: anchor.top - HEAD }, size);
  if (fitsLeft) return clamp({ left, top: anchor.top - HEAD }, size);
  return clamp({ left: anchor.left, top: anchor.bottom + 6 }, size);
}

/** 고른 필들이 있는 칸의 좌우와 보이는 필들의 위아래 - 굴려 나간 필은 빼고, 하나도 안 보이면 화면 가운데 */
function measure(ids: readonly string[]): Edges {
  const wanted = new Set(ids);
  const rects = [...document.querySelectorAll<HTMLElement>("[data-pill]")]
    .filter((element) => wanted.has(element.dataset.pill ?? ""))
    .map((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      const { left, right } = (element.closest("td") ?? element).getBoundingClientRect();
      return { left, right, top, bottom };
    })
    .filter((rect) => rect.bottom > 0 && rect.top < window.innerHeight);
  if (rects.length === 0) return { left: window.innerWidth / 2, right: window.innerWidth / 2, top: window.innerHeight / 3, bottom: window.innerHeight / 3 };
  return {
    left: Math.min(...rects.map((rect) => rect.left)),
    right: Math.max(...rects.map((rect) => rect.right)),
    top: Math.min(...rects.map((rect) => rect.top)),
    bottom: Math.max(...rects.map((rect) => rect.bottom)),
  };
}

export interface StepWindowControl {
  ref: RefObject<HTMLDivElement | null>;
  /** 아직 재지 않았으면 null - 그동안 보이지 않게 그린다 */
  pos: Point | null;
  headProps: {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void;
    onPointerMove: (event: PointerEvent<HTMLElement>) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
    onDoubleClick: () => void;
  };
}

/** ids는 고른 필(data-pill). onShown은 창이 설 때, onGone은 걷힐 때(닫거나 표가 바뀌거나 다른 필을 열어) - 앞 창의 onGone이 새 창의 onShown보다 먼저다 */
export function useStepWindow(ids: readonly string[], onClose: () => void, onShown: () => void, onGone: () => void): StepWindowControl {
  const ref = useRef<HTMLDivElement>(null);
  const grip = useRef<{ x: number; y: number } | null>(null);
  const [pos, setPos] = useState<Point | null>(null);
  const place = () => {
    if (ref.current !== null) setPos(placeStepWindow(measure(ids), ref.current.getBoundingClientRect(), moved));
  };
  const placeFirst = useEffectEvent(place);
  const enter = useEffectEvent(onShown);
  const leave = useEffectEvent(onGone);

  useDismiss(ref, true, onClose, KEEP_OPEN);
  useLayoutEffect(() => {
    const box = ref.current;
    const opener = document.activeElement;
    enter();
    placeFirst();
    box?.focus({ preventScroll: true });
    return () => {
      // 창에 있던 포커스는 연 필(머리 단추)로 돌아간다
      if (box?.contains(document.activeElement) === true && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
      leave();
    };
  }, []);

  const end = () => {
    grip.current = null;
  };
  return {
    ref,
    pos,
    headProps: {
      onPointerDown(event) {
        if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button") !== null) || ref.current === null) return;
        const rect = ref.current.getBoundingClientRect();
        grip.current = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event) {
        if (grip.current === null || ref.current === null) return;
        moved = clamp({ left: event.clientX - grip.current.x, top: event.clientY - grip.current.y }, ref.current.getBoundingClientRect());
        setPos(moved);
      },
      onPointerUp: end,
      onPointerCancel: end,
      onDoubleClick() {
        moved = null;
        place();
      },
    },
  };
}
