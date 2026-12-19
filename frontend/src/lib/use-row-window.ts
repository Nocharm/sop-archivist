// 긴 Tree의 그릴 줄 구간을 들고, 굴리는 칸을 재서 넓히고 걷는 훅 - 구간 셈은 lib/row-window.ts.
// 넓히기: 빈 칸(그리지 않은 구간)이 화면 둘레에 들어오면 그 끝에서 한 묶음, 빈 칸 한가운데를 보고 있으면 그 자리에 한 묶음. 꼭 그릴 줄(pins)은 그리는 중에 바로 더한다.
// 걷기: 그린 줄이 WINDOW_CAP을 넘으면 화면에서 먼 덩이부터(화면 둘레 · 꼭 그릴 줄이 든 덩이는 남긴다).
// 화면 위쪽의 줄이 붙거나 빠지면 빈 칸의 어림 높이와 실제 높이가 달라 보던 줄이 밀린다 - 바꾸기 전에 화면 맨 위 줄의 자리를 재 두고 바뀐 뒤 그만큼 굴려 되돌린다.
// 구간은 줄 차례로 들고 있어, 줄이 끼거나 빠지면(숨은 줄 보기 · 접기) 보던 줄이 구간 밖으로 밀려 사라질 수 있다 - 화면에 보이는 줄 하나의 열쇠를 붙들어(hold) 꼭 그릴 줄에 넣는다.
"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";

import { countRows, growDown, growUp, listPieces, normalizeRanges, openAt, pinRows, planRows, START_RANGES, trimRows, WINDOW_CAP, type RowPiece, type RowPlan, type RowRange } from "@/lib/row-window";
import { findFirstShown } from "@/lib/tree-pin";

/** 화면 위 · 아래로 이만큼(px) 안에 빈 칸이 들어오면 미리 붙인다 - 빨리 굴려도 빈 칸이 보이지 않게(lib/use-progressive-list.ts와 같은 값) */
const PRELOAD_PX = 600;
/** 굴리는 칸의 빈 칸 · 끝 표지 - data-space-from이 그 구간의 첫 줄 자리, data-space-to가 끝(끝 표지에는 없다) */
const SPACE_SELECTOR = ":scope > [data-space-from]";
const STICKY_SELECTOR = ".tree-doc"; // 위에 붙어 다니는 문서 머리 - 굴려도 제자리라 자리 기준으로 쓰지 못한다
/** 굴림이 멎은 뒤 한 번 더 재기까지(ms) - 날아가는 동안 건너뛴 것을 멎은 자리에서 붙인다. scrollend가 없는 브라우저에서도 이 뒤에는 붙는다 */
const SETTLE_MS = 120;

export interface RowWindowOptions {
  /** 빈 칸에서 줄 하나의 어림 높이(px) - 빈 칸을 그리는 쪽과 같은 값이어야 보던 자리에 줄이 선다 */
  rowHeight: number;
  /** 꼭 그릴 줄의 자리 - 없는 것은 -1 */
  pins: readonly number[];
  /** 그 자리 줄의 요소를 찾는 선택자(굴리는 칸 안에서) - 덩이의 화면 자리를 잴 때만 쓴다. 찾을 수 없는 줄이면 null(그 덩이는 걷지 않는다) */
  selectRow: (row: number) => string | null;
  /** 붙들 만한 줄의 열쇠 - 화면에 보이는 줄 요소에서 읽는다. 붙들 줄이 아니면(줄이 아닌 것 · 곧 빠질 숨은 줄) null */
  readHoldKey: (element: HTMLElement) => string | null;
  /** 열쇠의 지금 줄 자리 - 없으면 -1 */
  findRow: (key: string) => number;
}

interface Hold {
  element: HTMLElement;
  key: string;
}

/** 화면에 걸친 첫 붙들 줄 - 없으면 null(빈 칸만 보인다) */
function findHold(scroller: HTMLElement, view: DOMRect, readHoldKey: RowWindowOptions["readHoldKey"]): Hold | null {
  const { children } = scroller;
  for (let at = findFirstShown(children, view.top); at < children.length; at += 1) {
    const element = children[at];
    const box = element.getBoundingClientRect();
    if (box.top >= view.bottom) return null;
    if (!(element instanceof HTMLElement) || box.bottom <= view.top) continue;
    const key = readHoldKey(element);
    if (key !== null) return { element, key };
  }
  return null;
}

function isInView(element: Element, view: DOMRect): boolean {
  const box = element.getBoundingClientRect();
  return box.bottom > view.top && box.top < view.bottom;
}

interface Anchor {
  scroller: HTMLElement;
  element: Element;
  top: number;
}

/** 화면에 걸친 첫 줄(빈 칸 · 붙어 다니는 머리는 건너뛴다) - 이 줄 위쪽이 바뀐 만큼 굴려 되돌린다. 화면에 줄이 없으면 null */
function readAnchor(scroller: HTMLElement, view: DOMRect): Anchor | null {
  const { children } = scroller;
  for (let at = findFirstShown(children, view.top); at < children.length; at += 1) {
    const element = children[at];
    const box = element.getBoundingClientRect();
    if (box.top >= view.bottom) return null;
    if (!(element instanceof HTMLElement) || element.dataset.spaceFrom !== undefined || element.matches(STICKY_SELECTOR)) continue;
    if (box.height > 0 && box.bottom > view.top) return { scroller, element, top: box.top };
  }
  return null;
}

/** 걷어도 되는 덩이를 먼 것부터 - 화면 둘레(위 · 아래 keep px)에 걸친 덩이, 꼭 그릴 줄이 든 덩이, 글쇠 포커스가 든 덩이(쓰던 입력을 잃지 않게), 잴 수 없는 덩이는 뺀다 */
function listFarPieces(scroller: HTMLElement, view: DOMRect, ranges: readonly RowRange[], total: number, pins: readonly number[], selectRow: RowWindowOptions["selectRow"]): RowPiece[] {
  const spaceTops = new Map<number, number>();
  for (const space of scroller.querySelectorAll<HTMLElement>(SPACE_SELECTOR)) spaceTops.set(Number(space.dataset.spaceFrom), space.getBoundingClientRect().top);
  const contentBottom = view.top - scroller.scrollTop + scroller.scrollHeight;
  const readTop = (row: number): number | null => {
    if (row >= total) return contentBottom;
    const spaceTop = spaceTops.get(row);
    if (spaceTop !== undefined) return spaceTop;
    const selector = selectRow(row);
    const element = selector === null ? null : scroller.querySelector(selector);
    return element === null ? null : element.getBoundingClientRect().top;
  };
  const keep = Math.max(PRELOAD_PX * 2, view.height);
  const focused = document.activeElement !== null && document.activeElement !== scroller && scroller.contains(document.activeElement) ? document.activeElement.getBoundingClientRect().top : null;
  const far: { piece: RowPiece; distance: number }[] = [];
  for (const piece of listPieces(ranges)) {
    if (pins.some((pin) => pin >= piece.start && pin < piece.end)) continue;
    const top = readTop(piece.start);
    const bottom = readTop(piece.end);
    if (top === null || bottom === null) continue;
    if (focused !== null && focused >= top && focused < bottom) continue;
    const distance = bottom < view.top - keep ? view.top - bottom : top > view.bottom + keep ? top - view.bottom : 0;
    if (distance > 0) far.push({ piece, distance });
  }
  return far.sort((a, b) => b.distance - a.distance).map(({ piece }) => piece);
}

/**
 * 그릴 줄 구간과 빈 칸의 차례(RowPlan). resetKey가 바뀌면(찾기 · 거름) 앞 한 묶음으로 돌아간다. scroller는 굴리는 칸 - 줄 · 빈 칸이 그 평평한 자식이어야 한다.
 * 재지 못하는 곳(시험의 jsdom - 칸 높이 0)에서는 넓히지도 걷지도 않는다: 앞 한 묶음과 꼭 그릴 줄 둘레만 그린다
 */
export function useRowWindow(total: number, resetKey: string, scroller: HTMLElement | null, options: RowWindowOptions): RowPlan {
  const [held, setHeld] = useState<{ key: string; ranges: readonly RowRange[] }>({ key: resetKey, ranges: START_RANGES });
  // 화면에 보이는 줄 하나의 열쇠 - 그 줄이 화면을 벗어날 때만 바뀐다(한 화면쯤 굴릴 때마다 한 번)
  const [holdKey, setHoldKey] = useState<string | null>(null);
  const holdRef = useRef<HTMLElement | null>(null);
  const pins = holdKey === null ? options.pins : [...options.pins, options.findRow(holdKey)];
  // 꼭 그릴 줄은 그리는 중에 더한다(이전 렌더의 값을 붙잡는 React 꼴) - 같은 커밋에 그 줄이 있어야 뒤따르는 굴림 · 포커스가 그 줄을 찾는다
  const ranges = pinRows(held.key === resetKey ? held.ranges : START_RANGES, pins, total);
  if (held.key !== resetKey || ranges !== held.ranges) setHeld({ key: resetKey, ranges });
  const plan = useMemo(() => planRows(ranges, total), [ranges, total]);
  const anchorRef = useRef<Anchor | null>(null);
  const lastTopRef = useRef<number | null>(null);

  /** 한 번 잰다 - 붙이거나 걷을 것이 있으면 구간을 바꾼다. 날아가는 중이라 건너뛰었으면 false(멎은 뒤 다시 잰다) */
  const step = useEffectEvent((): boolean => {
    if (scroller === null) return true;
    const view = scroller.getBoundingClientRect();
    if (view.height === 0) return true;
    // 한 프레임에 칸 높이보다 멀리 굴렀다 - 먼 곳으로 날아가는 중이다(먼 줄로 부드럽게 굴리기 · 굴림 막대 끌기). 지나가는 자리마다 줄을 붙이면 헛그리고,
    // 붙은 줄의 실제 높이만큼 목적지가 밀려 엉뚱한 곳에 멎는다. 멎은 뒤에 붙인다
    const lastTop = lastTopRef.current;
    lastTopRef.current = scroller.scrollTop;
    if (lastTop !== null && Math.abs(scroller.scrollTop - lastTop) > view.height) return false;
    // 붙든 줄이 화면을 벗어났으면 지금 보이는 줄로 바꾼다
    if (holdRef.current === null || !holdRef.current.isConnected || !isInView(holdRef.current, view)) {
      const hold = findHold(scroller, view, options.readHoldKey);
      holdRef.current = hold?.element ?? null;
      if ((hold?.key ?? null) !== holdKey) setHoldKey(hold?.key ?? null);
    }
    let next = ranges;
    for (const space of scroller.querySelectorAll<HTMLElement>(SPACE_SELECTOR)) {
      const box = space.getBoundingClientRect();
      if (box.bottom < view.top - PRELOAD_PX || box.top > view.bottom + PRELOAD_PX) continue;
      const from = Number(space.dataset.spaceFrom);
      const to = space.dataset.spaceTo === undefined ? null : Number(space.dataset.spaceTo);
      const isTopNear = box.top >= view.top - PRELOAD_PX;
      const isBottomNear = to !== null && box.bottom <= view.bottom + PRELOAD_PX;
      if (to === null || isTopNear) next = growDown(next, from);
      if (to !== null && isBottomNear) next = growUp(next, to);
      if (to !== null && !isTopNear && !isBottomNear) next = openAt(next, from + Math.floor((view.top - box.top) / options.rowHeight), from, to);
    }
    if (next === ranges) {
      const live = normalizeRanges(ranges, total);
      if (countRows(live) > WINDOW_CAP) {
        const trimmed = trimRows(live, listFarPieces(scroller, view, live, total, pins, options.selectRow));
        if (trimmed !== live) next = trimmed;
      }
    }
    if (next === ranges) return true;
    anchorRef.current = readAnchor(scroller, view);
    setHeld({ key: resetKey, ranges: next });
    return true;
  });

  // 구간이 바뀐 커밋 - 화면 맨 위 줄이 밀렸으면 그리기 전에 되돌린다
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (anchor === null || !anchor.element.isConnected) return;
    const moved = anchor.element.getBoundingClientRect().top - anchor.top;
    if (Math.abs(moved) < 1) return;
    anchor.scroller.scrollTop += moved;
    // 되돌린 굴림을 "날아가는 중"으로 읽지 않게 - 다음 재기가 한 박자 쉬지 않는다
    lastTopRef.current = anchor.scroller.scrollTop;
  }, [ranges]);

  // 굴림 · 칸 크기 · 구간이나 줄 수가 바뀐 뒤마다 rAF 한 번 - 붙인 뒤에도 빈 칸이 가까우면 다음 프레임에 한 묶음 더
  useEffect(() => {
    if (scroller === null) return;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (timer !== null) clearTimeout(timer);
        timer = step() ? null : setTimeout(schedule, SETTLE_MS);
      });
    };
    scroller.addEventListener("scroll", schedule, { passive: true });
    // 시험의 jsdom에는 ResizeObserver가 없다(브라우저는 모두 있다)
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(scroller);
    // 굴리지 않아도 빈 칸 · 끝 표지가 화면 둘레로 들어올 때(위쪽 줄을 접음 · 줄 높이 바꿈)
    const near = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(schedule, { root: scroller, rootMargin: `${PRELOAD_PX}px 0px` });
    for (const space of scroller.querySelectorAll(SPACE_SELECTOR)) near?.observe(space);
    schedule();
    return () => {
      scroller.removeEventListener("scroll", schedule);
      resize?.disconnect();
      near?.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
      if (timer !== null) clearTimeout(timer);
    };
  }, [scroller, ranges, total]);

  return plan;
}
