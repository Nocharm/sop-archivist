// AI 요청이 실패했을 때 묻는 창(제품 명세 §2.3 AI 모델 고르기 D3) - "지정 모델 X가 끝내지 못했습니다, 다른 모델로 다시 할까요?". 저절로 다른 모델로 넘기지 않는다:
// 사람이 모델을 골라 누를 때만 POST /api/ai/jobs/{id}/retry. 고른 모델은 이 탭의 그 기능 선택으로 남는다(lib/ai-model-choice.ts - 칩이 바로 따른다).
"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { formatModelLabel } from "@/components/ai-model-status";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { Select } from "@/components/ui/select";
import { showToast } from "@/components/ui/toast";
import { getTopError } from "@/lib/ai-jobs-model";
import { isMultiEndpoint, listRetryModels, readModelChoice, saveModelChoice } from "@/lib/ai-model-choice";
import { getUserAiModels, retryAiRequest, type RecentAiRequest } from "@/lib/api-ai";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { pokeAiJobs } from "@/lib/use-ai-jobs";
import { useLoaded } from "@/lib/use-loaded";

/** isAuto: 실패를 처음 봐서 저절로 뜬 창 - 고를 다른 모델이 없으면(하나뿐 · 목록을 받기 전) 아예 그리지 않는다. 목록 줄 단추로 연 창은 "없음"을 알린다 */
export function AiRetryDialog({ request, isAuto, onClose }: { request: RecentAiRequest; isAuto: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => getUserAiModels(signal));
  const [picked, setPicked] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);
  const models = loaded.data;
  const isMulti = models !== null && isMultiEndpoint(models);
  const others = listRetryModels(models, request.model);
  const remembered = readModelChoice(request.kind);
  // 처음엔 이 탭에서 고른 모델(실패한 것이 아니면), 없으면 첫 다른 모델
  const selector = picked ?? others.find((item) => item.selector === remembered)?.selector ?? others[0]?.selector ?? "";
  const failedModel = models?.models.find((item) => item.selector === request.model);
  const failedLabel = failedModel === undefined || models === null ? request.model : formatModelLabel(failedModel, isMulti);
  const reasonKey = `ai.error.${getTopError(request)}`;
  const reason = t(reasonKey) === reasonKey ? getTopError(request) : t(reasonKey);

  async function retry() {
    setBusy(true);
    try {
      await retryAiRequest(request.request_id, selector);
      saveModelChoice(request.kind, selector === models?.features[request.kind] ? null : selector);
      pokeAiJobs();
      const chosen = others.find((item) => item.selector === selector);
      showToast(t("aiRetry.sent", { model: chosen === undefined ? selector : formatModelLabel(chosen, isMulti) }));
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setBusy(false);
      onClose();
    }
  }

  if (isAuto && others.length === 0) return null;
  // 상단 바 안이 아니라 body에 - 어느 화면의 플라이아웃(z 55)이 열려 있어도 그 위에 뜬다(나중에 붙은 것이 위)
  return createPortal(
    <ConfirmModal
      isOverPopovers
      title={t("aiRetry.title")}
      target={`${request.bundle_code} · ${t(`ai.kind.${request.kind}`)}`}
      summary={
        <>
          <p data-testid="ai-retry-body">{t("aiRetry.body", { model: failedLabel || t("aiRetry.defaultModel"), reason })}</p>
          {models !== null && others.length === 0 && <p data-testid="ai-retry-none">{t("aiRetry.none")}</p>}
          {others.length > 0 && (
            <label className="flex items-center justify-between gap-2">
              <span>{t("aiRetry.model")}</span>
              <Select
                testId="ai-retry-model"
                size="sm"
                ariaLabel={t("aiRetry.model")}
                value={selector}
                options={others.map((item) => ({ value: item.selector, label: formatModelLabel(item, isMulti) }))}
                onChange={setPicked}
              />
            </label>
          )}
        </>
      }
      confirmLabel={t("aiRetry.confirm")}
      confirmIcon={RotateCcw}
      busy={isBusy}
      confirmDisabled={selector === ""}
      testId="ai-retry"
      onConfirm={() => void retry()}
      onClose={onClose}
    />,
    document.body,
  );
}
