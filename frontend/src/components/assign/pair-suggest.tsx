// 짝 제안(F2-R4 · R5) - 박스의 '짝 제안' 칩(누르면 그 하나를 맺는다)과 Old 칸 머리의 '한 번에 맺기 (n)'(연 문서의 제안 모두를 한 요청으로).
// 제안은 lib/pair-suggest-model이 읽을 때 계산한다 - 여기는 그리기만.
"use client";

import { Languages } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { PairSuggestion } from "@/lib/pair-suggest-model";

interface PairSuggestChipProps {
  suggestion: PairSuggestion;
  /** 짝 상대 박스의 번호(display id) - 툴팁이 누구와 맺는지 말한다 */
  mateLabel: string;
  disabled: boolean;
  onPair: (suggestion: PairSuggestion) => void;
}

/** 박스 끝의 칩 - 누르면 박스를 고르지 않고(끌기도 시작하지 않고) 그 짝 하나를 맺는다 */
export function PairSuggestChip({ suggestion, mateLabel, disabled, onPair }: PairSuggestChipProps) {
  const { t } = useI18n();
  return (
    <Tooltip label={t("assign.pairSuggest.chipTip", { id: mateLabel })}>
      <button
        type="button"
        className="pane-toggle has-label"
        disabled={disabled}
        data-testid={`assign-pair-suggest-${suggestion.key}`}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onPair(suggestion);
        }}
      >
        <Languages size={13} strokeWidth={1.8} aria-hidden />
        <span>{t("assign.pairSuggest.chip")}</span>
      </button>
    </Tooltip>
  );
}

/** Old 칸 머리의 '한 번에 맺기 (n)' - 연 문서에 제안이 있을 때만 */
export function PairSuggestAll({ suggestions, disabled, onPairAll }: { suggestions: readonly PairSuggestion[]; disabled: boolean; onPairAll: () => void }) {
  const { t } = useI18n();
  if (suggestions.length === 0) return null;
  return (
    <Tooltip label={t("assign.pairSuggest.allTip")}>
      <button type="button" className="pane-toggle has-label" disabled={disabled} data-testid="assign-pair-suggest-all" onClick={onPairAll}>
        <Languages size={13} strokeWidth={1.8} aria-hidden />
        <span>{t("assign.pairSuggest.allButton", { n: suggestions.length })}</span>
      </button>
    </Tooltip>
  );
}
