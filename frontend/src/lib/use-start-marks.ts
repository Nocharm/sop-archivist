// 고른 줄마다 새 문단(메뉴)에 올린 동안 새 문단이 시작할 줄 위에 선과 번호를 띄운다 - 누르기 전에 어디서 나뉘는지 보이게(사용자 결정 2026-12-29).
// Tree를 다시 그리지 않게 그려진 줄에 data-cut만 달고(모양은 assign.css), 벗어나거나 메뉴가 닫히면 뗀다.
import { useEffect, useState } from "react";

import type { TFunc } from "@/lib/api-errors";

/** 표시할 줄을 바꾸는 함수 - anchor는 메뉴를 연 자리(그 Tree 안에서만 찾는다) */
export function useStartMarks(anchor: HTMLElement, t: TFunc): (lineIds: readonly number[]) => void {
  const [starts, setStarts] = useState<readonly number[]>([]);
  useEffect(() => {
    const list = anchor.closest("[data-fold-motion]");
    const rows = starts.map((id) => list?.querySelector(`[data-line-id="${id}"]`) ?? null);
    rows.forEach((row, index) => row?.setAttribute("data-cut", t("assign.para.newTag", { n: index + 1 })));
    return () => rows.forEach((row) => row?.removeAttribute("data-cut"));
  }, [anchor, starts, t]);
  return setStarts;
}
