// Preview의 몸(사용자 결정 2026-12-05 D21, 시안 3-4) - 위 As-is 원본 / 아래 To-be 원본, 사이 손잡이(7px)로 높이를 나눈다(이 브라우저에 남는다 - lib/preview-layout.ts).
// 보기는 위아래 · As-is만 · To-be만(O 다시 · 판 머리 ⤢ · Tree 줄 두 번 누르기). 오른쪽 칸 탭 · 떠 있는 창 · 옆 칸이 이 부품 하나를 쓴다 - 화면에는 늘 한 자리에만 붙는다.
// 끄는 동안은 판 묶음의 변수(--pv-top)만 고쳐 다시 그리지 않고, 놓을 때 저장한다. 한 판만 볼 때 다른 판은 숨겨 둔다(<Activity> - 그려 둔 원본 · 굴린 자리를 다시 그리지 않는다).
"use client";

import { Activity, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { setPreviewSplit } from "@/lib/preview-layout";
import { SPLIT_MAX, SPLIT_MIN, SPLIT_STEP, clampSplit, readSplitDrag, type PreviewMode } from "@/lib/preview-model";
import { usePointerDrag } from "@/lib/use-pointer-drag";

interface PreviewSplitProps {
  mode: PreviewMode;
  /** As-is 판의 몫(0.2~0.8) */
  split: number;
  /** As-is 판 - isSingle · onToggle은 부르는 쪽이 mode로 건다 */
  asis: ReactNode;
  tobe: ReactNode;
}

export function PreviewSplit({ mode, split, asis, tobe }: PreviewSplitProps) {
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ y: number; top: number; height: number } | null>(null);

  /** 손잡이 자리에서 몫 - 판 묶음의 위 · 높이에서 손잡이 반 폭을 뺀 자리 */
  const drag = usePointerDrag({
    onMove(_dx, dy) {
      const root = rootRef.current;
      if (root === null) return;
      if (startRef.current === null) {
        const rect = root.getBoundingClientRect();
        const handle = root.querySelector<HTMLElement>(".asg-pvdiv")?.getBoundingClientRect();
        startRef.current = { y: handle === undefined ? rect.top + rect.height * split : handle.top + handle.height / 2, top: rect.top, height: rect.height };
      }
      const start = startRef.current;
      root.style.setProperty("--pv-top", String(readSplitDrag(start.y + dy, start.top, start.height)));
    },
    onEnd(_dx, dy, moved) {
      const start = startRef.current;
      startRef.current = null;
      if (moved && start !== null) setPreviewSplit(readSplitDrag(start.y + dy, start.top, start.height));
      else rootRef.current?.style.removeProperty("--pv-top");
    },
  });

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown" && event.key !== "Enter") return;
    // 화면의 글쇠(↑ · ↓ 추천 가리키기, Enter 보내기)로 넘어가지 않게 - 손잡이에 초점이 있을 때는 손잡이의 것이다
    event.preventDefault();
    rootRef.current?.style.removeProperty("--pv-top");
    if (event.key === "Enter") setPreviewSplit(null);
    else setPreviewSplit(clampSplit(split + (event.key === "ArrowUp" ? -SPLIT_STEP : SPLIT_STEP)));
  }

  return (
    <div ref={rootRef} className="asg-pv" role="region" aria-label={t("assign.preview.label")} data-testid="assign-preview" data-mode={mode} style={{ "--pv-split": split } as CSSProperties}>
      <Activity mode={mode === "tobe" ? "hidden" : "visible"}>{asis}</Activity>
      {mode === "split" && (
        <div
          className="asg-pvdiv"
          role="separator"
          aria-orientation="horizontal"
          aria-label={t("assign.preview.resize")}
          aria-valuemin={Math.round(SPLIT_MIN * 100)}
          aria-valuemax={Math.round(SPLIT_MAX * 100)}
          aria-valuenow={Math.round(split * 100)}
          tabIndex={0}
          data-testid="assign-preview-resize"
          {...drag}
          onDoubleClick={() => {
            rootRef.current?.style.removeProperty("--pv-top");
            setPreviewSplit(null);
          }}
          onKeyDown={handleKeyDown}
        />
      )}
      <Activity mode={mode === "asis" ? "hidden" : "visible"}>{tobe}</Activity>
    </div>
  );
}
