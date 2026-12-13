// 맡겨 두는 툴팁 - 아이콘 표시처럼 수천 개가 될 수 있는 것에 `Tooltip`을 하나씩 두지 않고, 감싼 영역 하나가 `data-tip`을 가진 요소의 툴팁을 띄운다.
// 모양·뜨는 시간·자리(위, 모자라면 아래)는 `Tooltip`과 같다(150ms, `.tip` - data-tip-delay="slow"면 600ms). 포인터를 올리거나 키보드 포커스가 가면 뜬다.
"use client";

import { useEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { placeAbove, placeBelow, placeBeside, type FloatingPos } from "@/components/ui/floating";
import { isBoxDragActive } from "@/lib/box-drag";

const SHOW_DELAY_MS = 150;
// data-tip-delay="slow" - 목록을 훑다 스치기만 해도 뜨면 시끄러운 줄(Tree의 "⋯ n hidden")은 머물 때만
const SLOW_DELAY_MS = 600;

interface DelegatedTip {
  /** 툴팁을 맡을 영역에 펼쳐 넣는 핸들러 */
  handlers: {
    onPointerOver: (event: PointerEvent<HTMLElement>) => void;
    onPointerOut: (event: PointerEvent<HTMLElement>) => void;
    onPointerDown: () => void;
    onFocus: (event: FocusEvent<HTMLElement>) => void;
    onBlur: () => void;
  };
  /** 영역 안 어디에든 그려 둔다(body로 나간다) */
  node: ReactNode;
}

/** data-tip-clip - 글이 잘렸을 때만 띄운다(Tree 줄 글 전체, 사용자 요청 2026-12-10). 줄 수 제한(line-clamp) · 한 줄 말줄임 모두 넘친 높이 · 폭으로 읽는다 */
function isTipWanted(host: HTMLElement): boolean {
  if (!host.hasAttribute("data-tip-clip")) return true;
  return host.scrollHeight > host.clientHeight + 1 || host.scrollWidth > host.clientWidth + 1;
}

/** 이벤트가 처음 닿은 요소에서 찾는다 - 그림자 뿌리(원본 종이) 안의 요소는 밖에서 target이 host로 바뀌어 오니 composedPath의 첫째로 */
function findHost(event: { target: EventTarget | null; nativeEvent: Event }): HTMLElement | null {
  const origin = event.nativeEvent.composedPath()[0] ?? event.target;
  return origin instanceof Element ? origin.closest<HTMLElement>("[data-tip]") : null;
}

export function useDelegatedTip(): DelegatedTip {
  const hostRef = useRef<HTMLElement | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  // data-tip-rows - 줄마다 한 줄로 말줄임하는 목록 툴팁(Tree "⋯ n hidden"의 숨은 문단)
  const [isRows, setIsRows] = useState(false);
  const [pos, setPos] = useState<FloatingPos | null>(null);

  useEffect(() => {
    if (label === null) return;
    const frame = requestAnimationFrame(() => {
      const host = hostRef.current;
      const tip = tipRef.current;
      if (host && tip) {
        // 기본은 위 - 아래에 두면 마우스 포인터가 글을 가린다. data-tip-side="right" - 목록 항목 옆(모자라면 왼쪽),
        // "below" - 다루는 글 바로 아래의 단추 줄(고른 박스의 단추 줄)이라 위로 띄우면 그 글을 덮는다(모자라면 위)
        const rect = host.getBoundingClientRect();
        const size = tip.getBoundingClientRect();
        const side = host.dataset.tipSide;
        setPos(side === "right" ? placeBeside(rect, size) : side === "below" ? placeBelow(rect, size, "center") : placeAbove(rect, size, "center"));
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [label]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  function hide() {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    hostRef.current = null;
    setLabel(null);
    setPos(null);
  }

  function show(host: HTMLElement | null) {
    if (isBoxDragActive()) return;
    if (host === hostRef.current) return;
    hide();
    if (!host) return;
    if (!isTipWanted(host)) return;
    hostRef.current = host;
    timerRef.current = window.setTimeout(() => {
      setIsRows(host.hasAttribute("data-tip-rows"));
      setLabel(host.dataset.tip ?? null);
    }, host.dataset.tipDelay === "slow" ? SLOW_DELAY_MS : SHOW_DELAY_MS);
  }

  return {
    handlers: {
      onPointerOver: (event) => show(findHost(event)),
      onPointerOut: (event) => {
        // 같은 요소 안에서 옮겨 간 것은 나간 것이 아니다
        if (hostRef.current && !(event.relatedTarget instanceof Node && hostRef.current.contains(event.relatedTarget))) hide();
      },
      onPointerDown: hide,
      onFocus: (event) => show(findHost(event)),
      onBlur: hide,
    },
    node:
      label !== null &&
      createPortal(
        <div ref={tipRef} role="tooltip" className="tip" data-rows={isRows ? "" : undefined} data-testid="paper-tip" style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: "hidden" }}>
          {label}
        </div>,
        document.body,
      ),
  };
}
