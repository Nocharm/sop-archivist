// 결과 표의 입력 칸이 옮겨 가는 움직임(사용자 결정 2026-12-30) - 떠나기 전에 상자와 표의 굴림 자리를 재 두고(depart), 새 칸이 붙으면 거기서부터 미끄러지게 한다(arrive).
// 새 칸은 붙는 순간 제 크기 · 제 굴림 자리에 가 있다(포커스 · 아래 단추까지 보이기) - 그 자리를 목표로 읽고 되돌려 놓은 뒤 프레임마다 옮긴다. 글은 처음부터 칠 수 있다.
// 자리 셈은 lib/cell-glide.ts. 움직임 줄이기 설정이면 바로 선다.
"use client";

import { useCallback, useRef } from "react";

import { planGlideFrame, readGlideMs, type GlideBox, type GlideInput } from "@/lib/cell-glide";
import { isReducedMotion } from "@/lib/use-advance-motion";

interface Departure {
  frame: HTMLElement;
  top: number;
  left: number;
  box: GlideBox | null;
}

export interface CellGlide {
  /** 칸을 열기 바로 전에 - 상태를 바꾸기 전이라 떠나는 상자가 아직 있다 */
  depart: () => void;
  /** 새 입력 칸(.sv-ed)의 ref - 늘 같은 함수라 칸마다 한 번만 돈다 */
  arrive: (editor: HTMLElement | null) => (() => void) | undefined;
}

const SCROLL_SLACK_PX = 2; // 브라우저가 굴림 자리를 반올림한다 - 이보다 벗어났으면 사람이나 다른 굴림이다

function measure(element: Element, frame: HTMLElement): GlideBox {
  const box = element.getBoundingClientRect();
  const view = frame.getBoundingClientRect();
  return { x: box.left - view.left + frame.scrollLeft, y: box.top - view.top + frame.scrollTop, w: box.width, h: box.height };
}

/** 빈 칸의 점 - 표의 점에서 상자 안의 점으로. 쓴 칸이면 null */
function measureDot(editor: HTMLElement, frame: HTMLElement): GlideInput["dot"] {
  const cell = editor.closest("td");
  const mark = cell?.querySelector(":scope > .sv-todo");
  const dot = editor.querySelector(".sv-ed-todo");
  if (!cell || !mark || !dot) return null;
  return { from: measure(mark, frame), to: measure(dot, frame), foldedHeight: Math.max(22, Math.min(cell.clientHeight, 36)) };
}

export function useCellGlide(): CellGlide {
  const departure = useRef<Departure | null>(null);

  const depart = useCallback(() => {
    const frame = document.querySelector("td[data-edit]")?.closest<HTMLElement>(".sv-frame") ?? null;
    if (frame === null) return;
    const box = frame.querySelector(".sv-ed-box");
    departure.current = { frame, top: frame.scrollTop, left: frame.scrollLeft, box: box === null ? null : measure(box, frame) };
  }, []);

  const arrive = useCallback((editor: HTMLElement | null) => {
    if (editor === null) return; // 앞 칸이 떼인 것 - 떠난 자리는 이어서 붙는 새 칸이 읽는다
    const left = departure.current; // 첫 프레임에 지운다 - 개발 모드(StrictMode)는 ref를 붙였다 떼고 다시 붙인다
    const frame = editor.closest<HTMLElement>(".sv-frame");
    const box = editor.querySelector<HTMLElement>(".sv-ed-box");
    if (frame === null || box === null || isReducedMotion()) {
      departure.current = null;
      return;
    }
    const start = left?.frame === frame ? left : null;
    const input: GlideInput = { from: start?.box ?? null, to: measure(box, frame), dot: measureDot(editor, frame) };
    const goal = { top: frame.scrollTop, left: frame.scrollLeft };
    const origin = start ?? goal;
    if (input.to.w === 0 || (input.from === null && input.dot === null && origin.top === goal.top && origin.left === goal.left)) {
      departure.current = null;
      return;
    }

    const area = box.querySelector<HTMLElement>(".sv-ed-area");
    const dot = box.querySelector<HTMLElement>(".sv-ed-todo");
    const panel = editor.querySelector<HTMLElement>(".sv-ed-panel");
    const totalMs = readGlideMs(input);
    let isScrolling = origin.top !== goal.top || origin.left !== goal.left;
    let last: { top: number; left: number } | null = null;
    let startedAt: number | null = null;
    let handle = 0;

    const paint = (ms: number) => {
      const now = planGlideFrame(input, ms);
      if (isScrolling) {
        frame.scrollTop = origin.top + (goal.top - origin.top) * now.scroll;
        frame.scrollLeft = origin.left + (goal.left - origin.left) * now.scroll;
      }
      editor.style.transform = `translate(${now.dx}px, ${now.dy}px)`;
      box.style.width = `${now.w}px`;
      box.style.height = `${now.h}px`;
      box.style.marginRight = `${input.to.w - now.w}px`; // 오른쪽에 붙는 상자라 왼쪽 끝을 제자리에 둔다
      if (area !== null) area.style.opacity = String(now.text);
      if (panel !== null) panel.style.opacity = String(now.panel);
      if (dot !== null && now.dot !== null) {
        dot.style.left = `${now.dot.x}px`;
        dot.style.top = `${now.dot.y}px`;
      }
    };
    const finish = () => {
      cancelAnimationFrame(handle);
      delete editor.dataset.gliding;
      editor.style.transform = "";
      for (const name of ["width", "height", "margin-right"]) box.style.removeProperty(name);
      if (area !== null) for (const name of ["opacity", "flex", "width"]) area.style.removeProperty(name);
      if (panel !== null) panel.style.opacity = "";
      if (dot !== null) for (const name of ["left", "top"]) dot.style.removeProperty(name);
    };
    const step = (time: number) => {
      if (startedAt === null) departure.current = null;
      startedAt ??= time;
      // 첫 프레임에는 보지 않는다 - 바닥 시트가 고른 행을 따라 굴린 것(use-scroll-into-view)이 그 앞에 온다
      if (last !== null && (Math.abs(frame.scrollTop - last.top) > SCROLL_SLACK_PX || Math.abs(frame.scrollLeft - last.left) > SCROLL_SLACK_PX)) isScrolling = false;
      const ms = time - startedAt;
      paint(Math.min(ms, totalMs));
      if (ms >= totalMs) {
        finish();
        return;
      }
      last = { top: frame.scrollTop, left: frame.scrollLeft };
      handle = requestAnimationFrame(step);
    };

    editor.dataset.gliding = "";
    // 글은 다 펼친 폭으로 미리 놓는다 - 상자가 넓어지는 동안 줄이 다시 꺾이지 않게
    if (area !== null) {
      area.style.flex = "none";
      area.style.width = `${input.to.w}px`;
    }
    paint(0);
    handle = requestAnimationFrame(step);
    return () => {
      // 한 프레임도 가기 전에 떼였다 - 다시 붙을 때 목표를 읽을 수 있게 굴림을 되돌린다
      if (startedAt === null && isScrolling) frame.scrollTo({ top: goal.top, left: goal.left, behavior: "instant" });
      finish();
    };
  }, []);

  return { depart, arrive };
}
