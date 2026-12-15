// AI 요청이 실패했을 때 묻는 창(제품 명세 §2.3 "AI 모델 관리") - 호출이 실패하면 서버가 켜진 모델을 차례로 불러 보고, 모두 답하지 않았을 때만 이 창이 뜬다.
// 그래서 다른 모델을 고르게 하지 않는다 - "다시 하기"는 처음 차례 그대로 다시 묻는다(POST /api/ai/jobs/{id}/retry). 불러 본 모델은 서버가 준 tried_models.
"use client";

import { Info, RotateCcw, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { formatSelectorLabel } from "@/components/ai-model-chip";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { showToast } from "@/components/ui/toast";
import { getTopError } from "@/lib/ai-jobs-model";
import { getUserAiModels, retryAiRequest, type RecentAiRequest } from "@/lib/api-ai";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { pokeAiJobs } from "@/lib/use-ai-jobs";
import { useLoaded } from "@/lib/use-loaded";

export function AiRetryDialog({ request, onClose }: { request: RecentAiRequest; onClose: () => void }) {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => getUserAiModels(signal)); // 모델 이름 꼴(관리자가 준 이름)만 읽는다 - 받기 전에는 선택자 그대로
  const [isBusy, setBusy] = useState(false);
  const tried = request.tried_models.length > 0 ? request.tried_models : request.model === "" ? [] : [request.model];
  const names = tried.map((selector) => formatSelectorLabel(loaded.data, selector)).join(" → ");
  const reasonKey = `ai.error.${getTopError(request)}`;
  const reason = t(reasonKey) === reasonKey ? getTopError(request) : t(reasonKey);

  async function retry() {
    setBusy(true);
    try {
      await retryAiRequest(request.request_id);
      pokeAiJobs();
      showToast(t("aiRetry.sent"));
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setBusy(false);
      onClose();
    }
  }

  // 상단 바 안이 아니라 body에 - 어느 화면의 플라이아웃(z 55)이 열려 있어도 그 위에 뜬다(나중에 붙은 것이 위)
  return createPortal(
    <ConfirmModal
      isOverPopovers
      title={t("aiRetry.title")}
      target={`${request.bundle_code} · ${t(`ai.kind.${request.kind}`)}`}
      summary={
        <ul className="ai-retry-rows">
          <li data-testid="ai-retry-body">
            <TriangleAlert size={14} strokeWidth={1.5} aria-hidden />
            <span>{t(tried.length > 1 ? "aiRetry.allFailed" : "aiRetry.oneFailed", { models: names || t("aiRetry.defaultModel"), reason })}</span>
          </li>
          <li>
            <Info size={14} strokeWidth={1.5} aria-hidden />
            <span>{t("aiRetry.keepsWorking")}</span>
          </li>
        </ul>
      }
      confirmLabel={t("aiRetry.confirm")}
      confirmIcon={RotateCcw}
      busy={isBusy}
      testId="ai-retry"
      onConfirm={() => void retry()}
      onClose={onClose}
    />,
    document.body,
  );
}
