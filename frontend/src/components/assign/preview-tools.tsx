// 탭 줄 끝의 Preview 도구(시안 3-2 · 3-5 · 3-6) - ⧉ 떠 있는 창, ▥ 옆 칸(2240px부터 - 그 아래에서는 흐리게 꺼진다). 오른쪽 칸 탭 줄과 옆 칸 머리가 함께 쓴다.
"use client";

import { Copy, PanelRight } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { PreviewDock } from "@/lib/preview-model";
import { BUTTON_ICON } from "@/lib/ui-classes";

interface PreviewToolsProps {
  dock: PreviewDock;
  canSide: boolean;
  onFloat: () => void;
  onSide: () => void;
}

export function PreviewTools({ dock, canSide, onFloat, onSide }: PreviewToolsProps) {
  const { t } = useI18n();
  const floatLabel = t(dock === "float" ? "assign.tool.unfloat" : "assign.tool.float");
  const sideLabel = t(dock === "side" ? "assign.tool.unside" : "assign.tool.side");
  return (
    <>
      <Tooltip align="end" label={floatLabel}>
        <button type="button" className={`${BUTTON_ICON} asg-rtool`} aria-pressed={dock === "float"} aria-label={floatLabel} data-testid="assign-preview-float-toggle" onClick={onFloat}>
          <Copy size={15} strokeWidth={1.5} aria-hidden />
        </button>
      </Tooltip>
      <Tooltip align="end" label={sideLabel}>
        <button
          type="button"
          className={`${BUTTON_ICON} asg-rtool`}
          aria-pressed={dock === "side"}
          aria-label={sideLabel}
          disabled={dock !== "side" && !canSide}
          data-testid="assign-preview-side-toggle"
          onClick={onSide}
        >
          <PanelRight size={15} strokeWidth={1.5} aria-hidden />
        </button>
      </Tooltip>
    </>
  );
}
