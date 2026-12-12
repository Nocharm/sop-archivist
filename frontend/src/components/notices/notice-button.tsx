// 상단 바 확성기 - 게시 중 공지 창을 연다. 안 읽은 공지가 있으면 점(판정 notices-model hasUnread).
"use client";

import { Megaphone } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import type { NoticeFeed } from "@/lib/api-notices";
import { useI18n } from "@/lib/i18n";
import { hasUnread } from "@/lib/notices-model";

export function NoticeButton({ feed, onOpen }: { feed: NoticeFeed | null; onOpen: () => void }) {
  const { t } = useI18n();
  const isUnread = hasUnread(feed);
  const label = isUnread ? t("notices.buttonUnread") : t("notices.title");
  return (
    <Tooltip label={label}>
      <button type="button" className="btn ghost icon relative" aria-label={label} data-testid="notice-button" disabled={feed === null} onClick={onOpen}>
        <Megaphone size={16} strokeWidth={1.5} aria-hidden />
        {isUnread && <span className="notice-dot" data-testid="notice-dot" aria-hidden />}
      </button>
    </Tooltip>
  );
}
