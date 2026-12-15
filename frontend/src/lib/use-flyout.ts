// 단추 바로 아래에 붙는 플라이아웃의 자리와 글쇠 - 오른쪽 끝을 맞춰 아래로, 자리가 모자라면 위로 연다(ui/floating placeFlyout). 열 때 정한 쪽을 끝까지 지킨다
// (AI 글이 와서 길어져도 뛰지 않는다 - 높이 상한이 그 쪽의 자리라 안에서 굴린다). 단추가 안 보이면 먼저 굴려 보이고, 연 뒤 단추가 굴러 나가도 상자는 화면 안에 남는다. Esc · 밖 누르기로 닫고 초점은 연 단추로 돌린다(고른 뒤에는 돌리지 않는다 - J가 바로 듣게).
// 1~9는 그 번호의 항목을 누르고, ↑ ↓는 항목 사이를 옮긴다(항목이 없으면 몸을 굴린다). 그 밖의 글쇠는 화면이 받는다.
"use client";

import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";

import { isTopEscLayer, placeFlyout, popEscLayer, pushEscLayer, type FlyoutPos } from "@/components/ui/floating";
import { isTypingTarget } from "./assign-keys";

const SCROLL_STEP = 60; // ↑ ↓ 한 번에 굴리는 높이(px)

export interface FlyoutControl {
  ref: RefObject<HTMLDivElement | null>;
  /** 아직 재지 않았으면 null - 그동안 보이지 않게 그린다 */
  pos: FlyoutPos | null;
  /** 닫힐 때 초점을 단추로 돌리지 않는다 - 항목을 골라 닫을 때 */
  skipRestore: () => void;
}

/** anchor는 붙을 단추의 data-fly 값 */
export function useFlyout(anchor: string, width: number, onClose: () => void): FlyoutControl {
  const ref = useRef<HTMLDivElement>(null);
  const restores = useRef(true);
  const [pos, setPos] = useState<FlyoutPos | null>(null);
  const requestClose = useEffectEvent(() => onClose());

  useEffect(() => {
    const findAnchor = () => document.querySelector<HTMLElement>(`[data-fly="${anchor}"]`);
    const layer = pushEscLayer();
    restores.current = true;
    let side: FlyoutPos["side"] | undefined;
    const place = () => {
      const button = findAnchor();
      if (button === null) return;
      const next = placeFlyout(button.getBoundingClientRect(), width, side);
      side = next.side;
      setPos(next);
    };
    const frame = requestAnimationFrame(() => {
      // 글쇠로 열면 단추가 굴림 칸 밖에 있을 수 있다 - 이미 보이면 그대로다
      findAnchor()?.scrollIntoView({ block: "nearest" });
      place();
      ref.current?.focus({ preventScroll: true });
    });
    const handleScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !ref.current?.contains(event.target)) place();
    };
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || findAnchor()?.contains(target)) return;
      // 플라이아웃 위에 뜬 창(다시 하기 창 등 Modal isOverPopovers) 안의 누르기는 바깥이 아니다 - 닫으면 그 창이 고친 결과를 볼 곳이 없어졌다
      if (target instanceof Element && target.closest("[data-over-popovers]") !== null) return;
      requestClose();
    };
    const handleKey = (event: KeyboardEvent) => {
      const box = ref.current;
      if (box === null || !isTopEscLayer(layer)) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        requestClose();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
      if (/^[1-9]$/.test(event.key)) {
        // 번호가 없는 글쇠도 여기서 거둔다 - 플라이아웃이 열린 동안 추천 1 · 2 · 3이 눌리지 않게
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) box.querySelector<HTMLElement>(`[data-fly-n="${event.key}"]`)?.click();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const items = Array.from(box.querySelectorAll<HTMLElement>("[data-fly-item]"));
        if (items.length === 0) {
          box.querySelector("[data-fly-body]")?.scrollBy({ top: delta * SCROLL_STEP });
          return;
        }
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = index < 0 ? (delta > 0 ? 0 : items.length - 1) : (index + delta + items.length) % items.length;
        items[next].focus();
        return;
      }
      // Enter · Space가 뒤 화면의 보내기 · 바닥 시트로 새지 않게 - 안의 단추에 초점이 있으면 그 단추의 것이다
      if (event.key === "Enter" || event.key === " ") {
        event.stopPropagation();
        if (!(event.target instanceof HTMLElement) || event.target.closest("button, a") === null) event.preventDefault();
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(frame);
      popEscLayer(layer);
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", place);
      const active = document.activeElement;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- 닫히는 순간의 상자와 깃발을 읽어야 한다(열 때의 값이 아니다)
      if (restores.current && (active === null || active === document.body || ref.current?.contains(active))) findAnchor()?.focus({ preventScroll: true });
    };
  }, [anchor, width]);

  return {
    ref,
    pos,
    skipRestore: () => {
      restores.current = false;
    },
  };
}
