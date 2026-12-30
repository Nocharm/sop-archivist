// Export 단계의 본문 - 맨 위: 머리 글 · "Show the list ▾" · Download Excel 한 줄과 그 아래 종류마다 카드(가독성 검토 Q7 + 사용자 요청 2026-12-11 카드식 알림),
// 그 아래 접어 둔 남은 일 목록(문단마다 Tree 줄 · 막지 않음), 아래: 시트 탭 · 범례가 붙은 시트 미리보기(시트마다 500행).
// 미리보기와 남은 일은 한 응답(GET …/export/preview)이고, 받기는 서버가 지은 파일을 그대로 저장한다.
"use client";

import { ChevronDown, Download, FileSpreadsheet, Loader2, Shapes, TableRowsSplit, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";

import { useFillUnchanged } from "@/components/export/fill-unchanged";
import { SheetFitToggle, SheetPreview } from "@/components/export/sheet-preview";
import { RowLayoutToggle, SheetTitleToggle } from "@/components/export/sheet-toggles";
import { RemainingCards, RemainingHeadline, UnresolvedList, hasUnresolvedList } from "@/components/export/unresolved-list";
import { MissingToggle, useSheetWriter } from "@/components/export/use-sheet-writer";
import { useLevelSaver, useStepLevels } from "@/components/export/use-step-levels";
import { useTextSaver } from "@/components/export/use-text-edit";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { showToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import type { PickField } from "@/lib/api-assign";
import { downloadExport, getExportPreview, getMissingPreview, type ExportFileBasis, type ExportPreview } from "@/lib/api-export";
import { humanizeApiError } from "@/lib/api-errors";
import { findAssignKey, formatAssignKey, isKeyTaken } from "@/lib/assign-keys";
import { useBundle } from "@/lib/bundle-store";
import { isTableBehind } from "@/lib/export-model";
import { useExportUndo, waitExportWrites } from "@/lib/export-undo";
import { useI18n } from "@/lib/i18n";
import { isSheetCut } from "@/lib/bottom-sheet-model";
import { buildExportSituation } from "@/lib/manual-situation";
import { navigate } from "@/lib/nav-buffer";
import { saveBlob } from "@/lib/save-file";
import { openIconNames, useOnIconNamesSaved } from "@/lib/use-icon-names";
import { useKeyHandler } from "@/lib/use-key-handler";
import { useLatestCallback } from "@/lib/use-latest-callback";
import { useLoaded } from "@/lib/use-loaded";
import { usePutManualSituation } from "@/lib/use-manual-situation";
import { buildExportNoticeBadge, usePutStageBadge } from "@/lib/use-stage-badge";
import { useTabReturn } from "@/lib/use-tab-return";

const PREVIEW_LIMIT = 500; // 서버의 MAX_PREVIEW_ROWS와 같다 - 탭 옆 안내 글

export function ExportBoard({ bundleId }: { bundleId: number }) {
  const { t } = useI18n();
  // "빈 칸만"을 켰는데 표가 앞 500행뿐이다 - 빈 행만 새로 받는다. 방금 쓴 카드는 다시 받을 때 싣는다(쓸 때마다 받지 않게 열쇠에는 넣지 않는다)
  const [isMissingOnly, setMissingOnly] = useState(false);
  const kept = useRef<readonly number[]>([]);
  const preview = useLoaded(
    (signal) => (isMissingOnly ? getMissingPreview(bundleId, kept.current, signal) : getExportPreview(bundleId, signal)),
    `${bundleId}${isMissingOnly ? "|missing" : ""}`,
  );
  function handleFilter(cards: readonly number[] | null) {
    kept.current = cards ?? [];
    if (cards === null) setMissingOnly(false);
    else if (preview.data !== null && isSheetCut(preview.data.sheets[0])) setMissingOnly(true);
  }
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
  return <ExportDesk bundleId={bundleId} preview={preview.data} isLoading={preview.isLoading} onChanged={preview.reload} onFilter={handleFilter} />;
}

interface ExportDeskProps {
  bundleId: number;
  preview: ExportPreview;
  /** 표를 다시 받는 중이다 */
  isLoading: boolean;
  onChanged: () => void;
  onFilter: (kept: readonly number[] | null) => void;
}

function ExportDesk({ bundleId, preview, isLoading, onChanged, onFilter }: ExportDeskProps) {
  const { t } = useI18n();
  const { bundle } = useBundle(bundleId);
  const canWrite = bundle?.my_role != null; // 구성원이 아닌 bundle.view는 읽기만
  const [sheetName, setSheetName] = useState(preview.sheets[0]?.name ?? "");
  const [isDownloading, setDownloading] = useState(false);
  const [isListOpen, setListOpen] = useState(false); // 접어 둔 채로 연다 - 시트와 받기가 첫 화면에 들게
  const hasList = hasUnresolvedList(preview.unresolved);
  const picked = preview.sheets.find((item) => item.name === sheetName) ?? preview.sheets[0];
  const textSheet = preview.sheets.find((item) => item.column_keys?.includes("justification") === true) ?? null;
  const undoing = useExportUndo(bundleId, preview.revision, onChanged);
  const { undo } = undoing;
  // 칸에 쓰는 중이면 그 칸의 되돌리기, 창 · 메뉴가 떠 있으면 그 층의 것이다
  useKeyHandler((event) => {
    if (event.defaultPrevented || event.repeat || findAssignKey(event)?.id !== "undo") return;
    if (isKeyTaken(event) || document.querySelector('[aria-modal="true"], .menu, .stw') !== null) return;
    event.preventDefault();
    undo();
  }, canWrite && undoing.canUndo);
  const writer = useSheetWriter({
    bundleId,
    outputLang: bundle?.output_lang ?? "en",
    sheet: textSheet,
    revision: preview.revision,
    canWrite,
    save: useTextSaver(bundleId, preview.revision, onChanged, undo),
    onUndo: undo,
    onChanged,
    onRepick: (id) => navigate(`/bundles/${bundleId}/assign?paragraph=${id}`),
    onFilter,
    total: preview.missing.change_summary + preview.missing.justification,
  });
  const filling = useFillUnchanged({ bundleId, revision: preview.revision, fillable: preview.fillable, sheet: textSheet, onChanged, undo });
  const levels = useStepLevels({
    sheet: writer.sheet,
    revision: preview.revision,
    canWrite,
    save: useLevelSaver(bundleId, preview.revision, onChanged, undo),
    all: !writer.isFiltered && textSheet !== null && isSheetCut(textSheet) ? preview.steps : null,
  });
  const isTextSheet = picked !== undefined && picked === textSheet;
  const sheet = isTextSheet ? (levels.sheet ?? picked) : picked;

  // 파일이 표보다 새것이면(그사이 다른 구성원이 바꿨다) 표를 파일에 맞춘다. 이미 다시 받는 중이면 내가 바꾼 것일 수 있어 알리지 않고, 파일보다 앞선 답일 수 있어 다시 받기는 한다
  const matchTable = useLatestCallback((basis: ExportFileBasis | null) => {
    if (!isTableBehind(preview, basis)) return;
    onChanged();
    if (!isLoading) showToast(t("export.download.reloaded"), "info");
  });

  async function handleDownload() {
    setDownloading(true);
    try {
      await waitExportWrites(bundleId); // 방금 떠난 칸의 저장이 가는 중이면 끝난 뒤에 - 파일에 그 글이 빠지지 않게
      const { blob, fileName, basis } = await downloadExport(bundleId, preview.file_name);
      saveBlob(blob, fileName);
      matchTable(basis);
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setDownloading(false);
    }
  }

  const canFill = canWrite && isTextSheet && preview.fillable.rows > 0;

  function openFill() {
    flushSync(() => {
      if (writer.isFiltered) writer.setFiltered(false); // 빈 칸만에는 글이 같은 행이 없다
      filling.open();
    });
    document.querySelector("tr[data-target]")?.scrollIntoView({ block: "nearest", inline: "nearest" }); // 대상이 아래쪽에만 있으면 아무 일도 없는 것 같다
  }

  /** 카드의 "여기서 쓰기" - 표의 첫 빈 칸을 연다 */
  function writeHere(field: PickField) {
    if (textSheet !== null) setSheetName(textSheet.name);
    filling.close();
    writer.openFirst(field);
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
        <RemainingCards bundleId={bundleId} items={preview.unresolved} missing={canWrite ? preview.missing : null} onWrite={writeHere} />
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
          {isTextSheet && writer.isFiltered && preview.missing.locked_rows > 0 && (
            <span className="text-xs text-ink-3" data-testid="export-missing-locked">
              {t("export.missing.locked", { n: preview.missing.locked_rows })}
            </span>
          )}
          {isTextSheet && filling.fill === undefined && <MissingToggle writer={writer} testId="export-missing-only" />}
          {canFill && filling.fill === undefined && (
            <button type="button" className="btn h-7" data-testid="export-fill" onClick={openFill}>
              <TableRowsSplit size={14} strokeWidth={1.75} aria-hidden />
              {t("export.fill.open")}
              <b>{preview.fillable.rows}</b>
            </button>
          )}
          {canWrite && isTextSheet && (
            <Tooltip label={undoing.canUndo ? `${t("assign.undo")} · ${formatAssignKey("undo")}` : t("export.undo.none")}>
              <button type="button" className="btn h-7" disabled={!undoing.canUndo} data-testid="export-undo" onClick={undo}>
                <Undo2 size={14} strokeWidth={1.75} aria-hidden />
                {t("assign.undo")}
              </button>
            </Tooltip>
          )}
          {isTextSheet && <RowLayoutToggle bundleId={bundleId} layout={preview.row_layout} canWrite={canWrite} testId="export-layout" onChanged={onChanged} />}
          {sheet !== undefined && <SheetTitleToggle sheet={sheet} viewKey={`export-${sheet.name.toLowerCase()}`} testId="export-title" />}
          {sheet !== undefined && <SheetFitToggle sheet={sheet} viewKey={`export-${sheet.name.toLowerCase()}`} testId="export-fit" />}
        </div>
        {sheet !== undefined && (
          <div role="tabpanel" data-testid={`export-panel-${sheet.name.toLowerCase()}`}>
            <SheetPreview
              key={sheet.name}
              sheet={sheet}
              testId={`export-${sheet.name.toLowerCase()}`}
              go={{
                onAsis: (id) => navigate(`/bundles/${bundleId}/assign?paragraph=${id}`),
                onTobe: (id) => navigate(`/bundles/${bundleId}/assign?tobe=${id}`),
              }}
              cells={isTextSheet ? writer.cells : undefined}
              fill={canFill ? filling.fill : undefined}
              steps={isTextSheet ? levels.steps : undefined}
              hasExcelLook
            />
          </div>
        )}
        <div className="exp-sheet-foot">
          <span className="exp-legend" data-testid="export-legend">
            <i aria-hidden />
            {t("export.legend.faint")}
          </span>
          {isTextSheet && <span className="text-xs text-ink-3">{t("export.menu.hint")}</span>}
          <span className="text-xs text-ink-3">{t("export.preview.limit", { n: PREVIEW_LIMIT })}</span>
        </div>
      </section>
      {writer.node}
      {isTextSheet && levels.node}
      {filling.node}
    </div>
  );
}
