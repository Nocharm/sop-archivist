// 결과 표의 To-be Step No. 필(사용자 결정 2026-12-29 · 2026-12-30) - 누르면 Step 창, Shift를 누른 채 끌면 여럿, 칸 머리의 단추는 전부.
// 고른 테두리와 미리 보는 글은 필마다 듣는다(lib/step-level-model.ts StepStore) - 선택지에 올릴 때마다 500행을 다시 그리지 않게.
"use client";

import { ChevronDown } from "lucide-react";
import { useRef, useSyncExternalStore, type MouseEvent, type PointerEvent, type RefObject } from "react";

import type { TargetStep } from "@/lib/api-export";
import { useI18n } from "@/lib/i18n";
import { canPickStep, listPillsBetween, listPillsInArea, parsePillView, readFixedReason, type PillRow, type StepStore } from "@/lib/step-level-model";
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

/** 그 자리의 필 - 필 밖이면 없다 */
function findPillAt(frame: HTMLElement, x: number, y: number): string | null {
  const pill = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-pill]") ?? null;
  return pill !== null && frame.contains(pill) ? (pill.dataset.pill ?? null) : null;
}

/** 필이 있는 줄마다 필과 높이(틀 안의 자리) - 끌기를 시작할 때 한 번 잰다. 한 행이 여러 줄이면 필 없는 뒷줄은 앞줄에 잇는다 */
function listPillRows(frame: HTMLElement): PillRow[] {
  const shift = frame.scrollTop - frame.getBoundingClientRect().top - frame.clientTop;
  const rows: PillRow[] = [];
  let isJoined = false;
  for (const row of frame.querySelectorAll<HTMLElement>(".sv-t tbody tr")) {
    const ids = [...row.querySelectorAll<HTMLElement>("[data-pill]")].map((pill) => pill.dataset.pill ?? "");
    const { top, bottom } = row.getBoundingClientRect();
    if (ids.length > 0) rows.push({ ids, top: top + shift, bottom: bottom + shift });
    else if (isJoined && row.hasAttribute("data-more")) rows[rows.length - 1].bottom = bottom + shift;
    else {
      isJoined = false;
      continue;
    }
    isJoined = true;
  }
  return rows;
}

interface Point {
  x: number;
  y: number;
}

/** 끄는 영역의 상자(.sv-area) - 표의 틀 안에 둬 굴려도 시작한 자리에 붙어 있고, 틀 밖으로 끌면 틀 끝에서 멈춘다 */
function drawArea(area: HTMLElement, from: Point, to: Point): void {
  Object.assign(area.style, { left: `${Math.min(from.x, to.x)}px`, top: `${Math.min(from.y, to.y)}px`, width: `${Math.abs(to.x - from.x)}px`, height: `${Math.abs(to.y - from.y)}px` });
  area.hidden = false;
}

/** 틀 안의 자리(굴린 만큼 더한 것) - 보이는 틀을 벗어나지 않고, 붙어 있는 머리 위는 그 바로 아래로(머리 밑에 가려진 행이 골라지지 않게) */
function readFramePoint(frame: HTMLElement, event: PointerEvent<HTMLElement>): Point {
  const rect = frame.getBoundingClientRect();
  const head = frame.querySelector("thead")?.getBoundingClientRect().height ?? 0;
  const x = Math.max(0, Math.min(event.clientX - rect.left - frame.clientLeft, frame.clientWidth));
  const y = Math.max(head, Math.min(event.clientY - rect.top - frame.clientTop, frame.clientHeight));
  return { x: x + frame.scrollLeft, y: y + frame.scrollTop };
}

/** 끌기를 시작할 자리인가 - 틀 안이면 어디든(빈 행 · 머리 · 표 아래 빈 곳). 쓰는 칸은 글을 긁고, 굴림 막대는 굴린다 */
function canStartRange(frame: HTMLElement | null, event: PointerEvent<HTMLElement>): frame is HTMLElement {
  if (frame === null || event.button !== 0 || !(event.target instanceof Element) || !frame.contains(event.target) || event.target.closest("textarea, input") !== null) return false;
  const rect = frame.getBoundingClientRect();
  return event.clientX - rect.left - frame.clientLeft < frame.clientWidth && event.clientY - rect.top - frame.clientTop < frame.clientHeight;
}

interface RangeDrag {
  frame: HTMLElement;
  rows: PillRow[];
  from: Point;
  /** 필 위에서 눌렀으면 그 필 */
  pill: string | null;
  /** 끌지 않고 놓으면 고를 필 - 필 밖을 눌렀으면 그 행의 첫 필, 단추나 필 없는 행이면 없다 */
  clicked: string | null;
  /** 누른 자리(창 기준) - 문턱을 잰다 */
  x: number;
  y: number;
  picked: readonly string[];
  isMoved: boolean;
}

/**
 * Shift를 누른 채 끌어 여럿 고르기 · Shift+누르기(앞서 누른 필부터) - 표의 틀을 감싼 상자(.sv)에 걸어 표를 끌어 옮기는 것(use-grab-pan.ts)보다 먼저 받는다.
 * 끌기는 틀 안 어디서 시작해도 되고 영역이 닿은 행의 필을 고른다(사용자 요청 2026-12-30 - 앞서는 필이 있는 행에서만 시작됐다)
 */
export function useStepRange(steps: SheetSteps | undefined, areaRef: RefObject<HTMLDivElement | null>) {
  const drag = useRef<RangeDrag | null>(null);
  const last = useRef<string | null>(null);
  const isClickSwallowed = useRef(false);
  if (steps === undefined || steps.ids.length === 0) return {};

  const finish = (box: HTMLElement) => {
    drag.current = null;
    if (areaRef.current !== null) areaRef.current.hidden = true;
    box.removeAttribute("data-shift");
  };
  return {
    onPointerDownCapture(event: PointerEvent<HTMLElement>) {
      isClickSwallowed.current = false;
      const frame = areaRef.current?.parentElement ?? null;
      if (!canStartRange(frame, event)) return;
      const from = readFramePoint(frame, event);
      const rows = listPillRows(frame);
      const pill = findPillAt(frame, event.clientX, event.clientY);
      const isCell = event.target instanceof Element && event.target.closest("tbody") !== null && event.target.closest("button, a") === null;
      const clicked = pill ?? (isCell ? (rows.find((row) => row.top <= from.y && row.bottom > from.y)?.ids[0] ?? null) : null);
      if (!event.shiftKey) {
        last.current = clicked ?? last.current;
        return;
      }
      event.stopPropagation(); // 표를 끌어 옮기지 않게
      drag.current = { frame, rows, from, pill, clicked, x: event.clientX, y: event.clientY, picked: [], isMoved: false };
      if (clicked === null) return;
      steps.onClose();
      steps.store.pick([clicked]);
    },
    onMouseDownCapture(event: MouseEvent<HTMLElement>) {
      if (drag.current !== null) event.preventDefault(); // Shift+누르기가 앞서 누른 곳부터 글을 긁지 않게
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const { current } = drag;
      event.currentTarget.toggleAttribute("data-shift", event.shiftKey || current !== null);
      if (current === null) return;
      // 창 밖에서 놓아 pointerup이 오지 않았다 - 거기서 끝낸다
      if (event.buttons === 0) {
        finish(event.currentTarget);
        steps.store.clear();
        return;
      }
      if (!current.isMoved) {
        if (Math.hypot(event.clientX - current.x, event.clientY - current.y) <= DRAG_START_PX) return; // 손 떨림 몇 px는 Shift+누르기다
        current.isMoved = true;
        event.currentTarget.setPointerCapture(event.pointerId); // 문턱을 넘은 뒤에 잡는다 - 바로 잡으면 단추를 Shift+누른 click이 상자로 옮겨 간다
        steps.onClose();
      }
      const to = readFramePoint(current.frame, event);
      if (areaRef.current !== null) drawArea(areaRef.current, current.from, to);
      const picked = listPillsInArea(current.rows, { y: current.from.y, pill: current.pill }, { y: to.y, pill: findPillAt(current.frame, event.clientX, event.clientY) });
      if (picked.join() === current.picked.join()) return;
      current.picked = picked;
      steps.store.pick(picked);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const { current } = drag;
      if (current === null) return;
      finish(event.currentTarget);
      const { clicked } = current;
      if (!current.isMoved && clicked === null) return; // 누른 자리의 단추가 받는다
      isClickSwallowed.current = true;
      const between = clicked === null ? [] : listPillsBetween(steps.ids, last.current ?? clicked, clicked);
      const ids = current.isMoved ? current.picked : between.length > 0 || clicked === null ? between : [clicked];
      last.current = (current.isMoved ? ids[ids.length - 1] : clicked) ?? last.current;
      if (ids.length > 0) steps.onOpen(ids);
      else steps.store.clear();
    },
    onPointerCancel(event: PointerEvent<HTMLElement>) {
      if (drag.current === null) return;
      finish(event.currentTarget);
      steps.store.clear();
    },
    onPointerLeave(event: PointerEvent<HTMLElement>) {
      if (drag.current === null) event.currentTarget.removeAttribute("data-shift");
    },
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (!isClickSwallowed.current || event.detail === 0) return;
      isClickSwallowed.current = false;
      event.stopPropagation();
    },
  };
}
