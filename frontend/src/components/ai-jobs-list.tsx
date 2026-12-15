// 상단 바 AI 작업 목록(메뉴 안의 내용) - AI 작업 단추의 떠 있는 목록(ai-jobs-popover.tsx)과 좁은 창 ⋯ 메뉴의 하위 메뉴(top-bar-more.tsx)가 같이 쓴다. 내가 속한 Bundle의 대기 · 실행 중과 하루 안에 끝난 요청을 Bundle → 요청으로 묶어 보인다(N12-R10).
// 여러 Bundle에 걸친 추천 점검 한 번은 "Bundle n개" 머리 아래 한 줄이다.
// 요청 한 줄: 종류(Section ranking) · 진행 n/N · 묶음 수 · 상태와 실패 이유 · 때. 누르면 그 Bundle의 Assign으로 간다. 취소는 없다.
// 다시 해 볼 만한 내 실패(서버 retryable)에는 줄 아래 "다시 하기"가 다시 하기 창을 연다(onRetry - 떠 있는 목록과 ⋯ 메뉴의 목록 모두).
// 답하지 않는 모델을 서버가 다른 모델로 넘겼으면 줄에 "A → B로 넘김"(done), 모두 답하지 않았으면 불러 본 차례 "A → B"(failed)를 보인다.
"use client";

import { Ban, CircleAlert, CircleCheck, Clock3, Loader2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { formatSelectorLabel } from "@/components/ai-model-chip";
import { getUserAiModels, type RecentAiRequest } from "@/lib/api-ai";
import { getRequestHref, getRequestOutcome, getTopError, groupRequestsByBundle, isRequestActive, type RequestOutcome } from "@/lib/ai-jobs-model";
import { formatKstShort } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import type { AiJobsSnapshot } from "@/lib/use-ai-jobs";
import { useLoaded } from "@/lib/use-loaded";

const OUTCOME_ICON: Record<RequestOutcome, ReactNode> = {
  running: <Loader2 size={14} strokeWidth={1.5} className="shrink-0 animate-spin text-accent" aria-hidden />,
  queued: <Clock3 size={14} strokeWidth={1.5} className="shrink-0 text-ink-3" aria-hidden />,
  failed: <CircleAlert size={14} strokeWidth={1.5} className="shrink-0 text-danger" aria-hidden />,
  stale: <Ban size={14} strokeWidth={1.5} className="shrink-0 text-ink-3" aria-hidden />,
  cancelled: <Ban size={14} strokeWidth={1.5} className="shrink-0 text-ink-3" aria-hidden />,
  done: <CircleCheck size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />,
};

interface AiJobsListProps {
  snapshot: AiJobsSnapshot;
  /** 요청 줄을 눌러 그 Bundle로 갈 때 - 목록을 품은 메뉴를 닫는다 */
  onClose: () => void;
  /** 실패 줄의 "다시 하기" - 없으면 단추를 두지 않는다 */
  onRetry?: (request: RecentAiRequest) => void;
}

export function AiJobsList({ snapshot, onClose, onRetry }: AiJobsListProps) {
  const { t } = useI18n();
  const groups = groupRequestsByBundle(snapshot.data?.requests ?? []);
  const models = useLoaded((signal) => getUserAiModels(signal)); // 모델 이름 꼴(관리자가 준 이름)만 읽는다 - 받기 전에는 선택자 그대로
  const nameModel = (selector: string) => formatSelectorLabel(models.data, selector);

  /** 넘긴 흔적 - 끝난 요청은 "A → B로 넘김", 실패한 요청은 불러 본 차례 "A → B". 넘기지 않았으면 빈 글 */
  function describeSwitch(request: RecentAiRequest, outcome: RequestOutcome): string {
    if (outcome === "failed") return request.tried_models.length > 1 ? request.tried_models.map(nameModel).join(" → ") : "";
    return request.switched_from === "" || request.model === "" ? "" : t("aiJobs.switched", { from: nameModel(request.switched_from), model: nameModel(request.model) });
  }

  function translateError(code: string): string {
    const key = `ai.error.${code}`;
    const text = t(key);
    return text === key ? code : text;
  }

  function renderRequest(request: RecentAiRequest) {
    const outcome = getRequestOutcome(request);
    const reason = outcome === "failed" ? translateError(getTopError(request)) : "";
    const time = formatKstShort(isRequestActive(request) ? request.created_at : request.finished_at);
    const testId = `ai-jobs-request-${request.request_id}`;
    const switched = describeSwitch(request, outcome);
    const href = getRequestHref(request);
    const body = (
      <>
        {OUTCOME_ICON[outcome]}
        <span className="min-w-0 flex-1">
          <span className="block truncate">
            {t(`ai.kind.${request.kind}`)}
            <span className="ml-2 font-mono text-[12px] tabular-nums text-ink-3" data-testid={`${testId}-progress`}>
              {t("aiJobs.progress", { done: request.jobs.done, total: request.total })}
            </span>
          </span>
          <span className="block truncate text-[12px] text-ink-3" data-testid={`${testId}-status`}>
            {t(`aiJobs.status.${outcome}`)} · {t("aiJobs.groups", { n: request.paragraphs })}
            {reason !== "" && ` · ${reason}`}
            {time !== "" && ` · ${time}`}
          </span>
          {switched !== "" && (
            <span className="block truncate text-[12px] text-warn" data-testid={`${testId}-switched`}>
              {switched}
            </span>
          )}
        </span>
      </>
    );
    const row = (
      <Link key={request.request_id} href={href} role="menuitem" className="menu-item ai-jobs-row" data-testid={testId} data-outcome={outcome} onClick={onClose}>
        {body}
      </Link>
    );
    if (onRetry === undefined || !request.retryable) return row;
    return (
      <Fragment key={request.request_id}>
        {row}
        <button type="button" role="menuitem" className="menu-item ai-jobs-retry" data-testid={`${testId}-retry`} onClick={() => onRetry(request)}>
          <RotateCcw size={14} strokeWidth={1.5} aria-hidden />
          {t("aiJobs.retry")}
        </button>
      </Fragment>
    );
  }

  return (
    <>
      <div className="menu-label">{t("aiJobs.title")}</div>
      {groups.length === 0 && (
        <p className="px-2 py-1.5 text-[12px] text-ink-3" data-testid="ai-jobs-empty">
          {t("aiJobs.empty")}
        </p>
      )}
      {groups.map((group) => (
        <div key={group.key} role="group" aria-label={group.bundleCount > 1 ? t("aiJobs.bundles", { n: group.bundleCount }) : group.bundleCode} data-testid={`ai-jobs-${group.key}`}>
          <div className="menu-label truncate">
            {group.bundleCount > 1 ? (
              t("aiJobs.bundles", { n: group.bundleCount })
            ) : (
              <>
                <span className="font-mono">{group.bundleCode}</span> {group.bundleTitle}
              </>
            )}
          </div>
          {group.requests.map(renderRequest)}
        </div>
      ))}
    </>
  );
}
