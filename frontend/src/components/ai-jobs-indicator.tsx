// 상단 바 AI 작업 표시 - 공용 폴러(lib/use-ai-jobs.ts)를 로그인한 동안 켜 두고, 도는 요청 수(스피너) · 보지 않은 실패(배지) · 상태를 못 받음을
// 한 단추로 보인다. 누르면 작업 목록이 열린다. 하루 안에 작업이 없으면 숨는다(AI 보조 순위가 꺼져 있으면 늘 숨는다, N12-R10).
"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useRef, useState } from "react";

import { AiJobsPopover } from "@/components/ai-jobs-popover";
import { AiRetryDialog } from "@/components/ai-retry-dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { findNewRetryable, listFailedRequestIds, listRetrySiblings, readRetrySeen, saveRetrySeen, summarizeAiJobs } from "@/lib/ai-jobs-model";
import type { RecentAiRequest } from "@/lib/api-ai";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { markFailuresSeen, useAiJobsPolling, useAiJobsSnapshot, useSeenFailures } from "@/lib/use-ai-jobs";

/** isFolded - 좁은 창의 묶음 안에서는 단추를 ⋯ 메뉴(top-bar-more.tsx)로 접는다. 폴러는 여기서 켜 두므로 그때도 그린다(아무것도 보이지 않는다) */
export function AiJobsIndicator({ isFolded = false }: { isFolded?: boolean }) {
  const { t } = useI18n();
  const { me } = useSession();
  // 직원 행이 없는 첫 로그인(/api/me의 name이 빈 글)은 묶음이 없고 목록이 늘 403이다 - 폴러를 켜지 않는다
  const loginId = me && me.name !== "" ? me.login_id : null;
  useAiJobsPolling(loginId);
  const snapshot = useAiJobsSnapshot();
  const seen = useSeenFailures();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // 다시 하기 창 - 이 탭에서 처음 본 다시 할 만한 실패는 저절로 묻고(본 것은 sessionStorage), 목록 줄의 단추로도 연다
  const [retrySeen, setRetrySeen] = useState<ReadonlySet<string>>(readRetrySeen);
  const [listRetry, setListRetry] = useState<RecentAiRequest | null>(null);
  const retryRequest = listRetry ?? (loginId === null ? null : findNewRetryable(snapshot.data, retrySeen));
  const summary = summarizeAiJobs(snapshot.data, snapshot.error, seen);

  function closeRetry() {
    if (retryRequest === null) return;
    // 같은 기능 · 같은 모델의 다른 실패도 이 답으로 닫는다 - 서버가 한동안 답하지 않을 때 요청마다 창이 줄줄이 뜨지 않게
    const answered = listRetrySiblings(snapshot.data, retryRequest);
    const next = new Set([...retrySeen, ...answered]);
    setRetrySeen(next);
    saveRetrySeen(next);
    markFailuresSeen(answered); // 창으로 본 실패는 배지에서 뺀다
    setListRetry(null);
  }

  const retryDialog = retryRequest !== null && <AiRetryDialog key={retryRequest.request_id} request={retryRequest} isAuto={listRetry === null} onClose={closeRetry} />;
  if (isFolded || loginId === null || (summary.state === "hidden" && !open)) return retryDialog || null;

  const parts: string[] = [];
  if (summary.active > 0) parts.push(t("aiJobs.tipActive", { n: summary.active }));
  if (summary.failedUnseen > 0) parts.push(t("aiJobs.tipFailed", { n: summary.failedUnseen }));
  if (snapshot.error !== null) parts.push(t("aiJobs.tipError"));
  const label = parts.length === 0 ? t("aiJobs.tipIdle") : `${t("aiJobs.title")}: ${parts.join(" · ")}`;

  function toggle() {
    if (!open) {
      // 열어 본 실패는 배지에서 뺀다
      markFailuresSeen(listFailedRequestIds(snapshot.data));
    }
    setOpen((value) => !value);
  }

  return (
    <>
      <Tooltip label={label} align="end" suppressed={open}>
        <button ref={triggerRef} type="button" className={summary.active > 0 || summary.failedUnseen > 0 ? "btn ghost" : "btn ghost icon"} data-testid="top-bar-ai" data-state={summary.state} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
          {summary.active > 0 ? <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden /> : <Sparkles size={16} strokeWidth={1.5} aria-hidden />}
          {summary.active > 0 && (
            <span className="font-mono text-[12px] tabular-nums" data-testid="top-bar-ai-active">
              {summary.active}
            </span>
          )}
          {summary.failedUnseen > 0 && (
            <span className="schip" data-tone="danger" data-size="sm" data-testid="top-bar-ai-failed">
              {summary.failedUnseen}
            </span>
          )}
        </button>
      </Tooltip>
      {open && (
        <AiJobsPopover
          anchorRef={triggerRef}
          snapshot={snapshot}
          onClose={() => setOpen(false)}
          onRetry={(request) => {
            setOpen(false);
            setListRetry(request);
          }}
        />
      )}
      {retryDialog}
    </>
  );
}
