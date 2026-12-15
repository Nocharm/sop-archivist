// 배정 화면 오른쪽 칸의 탭과 Preview의 상태를 한곳에 - 고른 탭(Send · Preview), 보기(위아래 · As-is만 · To-be만), 서는 자리(탭 · 떠 있는 창 · 2240px부터 옆 칸),
// 처음 보일 때 붙이기(숨긴 칸에서는 원본의 쪽 나누기가 잴 것이 없다). 판정은 lib/preview-model.ts, 기억은 lib/preview-layout.ts · lib/assign-layout.ts(접힘).
// 원본 그리개는 늘 한 자리에만 붙는다 - 화면(assign-board)은 dock이 가리키는 한 곳에만 Preview를 그리고, 자리를 옮기면 그려 둔 원본을 옮겨 붙인다(lib/use-original-render.ts keptRenders).
"use client";

import { useEffect, useState } from "react";

import { readAssignLayout, setRightFolded, useAssignLayout } from "@/lib/assign-layout";
import { readPreviewLayout, setPreviewDock, setPreviewFloat, usePreviewLayout } from "@/lib/preview-layout";
import {
  canDockSide,
  clampFloatRect,
  cyclePreviewMode,
  isPreviewShown,
  placeFloatStart,
  readShownDock,
  readShownTab,
  type FloatRect,
  type PreviewDock,
  type PreviewMode,
  type RightTab,
} from "@/lib/preview-model";
import { useWindowSize } from "@/lib/use-window-size";
import { getWidthStage } from "@/lib/width-stage";

export interface AssignPreview {
  /** 오른쪽 칸이 보일 탭 - Preview가 떠 있거나 옆 칸이면 Send */
  tab: RightTab;
  mode: PreviewMode;
  /** 지금 서는 자리(옆 칸을 골랐어도 2240px 아래면 tab) */
  dock: PreviewDock;
  /** 창이 옆 칸을 둘 만큼 넓다(2240px부터) */
  canSide: boolean;
  /** 좁은 단계(1280px 아래) - 오른쪽 칸(약 330px) 탭 줄에 보기 고르기를 세우지 않는다(판 머리 ⤢ · O로 바꾼다) */
  isNarrow: boolean;
  /** 한 번이라도 보였다 - 그 뒤로는 붙여 둔다(탭에서는 숨겨서) */
  isMounted: boolean;
  /** As-is 판의 몫 */
  split: number;
  /** 떠 있는 창의 자리 · 크기 - 창 안으로 맞춘 값 */
  float: FloatRect;
  openTab: (tab: RightTab) => void;
  /** O - 오른쪽 칸의 Preview 탭을 보는 중이면 앞 탭(Send · Batch)으로, 아니면 Preview 탭을 연다(접힌 칸은 편다). 떠 있거나 옆 칸이면 이미 보여 그대로 */
  pressPreviewKey: () => void;
  /** Shift+O - 보이면 보기를 바꾸고(위아래 → As-is만 → To-be만), 아니면 Preview 탭을 연다 */
  pressPreviewModeKey: () => void;
  /** Tree 줄 두 번 누르기 - 그 문서만 크게(D30). 오른쪽 칸의 Preview 탭을 이미 보는 중이면 Send로 돌아간다(사용자 요청 2026-12-16). 떠 있거나 옆 칸이면 Send가 함께 보여 보기만 바꾼다 */
  pressRowTwice: (side: "asis" | "tobe") => void;
  /** Preview가 지금 화면에 보인다(탭이면 펼친 칸의 Preview 탭, 떠 있거나 옆 칸이면 늘) */
  isShown: boolean;
  /** 줄의 "Show in Preview" 표지 - 그 판이 보이게(다른 판만 보는 중이면 위아래로) 하고, 보이지 않으면 Preview 탭을 연다(접힌 칸은 편다). 보기를 돌리지 않는다 */
  reveal: (side: "asis" | "tobe") => void;
  setMode: (mode: PreviewMode) => void;
  /** ⧉ - 떠 있으면 탭으로, 아니면 띄운다(오른쪽 칸은 Send) */
  toggleFloat: () => void;
  /** ▥ - 옆 칸이면 탭으로, 아니면 옆 칸(2240px부터) */
  toggleSide: () => void;
  /** 떠 있는 창의 × - Preview를 닫는다(오른쪽 칸은 Send 그대로) */
  closeFloat: () => void;
}

/** 글쇠 · 두 번 누르기로 연 Preview는 접힌 칸에서 보이지 않는다 - 칸을 편다 */
function unfoldRight(): void {
  if (readAssignLayout().rightFolded) setRightFolded(false);
}

/** 처음 띄울 때의 자리 - 배정 화면과 오른쪽 칸을 그 자리에서 잰다(이벤트 처리기에서만 부른다) */
function measureFloatStart(view: { w: number; h: number }): FloatRect {
  const board = document.querySelector('[data-testid="assign-board"]')?.getBoundingClientRect();
  const panel = document.querySelector('[data-testid="assign-panel"]')?.getBoundingClientRect();
  return placeFloatStart(board ?? { left: 0, top: 0, width: 0, height: 0 }, panel?.left ?? 0, view);
}

/** startTab - 주소가 부른 탭. Send가 아니면 접어 둔 오른쪽 칸을 편다 */
export function useAssignPreview(startTab: RightTab = "send"): AssignPreview {
  useEffect(() => {
    if (startTab !== "send") unfoldRight();
  }, [startTab]);
  const [rawTab, setRawTab] = useState<RightTab>(startTab);
  // Preview 탭을 열기 전의 탭 - O를 다시 누르면 돌아간다(사용자 요청 2026-12-07)
  const [backTab, setBackTab] = useState<RightTab>("send");
  const [mode, setMode] = useState<PreviewMode>("split");
  const [isMounted, setMounted] = useState(false);
  const layout = usePreviewLayout();
  const view = useWindowSize();
  const isFolded = useAssignLayout().rightFolded;
  const dock = readShownDock(layout.dock, view.w);
  const tab = readShownTab(rawTab, dock);
  const isShown = isPreviewShown(dock, tab, isFolded);

  /** 탭을 바꾼다 - Preview로 들어갈 때 보이던 탭을 기억한다 */
  function setTab(next: RightTab) {
    if (next === "preview" && tab !== "preview") setBackTab(tab);
    setRawTab(next);
  }
  // 렌더 중 상태 맞추기 - 처음 보이는 그림에서 붙인다
  if (isShown && !isMounted) setMounted(true);

  function openTab(next: RightTab) {
    // 떠 있는 Preview의 탭을 누르면 탭으로 돌아온다(시안 3-5 - 떠 있는 동안 탭 아이콘에 ⧉ 표시)
    if (next === "preview" && readPreviewLayout().dock === "float") setPreviewDock("tab");
    setTab(next);
  }

  return {
    tab,
    mode,
    dock,
    canSide: canDockSide(view.w),
    isNarrow: getWidthStage(view.w) === "narrow",
    isMounted,
    split: layout.split,
    float: clampFloatRect(layout.float ?? placeFloatStart({ left: 0, top: 0, width: 0, height: 0 }, 0, view), view),
    openTab,
    pressPreviewKey() {
      if (dock === "tab" && isShown) {
        setTab(backTab);
        return;
      }
      if (isShown) return;
      openTab("preview");
      unfoldRight();
    },
    pressPreviewModeKey() {
      if (isShown) {
        setMode(cyclePreviewMode);
        return;
      }
      openTab("preview");
      unfoldRight();
    },
    isShown,
    reveal(side) {
      if (mode !== "split" && mode !== side) setMode("split");
      if (isShown) return;
      openTab("preview");
      unfoldRight();
    },
    pressRowTwice(side) {
      if (dock === "tab" && isShown) {
        setTab("send");
        return;
      }
      setMode(side);
      if (dock !== "tab") return;
      setTab("preview");
      unfoldRight();
    },
    setMode,
    toggleFloat() {
      if (dock === "float") {
        setPreviewDock("tab");
        setTab("preview");
        unfoldRight();
        return;
      }
      if (layout.float === null) setPreviewFloat(measureFloatStart(view));
      setPreviewDock("float");
      setTab("send");
    },
    toggleSide() {
      if (dock === "side") {
        setPreviewDock("tab");
        setTab("preview");
        unfoldRight(); // 접힌 칸으로 돌아오면 Preview가 보이지 않는다
        return;
      }
      if (!canDockSide(view.w)) return;
      setPreviewDock("side");
      setTab("send");
    },
    closeFloat() {
      setPreviewDock("tab");
      setTab("send");
    },
  };
}
