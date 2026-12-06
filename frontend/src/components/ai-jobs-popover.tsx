// 상단 바 AI 작업 목록 - 내가 속한 Bundle의 대기 · 실행 중과 하루 안에 끝난 요청을 Bundle → 요청으로 묶어 보인다(N12-R10).
// 여러 Bundle에 걸친 추천 점검 한 번은 "Bundle n개" 머리 아래 한 줄이다.
// 요청 한 줄: 종류(Section ranking) · 진행 n/N · 묶음 수 · 상태와 실패 이유 · 때. 누르면 그 Bundle의 Assign으로 간다. 취소 · 다시 시도는 없다
// (실패한 묶음은 추천을 다시 물을 때 서버가 몇 분 뒤 다시 쌓는다).
"use client";

import { Ban, CircleAlert, CircleCheck, Clock3, Loader2 } from "lucide-react";
import Link from "next/link";
import type { ReactNode, RefObject } from "react";

import { Menu } from "@/components/ui/menu";
import type { RecentAiRequest } from "@/lib/api-ai";
import { getRequestHref, getRequestOutcome, getTopError, groupRequestsByBundle, isRequestActive, type RequestOutcome } from "@/lib/ai-jobs-model";
import { hasPermission } from "@/lib/access";
import { formatKstShort } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import type { AiJobsSnapshot } from "@/lib/use-ai-jobs";

const OUTCOME_ICON: Record<RequestOutcome, ReactNode> = {
  running: <Loader2 size={14} strokeWidth={1.5} className="shrink-0 animate-spin text-accent" aria-hidden />,
  queued: <Clock3 size={14} strokeWidth={1.5} className="shrink-0 text-ink-3" aria-hidden />,
  failed: <CircleAlert size={14} strokeWidth={1.5} className="shrink-0 text-danger" aria-hidden />,
  stale: <Ban size={14} strokeWidth={1.5} className="shrink-0 text-ink-3" aria-hidden />,
  cancelled: <Ban size={14} strokeWidth={1.5} className="shrink-0 text-ink-3" aria-hidden />,
  done: <CircleCheck size={14} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />,
};

interface AiJobsPopoverProps {
  anchorRef: RefObject<HTMLElement | null>;
  snapshot: AiJobsSnapshot;
  onClose: () => void;
}

export function AiJobsPopover({ anchorRef, snapshot, onClose }: AiJobsPopoverProps) {
  const { t } = useI18n();
  const { me } = useSession();
  // 점검 탭은 참조 자료 관리 권한이 있어야 열린다(admin/page.tsx ADMIN_TABS) - 없는 사람의 줄은 링크가 아니다
  const canOpenEval = me !== null && hasPermission(me, "reference.manage");
  const groups = groupRequestsByBundle(snapshot.data?.requests ?? []);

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
    const href = getRequestHref(request, canOpenEval);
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
            {t(`aiJobs.status.${outcome}`)} · {t("aiJobs.groups", { n: request.groups })}
            {reason !== "" && ` · ${reason}`}
            {time !== "" && ` · ${time}`}
          </span>
        </span>
      </>
    );
    return href === null ? (
      <div key={request.request_id} className="menu-item cursor-default" data-testid={testId} data-outcome={outcome}>
        {body}
      </div>
    ) : (
      <Link key={request.request_id} href={href} role="menuitem" className="menu-item" data-testid={testId} data-outcome={outcome} onClick={onClose}>
        {body}
      </Link>
    );
  }

  return (
    <Menu anchorRef={anchorRef} onClose={onClose} testId="ai-jobs-popover" align="end" label={t("aiJobs.title")}>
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
    </Menu>
  );
}
