// 모델 상태 한 줄(점 + "3 min ago OK · 0 failed in 24 h · 1.2 s")과 모델 이름 꼴 - 관리 AI 탭 · 모델 칩 · 다시 보내기 창이 같은 글을 쓴다.
// 상태는 서버가 사용량 행에서 센 값(`/admin/ai/models`)을 그리기만 한다 - 화면이 따로 묻거나 세지 않는다.
"use client";

import { Tooltip } from "@/components/ui/tooltip";
import type { AiModelStatus } from "@/lib/api";
import { relativeAgo } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** 서버가 하나면 모델 이름만, 여럿이면 "서버 / 모델" */
export function formatModelLabel(model: { endpoint: string; model: string }, isMulti: boolean): string {
  return isMulti ? `${model.endpoint} / ${model.model}` : model.model;
}

function formatAgo(iso: string | null, t: Translate): string {
  const ago = relativeAgo(iso);
  if (ago === null) return "";
  return ago.unit === "now" ? t("ai.status.ago.now") : t(`ai.status.ago.${ago.unit}`, { n: ago.n });
}

/** 마지막 성공(또는 실패) · 24시간 실패 수 · 중간 응답 시간(1초 아래는 ms, 넘으면 초 소수 한 자리) */
export function describeModelStatus(status: AiModelStatus, t: Translate): string {
  if (status.dot === "none") return t("ai.status.never");
  const parts = [
    status.dot === "ok" ? t("ai.status.lastOk", { ago: formatAgo(status.last_ok_at, t) }) : t("ai.status.lastFailed", { ago: formatAgo(status.last_failed_at, t) }),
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

export function ModelStatus({ status, testId, compact = false }: ModelStatusProps) {
  const { t } = useI18n();
  const text = describeModelStatus(status, t);
  const dot = <span className="ai-dot" data-dot={status.dot} aria-hidden />;
  if (compact) {
    return (
      <Tooltip label={text}>
        <span className="ai-status" data-testid={testId} data-dot={status.dot} role="img" aria-label={text}>
          {dot}
        </span>
      </Tooltip>
    );
  }
  return (
    <span className="ai-status" data-testid={testId} data-dot={status.dot}>
      {dot}
      <span>{text}</span>
    </span>
  );
}
