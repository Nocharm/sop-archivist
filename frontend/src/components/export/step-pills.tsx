// 결과 표의 To-be Step No. 필(사용자 결정 2026-12-29 · 2026-12-30) - 누르면 Step 창, Shift를 누른 채 끌면 여럿, 칸 머리의 단추는 전부.
// 고른 테두리와 미리 보는 글은 필마다 듣는다(lib/step-level-model.ts StepStore) - 선택지에 올릴 때마다 500행을 다시 그리지 않게.
"use client";

import { ChevronDown } from "lucide-react";
import { useRef, useSyncExternalStore, type MouseEvent, type PointerEvent, type RefObject } from "react";

import type { TargetStep } from "@/lib/api-export";
import { useI18n } from "@/lib/i18n";
import { canPickStep, listPillsBetween, parsePillView, readFixedReason, type StepStore } from "@/lib/step-level-model";
import { DRAG_START_PX } from "@/lib/use-pointer-drag";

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

/** 그 자리의 필 - 필 밖이면 그 줄의 필 전부의 두 끝(줄의 어느 칸에서 끌어도 된다) */
type PillSpan = readonly [first: string, last: string];

function findPillAt(x: number, y: number): PillSpan | null {
  const element = document.elementFromPoint(x, y);
  const own = element?.closest<HTMLElement>("[data-pill]");
  if (own?.dataset.pill !== undefined) return [own.dataset.pill, own.dataset.pill];
  let row: Element | null = element?.closest(".sv-t tbody tr") ?? null;
  while (row !== null) {
    const pills = [...row.querySelectorAll<HTMLElement>("[data-pill]")].map((pill) => pill.dataset.pill ?? "");
    if (pills.length > 0) return [pills[0], pills[pills.length - 1]];
    row = row.hasAttribute("data-more") ? row.previousElementSibling : null; // 한 행이 여러 줄이면 필은 앞줄에 있다
  }
  return null;
}

/** 끄는 영역의 상자(.sv-area) - 표의 틀 안에 둬 굴려도 시작한 자리에 붙어 있고, 틀 밖으로 끌면 틀 끝에서 멈춘다. 끝나면 숨긴다 */
function drawArea(area: HTMLElement | null, from: { x: number; y: number } | null, event?: PointerEvent<HTMLElement>): void {
  if (area === null) return;
  const frame = area.parentElement;
  if (from === null || event === undefined || frame === null) {
    area.hidden = true;
    return;
  }
  const to = readFramePoint(frame, event);
  Object.assign(area.style, { left: `${Math.min(from.x, to.x)}px`, top: `${Math.min(from.y, to.y)}px`, width: `${Math.abs(to.x - from.x)}px`, height: `${Math.abs(to.y - from.y)}px` });
  area.hidden = false;
}

/** 틀 안의 자리(굴린 만큼 더한 것) - 보이는 틀을 벗어나지 않는다 */
function readFramePoint(frame: HTMLElement, event: PointerEvent<HTMLElement>): { x: number; y: number } {
  const rect = frame.getBoundingClientRect();
  const x = Math.max(0, Math.min(event.clientX - rect.left - frame.clientLeft, frame.clientWidth));
  const y = Math.max(0, Math.min(event.clientY - rect.top - frame.clientTop, frame.clientHeight));
  return { x: x + frame.scrollLeft, y: y + frame.scrollTop };
}

/** Shift를 누른 채 끌어 여럿 고르기 · Shift+누르기(앞서 연 필부터) - 표를 끌어 옮기는 것(use-grab-pan.ts)보다 먼저 받는다 */
export function useStepRange(steps: SheetSteps | undefined, areaRef: RefObject<HTMLDivElement | null>) {
  const drag = useRef<{ from: PillSpan; to: PillSpan; at: { x: number; y: number } | null; x: number; y: number; isMoved: boolean } | null>(null);
  const last = useRef<string | null>(null);
  const isClickSwallowed = useRef(false);
  if (steps === undefined) return {};

  // 끄는 영역에 든 줄은 필 전부 - 위로 끌어도 같다
  const listSpan = (from: PillSpan, to: PillSpan) => {
    const isDown = steps.ids.indexOf(to[0]) >= steps.ids.indexOf(from[0]);
    return isDown ? listPillsBetween(steps.ids, from[0], to[1]) : listPillsBetween(steps.ids, to[0], from[1]);
  };
  return {
    onPointerDownCapture(event: PointerEvent<HTMLElement>) {
      isClickSwallowed.current = false;
      const span = event.button === 0 ? findPillAt(event.clientX, event.clientY) : null;
      if (!event.shiftKey || span === null) {
        if (span !== null) last.current = span[0];
        return;
      }
      event.stopPropagation(); // 표를 끌어 옮기지 않게
      steps.onClose();
      const frame = areaRef.current?.parentElement ?? null;
      drag.current = { from: span, to: span, at: frame === null ? null : readFramePoint(frame, event), x: event.clientX, y: event.clientY, isMoved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      steps.store.pick([span[0]]);
    },
    onMouseDownCapture(event: MouseEvent<HTMLElement>) {
      if (drag.current !== null) event.preventDefault(); // Shift+누르기가 앞서 누른 곳부터 글을 긁지 않게
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const { current } = drag;
      event.currentTarget.toggleAttribute("data-shift", event.shiftKey || current !== null);
      if (current === null) return;
      // 손 떨림 몇 px는 Shift+누르기다
      if (!current.isMoved && Math.hypot(event.clientX - current.x, event.clientY - current.y) <= DRAG_START_PX) return;
      drawArea(areaRef.current, current.at, event);
      const span = findPillAt(event.clientX, event.clientY);
      if (span === null || (current.isMoved && span[0] === current.to[0] && span[1] === current.to[1])) return;
      current.to = span;
      current.isMoved = true;
      steps.store.pick(listSpan(current.from, span));
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const { current } = drag;
      if (current === null) return;
      drag.current = null;
      drawArea(areaRef.current, null);
      isClickSwallowed.current = true;
      event.currentTarget.releasePointerCapture(event.pointerId);
      event.currentTarget.removeAttribute("data-shift");
      const [to] = current.to;
      const ids = current.isMoved ? listSpan(current.from, current.to) : listPillsBetween(steps.ids, last.current ?? to, to);
      last.current = to;
      steps.onOpen(ids.length === 0 ? [to] : ids);
    },
    onPointerCancel() {
      drag.current = null;
      drawArea(areaRef.current, null);
      steps.store.clear();
    },
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (!isClickSwallowed.current || event.detail === 0) return;
      isClickSwallowed.current = false;
      event.stopPropagation();
    },
  };
}
