// Export 단계의 본문 - 위: 남은 일 목록(막지 않음) · 오른쪽 위 Download Excel, 가운데: 시트 탭 셋과 미리보기(시트마다 500행).
// 미리보기와 남은 일은 한 응답(GET …/export/preview)이고, 받기는 서버가 지은 파일을 그대로 저장한다.
"use client";

import { Download, FileSpreadsheet, Loader2 } from "lucide-react";
import { useState } from "react";

import { SheetPreview } from "@/components/export/sheet-preview";
import { UnresolvedList } from "@/components/export/unresolved-list";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { showToast } from "@/components/ui/toast";
import { downloadExport, getExportPreview, type ExportPreview } from "@/lib/api-export";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { saveBlob } from "@/lib/save-file";
import { useLoaded } from "@/lib/use-loaded";

const PREVIEW_LIMIT = 500; // 서버의 MAX_PREVIEW_ROWS와 같다 - 탭 옆 안내 글

export function ExportBoard({ bundleId }: { bundleId: number }) {
  const { t } = useI18n();
  const preview = useLoaded((signal) => getExportPreview(bundleId, signal), String(bundleId));
  if (preview.data === null) {
    if (preview.error !== null) return <LoadError error={preview.error} onRetry={preview.reload} testId="export-load" />;
    return (
      <div className="py-6" data-testid="export-loading">
        <span className="sk h-24" aria-hidden />
      </div>
    );
  }
  if (!preview.data.sheets.some((sheet) => sheet.name === "Documents" && sheet.total > 0)) {
    return <EmptyState icon={FileSpreadsheet} testId="export-empty" title={t("stage.export.emptyTitle")} body={t("stage.export.emptyBody")} />;
  }
  return <ExportDesk bundleId={bundleId} preview={preview.data} />;
}

function ExportDesk({ bundleId, preview }: { bundleId: number; preview: ExportPreview }) {
  const { t } = useI18n();
  const [sheetName, setSheetName] = useState(preview.sheets[0]?.name ?? "");
  const [isDownloading, setDownloading] = useState(false);
  const sheet = preview.sheets.find((item) => item.name === sheetName) ?? preview.sheets[0];

  async function handleDownload() {
    setDownloading(true);
    try {
      const { blob, fileName } = await downloadExport(bundleId, preview.file_name);
      saveBlob(blob, fileName);
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="grid gap-4" data-testid="export-board">
      <section className="grid gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="min-w-0 flex-1 text-[15px] font-semibold">{t("export.remaining.title")}</h2>
          {preview.remaining > 0 && (
            <span className="text-[13px] text-ink-2" data-testid="export-remaining-hint">
              {t("export.remaining.hint", { n: preview.remaining })}
            </span>
          )}
          <button type="button" className="btn pri" data-testid="export-download" disabled={isDownloading} onClick={() => void handleDownload()}>
            {isDownloading ? <Loader2 size={15} strokeWidth={1.75} className="animate-spin" aria-hidden /> : <Download size={15} strokeWidth={1.75} aria-hidden />}
            {t("export.download")}
          </button>
        </div>
        <UnresolvedList items={preview.unresolved} />
      </section>
      <section className="grid min-w-0 gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-0.5 rounded-md bg-sunken p-0.5" role="tablist" aria-label={t("export.sheets")}>
            {preview.sheets.map((item) => (
              <button
                key={item.name}
                type="button"
                role="tab"
                aria-selected={item.name === sheet?.name}
                className={`h-[26px] rounded-sm px-3 text-[13px] ${item.name === sheet?.name ? "bg-surface font-semibold text-ink shadow-sm" : "text-ink-2"}`}
                data-testid={`export-tab-${item.name.toLowerCase()}`}
                onClick={() => setSheetName(item.name)}
              >
                {item.name}
              </button>
            ))}
          </div>
          <span className="text-xs text-ink-3">{t("export.preview.limit", { n: PREVIEW_LIMIT })}</span>
        </div>
        {sheet !== undefined && (
          <div role="tabpanel" data-testid={`export-panel-${sheet.name.toLowerCase()}`}>
            <SheetPreview key={sheet.name} sheet={sheet} testId={`export-${sheet.name.toLowerCase()}`} />
          </div>
        )}
      </section>
    </div>
  );
}
