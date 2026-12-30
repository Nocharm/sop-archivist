// 결과 표의 To-be Step No. 필(사용자 결정 2026-12-29 · 2026-12-30) - 누르면 Step 창, Shift를 누른 채 끌면 여럿, 칸 머리의 단추는 전부.
// 고른 테두리와 미리 보는 글은 필마다 듣는다(lib/step-level-model.ts StepStore) - 선택지에 올릴 때마다 500행을 다시 그리지 않게.
"use client";

import { ChevronDown } from "lucide-react";
import { useRef, useSyncExternalStore, type MouseEvent, type PointerEvent } from "react";

import type { TargetStep } from "@/lib/api-export";
import { useI18n } from "@/lib/i18n";
import { canPickStep, listPillsBetween, parsePillView, readFixedReason, type StepStore } from "@/lib/step-level-model";

export interface SheetSteps {
  store: StepStore;
  /** 표의 필 차례 */
  ids: readonly string[];
  /** 창을 연다 - 하나면 그 번호의 단계, 여럿이면 규칙 */
  onOpen: (ids: readonly string[]) => void;
  /** 칸 머리의 단추 - 전부 */
  onOpenAll: () => void;
  /** 끌기를 시작했다 - 열린 창을 걷는다 */
  onClose: () => void;
}

/** 읽기만 하는 표의 필 - 단추가 아니다 */
export function StepText({ step }: { step: TargetStep }) {
  return <span className="sv-step">{step.text}</span>;
}

export function StepPill({ id, step, steps }: { id: string; step: TargetStep; steps: SheetSteps }) {
  const { t } = useI18n();
  const { store } = steps;
  const read = () => store.read(id, step);
  const view = parsePillView(useSyncExternalStore(store.subscribe, read, read));
  const isFixed = !canPickStep(step);
  return (
    <button
      type="button"
      className="sv-step"
      data-pill={id}
      data-fixed={isFixed ? "" : undefined}
      data-short={step.places.some((place) => place.level > 0) ? "" : undefined}
      data-picked={view.isPicked ? "" : undefined}
      data-preview={view.mark ?? undefined}
      data-tip={view.isPicked ? undefined : isFixed ? t(readFixedReason(step) === "document" ? "export.step.document" : "export.step.fixed") : t("export.step.tip")}
      data-tip-delay="slow"
      data-testid={`step-pill-${id}`}
      aria-haspopup={isFixed ? undefined : "dialog"}
      aria-disabled={isFixed ? true : undefined}
      onClick={() => {
        if (!isFixed) steps.onOpen([id]);
      }}
    >
      <span key={view.text}>{view.text}</span>
      {!isFixed && <ChevronDown size={11} strokeWidth={2} aria-hidden />}
    </button>
  );
}

/** 칸 머리 - 누르면 표의 Step No. 전부를 한 규칙으로 */
export function StepHead({ label, steps, testId }: { label: string; steps: SheetSteps; testId: string }) {
  const { t } = useI18n();
  return (
    <button type="button" className="sv-step-head" aria-haspopup="dialog" data-step-head="" data-tip={t("export.step.headTip")} data-testid={testId} onClick={steps.onOpenAll}>
      {label}
      <ChevronDown size={11} strokeWidth={2} aria-hidden />
    </button>
  );
}

/** 그 자리의 필 - 필 밖이면 그 행의 첫 필(행의 어느 칸에서 끌어도 된다) */
function findPillAt(x: number, y: number): string | null {
  const element = document.elementFromPoint(x, y);
  const own = element?.closest<HTMLElement>("[data-pill]");
  if (own != null) return own.dataset.pill ?? null;
  let row: Element | null = element?.closest(".sv-t tbody tr") ?? null;
  while (row !== null) {
    const pill = row.querySelector<HTMLElement>("[data-pill]");
    if (pill !== null) return pill.dataset.pill ?? null;
    row = row.hasAttribute("data-more") ? row.previousElementSibling : null; // 한 행이 여러 줄이면 필은 앞줄에 있다
  }
  return null;
}

/** Shift를 누른 채 끌어 여럿 고르기 · Shift+누르기(앞서 연 필부터) - 표를 끌어 옮기는 것(use-grab-pan.ts)보다 먼저 받는다 */
export function useStepRange(steps: SheetSteps | undefined) {
  const drag = useRef<{ from: string; to: string } | null>(null);
  const last = useRef<string | null>(null);
  const isClickSwallowed = useRef(false);
  if (steps === undefined) return {};

  const mark = (from: string, to: string) => steps.store.pick(listPillsBetween(steps.ids, from, to));
  return {
    onPointerDownCapture(event: PointerEvent<HTMLElement>) {
      isClickSwallowed.current = false;
      const id = event.button === 0 ? findPillAt(event.clientX, event.clientY) : null;
      if (!event.shiftKey || id === null) {
        if (id !== null) last.current = id;
        return;
      }
      event.stopPropagation(); // 표를 끌어 옮기지 않게
      steps.onClose();
      drag.current = { from: id, to: id };
      event.currentTarget.setPointerCapture(event.pointerId);
      mark(id, id);
    },
    onMouseDownCapture(event: MouseEvent<HTMLElement>) {
      if (drag.current !== null) event.preventDefault(); // Shift+누르기가 앞서 누른 곳부터 글을 긁지 않게
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const { current } = drag;
      event.currentTarget.toggleAttribute("data-shift", event.shiftKey || current !== null);
      if (current === null) return;
      const id = findPillAt(event.clientX, event.clientY);
      if (id === null || id === current.to) return;
      current.to = id;
      mark(current.from, id);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const { current } = drag;
      if (current === null) return;
      drag.current = null;
      isClickSwallowed.current = true;
      event.currentTarget.releasePointerCapture(event.pointerId);
      event.currentTarget.removeAttribute("data-shift");
      const from = current.from === current.to ? (last.current ?? current.from) : current.from;
      last.current = current.to;
      const ids = listPillsBetween(steps.ids, from, current.to);
      steps.onOpen(ids.length === 0 ? [current.to] : ids);
    },
    onPointerCancel() {
      drag.current = null;
      steps.store.clear();
    },
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (!isClickSwallowed.current || event.detail === 0) return;
      isClickSwallowed.current = false;
      event.stopPropagation();
    },
  };
}
