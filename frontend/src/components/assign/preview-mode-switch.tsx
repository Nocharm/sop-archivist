// Preview 보기 고르기(시안 3-4 탭 줄의 ⬒ | As-is | To-be) - O를 다시 누르는 것과 같은 차례를 단추로. 고른 것만 진하다(aria-pressed).
"use client";

import { Rows2 } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { PreviewMode } from "@/lib/preview-model";

export function PreviewModeSwitch({ mode, onMode }: { mode: PreviewMode; onMode: (mode: PreviewMode) => void }) {
  const { t } = useI18n();
  return (
    <Tooltip label={t("assign.preview.cycle")}>
      <span className="view-seg asg-viewseg" role="group" aria-label={t("assign.preview.modes")} data-testid="assign-preview-modes">
        <button type="button" aria-pressed={mode === "split"} aria-label={t("assign.preview.split")} data-testid="assign-preview-mode-split" onClick={() => onMode("split")}>
          <Rows2 size={13} strokeWidth={1.75} aria-hidden />
        </button>
        <button type="button" aria-pressed={mode === "asis"} data-testid="assign-preview-mode-asis" onClick={() => onMode("asis")}>
          {t("assign.preview.asis")}
        </button>
        <button type="button" aria-pressed={mode === "tobe"} data-testid="assign-preview-mode-tobe" onClick={() => onMode("tobe")}>
          {t("assign.preview.tobe")}
        </button>
      </span>
    </Tooltip>
  );
}
