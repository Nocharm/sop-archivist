// Batch 탭의 두 갈래(2026-12-06 명세 §3) - 첫째 "같은 글 보내기"(batch-panel.tsx), 둘째 "사유"(batch-justification-panel.tsx). 갈래는 탭 안 위쪽의 작은 분할 단추로
// 고르고(Preview 보기 고르기와 같은 .asg-pvseg 모양), 고른 갈래는 탭을 오가도 남는다(탭 몸은 <Activity>로 숨는다). 갈래마다 목록은 그 갈래가 보일 때만 받는다.
"use client";

import { useState, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

export type BatchMode = "exact" | "justification";

const MODES: readonly BatchMode[] = ["exact", "justification"];

interface BatchTabProps {
  /** 갈래 고르기를 받아 그 갈래의 판을 그린다 */
  renderExact: (switcher: ReactNode) => ReactNode;
  renderJustification: (switcher: ReactNode) => ReactNode;
}

export function BatchTab({ renderExact, renderJustification }: BatchTabProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<BatchMode>("exact");
  const switcher = (
    <span className="asg-pvseg asg-bat-mode" role="group" aria-label={t("assign.batch.mode.label")} data-testid="assign-batch-mode">
      {MODES.map((id) => (
        <button key={id} type="button" aria-pressed={mode === id} data-testid={`assign-batch-mode-${id}`} onClick={() => setMode(id)}>
          {t(`assign.batch.mode.${id}`)}
        </button>
      ))}
    </span>
  );
  return mode === "exact" ? renderExact(switcher) : renderJustification(switcher);
}
