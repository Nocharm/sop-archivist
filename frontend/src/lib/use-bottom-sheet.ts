// 배정 화면 바닥 시트(D23)의 글쇠를 받는 훅 - Space 누르고 있기 · 탁 · M · Esc를 창에서 먼저(capture) 받아 상태 기계(lib/bottom-sheet-model.ts)를 굴린다.
// Space는 keyup까지 봐야 길게/짧게를 가른다 - 배정 화면의 글쇠 처리(useKeyHandler, keydown만)보다 먼저 받아 기본 동작을 막으면 그쪽은 건너뛴다(defaultPrevented).
// 창(aria-modal) · 메뉴가 떠 있거나 글을 치는 칸이면 손대지 않는다. 키보드로 간 단추 위의 Space는 그 단추의 것이다.
// useSheetInset은 시트가 덮는 높이를 배정 화면에 실어 두 Tree가 그만큼 아래를 비우게 한다.
"use client";

import { useEffect, useEffectEvent, useState, type RefObject } from "react";

import { hasKeyboardFocus, isTypingTarget } from "./assign-keys";
import { findSheetKey, isSheetOpen, isSpaceHeld, SHEET_CLOSED, stepSheet, type SheetEvent, type SheetState } from "./bottom-sheet-model";

// 배정 화면 글쇠 처리와 같은 층 판정 - 창이나 메뉴(결과 표의 Step 창 .stw까지)가 떠 있으면 글쇠는 그 층의 것이다
const LAYER_SELECTOR = '[aria-modal="true"], .menu, .stw';

// 칸 아래 펼친 영문 - Esc는 시트보다 이것이 먼저 접힌다(다른 글쇠는 시트의 것 그대로)
const FOLD_FIRST_SELECTOR = ".sv-en-box";

function isLayerOpen(): boolean {
  return document.querySelector(LAYER_SELECTOR) !== null;
}

/** 화면의 글쇠로 받을 자리인가 - Space면 마우스로 누른 뒤 포커스만 남은 단추에서 포커스를 뗀다(keyup이 그 단추를 누르지 않게) */
function acceptSheetKey(event: KeyboardEvent, isSpace: boolean): boolean {
  if (isTypingTarget(event.target) || isLayerOpen()) return false;
  if (!isSpace) return true;
  const control = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("button, a, [role=combobox]") : null;
  if (control !== null && hasKeyboardFocus(control)) return false;
  control?.blur();
  return true;
}

/**
 * 시트가 덮는 높이(px)를 배정 화면(.asg-board)의 --bsh-h로 싣는다 - 두 Tree 본문이 그만큼 아래 여백 · scroll-padding을 두어(styles/bottom-sheet.css)
 * 커서 줄이 시트 밑에 가려지지 않고 마지막 줄도 시트 위로 올라온다. ratio가 null(닫힘)이면 지운다. 창 크기가 바뀌면 다시 잰다
 */
export function useSheetInset(sheetRef: RefObject<HTMLElement | null>, ratio: number | null): void {
  useEffect(() => {
    const host = sheetRef.current?.closest<HTMLElement>(".asg-board");
    if (!host || ratio === null) return;
    const apply = () => host.style.setProperty("--bsh-h", `${Math.round(host.clientHeight * ratio)}px`);
    apply();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(apply);
    observer?.observe(host);
    return () => {
      observer?.disconnect();
      host.style.removeProperty("--bsh-h");
    };
  }, [sheetRef, ratio]);
}

export interface BottomSheetControl {
  sheet: SheetState;
  dispatch: (event: SheetEvent) => void;
}

/** isSpaceTaken - Space가 다른 판의 것인가(New 탭의 남은 것에서는 체크다). 누른 때에 읽는다 */
export function useBottomSheet(isSpaceTaken = false): BottomSheetControl {
  const [sheet, setSheet] = useState<SheetState>(SHEET_CLOSED);
  const dispatch = (event: SheetEvent) => setSheet((previous) => stepSheet(previous, event));

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      // 열어 둔 시트의 Esc는 시트만 닫는다
      if (!isSheetOpen(sheet) || isTypingTarget(event.target) || isLayerOpen() || document.querySelector(FOLD_FIRST_SELECTOR) !== null) return;
      event.preventDefault();
      event.stopPropagation();
      dispatch({ type: "escape" });
      return;
    }
    const key = findSheetKey(event);
    if (key === null) return;
    // 누르는 동안의 키 반복은 받지 않고 쪽 내리기만 막는다
    if (key === "space" && isSpaceHeld(sheet)) {
      event.preventDefault();
      return;
    }
    if (key === "space" && isSpaceTaken) return;
    if (!acceptSheetKey(event, key === "space")) return;
    event.preventDefault();
    if (event.repeat) return;
    dispatch(key === "space" ? { type: "space_down", at: event.timeStamp } : { type: key });
  });

  const handleKeyUp = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== " " || !isSpaceHeld(sheet)) return;
    event.preventDefault();
    dispatch({ type: "space_up", at: event.timeStamp });
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event);
    const onKeyUp = (event: KeyboardEvent) => handleKeyUp(event);
    // 창 밖으로 포커스가 가면 keyup이 오지 않는다
    const onBlur = () => setSheet((previous) => stepSheet(previous, { type: "blur" }));
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  return { sheet, dispatch };
}
