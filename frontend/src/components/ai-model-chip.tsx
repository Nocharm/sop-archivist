// 보내기 전 모델 칩 - 켜진 모델이 둘 이상이면 고르는 목록, 하나면 이름만(툴팁). AI가 꺼졌거나 목록을 받지 못했으면 그리지 않는다.
// AI는 켜져 있는데 켜진 모델이 하나도 없으면(모두 꺼짐) "AI 없음" 칩 - 매핑 화면은 그대로 돌고 AI만 쉰다는 것을 알린다.
// 고른 것은 이 탭에 남는다(lib/use-ai-model-choice.ts). 모델 이름 꼴은 관리 화면과 같은 formatModelLabel - 관리자가 이름을 준 모델은 툴팁에 실제 "서버 / 모델".
"use client";

import { describeLastCall, describeModelTip, formatModelLabel, ModelDot } from "@/components/ai-model-status";
import { ArrowLeftRight, TriangleAlert } from "lucide-react";

import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { hasNoModel, isChoosable, isMultiEndpoint } from "@/lib/ai-model-choice";
import type { UserAiModels } from "@/lib/api-ai";
import { useI18n } from "@/lib/i18n";
import type { AiModelChoice } from "@/lib/use-ai-model-choice";

const CHIP_WIDTH = 168; // px - 칸 머리에서 칩 폭이 모델 이름 길이로 흔들리지 않게(넘치면 말줄임 + 툴팁)

/** 선택자를 화면 이름으로 - 목록에 없으면(꺼졌거나 빠진 모델) 선택자 그대로 */
export function formatSelectorLabel(models: UserAiModels | null, selector: string): string {
  const found = models?.models.find((item) => item.selector === selector);
  return found === undefined || models === null ? selector : formatModelLabel(found, isMultiEndpoint(models));
}

/** 선택자의 툴팁 글 - 이름을 준 모델은 실제 모델을 덧붙인다(describeModelTip). 목록에 없으면 선택자 그대로 */
export function describeSelectorTip(models: UserAiModels | null, selector: string): string {
  const found = models?.models.find((item) => item.selector === selector);
  return found === undefined || models === null ? selector : describeModelTip(found, isMultiEndpoint(models));
}

/** 전환 표시 - 먼저 부른 모델이 답하지 못해(또는 고른 모델이 꺼져 있어) 다른 모델이 대신 답했다. 아이콘만, 글은 툴팁(icon-tooltips) */
export function AiSwitchMark({ from, model, tipKey, testId }: { from: string; model: string; tipKey: string; testId: string }) {
  const { t } = useI18n();
  const label = t(tipKey, { from, model });
  return (
    <Tooltip label={label} align="end">
      <span className="ai-switch" data-testid={testId} role="img" aria-label={label} tabIndex={0}>
        <ArrowLeftRight size={12} strokeWidth={1.5} aria-hidden />
      </span>
    </Tooltip>
  );
}

export function AiModelChip({ choice, testId }: { choice: AiModelChoice; testId: string }) {
  const { t } = useI18n();
  const models = choice.models;
  if (hasNoModel(models)) {
    return (
      <Tooltip label={t("ai.chip.noneTip")} align="end">
        <span className="ai-chip" data-none="" data-testid={`${testId}-none`} tabIndex={0}>
          <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
          {t("ai.chip.none")}
        </span>
      </Tooltip>
    );
  }
  if (models === null || !models.enabled || models.models.length === 0 || choice.selector === "") return null;
  const isMulti = isMultiEndpoint(models);
  const assigned = models.features[choice.feature];
  if (!isChoosable(models)) {
    const label = formatSelectorLabel(models, choice.selector);
    return (
      <Tooltip label={t("ai.chip.only", { model: describeSelectorTip(models, choice.selector) })}>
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
        const isAssigned = item.selector === assigned;
        const text = isAssigned ? `${name} · ${t("ai.chip.default")}` : name;
        // 이름을 준 모델은 닫힌 칩에도 툴팁 - 짧은 이름 뒤의 실제 모델을 볼 수 있게(이름이 없으면 잘릴 때만)
        const tip = isAssigned ? `${describeModelTip(item, isMulti)} · ${t("ai.chip.default")}` : describeModelTip(item, isMulti);
        return {
          value: item.selector,
          tip,
          tipAlways: item.display_name !== null,
          triggerLabel: name,
          // 점은 관리 화면 AI 탭과 같은 글을 툴팁으로 - 이 목록은 서버가 점만 주어 때 · 실패 수 없이 마지막 호출의 성패만
          label: (
            <span className="ai-status">
              <ModelDot dot={item.dot} label={describeLastCall(item.dot, "", t)} testId={`${testId}-dot-${item.selector}`} />
              {item.display_name === null ? <span>{text}</span> : <Tooltip label={tip}><span data-testid={`${testId}-name-${item.selector}`}>{text}</span></Tooltip>}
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
