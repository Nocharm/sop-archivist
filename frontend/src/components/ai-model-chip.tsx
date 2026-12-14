// 보내기 전 모델 칩 - 켜진 모델이 둘 이상이면 고르는 목록, 하나면 이름만(툴팁). AI가 꺼졌거나 목록을 받지 못했으면 그리지 않는다.
// 고른 것은 이 탭에 남는다(lib/use-ai-model-choice.ts). 모델 이름 꼴은 관리 화면과 같은 formatModelLabel.
"use client";

import { formatModelLabel } from "@/components/ai-model-status";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { isChoosable, isMultiEndpoint } from "@/lib/ai-model-choice";
import type { UserAiModels } from "@/lib/api-ai";
import { useI18n } from "@/lib/i18n";
import type { AiModelChoice } from "@/lib/use-ai-model-choice";

const CHIP_WIDTH = 168; // px - 칸 머리에서 칩 폭이 모델 이름 길이로 흔들리지 않게(넘치면 말줄임 + 툴팁)

/** 선택자를 화면 이름으로 - 목록에 없으면(꺼졌거나 빠진 모델) 선택자 그대로 */
export function formatSelectorLabel(models: UserAiModels | null, selector: string): string {
  const found = models?.models.find((item) => item.selector === selector);
  return found === undefined || models === null ? selector : formatModelLabel(found, isMultiEndpoint(models));
}

export function AiModelChip({ choice, testId }: { choice: AiModelChoice; testId: string }) {
  const { t } = useI18n();
  const models = choice.models;
  if (models === null || !models.enabled || models.models.length === 0 || choice.selector === "") return null;
  const isMulti = isMultiEndpoint(models);
  const assigned = models.features[choice.feature];
  if (!isChoosable(models)) {
    const label = formatSelectorLabel(models, choice.selector);
    return (
      <Tooltip label={t("ai.chip.only", { model: label })}>
        <span className="ai-chip" data-testid={testId} tabIndex={0}>
          {label}
        </span>
      </Tooltip>
    );
  }
  return (
    <Select
      testId={testId}
      size="sm"
      width={CHIP_WIDTH}
      ariaLabel={t("ai.chip.label")}
      value={choice.selector}
      options={models.models.map((item) => {
        const name = formatModelLabel(item, isMulti);
        const text = item.selector === assigned ? `${name} · ${t("ai.chip.default")}` : name;
        return {
          value: item.selector,
          tip: text,
          triggerLabel: name,
          label: (
            <span className="ai-status">
              <span className="ai-dot" data-dot={item.dot} aria-hidden />
              <span>{text}</span>
            </span>
          ),
        };
      })}
      onChange={choice.setSelector}
      // 마우스로 고른 뒤 포커스가 칩에 남으면 배정의 ↑ · ↓가 칩 목록을 다시 연다 - 글쇠로 열어 고른 사람은 칩으로 돌아온다
      releaseFocusOnMousePick
    />
  );
}
