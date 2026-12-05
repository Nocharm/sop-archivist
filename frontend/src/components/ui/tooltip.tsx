// 툴팁 - 150ms 뒤에 뜨고 네이티브 title을 쓰지 않는다. 비활성 버튼의 이유도 이것으로 보인다(감싼 span이 포인터를 받는다).
// 기본은 위(자리가 모자라면 아래) - 아래에 두면 마우스 포인터가 글을 가린다. 세로 레일의 단추는 side="left" · "right"로 화면 안쪽 옆에 연다.
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { placeAbove, placeBeside, type FloatingPos } from "@/components/ui/floating";
import { isBoxDragActive } from "@/lib/box-drag";

const SHOW_DELAY_MS = 150;

interface TooltipProps {
  label: string;
  children: ReactNode;
  align?: "start" | "end" | "center";
  /** 감싼 단추가 연 층(목록)이 떠 있는 동안처럼 툴팁이 그 층을 가릴 때 끈다 */
  suppressed?: boolean;
  /** 감싼 것이 줄 안에서 폭으로 줄어든다(가운데를 줄이는 파일 이름) - 기본은 줄지 않는다 */
  shrinks?: boolean;
  /** 감싼 것 안의 `data-clip` 글이 숨었거나(좁은 머리에서 아이콘 · 수만 남은 칩) 잘렸을 때만 띄운다 - 다 보이면 같은 말을 또 띄우지 않는다 */
  whenClipped?: boolean;
  /** 뜨는 쪽 - left · right는 감싼 것의 옆(세로 레일의 아이콘 단추: 화면 오른쪽 끝의 레일은 left, 왼쪽 끝의 레일은 right) */
  side?: "top" | "left" | "right";
}

/** `data-clip` 글이 그려지지 않았거나(display: none) 말줄임으로 잘렸나 */
function hasClippedText(host: HTMLElement | null): boolean {
  if (!host) return false;
  return [...host.querySelectorAll<HTMLElement>("[data-clip]")].some((el) => el.getClientRects().length === 0 || el.scrollWidth > el.clientWidth);
}

export function Tooltip({ label, children, align = "center", suppressed = false, shrinks = false, whenClipped = false, side = "top" }: TooltipProps) {
  const hostRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<FloatingPos | null>(null);

  // 끈 동안은 그려지지 않아 잴 것이 없다 - 다시 켜지면(열린 채로) 그때 잰다
  useEffect(() => {
    if (!open || suppressed) return;
    const frame = requestAnimationFrame(() => {
      const host = hostRef.current;
      const tip = tipRef.current;
      if (!host || !tip) return;
      const anchor = host.getBoundingClientRect();
      setPos(side === "top" ? placeAbove(anchor, tip.getBoundingClientRect(), align) : placeBeside(anchor, tip.getBoundingClientRect(), side));
    });
    return () => cancelAnimationFrame(frame);
  }, [open, align, suppressed, side]);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  function show() {
    if (isBoxDragActive()) return;
    if (whenClipped && !hasClippedText(hostRef.current)) return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setOpen(true), SHOW_DELAY_MS);
  }

  function hide() {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setOpen(false);
    setPos(null);
  }

  return (
    <span
      ref={hostRef}
      className={shrinks ? "inline-flex min-w-0" : "inline-flex shrink-0"}
      onPointerEnter={show}
      onPointerLeave={hide}
      onFocus={show}
      onBlur={hide}
      onPointerDown={hide}
    >
      {children}
      {open &&
        !suppressed &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            className="tip"
            style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: "hidden" }}
          >
            {label}
          </div>,
          document.body,
        )}
    </span>
  );
}
