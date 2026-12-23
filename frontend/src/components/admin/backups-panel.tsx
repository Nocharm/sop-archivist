// 관리 > Batch jobs > DB backups - 사이드카 덤프 목록 · 받기 · 지금 백업(backup.manage). 덤프는 대외비라 받기 전에 한 번 묻는다.
"use client";

import { DatabaseBackup, Download, Loader2, X } from "lucide-react";
import { useState } from "react";

import { PanelTitle } from "@/components/admin/panel-title";
import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { downloadBackup, requestBackup, type BackupFile } from "@/lib/api-backups";
import { humanizeApiError } from "@/lib/api-errors";
import { formatBytes, readBackupView } from "@/lib/backups-model";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { saveBlob } from "@/lib/save-file";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "@/lib/ui-classes";
import { useBackups } from "@/lib/use-backups";

export function BackupsPanel() {
  const { t } = useI18n();
  const backups = useBackups();
  const view = readBackupView(backups.data);
  const failed = backups.data?.failed ?? null;
  const [isSending, setIsSending] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const files = backups.data?.files ?? [];

  const handleRun = async () => {
    setIsSending(true);
    setActionError(null);
    try {
      await requestBackup();
    } catch (caught) {
      setActionError(caught);
    } finally {
      setIsSending(false);
      backups.reload();
    }
  };

  const handleDownload = async (name: string) => {
    setIsDownloading(true);
    setActionError(null);
    try {
      const { blob, fileName } = await downloadBackup(name);
      saveBlob(blob, fileName ?? name);
      setConfirming(null);
    } catch (caught) {
      setActionError(caught);
      setConfirming(null);
    } finally {
      setIsDownloading(false);
    }
  };

  const columns: DataColumn<BackupFile>[] = [
    { key: "name", header: t("backups.column.name"), card: "title", grow: true, minWidth: 220, cell: (item) => <span className="font-mono text-xs">{item.name}</span> },
    { key: "size", header: t("backups.column.size"), card: "badge", nowrap: true, cell: (item) => <span className="tabular-nums text-ink-2">{formatBytes(item.size)}</span> },
    { key: "time", header: t("backups.column.time"), nowrap: true, cell: (item) => <span className="tabular-nums text-ink-2">{formatKst(item.modified_at)}</span> },
    {
      key: "download",
      header: "",
      nowrap: true,
      cell: (item) => (
        <button type="button" className={BUTTON_SECONDARY} data-testid={`backups-download-${item.name}`} onClick={() => setConfirming(item.name)}>
          <Download size={15} strokeWidth={1.5} aria-hidden />
          {t("backups.download")}
        </button>
      ),
    },
  ];

  return (
    <section data-testid="backups-panel" className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <PanelTitle title={t("backups.title")} info={t("backups.intro")} testId="backups-info" />
        {view.kind === "ready" && (
          <button
            type="button"
            className={BUTTON_PRIMARY}
            data-testid="backups-run"
            disabled={isSending || view.isPending}
            onClick={() => void handleRun()}
          >
            {isSending || view.isPending ? <Loader2 size={15} strokeWidth={1.5} className="animate-spin" aria-hidden /> : <DatabaseBackup size={15} strokeWidth={1.5} aria-hidden />}
            {view.isPending ? t("backups.requested") : t("backups.run")}
          </button>
        )}
      </div>

      {view.kind === "unavailable" && (
        <InlineNotice testId="backups-unavailable" tone="info">
          {t("backups.unavailable")}
        </InlineNotice>
      )}
      {view.kind === "stale" && (
        <InlineNotice testId="backups-stale" tone="error">
          {t("backups.stale")}
        </InlineNotice>
      )}
      {view.kind === "ready" && view.isWaitingTooLong && (
        <InlineNotice testId="backups-waiting" tone="error">
          {t("backups.waiting")}
        </InlineNotice>
      )}
      {failed !== null && !view.isPending && (
        <InlineNotice testId="backups-failed" tone="error">
          {t("backups.failed", { at: formatKst(failed.at) })}
        </InlineNotice>
      )}
      {view.kind === "ready" && (
        <InlineNotice testId="backups-note" tone="info">
          {t("backups.note")}
        </InlineNotice>
      )}
      {backups.error !== null && (
        <InlineNotice testId="backups-error" tone="error">
          {humanizeApiError(backups.error, t)}
        </InlineNotice>
      )}
      {actionError !== null && (
        <InlineNotice testId="backups-action-error" tone="error">
          {humanizeApiError(actionError, t)}
        </InlineNotice>
      )}

      {view.kind === "ready" && files.length === 0 && <EmptyState icon={DatabaseBackup} testId="backups-empty" title={t("backups.empty")} compact />}
      {files.length > 0 && (
        <DataList
          view="table"
          rows={files}
          columns={columns}
          getRowKey={(item) => item.name}
          testId="backups-table"
          rowTestId={(item) => `backups-row-${item.name}`}
          cardMinWidth={300}
          framed
        />
      )}

      {confirming !== null && (
        <Modal
          title={t("backups.confirm.title")}
          testId="backups-confirm"
          size="sm"
          isBusy={isDownloading}
          onClose={() => setConfirming(null)}
          footer={
            <>
              <button type="button" className={BUTTON_SECONDARY} disabled={isDownloading} onClick={() => setConfirming(null)}>
                <X size={16} strokeWidth={1.5} aria-hidden />
                {t("common.cancel")}
              </button>
              <button type="button" className={BUTTON_PRIMARY} data-testid="backups-confirm-download" disabled={isDownloading} onClick={() => void handleDownload(confirming)}>
                {isDownloading ? <Loader2 size={15} strokeWidth={1.5} className="animate-spin" aria-hidden /> : <Download size={15} strokeWidth={1.5} aria-hidden />}
                {t("backups.download")}
              </button>
            </>
          }
        >
          <div className="space-y-2 text-sm">
            <p className="font-mono text-xs text-ink-2">{confirming}</p>
            <p>{t("backups.confirm.body")}</p>
          </div>
        </Modal>
      )}
    </section>
  );
}
