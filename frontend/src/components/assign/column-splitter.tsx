// 배정 화면의 Trees와 오른쪽 칸 사이 경계(7px) - 끌어 오른쪽 칸 폭을 정한다(360~720px, 이 브라우저에 남는다 - lib/assign-layout.ts). 두 번 누르면 기본 비율로.
// 끄는 동안은 칸 틀의 변수(--asg-right-w)만 고쳐 화면을 다시 그리지 않고, 놓을 때 저장한다. 실제 폭은 CSS가 Trees 최소 폭 안에서 다시 막는다(styles/assign.css .asg-cols).
// 그 변수는 칸 틀이 data-sized일 때만 읽힌다 - 저장된 폭이 없으면(처음 · 기본으로 되돌린 뒤) 끌기 시작 때 잰 폭으로 data-sized를 걸어야 경계가 포인터를 따라온다.
"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";

import { RIGHT_WIDTH_MAX, RIGHT_WIDTH_MIN, RIGHT_WIDTH_STEP, clampRightWidth, setRightWidth } from "@/lib/assign-layout";
import { useI18n } from "@/lib/i18n";

interface Drag {
  startX: number;
  startWidth: number;
  /** 지금 폭 - 움직이기 전에는 null(그냥 누른 것은 저장하지 않는다) */
  width: number | null;
  /** 끌기 전에 칸 틀이 이미 정한 폭(data-sized)이었나 - 아니었으면 움직이지 않고 놓을 때 기본 비율로 되돌린다 */
  wasSized: boolean;
}

/** 경계 바로 오른쪽 칸의 지금 폭 - 기본 비율로 서 있을 때는 저장값이 없어 잰다 */
function measureRightWidth(splitter: HTMLElement): number {
  return splitter.nextElementSibling?.getBoundingClientRect().width ?? RIGHT_WIDTH_MIN;
}

export function ColumnSplitter({ width }: { width: number | null }) {
  const { t } = useI18n();
  const dragRef = useRef<Drag | null>(null);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const cols = event.currentTarget.parentElement;
    const startWidth = measureRightWidth(event.currentTarget);
    dragRef.current = { startX: event.clientX, startWidth, width: null, wasSized: cols?.hasAttribute("data-sized") === true };
    // 기본 비율로 서 있던 칸 틀도 끄는 동안은 변수의 폭을 따른다(잰 폭이라 누르는 순간에는 움직이지 않는다)
    if (cols && !dragRef.current.wasSized) {
      cols.style.setProperty("--asg-right-w", `${startWidth}px`);
      cols.setAttribute("data-sized", "");
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.dragging = "";
    // 끄는 동안 옆 칸의 글이 긁히지 않게
    event.preventDefault();
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (drag === null) return;
    // 경계를 왼쪽으로 끌면 오른쪽 칸이 넓어진다
    drag.width = clampRightWidth(drag.startWidth + drag.startX - event.clientX);
    event.currentTarget.parentElement?.style.setProperty("--asg-right-w", `${drag.width}px`);
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (drag === null) return;
    dragRef.current = null;
    delete event.currentTarget.dataset.dragging;
    if (drag.width !== null) {
      setRightWidth(drag.width);
      return;
    }
    // 움직이지 않고 놓았다 - 끌기 시작 때 건 것을 걷어 기본 비율로 돌아간다(저장하지 않는다)
    const cols = event.currentTarget.parentElement;
    if (cols && !drag.wasSized) {
      cols.removeAttribute("data-sized");
      cols.style.removeProperty("--asg-right-w");
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Enter") return;
    // 화면의 글쇠(← · → 줄 여닫기, Enter 보내기)로 넘어가지 않게 - 경계에 초점이 있을 때는 경계의 것이다
    event.preventDefault();
    if (event.key === "Enter") setRightWidth(null);
    else setRightWidth(measureRightWidth(event.currentTarget) + (event.key === "ArrowLeft" ? RIGHT_WIDTH_STEP : -RIGHT_WIDTH_STEP));
  }

  return (
    <div
      className="asg-split"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("assign.split.label")}
      aria-valuemin={RIGHT_WIDTH_MIN}
      aria-valuemax={RIGHT_WIDTH_MAX}
      aria-valuenow={width ?? undefined}
      tabIndex={0}
      data-testid="assign-split"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onDoubleClick={() => setRightWidth(null)}
      onKeyDown={handleKeyDown}
    />
  );
}
