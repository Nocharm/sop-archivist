// 단추 바로 아래에 붙는 플라이아웃 상자 - 머리(이름 · 한 줄 안내 · 덧붙이는 것)와 아래 단추 줄은 늘 보이고 가운데만 굴린다. 자리 · 닫기 · 글쇠(1~9 · ↑ ↓ · Esc)는
// lib/use-flyout.ts. 붙을 단추는 data-fly 값으로 찾는다 - 글쇠로 열어도 같은 자리에 뜬다. 안에서 번호로 누를 항목에는 data-fly-item · data-fly-n을 단다.
"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { useFlyout } from "@/lib/use-flyout";

const WIDTH = 420; // 기본 폭(px) - 늘리면 오른쪽 칸을 넘어 나무를 더 덮는다

interface FlyoutProps {
  /** 붙을 단추의 data-fly 값 */
  anchor: string;
  title: string;
  /** 이름 옆의 흐린 한 줄 */
  hint?: string;
  /** 머리 오른쪽 끝(언어 바꾸기 등) */
  headEnd?: ReactNode;
  footer?: ReactNode;
  /** 폭(px) - 긴 글을 고르는 목록만 넓힌다 */
  width?: number;
  onClose: () => void;
  testId: string;
  /** 본문을 그린다 - skipRestore는 항목을 골라 닫을 때 초점을 단추로 돌리지 않게 */
  children: (control: { skipRestore: () => void }) => ReactNode;
}

export function Flyout({ anchor, title, hint, headEnd, footer, width = WIDTH, onClose, testId, children }: FlyoutProps) {
  const { ref, pos, skipRestore } = useFlyout(anchor, width, onClose);
  const style = pos === null ? { visibility: "hidden" as const, width } : { left: pos.left, width: pos.width, maxHeight: pos.maxHeight, ...(pos.side === "below" ? { top: pos.offset } : { bottom: pos.offset }) };
  return createPortal(
    <div ref={ref} role="dialog" aria-label={title} tabIndex={-1} className="fly" data-side={pos?.side} data-testid={testId} style={style}>
      <header className="fly-head">
        <b>{title}</b>
        {hint !== undefined && <span className="fly-hint">{hint}</span>}
        {headEnd}
      </header>
      <div className="fly-body" data-fly-body="">
        {children({ skipRestore })}
      </div>
      {footer !== undefined && <footer className="fly-foot">{footer}</footer>}
    </div>,
    document.body,
  );
}
