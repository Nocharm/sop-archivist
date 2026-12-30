// 배정 화면의 바닥 시트(사용자 결정 2026-12-05 D23, 시안 3-7) - 탭 Result preview(Space) · Match(M) · Paragraphs(A, 오른쪽에 그 문서의 문단 Excel 받기 - 사용자 요청 2026-12-07). Space 누르고 있기 = 보는 동안만, 탁 = 열어 둠, Esc 닫힘.
// Result preview는 Export 미리보기 응답(GET …/export/preview)의 첫 시트를 Export와 같은 표(SheetPreview)로, 커서 문단이 든 As-is 문서의 행만 보인다 -
// 행은 서버가 지은 그대로이고 문서로 거르기 · 고른 행 칠하기만 화면이 한다. 두 글 칸은 Export와 같은 부품으로 그 자리에서 쓴다(use-sheet-writer.tsx, 사용자 결정 2026-12-29). Match는 서버가 보낸 카드(ParagraphState.cards)를 결과 표와 같은 꼴로 편 표다(match-table.tsx).
// Paragraphs는 두 쪽 같은 꼴(한 문단 모델 §7) - As-is | To-be를 고르면 짚은 문단(As-is 커서 · To-be 보낼 곳)이 든 문서의 문단 시트(GET …/paragraph-sheet?side=)를 같은 표로 읽기만 한다.
// 세 탭은 같은 표 꼴 · 같은 짚은 자리 표시 · 같은 오른쪽 단추 메뉴를 쓴다(사용자 결정 2026-12-30). 쓰기는 Result preview에만.
// 열어 둔 채 배정 글쇠(Enter · 1/2/3 · J/K)와 줄 누르기가 그대로 듣는다 - 창(aria-modal)이 아니고, 시트는 커서를 따라간다. 글쇠는 lib/use-bottom-sheet.ts.
// 호버 연결(hv5): 행은 `data-hv`로 짚히고(그 문단의 As-is 줄 · 원본 문단을 칠한다), As-is 줄에 올리면 그 문단의 행이 linked로 칠해진다.
"use client";

import { Download, Loader2 } from "lucide-react";
import { useMemo, useRef, useState, type PointerEvent } from "react";

import { HoverEdge } from "@/components/assign/hover-edge";
import { MatchTable } from "@/components/assign/match-table";
import { SheetFitToggle, SheetPreview } from "@/components/export/sheet-preview";
import { RowLayoutToggle, SheetTitleToggle } from "@/components/export/sheet-toggles";
import { MissingToggle, useSheetWriter } from "@/components/export/use-sheet-writer";
import { useStepLevels, type SaveLevels } from "@/components/export/use-step-levels";
import type { SaveTexts } from "@/components/export/use-text-edit";
import { LoadError } from "@/components/ui/load-error";
import { showToast } from "@/components/ui/toast";
import type { ParagraphState, TextLang } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { downloadExport, getExportPreview, type ExportFileBasis } from "@/lib/api-export";
import { downloadParagraphExcel, getParagraphSheet, type Side } from "@/lib/api-paragraphs";
import { formatAssignKey } from "@/lib/assign-keys";
import type { PickState } from "@/lib/assign-model";
import {
  filterSheetToParagraphs,
  isSheetCut,
  isSheetOpen,
  isSpaceHeld,
  listDocumentParagraphIds,
  pickSheetDocument,
  readDragHeight,
  readRowParagraphId,
  readSheetHeight,
  SHEET_HEIGHT_MAX,
  SHEET_HEIGHT_MIN,
  shapeParagraphSheet,
  shouldMoveWindow,
  writeSheetHeight,
  type SheetTab,
} from "@/lib/bottom-sheet-model";
import { isTableBehind } from "@/lib/export-model";
import { waitExportWrites } from "@/lib/export-undo";
import { useI18n } from "@/lib/i18n";
import { buildMatchRows, buildParagraphNav, readStepTexts } from "@/lib/match-model";
import type { ParagraphIndex, ParagraphInfo } from "@/lib/paragraph-model";
import { saveBlob } from "@/lib/save-file";
import { useBottomSheet, useSheetInset } from "@/lib/use-bottom-sheet";
import { useLatestCallback } from "@/lib/use-latest-callback";
import { useLoaded } from "@/lib/use-loaded";
import { useScrollIntoView, type ScrollTarget } from "@/lib/use-scroll-into-view";

const DRAG_START_PX = 3; // 손잡이를 이만큼 넘게 끌어야 높이를 바꾼다 - 손 떨림 몇 px는 누르기다
const TABS: readonly { id: SheetTab; labelKey: string; keyId: "sheet_result" | "sheet_match" | "sheet_paragraphs" }[] = [
  { id: "result", labelKey: "assign.sheet.tabResult", keyId: "sheet_result" },
  { id: "match", labelKey: "assign.sheet.tabMatch", keyId: "sheet_match" },
  { id: "paragraphs", labelKey: "assign.sheet.tabParagraphs", keyId: "sheet_paragraphs" },
];

const NO_IDS: ReadonlySet<number> = new Set();
const PARAGRAPH_SIDES: readonly Side[] = ["asis", "tobe"];

interface BottomSheetProps {
  /** Space가 New 탭의 체크다 - 시트는 M · A로 연다 */
  isSpaceTaken?: boolean;
  bundleId: number;
  /** 매핑 판 - 바뀌면(저장 · 되돌리기) 열린 시트가 미리보기를 다시 받는다 */
  revision: number;
  /** 문단을 읽은 판(SideParagraphs.revision) - 문단 조작이 결과 · 문단 시트의 행을 바꾼다 */
  paragraphRevision: number;
  /** As-is 문단(문서 · 문단 차례 - listParagraphInfos)과 그 색인 */
  asisInfos: readonly ParagraphInfo[];
  asisIndex: ParagraphIndex;
  pick: PickState;
  states: ReadonlyMap<number, ParagraphState>;
  tobeIndex: ParagraphIndex;
  /** To-be 문단(문서 · 문단 차례) - Paragraphs 탭의 To-be 쪽 첫 문서 */
  tobeInfos: readonly ParagraphInfo[];
  /** To-be Tree에서 고른 보낼 곳 - Paragraphs 탭의 To-be 쪽이 그 문서를 보이고 그 문단을 진하게 */
  pickedTargetId: number | null;
  /** Match 행 누르기 - 그 As-is 문단으로 커서를 옮긴다 */
  onMoveTo: (paragraphId: number) => void;
  /** Match 오른쪽 To-be 문단 누르기 - To-be Tree가 그 문단을 골라 보인다 */
  onShowTarget: (paragraphId: number) => void;
  outputLang: TextLang;
  canWrite: boolean;
  /** 표에서 쓴 글을 쓰기 줄로 보낸다 */
  onSaveTexts: SaveTexts;
  /** 표에서 고른 To-be Step No.의 단계를 쓰기 줄로 보낸다 */
  onSaveLevels: SaveLevels;
  onUndo: () => boolean;
  /** 쓰기 줄이 빌 때까지(멈췄으면 바로) - 받는 Excel에 방금 보낸 것이 들게 */
  waitWrites: () => Promise<void>;
  /** 다른 판에서 짚은 것과 이어진 As-is 문단(호버 연결) - 그 행을 칠한다 */
  linked?: ReadonlySet<number>;
}

export function BottomSheet({ bundleId, revision, paragraphRevision, asisInfos, asisIndex, pick, states, tobeIndex, tobeInfos, pickedTargetId, onMoveTo, onShowTarget, outputLang, canWrite, onSaveTexts, onSaveLevels, onUndo, waitWrites, linked = NO_IDS, isSpaceTaken }: BottomSheetProps) {
  const { t } = useI18n();
  const { sheet: state, dispatch } = useBottomSheet(isSpaceTaken);
  const [height, setHeight] = useState(readSheetHeight);
  const [resize, setResize] = useState<{ startY: number; moved: boolean } | null>(null);
  const [isDownloading, setDownloading] = useState(false);
  // 받은 창의 가운데 문단 - 처음 열 때의 커서, 그 뒤로는 창 밖 문단으로 옮겼을 때만 바꾼다(창 안에서 움직이면 다시 받지 않는다)
  const [around, setAround] = useState<number | null>(null);
  // Paragraphs 탭이 보는 쪽과 그 창의 가운데 문단 - 결과 시트의 around와 같은 규칙(창 밖 문단으로 옮겼을 때만 바꾼다, 쪽을 바꾸면 비운다)
  const [paragraphSide, setParagraphSide] = useState<Side>("asis");
  const [paragraphAround, setParagraphAround] = useState<number | null>(null);
  const [layoutChanges, setLayoutChanges] = useState(0); // 행 묶기를 바꾼 수 - revision이 그대로라 열쇠에 싣는다(받아 둔 옛 표가 다시 보이지 않게)
  const sheetRef = useRef<HTMLElement>(null);
  const isOpen = isSheetOpen(state);
  useSheetInset(sheetRef, isOpen ? height : null);
  // 렌더 중 상태 맞추기 - 받기 이펙트는 맞춘 열쇠 하나만 본다
  if (isOpen && around === null && pick.cursor !== null) setAround(pick.cursor);
  const isParagraphs = isOpen && state.tab === "paragraphs";
  // 두 쪽 같은 규칙 - 짚은 문단(As-is 커서 · To-be 보낼 곳)의 문서, 진하게 칠할 것도 그 쪽의 고름
  const paragraphFocus = paragraphSide === "asis" ? pick.cursor : pickedTargetId;
  if (isParagraphs && paragraphAround === null && paragraphFocus !== null) setParagraphAround(paragraphFocus);
  const asisDocument = pickSheetDocument(pick.cursor, asisIndex, asisInfos);
  const documentId = asisDocument?.id ?? null;
  const paragraphDocument = paragraphSide === "asis" ? asisDocument : pickSheetDocument(pickedTargetId, tobeIndex, tobeInfos);

  // 문단 조작도 행을 바꾼다 - 문단을 읽은 판을 열쇠에 함께 싣는다. 닫혀 있으면 받지 않는다(받아 둔 것은 남아 다시 열면 바로 보인다)
  const loadKey = isOpen ? `${bundleId}|${revision}|${paragraphRevision}|${layoutChanges}|${around ?? ""}` : null;
  const preview = useLoaded((signal) => getExportPreview(bundleId, signal, around ?? undefined), loadKey, { cacheSize: 2 });
  const loadedSheet = preview.isLoading ? undefined : preview.data?.sheets[0];
  if (isOpen && loadedSheet !== undefined && shouldMoveWindow(loadedSheet, pick.cursor, around)) setAround(pick.cursor);
  // 문단 시트는 문단 조작에 따라 바뀐다 - 매핑 판(revision)은 열쇠에 넣지 않는다
  const paragraphKey = isParagraphs && paragraphDocument !== null ? `${bundleId}|${paragraphSide}|${paragraphDocument.id}|${paragraphRevision}|${paragraphAround ?? ""}` : null;
  const paragraphs = useLoaded(
    (signal) => getParagraphSheet(bundleId, paragraphSide, paragraphDocument?.id ?? 0, signal, paragraphAround ?? undefined),
    paragraphKey,
    { cacheSize: 2 },
  );
  const loadedParagraphs = paragraphs.isLoading ? null : paragraphs.data;
  const paragraphLabel = `${t(`documents.side.${paragraphSide}`)} · ${paragraphDocument === null ? "" : paragraphDocument.doc_no || paragraphDocument.title}`;
  const paragraphSheet = useMemo(() => (loadedParagraphs === null ? null : shapeParagraphSheet(loadedParagraphs, paragraphSide, paragraphLabel)), [loadedParagraphs, paragraphSide, paragraphLabel]);
  if (isParagraphs && paragraphSheet !== null && shouldMoveWindow(paragraphSheet, paragraphFocus, paragraphAround)) setParagraphAround(paragraphFocus);
  const documentParagraphs = useMemo(() => listDocumentParagraphIds(asisInfos, documentId), [asisInfos, documentId]);
  const currentParagraphs = useMemo(() => new Set(pick.paragraphs.length > 0 ? pick.paragraphs : pick.cursor === null ? [] : [pick.cursor]), [pick.paragraphs, pick.cursor]);
  const currentTargets = useMemo(() => new Set(pickedTargetId === null ? [] : [pickedTargetId]), [pickedTargetId]);
  const paragraphCurrent = paragraphSide === "asis" ? currentParagraphs : currentTargets;
  const firstSheet = preview.data?.sheets[0];
  const documentSheet = useMemo(() => (firstSheet === undefined ? null : filterSheetToParagraphs(firstSheet, documentParagraphs)), [firstSheet, documentParagraphs]);
  const writer = useSheetWriter({
    bundleId,
    outputLang,
    sheet: documentSheet,
    revision: preview.data?.revision ?? 0,
    canWrite,
    save: onSaveTexts,
    onUndo,
    onChanged: preview.reload,
    onRepick: onMoveTo,
    // 쓰는 행을 위 Tree에서도 고른다(사용자 결정 2026-12-29). Space를 누르는 동안 칸을 눌렀으면 열어 둔다 - 뗄 때 닫히면 쓰던 칸이 사라진다
    onEnter: ({ meta }) => {
      if (isSpaceHeld(state)) dispatch({ type: "tab", tab: "result" });
      if (meta === null) return;
      if (meta.paragraph_id !== null && meta.paragraph_id !== pick.cursor) onMoveTo(meta.paragraph_id);
      else if (meta.paragraph_id === null && meta.tobe_paragraph_id != null) onShowTarget(meta.tobe_paragraph_id);
    },
  });
  /** Space를 누르는 동안 창 · 메뉴를 열었으면 시트를 열어 둔다 - 뗄 때 닫히면 고를 것이 사라진다 */
  function keepOpen() {
    if (isSpaceHeld(state)) dispatch({ type: "tab", tab: "result" });
  }
  const levels = useStepLevels({
    sheet: writer.sheet,
    revision: preview.data?.revision ?? 0,
    canWrite,
    save: onSaveLevels,
    all: null,
    onEnter: keepOpen,
  });
  const shownSheet = levels.sheet;
  const layout = preview.data?.row_layout ?? "one";
  const matchRows = useMemo(
    () => (isOpen && state.tab === "match" ? buildMatchRows({ infos: asisInfos, documentId, states, tobeIndex, layout, steps: readStepTexts(shownSheet) }) : []),
    [isOpen, state.tab, asisInfos, documentId, states, tobeIndex, layout, shownSheet],
  );

  // 고른 문단의 첫 행이 시트 안에 보이게 - 커서 · 탭 · 받은 행이 바뀔 때 가장 가까운 쪽으로만 굴린다
  const scrollTarget = useMemo<ScrollTarget | null>(() => {
    if (!isOpen) return null;
    if (state.tab === "match") return pick.cursor === null ? null : { selector: `[data-testid="assign-sheet-match-${pick.cursor}"]`, block: "nearest" };
    const sheet = state.tab === "paragraphs" ? paragraphSheet : shownSheet;
    const current = state.tab === "paragraphs" ? paragraphCurrent : currentParagraphs;
    const at = sheet === null ? -1 : sheet.rows.findIndex((row) => current.has(readRowParagraphId(row) ?? -1));
    return at < 0 ? null : { selector: `[data-testid="assign-sheet-${state.tab}-row-${at}"]`, block: "nearest" };
  }, [isOpen, state.tab, pick.cursor, shownSheet, paragraphSheet, currentParagraphs, paragraphCurrent]);
  useScrollIntoView(scrollTarget);
  // Result preview는 저장 · 문단 조작 뒤 다시 받는 동안 받아 둔 표를 그대로 둔다 - 그동안 옛 표인 줄 알게 표 위에 반투명 막(Paragraphs는 받는 동안 뼈대라 따로 없다)
  const isRefreshing = state.tab === "result" && preview.isLoading && shownSheet !== null && !writer.isWriting && !levels.isAhead; // 이어 쓰거나 Step No.를 고른 뒤에는 새 값이 이미 겹쳐 보인다

  // Export의 받기와 같다(export-board.tsx matchTable)
  const matchTable = useLatestCallback((basis: ExportFileBasis | null) => {
    if (preview.data === null || !isTableBehind(preview.data, basis)) return;
    preview.reload();
    if (!preview.isLoading) showToast(t("export.download.reloaded"), "info");
  });

  if (!isOpen) return null;

  function handleGripMove(event: PointerEvent<HTMLElement>) {
    // 기준은 시트가 붙은 배정 화면 - 시트의 offsetParent(.asg-board, position: relative)
    const host = event.currentTarget.parentElement?.offsetParent;
    if (resize === null || !host) return;
    if (!resize.moved && Math.abs(event.clientY - resize.startY) <= DRAG_START_PX) return;
    const rect = host.getBoundingClientRect();
    setHeight(readDragHeight(event.clientY, rect.bottom, rect.height));
    if (!resize.moved) setResize({ ...resize, moved: true });
  }

  function handleGripEnd() {
    if (resize?.moved) writeSheetHeight(height);
    setResize(null);
  }

  /** 받기 - Result preview면 결과 Excel, Paragraphs면 그 문서의 문단 Excel(Documents 줄의 Paragraph Excel과 같은 파일) */
  async function handleDownload() {
    if (state.tab === "result" ? preview.data === null : paragraphDocument === null) return;
    setDownloading(true);
    try {
      if (state.tab === "result") {
        await Promise.all([waitWrites(), waitExportWrites(bundleId)]);
        const { blob, fileName, basis } = await downloadExport(bundleId, preview.data?.file_name ?? "");
        saveBlob(blob, fileName);
        matchTable(basis);
      } else {
        const { blob, fileName } = await downloadParagraphExcel(bundleId, paragraphSide, paragraphDocument?.id ?? null, "paragraphs.xlsx");
        saveBlob(blob, fileName);
      }
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section ref={sheetRef} className="bsh" style={{ height: `${height * 100}%` }} aria-label={t("assign.sheet.label")} data-testid="assign-sheet" data-state={state.phase} data-tab={state.tab}>
      <div
        className="bsh-grip"
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("assign.sheet.resize")}
        aria-valuemin={Math.round(SHEET_HEIGHT_MIN * 100)}
        aria-valuemax={Math.round(SHEET_HEIGHT_MAX * 100)}
        aria-valuenow={Math.round(height * 100)}
        data-active={resize === null ? undefined : ""}
        data-testid="assign-sheet-resize"
        // 누르기로 포커스를 옮기지 않는다 - 포커스가 남으면 다음 Space 탁이 시트를 닫지 않는다
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          setResize({ startY: event.clientY, moved: false });
        }}
        onPointerMove={handleGripMove}
        onPointerUp={handleGripEnd}
        onPointerCancel={handleGripEnd}
      />
      <header className="bsh-head">
        <div className="bsh-tabs" role="tablist" aria-label={t("assign.sheet.label")}>
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={state.tab === tab.id}
              className="bsh-tab"
              data-testid={`assign-sheet-tab-${tab.id}`}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => dispatch({ type: "tab", tab: tab.id })}
            >
              {t(tab.labelKey)}
              <kbd>{formatAssignKey(tab.keyId)}</kbd>
            </button>
          ))}
        </div>
        <span className="bsh-scope" data-testid="assign-sheet-scope">
          {state.tab === "paragraphs"
            ? t("assign.sheet.paragraphsScope", { doc: paragraphDocument === null ? "" : paragraphDocument.doc_no || paragraphDocument.title })
            : t(state.tab === "result" ? "assign.sheet.resultScope" : "assign.sheet.matchScope")}
        </span>
        <span className="bsh-sp" />
        {state.tab === "paragraphs" && (
          <span className="view-seg asg-viewseg" role="group" aria-label={t("assign.sheet.paragraphsSide")} data-testid="assign-sheet-paragraphs-side">
            {PARAGRAPH_SIDES.map((side) => (
              <button
                key={side}
                type="button"
                aria-pressed={paragraphSide === side}
                data-testid={`assign-sheet-paragraphs-side-${side}`}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (side === paragraphSide) return;
                  setParagraphSide(side);
                  setParagraphAround(null);
                }}
              >
                {t(`documents.side.${side}`)}
              </button>
            ))}
          </span>
        )}
        {state.tab === "result" && <MissingToggle writer={writer} testId="assign-sheet-missing-only" />}
        {state.tab !== "paragraphs" && <RowLayoutToggle bundleId={bundleId} layout={preview.data?.row_layout} canWrite={canWrite} testId="assign-sheet-layout" onChanged={() => setLayoutChanges((n) => n + 1)} />}
        {state.tab === "result" && <SheetTitleToggle sheet={shownSheet} viewKey="assign-sheet-result" testId="assign-sheet-title" />}
        {state.tab === "result" && <SheetFitToggle sheet={shownSheet} viewKey="assign-sheet-result" testId="assign-sheet-fit" />}
        {state.tab !== "match" && (
          <button
            type="button"
            className="btn h-7 flex-none"
            data-testid={state.tab === "result" ? "assign-sheet-download" : "assign-sheet-paragraphs-download"}
            disabled={isDownloading || (state.tab === "result" ? preview.data === null : paragraphDocument === null)}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => void handleDownload()}
          >
            {isDownloading ? <Loader2 size={14} strokeWidth={1.75} className="animate-spin" aria-hidden /> : <Download size={14} strokeWidth={1.75} aria-hidden />}
            {t("export.download")}
          </button>
        )}
      </header>
      <div className="bsh-body" data-tab={state.tab} data-hv-pane="sheet">
        {state.tab === "result" ? (
          shownSheet !== null ? (
            <>
              <SheetPreview sheet={shownSheet} testId="assign-sheet-result" currentGroups={currentParagraphs} linkedGroups={linked} go={{ onAsis: onMoveTo, onTobe: onShowTarget, onEnter: keepOpen }} cells={writer.cells} steps={levels.steps} hasExcelLook />
              {isRefreshing && (
                <div className="bsh-veil" role="status" data-testid="assign-sheet-refreshing">
                  <span className="bsh-veil-pill">
                    <Loader2 size={15} strokeWidth={1.75} className="animate-spin" aria-hidden />
                    {t("assign.sheet.refreshing")}
                  </span>
                </div>
              )}
              {firstSheet !== undefined && isSheetCut(firstSheet) && (
                <p className="bsh-note" data-testid="assign-sheet-truncated">
                  {t("assign.sheet.truncated", { n: firstSheet.rows.length, total: firstSheet.total })}
                </p>
              )}
            </>
          ) : preview.error !== null ? (
            <LoadError error={preview.error} onRetry={preview.reload} testId="assign-sheet-result" />
          ) : (
            <div className="grid gap-1.5" aria-busy="true" data-testid="assign-sheet-loading">
              <span className="sk h-6 w-full" />
              <span className="sk h-4 w-full" />
              <span className="sk h-4 w-full" />
            </div>
          )
        ) : state.tab === "paragraphs" ? (
          paragraphSheet !== null ? (
            <SheetPreview
              sheet={paragraphSheet}
              testId="assign-sheet-paragraphs"
              currentGroups={paragraphCurrent}
              linkedGroups={paragraphSide === "asis" ? linked : NO_IDS}
              go={{ onAsis: onMoveTo, onTobe: onShowTarget }}
              readNav={({ row }) => {
                const id = paragraphSheet.rows[row]?.meta?.paragraph_id;
                return id == null ? null : buildParagraphNav(id, { side: paragraphSide, states, asisIndex, tobeIndex, steps: readStepTexts(firstSheet) });
              }}
            />
          ) : paragraphs.error !== null ? (
            <LoadError error={paragraphs.error} onRetry={paragraphs.reload} testId="assign-sheet-paragraphs" />
          ) : paragraphDocument === null ? (
            <p className="bsh-note" data-testid="assign-sheet-paragraphs-empty">
              {t("assign.sheet.noDocument")}
            </p>
          ) : (
            <div className="grid gap-1.5" aria-busy="true" data-testid="assign-sheet-loading">
              <span className="sk h-6 w-full" />
              <span className="sk h-4 w-full" />
              <span className="sk h-4 w-full" />
            </div>
          )
        ) : (
          <MatchTable rows={matchRows} documentLabel={asisDocument === null ? "" : asisDocument.doc_no || asisDocument.title} asisIndex={asisIndex} currentParagraphs={currentParagraphs} linked={linked} onMoveTo={onMoveTo} onShowTarget={onShowTarget} />
        )}
      </div>
      <HoverEdge scroller=".sv-frame" links={linked} testId="assign-sheet-hover" />
      {state.tab === "result" && writer.node}
      {state.tab === "result" && levels.node}
    </section>
  );
}
