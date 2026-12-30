// 바뀌지 않은 행에서 AI로 쓰기를 누르면 누른 단추 바로 아래에 뜨는 확인(사용자 결정 2026-12-30) - 바로 청하지 않고 N/A를 넣을지, 그래도 AI에 보낼지 고른다.
// N/A는 빈 칸에만 들어간다. 자리 · Esc · 밖 누르기 · 번호 글쇠는 Pick list와 같은 플라이아웃의 것이다.
"use client";

import { X } from "lucide-react";

import { Flyout } from "@/components/ui/flyout";
import type { PickField } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";

const WIDTH = 340; // 고를 것 둘과 까닭 한 줄이 들어가는 폭(px)

interface AiGateProps {
  /** 누른 단추의 data-fly 값 */
  anchor: string;
  /** 사람이 바뀌지 않음으로 표시했다 - 아니면 두 글이 같다 */
  isMarked: boolean;
  /** N/A를 넣을 빈 칸 */
  emptyFields: readonly PickField[];
  onPutNa: () => void;
  onAsk: () => void;
  onClose: () => void;
}

export function AiGate({ anchor, isMarked, emptyFields, onPutNa, onAsk, onClose }: AiGateProps) {
  const { t } = useI18n();
  const names = emptyFields.map((field) => t(field === "change_summary" ? "assign.card.summary" : "assign.extra.title")).join(" · ");
  return (
    <Flyout
      anchor={anchor}
      title={t("assign.aiGate.title")}
      hint={t(isMarked ? "assign.aiGate.marked" : "assign.aiGate.same")}
      headEnd={
        <button type="button" className="fly-info ml-auto" aria-label={t("common.close")} data-testid="assign-ai-gate-close" onClick={onClose}>
          <X size={14} strokeWidth={1.75} aria-hidden />
        </button>
      }
      width={WIDTH}
      onClose={onClose}
      testId="assign-ai-gate"
    >
      {({ skipRestore }) => (
        <>
          <button
            type="button"
            className="fly-item"
            disabled={emptyFields.length === 0}
            data-fly-item={emptyFields.length === 0 ? undefined : ""}
            data-fly-n={1}
            data-testid="assign-ai-gate-na"
            onClick={() => {
              skipRestore();
              onPutNa();
            }}
          >
            <kbd aria-hidden>1</kbd>
            <span className="fly-text">
              {t("assign.aiGate.na")}
              <span className="fly-note">{emptyFields.length === 0 ? t("assign.aiGate.naNone") : t("assign.aiGate.naFields", { fields: names })}</span>
            </span>
          </button>
          <button type="button" className="fly-item" data-fly-item="" data-fly-n={2} data-testid="assign-ai-gate-ask" onClick={onAsk}>
            <kbd aria-hidden>2</kbd>
            <span className="fly-text">{t("assign.aiGate.ask")}</span>
          </button>
        </>
      )}
    </Flyout>
  );
}
