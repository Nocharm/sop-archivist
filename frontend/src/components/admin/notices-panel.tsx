// 관리 > 공지(notice.manage) - 공지 목록(상태 · 게시 기간 · 읽은 사람 / 들어온 사람)과 쓰기 · 고치기 · 지우기. 수는 서버가 센다.
"use client";

import { Megaphone, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { NoticeEditModal } from "@/components/admin/notice-edit-modal";
import { PanelTitle } from "@/components/admin/panel-title";
import { InlineNotice } from "@/components/inline-notice";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { MorphButton } from "@/components/ui/morph-button";
import { showToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { humanizeApiError } from "@/lib/api-errors";
import { deleteNotice, listManagedNotices, type ManagedNotice, type NoticeStatus } from "@/lib/api-notices";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { formatPeriod } from "@/lib/notices-admin-model";
import { BUTTON_PRIMARY } from "@/lib/ui-classes";
import { useLoaded } from "@/lib/use-loaded";

// 게시 중만 강조색 - 예정 · 끝남은 흐리게
const STATUS_TONE: Record<NoticeStatus, string> = { scheduled: "quiet", live: "active", ended: "muted" };

type Editing = { kind: "new" } | { kind: "edit"; notice: ManagedNotice } | null;

export function NoticesPanel() {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => listManagedNotices(signal));
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<ManagedNotice | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const notices = loaded.data;

  const handleDelete = async (notice: ManagedNotice) => {
    setIsDeleting(true);
    try {
      await deleteNotice(notice.id);
      showToast(t("admin.notices.deleted"));
      setDeleting(null);
      loaded.reload();
    } catch (caught) {
      showToast(humanizeApiError(caught, t), "error");
    } finally {
      setIsDeleting(false);
    }
  };

  const columns: DataColumn<ManagedNotice>[] = [
    {
      key: "title",
      header: t("admin.notices.col.title"),
      card: "title",
      grow: true,
      minWidth: 220,
      cell: (notice) => (
        <span className="flex min-w-0 items-center gap-2">
          {notice.importance === "important" && (
            <span className="pill warn shrink-0" data-testid={`notice-row-${notice.id}-important`}>
              {t("admin.notices.important")}
            </span>
          )}
          <span className="truncate">{notice.title}</span>
        </span>
      ),
    },
    {
      key: "status",
      header: t("admin.notices.col.status"),
      card: "badge",
      nowrap: true,
      cell: (notice) => (
        <span className={`pill ${STATUS_TONE[notice.status]}`} data-testid={`notice-row-${notice.id}-status`} data-status={notice.status}>
          {t(`admin.notices.status.${notice.status}`)}
        </span>
      ),
    },
    { key: "period", header: t("admin.notices.col.period"), nowrap: true, cell: (notice) => <span className="tabular-nums text-ink-2">{formatPeriod(notice.start_date, notice.end_date)}</span> },
    {
      key: "reads",
      header: (
        <Tooltip label={t("admin.notices.readsTip")}>
          <span>{t("admin.notices.col.reads")}</span>
        </Tooltip>
      ),
      cardLabel: t("admin.notices.col.reads"),
      align: "end",
      nowrap: true,
      cell: (notice) => (
        <span className="tabular-nums text-ink-2" data-testid={`notice-row-${notice.id}-reads`}>
          {notice.read_count} / {notice.visitor_count}
        </span>
      ),
    },
    {
      key: "updated",
      header: t("admin.notices.col.updated"),
      nowrap: true,
      cell: (notice) => (
        <span className="text-ink-2">
          <span className="tabular-nums">{formatKst(notice.updated_at)}</span> · {notice.updated_by}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      nowrap: true,
      card: "actions",
      cell: (notice) => (
        <span className="inline-flex gap-1">
          <MorphButton icon={Pencil} label={t("admin.notices.edit")} testId={`notice-row-${notice.id}-edit`} onClick={() => setEditing({ kind: "edit", notice })} />
          <MorphButton icon={Trash2} label={t("admin.notices.delete")} tone="danger" testId={`notice-row-${notice.id}-delete`} onClick={() => setDeleting(notice)} />
        </span>
      ),
    },
  ];

  return (
    <section data-testid="notices-panel" className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <PanelTitle title={t("admin.tab.notices")} info={t("admin.notices.hint")} testId="notices-info" />
        <button type="button" className={BUTTON_PRIMARY} data-testid="notice-new" onClick={() => setEditing({ kind: "new" })}>
          <Plus size={15} strokeWidth={1.5} aria-hidden />
          {t("admin.notices.new")}
        </button>
      </div>
      {loaded.error !== null && (
        <InlineNotice testId="notices-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      )}
      {notices !== null && notices.length === 0 && <EmptyState icon={Megaphone} testId="notices-empty" title={t("admin.notices.empty")} body={t("admin.notices.emptyBody")} compact />}
      {(notices === null || notices.length > 0) && (
        <DataList
          view="table"
          rows={notices}
          columns={columns}
          getRowKey={(notice) => notice.id}
          testId="notices-table"
          rowTestId={(notice) => `notice-row-${notice.id}`}
          cardMinWidth={300}
          framed
        />
      )}

      {editing !== null && (
        <NoticeEditModal
          notice={editing.kind === "edit" ? editing.notice : null}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            loaded.reload();
          }}
        />
      )}
      {deleting !== null && (
        <ConfirmModal
          title={t("admin.notices.deleteTitle")}
          target={deleting.title}
          summary={t("admin.notices.deleteBody")}
          confirmLabel={t("admin.notices.delete")}
          confirmIcon={Trash2}
          danger
          busy={isDeleting}
          testId="notice-delete"
          onConfirm={() => void handleDelete(deleting)}
          onClose={() => setDeleting(null)}
        />
      )}
    </section>
  );
}
