// 공지 창 - 왼쪽 게시 중 공지 목록(최신 먼저, 안 읽음 점), 오른쪽 고른 공지의 본문(Markdown, 앱 안 링크도 새 탭 - 창 뒤의 일을 덮지 않게).
"use client";

import { Megaphone } from "lucide-react";

import { Modal } from "@/components/modal";
import { EmptyState } from "@/components/ui/empty-state";
import { MarkdownView } from "@/components/ui/markdown-view";
import type { NoticeFeed } from "@/lib/api-notices";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { getNoticeLang } from "@/lib/notices-model";

interface NoticeWindowProps {
  feed: NoticeFeed;
  selectedId: number | null;
  onSelect: (id: number) => void;
  onClose: () => void;
}

export function NoticeWindow({ feed, selectedId, onSelect, onClose }: NoticeWindowProps) {
  const { t } = useI18n();
  const selected = feed.notices.find((notice) => notice.id === selectedId) ?? null;
  return (
    <Modal title={t("notices.title")} testId="notice-window" size="xl" onClose={onClose}>
      {feed.notices.length === 0 ? (
        <EmptyState icon={Megaphone} testId="notice-window-empty" title={t("notices.empty")} compact />
      ) : (
        <div className="grid grid-cols-[15rem_minmax(0,1fr)] gap-4">
          <ul className="grid content-start gap-px" aria-label={t("notices.title")}>
            {feed.notices.map((notice) => (
              <li key={notice.id}>
                <button
                  type="button"
                  className="notice-item"
                  aria-current={notice.id === selectedId ? "true" : undefined}
                  data-testid={`notice-item-${notice.id}`}
                  data-read={notice.is_read}
                  onClick={() => onSelect(notice.id)}
                >
                  <span className="notice-item-title">{notice.title}</span>
                  <span className="flex items-center gap-2 text-xs text-ink-3">
                    <span className="tabular-nums">{formatKst(notice.starts_at).slice(5, 10)}</span>
                    {notice.importance === "important" && <span className="font-semibold text-ink-2">{t("notices.important")}</span>}
                    {!notice.is_read && <span className="notice-item-dot" aria-label={t("notices.unread")} />}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <article className="min-h-60 min-w-0 border-l border-line pl-4" data-testid="notice-body">
            {selected !== null && (
              <>
                <h3 className="text-base font-semibold text-ink">{selected.title}</h3>
                <p className="mb-3 text-xs tabular-nums text-ink-3">{formatKst(selected.starts_at).slice(0, 10)}</p>
                <MarkdownView source={selected.body_md} className="md-notice" openAppLinksInNewTab lang={getNoticeLang(selected.body_md)} testId="notice-body-text" />
              </>
            )}
          </article>
        </div>
      )}
    </Modal>
  );
}
