// Export 단계의 본문 - 맨 위: 머리 글 · "Show the list ▾" · Download Excel 한 줄과 그 아래 종류마다 카드(가독성 검토 Q7 + 사용자 요청 2026-12-11 카드식 알림),
// 그 아래 접어 둔 남은 일 목록(문단마다 Tree 줄 · 막지 않음), 아래: 시트 탭 · 범례가 붙은 시트 미리보기(시트마다 500행).
// 미리보기와 남은 일은 한 응답(GET …/export/preview)이고, 받기는 서버가 지은 파일을 그대로 저장한다.
"use client";

import { ChevronDown, Download, FileSpreadsheet, Loader2, Shapes, TableRowsSplit } from "lucide-react";
import { useState } from "react";
import { flushSync } from "react-dom";

import { FillUnchangedBar } from "@/components/export/fill-unchanged-bar";
import { SheetFitToggle, SheetPreview } from "@/components/export/sheet-preview";
import { RemainingCards, RemainingHeadline, UnresolvedList, hasUnresolvedList } from "@/components/export/unresolved-list";
import { useTextEdit } from "@/components/export/use-text-edit";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { showToast } from "@/components/ui/toast";
import { downloadExport, getExportPreview, type ExportPreview } from "@/lib/api-export";
import { humanizeApiError } from "@/lib/api-errors";
import { useBundle } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { buildExportSituation } from "@/lib/manual-situation";
import { navigate } from "@/lib/nav-buffer";
import { saveBlob } from "@/lib/save-file";
import { openIconNames, useOnIconNamesSaved } from "@/lib/use-icon-names";
import { useLoaded } from "@/lib/use-loaded";
import { usePutManualSituation } from "@/lib/use-manual-situation";
import { buildExportNoticeBadge, usePutStageBadge } from "@/lib/use-stage-badge";
import { useTabReturn } from "@/lib/use-tab-return";

const PREVIEW_LIMIT = 500; // 서버의 MAX_PREVIEW_ROWS와 같다 - 탭 옆 안내 글

export function ExportBoard({ bundleId }: { bundleId: number }) {
  const { t } = useI18n();
  const preview = useLoaded((signal) => getExportPreview(bundleId, signal), String(bundleId));
  // 단계 띠 Export의 배지 · 메뉴(이름 없는 아이콘 · 공장 미지정)는 여기서도 놓는다 - Export를 보면서도 메뉴로 아이콘 이름 창을 연다
  const countOf = (key: string) => preview.data?.unresolved.find((item) => item.key === key)?.count ?? 0;
  usePutStageBadge(buildExportNoticeBadge(bundleId, countOf("undecidedPlants"), countOf("unnamedIcons"), t));
  useOnIconNamesSaved(bundleId, preview.reload);
  useTabReturn(preview.reload); // 받는 파일은 늘 지금 것이다 - 다른 탭에 다녀온 사이 바뀐 숫자가 파일과 어긋나 보이지 않게
  usePutManualSituation(() => (preview.data === null ? null : buildExportSituation(preview.data, t)));
  if (preview.data === null) {
    if (preview.error !== null) return <LoadError error={preview.error} onRetry={preview.reload} testId="export-load" />;
    return (
      <div className="px-[var(--pad)] py-6" data-testid="export-loading">
        <span className="sk h-24" aria-hidden />
      </div>
    );
  }
  if (!preview.data.sheets.some((sheet) => sheet.name === "Documents" && sheet.total > 0)) {
    return <EmptyState icon={FileSpreadsheet} testId="export-empty" title={t("stage.export.emptyTitle")} body={t("stage.export.emptyBody")} />;
  }
  return <ExportDesk bundleId={bundleId} preview={preview.data} onChanged={preview.reload} />;
}

function ExportDesk({ bundleId, preview, onChanged }: { bundleId: number; preview: ExportPreview; onChanged: () => void }) {
  const { t } = useI18n();
  const { bundle } = useBundle(bundleId);
  const canWrite = bundle?.my_role != null; // 구성원이 아닌 bundle.view는 읽기만
  const edit = useTextEdit(bundleId, bundle?.output_lang ?? "en", onChanged);
  const [isFilling, setFilling] = useState(false);
  const [sheetName, setSheetName] = useState(preview.sheets[0]?.name ?? "");
  const [isDownloading, setDownloading] = useState(false);
  const [isListOpen, setListOpen] = useState(false); // 접어 둔 채로 연다 - 시트와 받기가 첫 화면에 들게
  const hasList = hasUnresolvedList(preview.unresolved);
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

  const isTextSheet = canWrite && sheet?.column_keys?.includes("justification") === true;
  const canFill = isTextSheet && preview.fillable.rows > 0;

  function openFill() {
    flushSync(() => setFilling(true));
    document.querySelector("td[data-fill]")?.scrollIntoView({ block: "center", inline: "nearest" }); // 대상이 아래쪽에만 있으면 아무 일도 없는 것 같다
  }

  return (
    <div className="grid gap-4 px-[var(--pad)] py-4" data-testid="export-board">
      <section className="exp-top" data-testid="export-top">
        <div className="exp-top-line">
        <RemainingHeadline remaining={preview.remaining} />
        <span className="flex-1" />
        <button type="button" className="btn ghost" data-testid="export-icon-names" onClick={() => openIconNames(bundleId)}>
          <Shapes size={14} strokeWidth={1.75} aria-hidden />
          {t("icons.modalTitle")}
        </button>
        {hasList && (
          <button
            type="button"
            className="btn"
            aria-expanded={isListOpen}
            aria-controls="export-remaining-list"
            data-testid="export-remaining-toggle"
            onClick={() => setListOpen((open) => !open)}
          >
            {t(isListOpen ? "export.list.hide" : "export.list.show")}
            <ChevronDown size={14} strokeWidth={1.75} className={isListOpen ? "rotate-180" : undefined} aria-hidden />
          </button>
        )}
        <button type="button" className="btn pri" data-testid="export-download" disabled={isDownloading} onClick={() => void handleDownload()}>
          {isDownloading ? <Loader2 size={15} strokeWidth={1.75} className="animate-spin" aria-hidden /> : <Download size={15} strokeWidth={1.75} aria-hidden />}
          {t("export.download")}
        </button>
        </div>
        <RemainingCards bundleId={bundleId} items={preview.unresolved} />
      </section>
      {hasList && isListOpen && (
        <section id="export-remaining-list" className="grid gap-2">
          <UnresolvedList bundleId={bundleId} items={preview.unresolved} remaining={preview.remaining} />
        </section>
      )}
      <section className="grid min-w-0 gap-2">
        <div className="exp-sheet-strip">
          <div className="line-tabs" role="tablist" aria-label={t("export.sheets")}>
            {preview.sheets.map((item) => (
              <button
                key={item.name}
                type="button"
                role="tab"
                aria-selected={item.name === sheet?.name}
                className="line-tab"
                data-testid={`export-tab-${item.name.toLowerCase()}`}
                onClick={() => setSheetName(item.name)}
              >
                {item.name}
              </button>
            ))}
          </div>
          <span className="flex-1" />
          {canFill && !isFilling && (
            <button type="button" className="btn h-7" data-testid="export-fill" onClick={openFill}>
              <TableRowsSplit size={14} strokeWidth={1.75} aria-hidden />
              {t("export.fill.open")}
              <b>{preview.fillable.rows}</b>
            </button>
          )}
          <span className="exp-legend" data-testid="export-legend">
            <i aria-hidden />
            {t("export.legend.faint")}
          </span>
          <span className="text-xs text-ink-3">{t("export.preview.limit", { n: PREVIEW_LIMIT })}</span>
          {sheet !== undefined && <SheetFitToggle sheet={sheet} viewKey={`export-${sheet.name.toLowerCase()}`} testId="export-fit" />}
        </div>
        {canFill && isFilling && <FillUnchangedBar bundleId={bundleId} revision={preview.revision} fillable={preview.fillable} onChanged={onChanged} onClose={() => setFilling(false)} />}
        {sheet !== undefined && (
          <div role="tabpanel" data-testid={`export-panel-${sheet.name.toLowerCase()}`}>
            <SheetPreview
              key={sheet.name}
              sheet={sheet}
              testId={`export-${sheet.name.toLowerCase()}`}
              onOpenTobe={(id) => navigate(`/bundles/${bundleId}/assign?tobe=${id}`)}
              onEdit={isTextSheet ? (row, column) => edit.open(sheet, row, sheet.column_keys?.[column] === "change" ? "change_summary" : "justification") : undefined}
              isFillShown={canFill && isFilling}
            />
          </div>
        )}
      </section>
      {edit.node}
    </div>
  );
}
