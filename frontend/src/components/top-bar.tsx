// 상단 막대 44px - 워드마크·버전, 묶음 안이면 묶음 자리(제목 메뉴 · 출력 언어 — components/bundles/bundle-bar.tsx), 오른쪽에 Members(수, 묶음 안 · 넓은 창만)· AI 작업 표시(하루 안에 작업이 있을 때만)·공지 확성기·설명서에 묻기(떠 있는 창, Ctrl+/)·설명서 단추·피드백 단추(FEEDBACK_URL이 있을 때만)·사용자 메뉴(계정·관리·레이아웃·로그아웃)와 언어 스위치. app-shell이 로그인한 모든 화면에 한 번 둔다.
"use client";

import { BookOpen, LogOut, MessageCircleQuestion, MessageSquare } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { createPortal } from "react-dom";

import { AiJobsIndicator } from "@/components/ai-jobs-indicator";
import { BundleBar } from "@/components/bundles/bundle-bar";
import { BundleMembersButton } from "@/components/bundles/bundle-members-button";
import { ManualChatWindow } from "@/components/manual-chat/manual-chat-window";
import { BrandLogo } from "@/components/brand-mark";
import { DevUserSwitcher } from "@/components/dev-user-switcher";
import { LangToggle } from "@/components/lang-toggle";
import { BackLink, NavProgress } from "@/components/nav-host";
import { NoticeButton } from "@/components/notices/notice-button";
import { NoticeWindow } from "@/components/notices/notice-window";
import { TopBarMore } from "@/components/top-bar-more";
import { Tooltip } from "@/components/ui/tooltip";
import { UserMenu } from "@/components/user-menu";
import type { RecentAiRequest } from "@/lib/api-ai";
import { isBundleUnavailable } from "@/lib/api-errors";
import { useBundle } from "@/lib/bundle-store";
import { parseBundlePath } from "@/lib/stages";
import { useI18n } from "@/lib/i18n";
import { hasPermission } from "@/lib/access";
import { getManualHref, MANUAL_PATH } from "@/lib/manual";
import { isManualChatKey, readManualScreen } from "@/lib/manual-chat-model";
import { useKeyHandler } from "@/lib/use-key-handler";
import { closeManualChat, openManualChat, toggleManualChat, useManualChatOpening } from "@/lib/use-manual-chat";
import { useSession } from "@/lib/session";
import { useNotices } from "@/lib/use-notices";
import { useWidthStage } from "@/lib/use-width-stage";

// next.config.ts env가 package.json version을 빌드 때 인라인한다
const APP_VERSION = process.env.APP_VERSION ?? "";

export function TopBar() {
  const { t } = useI18n();
  const { me, signOut } = useSession();
  const pathname = usePathname();
  const inBundle = parseBundlePath(pathname);
  const { bundle, error: bundleError } = useBundle(inBundle?.bundleId ?? null);
  // 못 여는 Bundle이면 묶음 안 내비(뒤로·구분선·제목)를 그리지 않는다 - 화면의 목록으로 가기 단추가 길이다
  const isBundleLoadFailed = inBundle !== null && isBundleUnavailable(bundleError) && bundle === null;
  const isBundleOpen = inBundle !== null && !isBundleLoadFailed;
  const notices = useNotices(pathname);
  // 좁은 창(1280 아래)의 묶음 안은 막대가 모자라다 - AI 작업 · 공지 · 설명서 · 피드백을 ⋯ 하나로 접어 묶음 제목에 자리를 준다(사용자 요청 2026-12-12)
  const widthStage = useWidthStage();
  const isFolded = isBundleOpen && widthStage === "narrow";
  // 목록 줄의 Try another model로 연 AI 요청 - AI 단추의 목록과 ⋯ 메뉴의 목록이 함께 열고, 창은 AiJobsIndicator 하나가 그린다
  const [listRetry, setListRetry] = useState<RecentAiRequest | null>(null);
  // 설명서에 묻기 - 닫으면 창은 사라지고 대화는 이 탭에 남는다(lib/use-manual-chat.ts - 여닫음도 거기, 배정 화면의 문단 메뉴 · 알림이 함께 연다). Ctrl+/ (맥 ⌘/)는 어느 화면에서든 여닫는다
  const { isOpen: isChatOpen } = useManualChatOpening();
  useKeyHandler((event) => {
    if (!isManualChatKey(event)) return;
    event.preventDefault();
    toggleManualChat();
  }, me !== null);

  return (
    <header className="tb" data-testid="top-bar">
      <Link href="/" data-testid="top-bar-service" className="tb-brand shrink-0 whitespace-nowrap">
        <BrandLogo height={17} />
        <span className="sr-only">SOP Archivist</span>
      </Link>
      {/* system.view가 있으면 버전이 관리 > Updates로 가는 길 - 지금 올라간 번호에서 바로 기록을 본다 */}
      {me !== null && hasPermission(me, "system.view") ? (
        <Tooltip label={t("topBar.versionLink")}>
          <Link href="/admin?tab=updates" data-testid="top-bar-version" className="tb-dim shrink-0 whitespace-nowrap font-mono text-[11px] hover:underline">
            {`v${APP_VERSION}`}
          </Link>
        </Tooltip>
      ) : (
        <span data-testid="top-bar-version" className="tb-dim shrink-0 whitespace-nowrap font-mono text-[11px]">
          {`v${APP_VERSION}`}
        </span>
      )}
      {!isBundleLoadFailed && <BackLink />}
      {isBundleOpen && (
        <>
          <span className="tb-sep" aria-hidden />
          {bundle && <BundleBar bundle={bundle} />}
        </>
      )}
      <span className="flex-1" />
      {/* 구성원은 막대 오른쪽 무리 맨 앞(사용자 결정 2026-12-15) - 좁은 창은 제목 메뉴에서만 연다 */}
      {isBundleOpen && bundle && !isFolded && <BundleMembersButton bundle={bundle} />}
      <AiJobsIndicator isFolded={isFolded} listRetry={listRetry} onListRetry={setListRetry} />
      {isFolded && <TopBarMore noticeFeed={notices.feed} onOpenNotices={() => notices.open()} onRetryAi={setListRetry} onOpenChat={() => openManualChat()} />}
      {/* 공지 - 게시 중인 것을 다시 보고, 안 읽은 것이 있으면 점. 중요 공지는 들어올 때 한 번 저절로 열린다(use-notices) */}
      {me && !isFolded && <NoticeButton feed={notices.feed} onOpen={() => notices.open()} />}
      {/* 창은 body로 - 막대(.tb) 안에 그리면 막대의 단추 · 포커스 색을 물려받고(라이트에서 닫기 ×가 거의 안 보였다) 다른 창 밑에 깔린다 */}
      {notices.isOpen &&
        notices.feed !== null &&
        createPortal(<NoticeWindow feed={notices.feed} selectedId={notices.selectedId} onSelect={notices.select} onClose={notices.close} />, document.body)}
      {me && !isFolded && (
        <Tooltip label={t("manualChat.open")}>
          <button
            type="button"
            className="btn ghost icon"
            aria-label={t("manualChat.open")}
            aria-pressed={isChatOpen}
            data-testid="top-bar-manual-chat"
            onClick={toggleManualChat}
          >
            <MessageCircleQuestion size={16} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      )}
      {isChatOpen && createPortal(<ManualChatWindow screen={readManualScreen(pathname)} onClose={closeManualChat} />, document.body)}
      {/* 지금 화면을 설명하는 조각에서 열린다. 하던 일을 덮지 않게 새 탭으로 */}
      {pathname !== MANUAL_PATH && !isFolded && (
        <Tooltip label={t("nav.manual")}>
          <a className="btn ghost icon" href={getManualHref(pathname)} target="_blank" rel="noreferrer" aria-label={t("nav.manual")} data-testid="top-bar-manual">
            <BookOpen size={16} strokeWidth={1.5} aria-hidden />
          </a>
        </Tooltip>
      )}
      {/* 피드백 허브(서버 FEEDBACK_URL) - 사용자 메뉴에도 있지만 설명서 옆에 한 번 눌러 닿게. 설정이 없으면 안 그린다 */}
      {me?.feedback_url && !isFolded && (
        <Tooltip label={t("nav.feedback")}>
          <a className="btn ghost icon" href={me.feedback_url} target="_blank" rel="noreferrer" aria-label={t("nav.feedback")} data-testid="top-bar-feedback">
            <MessageSquare size={16} strokeWidth={1.5} aria-hidden />
          </a>
        </Tooltip>
      )}
      <DevUserSwitcher />
      <UserMenu />
      {/* 신원을 못 읽었을 때(/api/me 실패)도 로그아웃은 늘 할 수 있어야 한다 - 메뉴가 없으니 단추로 */}
      {!me && (
        <button type="button" data-testid="top-bar-signout" className="btn ghost" onClick={signOut}>
          <LogOut size={16} strokeWidth={1.5} aria-hidden />
          {t("nav.signOut")}
        </button>
      )}
      <LangToggle testId="top-bar-lang" tone="chrome" />
      <NavProgress />
    </header>
  );
}
