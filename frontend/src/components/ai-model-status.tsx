// 모델 상태 한 줄(점 + "3 min ago OK · 0 failed in 24 h · 1.2 s")과 모델 이름 꼴(관리자가 준 이름 > "서버 / 모델") - 관리 AI 탭 · 모델 칩 · 다시 보내기 창이 같은 글을 쓴다.
// 상태는 서버가 사용량 행에서 센 값(`/admin/ai/models`)을 그리기만 한다 - 화면이 따로 묻거나 세지 않는다.
"use client";

import { Tooltip } from "@/components/ui/tooltip";
import type { AiModelStatus } from "@/lib/api";
import { relativeAgo } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** 화면에 보일 모델 이름의 재료 - 관리 목록(AiModel)과 사람의 목록(UserAiModels)이 같은 칸을 준다 */
type ModelName = { endpoint: string; model: string; display_name: string | null };

/** 실제 모델 - 서버가 하나면 모델 이름만, 여럿이면 "서버 / 모델"(구분은 backend ai_models.LABEL_SEP와 같다). 이름을 준 모델의 툴팁 · 관리 표 둘째 줄 · 이름 칸의 흐린 글 */
export function formatModelId(model: { endpoint: string; model: string }, isMulti: boolean): string {
  return isMulti ? `${model.endpoint} / ${model.model}` : model.model;
}

/**
 * 모델 이름을 보이는 곳은 모두 이 함수(칩 · 다시 하기 창 · 관리 표 · AI 꼬리표 툴팁 · "낸 모델") - 관리자가 준 이름이 있으면 그것만(서버를 앞에 붙이지 않는다),
 * 없으면 실제 모델(formatModelId). 이름은 화면에만 - 요청 · 기억에는 selector를 쓴다(사용자 결정 2026-12-14)
 */
export function formatModelLabel(model: ModelName, isMulti: boolean): string {
  return model.display_name ?? formatModelId(model, isMulti);
}

/** 툴팁 글 - 이름을 준 모델은 이름 뒤에 실제 모델을 괄호로("Fast (GPU / glm-4)"), 이름이 없으면 보이는 글 그대로 */
export function describeModelTip(model: ModelName, isMulti: boolean): string {
  const id = formatModelId(model, isMulti);
  return model.display_name === null ? id : `${model.display_name} (${id})`;
}

function formatAgo(iso: string | null, t: Translate): string {
  const ago = relativeAgo(iso);
  if (ago === null) return "";
  return ago.unit === "now" ? t("ai.status.ago.now") : t(`ai.status.ago.${ago.unit}`, { n: ago.n });
}

/** 점의 뜻 - 마지막 호출이 성공 · 실패 · 기록 없음. ago가 빈 글이면 때 없이(모델 칩의 목록은 서버가 점만 준다) */
export function describeLastCall(dot: AiModelStatus["dot"], ago: string, t: Translate): string {
  if (dot === "none") return t("ai.status.never");
  return t(dot === "ok" ? "ai.status.lastOk" : "ai.status.lastFailed", { ago }).trim();
}

/** 마지막 성공(또는 실패) · 24시간 실패 수 · 중간 응답 시간(1초 아래는 ms, 넘으면 초 소수 한 자리) */
export function describeModelStatus(status: AiModelStatus, t: Translate): string {
  if (status.dot === "none") return describeLastCall("none", "", t);
  const parts = [
    describeLastCall(status.dot, formatAgo(status.dot === "ok" ? status.last_ok_at : status.last_failed_at, t), t),
    t("ai.status.failed24h", { n: status.failed_24h }),
  ];
  if (status.latency_ms !== null) {
    parts.push(status.latency_ms < 1000 ? t("ai.status.latencyMs", { ms: status.latency_ms }) : t("ai.status.latency", { s: (status.latency_ms / 1000).toFixed(1) }));
  }
  return parts.join(" · ");
}

interface ModelStatusProps {
  status: AiModelStatus;
  testId: string;
  /** 점만 - 글은 툴팁(좁은 칩) */
  compact?: boolean;
}

/** 점만 그리고 글은 툴팁 · 읽기 글로 - 좁은 칩 · 모델 칩의 목록 */
export function ModelDot({ dot, label, testId }: { dot: AiModelStatus["dot"]; label: string; testId?: string }) {
  return (
    <Tooltip label={label}>
      <span className="ai-status" data-testid={testId} data-dot={dot} role="img" aria-label={label}>
        <span className="ai-dot" data-dot={dot} aria-hidden />
      </span>
    </Tooltip>
  );
}

export function ModelStatus({ status, testId, compact = false }: ModelStatusProps) {
  const { t } = useI18n();
  const text = describeModelStatus(status, t);
  if (compact) return <ModelDot dot={status.dot} label={text} testId={testId} />;
  const dot = <span className="ai-dot" data-dot={status.dot} aria-hidden />;
  return (
    <span className="ai-status" data-testid={testId} data-dot={status.dot}>
      {dot}
      <span>{text}</span>
    </span>
  );
}
