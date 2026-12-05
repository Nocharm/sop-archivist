// Preview 떠 있는 창(사용자 결정 2026-12-05 D21, 시안 3-5) - 머리 막대(32px: Preview · 보기 고르기 · ⇥ 탭으로 · ×)를 끌어 옮기고 오른쪽 아래 모서리로 크기를 바꾼다.
// 자리 · 크기는 이 브라우저에 남고(lib/preview-layout.ts) 창 밖으로 나가지 않는다(lib/preview-model.ts). Esc로 닫히지 않는다 - 창(aria-modal)이 아니라 배정 글쇠가 그대로 듣는다.
// 끄는 동안은 상자의 자리 · 크기만 DOM에 바로 걸어 다시 그리지 않고, 놓을 때 저장한다.
"use client";

import { ArrowRightToLine, X } from "lucide-react";
import { useRef, type ReactNode } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { setPreviewFloat } from "@/lib/preview-layout";
import { moveFloatRect, resizeFloatRect, type FloatRect } from "@/lib/preview-model";
import { BUTTON_ICON } from "@/lib/ui-classes";
import { usePointerDrag } from "@/lib/use-pointer-drag";
import { useWindowSize } from "@/lib/use-window-size";

interface PreviewFloatProps {
  rect: FloatRect;
  /** 보기 고르기(components/assign/preview-mode-switch.tsx) */
  modes: ReactNode;
  /** ⇥ - 오른쪽 칸의 Preview 탭으로 돌아간다 */
  onDock: () => void;
  /** × - Preview를 닫는다 */
  onClose: () => void;
  children: ReactNode;
}

function applyRect(box: HTMLElement | null, rect: FloatRect): void {
  if (box === null) return;
  box.style.left = `${rect.x}px`;
  box.style.top = `${rect.y}px`;
  box.style.width = `${rect.w}px`;
  box.style.height = `${rect.h}px`;
}

export function PreviewFloat({ rect, modes, onDock, onClose, children }: PreviewFloatProps) {
  const { t } = useI18n();
  const view = useWindowSize();
  const boxRef = useRef<HTMLElement>(null);
  // 머리 막대 안의 단추를 누른 것은 그 단추의 일이다
  const isOnControl = (target: EventTarget) => target instanceof Element && target.closest("button") !== null;

  const move = usePointerDrag({
    isGuarded: isOnControl,
    onMove: (dx, dy) => applyRect(boxRef.current, moveFloatRect(rect, dx, dy, view)),
    onEnd(dx, dy, moved) {
      if (moved) setPreviewFloat(moveFloatRect(rect, dx, dy, view));
      else applyRect(boxRef.current, rect);
    },
  });
  const resize = usePointerDrag({
    onMove: (dx, dy) => applyRect(boxRef.current, resizeFloatRect(rect, dx, dy, view)),
    onEnd(dx, dy, moved) {
      if (moved) setPreviewFloat(resizeFloatRect(rect, dx, dy, view));
      else applyRect(boxRef.current, rect);
    },
  });

  return (
    <section ref={boxRef} className="asg-pvf" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} aria-label={t("assign.preview.label")} data-testid="assign-preview-float">
      <header className="asg-pvf-bar" data-testid="assign-preview-float-bar" {...move}>
        <b className="flex-none">{t("assign.preview.label")}</b>
        <span className="flex-1" />
        {modes}
        <Tooltip align="end" label={t("assign.tool.unfloat")}>
          <button type="button" className={BUTTON_ICON} aria-label={t("assign.tool.unfloat")} data-testid="assign-preview-float-dock" onClick={onDock}>
            <ArrowRightToLine size={15} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip align="end" label={t("common.close")}>
          <button type="button" className={BUTTON_ICON} aria-label={t("common.close")} data-testid="assign-preview-float-close" onClick={onClose}>
            <X size={15} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      </header>
      <div className="asg-pvf-body">{children}</div>
      {/* 모서리 크기 바꾸기는 마우스 손짓이다 - 글쇠로는 ⇥(탭으로) · 오른쪽 칸 폭으로 대신한다 */}
      <div className="asg-pvf-grip" aria-hidden data-testid="assign-preview-float-resize" {...resize} />
    </section>
  );
}
