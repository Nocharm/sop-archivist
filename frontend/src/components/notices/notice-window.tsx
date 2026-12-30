// 공지 창 - 왼쪽 게시 중 공지 목록(최신 먼저, 안 읽음 점), 오른쪽 고른 공지의 본문(Markdown, 앱 안 링크도 새 탭 - 창 뒤의 일을 덮지 않게).
// 목록은 접을 수 있다(본문을 창 폭으로 읽는다) - 접은 것은 이 브라우저에 남고, 접힌 동안 안 읽은 공지는 펴기 단추의 점으로 알린다.
"use client";

import { Megaphone, PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { Modal } from "@/components/modal";
import { EmptyState } from "@/components/ui/empty-state";
import { MarkdownView } from "@/components/ui/markdown-view";
import { Tooltip } from "@/components/ui/tooltip";
import type { NoticeFeed } from "@/lib/api-notices";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { getNoticeLang, hasUnread } from "@/lib/notices-model";
import { BUTTON_ICON } from "@/lib/ui-classes";
import { setUiPref, useUiPref } from "@/lib/use-ui-pref";

interface NoticeWindowProps {
  feed: NoticeFeed;
  selectedId: number | null;
  onSelect: (id: number) => void;
  onClose: () => void;
}

const LIST_ID = "notice-list";

export function NoticeWindow({ feed, selectedId, onSelect, onClose }: NoticeWindowProps) {
  const { t } = useI18n();
  const isFolded = useUiPref("noticeList") === "folded";
  const selected = feed.notices.find((notice) => notice.id === selectedId) ?? null;
  const foldLabel = t(isFolded ? "notices.list.show" : "notices.list.hide");
  return (
    <Modal title={t("notices.title")} testId="notice-window" size="wide" onClose={onClose}>
      {feed.notices.length === 0 ? (
        <EmptyState icon={Megaphone} testId="notice-window-empty" title={t("notices.empty")} compact />
      ) : (
        // 접으면 목록 칸은 단추 하나 폭만 남는다
        <div className={`grid gap-4 ${isFolded ? "grid-cols-[auto_minmax(0,1fr)]" : "grid-cols-[16rem_minmax(0,1fr)]"}`} data-list={isFolded ? "folded" : "open"} data-testid="notice-panes">
          <div className="grid content-start justify-items-start gap-1">
            <Tooltip label={foldLabel}>
              <button
                type="button"
                className={`${BUTTON_ICON} relative justify-self-start`}
                aria-label={foldLabel}
                aria-expanded={!isFolded}
                aria-controls={LIST_ID}
                data-testid="notice-list-fold"
                onClick={() => setUiPref("noticeList", isFolded ? "open" : "folded")}
              >
                {isFolded ? <PanelLeftOpen size={16} strokeWidth={1.5} aria-hidden /> : <PanelLeftClose size={16} strokeWidth={1.5} aria-hidden />}
                {isFolded && hasUnread(feed) && <span className="notice-item-dot absolute top-1 right-1" data-testid="notice-list-fold-dot" aria-hidden />}
              </button>
            </Tooltip>
            {!isFolded && (
              <ul id={LIST_ID} className="grid w-full content-start gap-px" aria-label={t("notices.title")}>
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
            )}
          </div>
          {/* 처음 초점은 읽을 글에 - 접기 단추에 가면 올리지 않은 툴팁이 뜬다 */}
          <article className="min-h-60 min-w-0 border-l border-line pl-4 outline-none" tabIndex={-1} data-modal-focus data-testid="notice-body">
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
