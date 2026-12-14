// 좁은 창(1280 아래)의 묶음 안 상단 막대 - AI 작업 · 공지 · 설명서 · 피드백을 ⋯ 단추 하나에 모은다(사용자 요청 2026-12-12, 극단 자료 점검 M1).
// 알림은 단추의 배지로만(도는 AI 요청 수 · 보지 않은 실패 · 안 읽은 공지 점). AI 작업 목록은 메뉴 안의 하위 메뉴로 열리고,
// 화면 오른쪽에 자리가 없으면 왼쪽으로 뒤집힌다(pickFlyoutSide - 사용자 메뉴의 Layout과 같다). 하위 메뉴는 메뉴 안에 그려 메뉴 층 위에 서고,
// 항목과 하위 메뉴 사이 틈은 하위 메뉴의 투명 다리(.tb-more-ai::before)가 메워 포인터가 건너는 동안 닫히지 않는다(기다리는 타이머 없이).
"use client";

import { BookOpen, ChevronRight, Ellipsis, Loader2, Megaphone, MessageCircleQuestion, MessageSquare, Sparkles } from "lucide-react";
import { usePathname } from "next/navigation";
import { useRef, useState, type KeyboardEvent } from "react";

import { AiJobsList } from "@/components/ai-jobs-list";
import { Menu } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { listFailedRequestIds, summarizeAiJobs } from "@/lib/ai-jobs-model";
import type { RecentAiRequest } from "@/lib/api-ai";
import type { NoticeFeed } from "@/lib/api-notices";
import { pickFlyoutSide } from "@/lib/flyout";
import { useI18n } from "@/lib/i18n";
import { getManualHref, MANUAL_PATH } from "@/lib/manual";
import { hasUnread } from "@/lib/notices-model";
import { useSession } from "@/lib/session";
import { markFailuresSeen, useAiJobsSnapshot, useSeenFailures } from "@/lib/use-ai-jobs";

const AI_FLYOUT_WIDTH = 340; // px - .tb-more-ai 폭과 같은 값(요청 줄의 종류 · 진행 · 상태가 한 줄씩 드는 폭)

interface TopBarMoreProps {
  noticeFeed: NoticeFeed | null;
  onOpenNotices: () => void;
  /** 실패 줄의 Try another model - 다시 하기 창을 연다(창은 상단 바의 AiJobsIndicator 하나가 그린다) */
  onRetryAi: (request: RecentAiRequest) => void;
  /** 설명서에 묻기 창을 연다(창은 상단 바가 그린다) */
  onOpenChat: () => void;
}

export function TopBarMore({ noticeFeed, onOpenNotices, onRetryAi, onOpenChat }: TopBarMoreProps) {
  const { t } = useI18n();
  const { me } = useSession();
  const pathname = usePathname();
  const snapshot = useAiJobsSnapshot();
  const seen = useSeenFailures();
  const [open, setOpen] = useState(false);
  const [flyout, setFlyout] = useState<"right" | "left" | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const aiRef = useRef<HTMLButtonElement>(null);
  // 글쇠로 열었으면 하위 메뉴가 그려지는 순간 첫 줄로 포커스(그리기 전에는 줄이 없다)
  const focusOnOpen = useRef(false);
  if (me === null) return null;

  const summary = summarizeAiJobs(snapshot.data, snapshot.error, seen);
  // 상단 AI 단추가 보일 때와 같다 - 첫 로그인(직원 행 없음)이거나 하루 안에 작업이 없으면 항목이 없다
  const isAiShown = me.name !== "" && summary.state !== "hidden";
  const isUnread = hasUnread(noticeFeed);
  const hasManual = pathname !== MANUAL_PATH;
  const alerts = [
    summary.active > 0 ? t("aiJobs.tipActive", { n: summary.active }) : "",
    summary.failedUnseen > 0 ? t("aiJobs.tipFailed", { n: summary.failedUnseen }) : "",
    isUnread ? t("notices.buttonUnread") : "",
  ].filter((text) => text !== "");
  const label = alerts.length === 0 ? t("topBar.more") : `${t("topBar.more")}: ${alerts.join(" · ")}`;

  function openFlyout(focusFirst = false) {
    const anchor = aiRef.current?.getBoundingClientRect();
    if (!anchor) return;
    if (flyout === null) markFailuresSeen(listFailedRequestIds(snapshot.data)); // 열어 본 실패는 배지에서 뺀다(AI 단추와 같다)
    setFlyout(pickFlyoutSide(anchor, AI_FLYOUT_WIDTH, window.innerWidth));
    focusOnOpen.current = focusFirst;
  }

  function closeAll() {
    setFlyout(null);
    setOpen(false);
  }

  function handleAiKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      openFlyout(true);
    }
  }

  // 하위 메뉴 안에서 Esc는 하위 메뉴만 닫고 AI 항목으로 돌아간다
  function handleFlyoutKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (flyout !== null && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setFlyout(null);
      aiRef.current?.focus();
    }
  }

  return (
    <>
      <Tooltip label={label} align="end" suppressed={open}>
        <button
          ref={triggerRef}
          type="button"
          className={summary.active > 0 || summary.failedUnseen > 0 ? "btn ghost relative" : "btn ghost icon relative"}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          data-testid="top-bar-more"
          onClick={() => (open ? closeAll() : setOpen(true))}
        >
          {/* 안 읽은 공지 점은 아이콘 귀퉁이에 - 단추 귀퉁이면 넓어진 단추의 실패 배지와 겹친다 */}
          <span className="relative inline-flex">
            {summary.active > 0 ? <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden /> : <Ellipsis size={16} strokeWidth={1.5} aria-hidden />}
            {isUnread && <span className="notice-dot tb-more-icon-dot" data-testid="top-bar-more-dot" aria-hidden />}
          </span>
          {summary.active > 0 && (
            <span className="font-mono text-[12px] tabular-nums" data-testid="top-bar-more-ai-active">
              {summary.active}
            </span>
          )}
          {summary.failedUnseen > 0 && (
            <span className="schip" data-tone="danger" data-size="sm" data-testid="top-bar-more-ai-failed">
              {summary.failedUnseen}
            </span>
          )}
        </button>
      </Tooltip>
      {open && (
        <Menu anchorRef={triggerRef} onClose={closeAll} testId="top-bar-more-menu" align="end" label={t("topBar.more")} scroll={false}>
          {isAiShown && (
            <div className="relative" onMouseEnter={() => openFlyout()} onMouseLeave={() => setFlyout(null)} onKeyDown={handleFlyoutKeyDown}>
              <button
                ref={aiRef}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={flyout !== null}
                className="menu-item"
                data-testid="top-bar-more-ai"
                data-flyout-open={flyout !== null ? "" : undefined}
                onClick={() => (flyout ? setFlyout(null) : openFlyout())}
                onKeyDown={handleAiKeyDown}
              >
                <Sparkles size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
                {t("aiJobs.title")}
                {summary.active > 0 && <span className="font-mono text-[12px] tabular-nums text-ink-3">{summary.active}</span>}
                {summary.failedUnseen > 0 && (
                  <span className="schip" data-tone="danger" data-size="sm">
                    {summary.failedUnseen}
                  </span>
                )}
                <ChevronRight size={14} strokeWidth={1.5} className="ml-auto text-ink-4" aria-hidden />
              </button>
              {flyout && (
                <div
                  ref={(element) => {
                    if (element === null || !focusOnOpen.current) return;
                    focusOnOpen.current = false;
                    element.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
                  }}
                  className="menu flyout tb-more-ai"
                  data-side={flyout}
                  role="menu"
                  aria-label={t("aiJobs.title")}
                  data-testid="top-bar-more-ai-flyout"
                >
                  <div className="tb-more-ai-list">
                    <AiJobsList
                      snapshot={snapshot}
                      onClose={closeAll}
                      onRetry={(request) => {
                        closeAll();
                        onRetryAi(request);
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            data-testid="top-bar-more-notices"
            disabled={noticeFeed === null}
            onClick={() => {
              closeAll();
              onOpenNotices();
            }}
          >
            <Megaphone size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
            {t("notices.title")}
            {isUnread && <span className="tb-more-dot" aria-label={t("notices.buttonUnread")} role="img" />}
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            data-testid="top-bar-more-manual-chat"
            onClick={() => {
              closeAll();
              onOpenChat();
            }}
          >
            <MessageCircleQuestion size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
            {t("manualChat.title")}
          </button>
          {hasManual && (
            <a href={getManualHref(pathname)} target="_blank" rel="noreferrer" role="menuitem" className="menu-item" data-testid="top-bar-more-manual" onClick={closeAll}>
              <BookOpen size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
              {t("nav.manual")}
            </a>
          )}
          {me.feedback_url && (
            <a href={me.feedback_url} target="_blank" rel="noreferrer" role="menuitem" className="menu-item" data-testid="top-bar-more-feedback" onClick={closeAll}>
              <MessageSquare size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
              {t("nav.feedback")}
            </a>
          )}
        </Menu>
      )}
    </>
  );
}
