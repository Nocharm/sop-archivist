// 배정 화면의 바닥 시트(사용자 결정 2026-12-05 D23, 시안 3-7) - 탭 Result preview(Space) · Match(M) · Paragraphs(A, 오른쪽에 그 문서의 문단 Excel 받기 - 사용자 요청 2026-12-07). Space 누르고 있기 = 보는 동안만, 탁 = 열어 둠, Esc 닫힘.
// Result preview는 Export 미리보기 응답(GET …/export/preview)의 첫 시트를 Export와 같은 표(SheetPreview)로, 커서 문단이 든 As-is 문서의 행만 보인다 -
// 행은 서버가 지은 그대로이고 문서로 거르기 · 고른 행 칠하기만 화면이 한다. 두 글 칸은 Export와 같은 부품으로 그 자리에서 쓴다(use-sheet-writer.tsx, 사용자 결정 2026-12-29). Match는 서버가 보낸 카드(ParagraphState.cards = Excel 행)를 문단 차례로 편 표다(lib/bottom-sheet-model.ts).
// Paragraphs는 두 쪽 같은 꼴(한 문단 모델 §7) - As-is | To-be를 고르면 짚은 문단(As-is 커서 · To-be 보낼 곳)이 든 문서의 문단 시트(GET …/paragraph-sheet?side=)를 같은 표로 읽기만 한다.
// 열어 둔 채 배정 글쇠(Enter · 1/2/3 · J/K)와 줄 누르기가 그대로 듣는다 - 창(aria-modal)이 아니고, 시트는 커서를 따라간다. 글쇠는 lib/use-bottom-sheet.ts.
// 호버 연결(hv5): 행은 `data-hv`로 짚히고(그 문단의 As-is 줄 · 원본 문단을 칠한다), As-is 줄에 올리면 그 문단의 행이 linked로 칠해진다.
"use client";

import { Download, Loader2 } from "lucide-react";
import { useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";

import { HoverEdge } from "@/components/assign/hover-edge";
import { formatChipTip, formatTodoTip, StatusChip } from "@/components/assign/status-chip";
import { SheetFitToggle, SheetPreview } from "@/components/export/sheet-preview";
import { RowLayoutToggle, SheetTitleToggle } from "@/components/export/sheet-toggles";
import { MissingToggle, useSheetWriter } from "@/components/export/use-sheet-writer";
import { useStepLevels, type SaveLevels } from "@/components/export/use-step-levels";
import type { SaveTexts } from "@/components/export/use-text-edit";
import { LoadError } from "@/components/ui/load-error";
import { LONG_TEXT_CHARS, ShowMore } from "@/components/ui/show-more";
import { showToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import type { ParagraphState, TextLang } from "@/lib/api-assign";
import { humanizeApiError, type TFunc } from "@/lib/api-errors";
import { downloadExport, getExportPreview } from "@/lib/api-export";
import { downloadParagraphExcel, getParagraphSheet, type Side } from "@/lib/api-paragraphs";
import { formatAssignKey } from "@/lib/assign-keys";
import type { Chip, ChipTone, PickState } from "@/lib/assign-model";
import {
  buildMatchRows,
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
  shouldMoveWindow,
  writeSheetHeight,
  type MatchRow,
  type SheetTab,
} from "@/lib/bottom-sheet-model";
import { useI18n } from "@/lib/i18n";
import type { ParagraphIndex, ParagraphInfo } from "@/lib/paragraph-model";
import { saveBlob } from "@/lib/save-file";
import { useBottomSheet, useSheetInset } from "@/lib/use-bottom-sheet";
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
const chipOf = (tone: ChipTone): Chip => ({ tone, label: "", more: 0, inherited: null, isPending: false });

/** 할 일로 돌아온 까닭 - 보낸 곳의 To-be 문서가 지워졌거나(D25) 파일이 바뀌었다(Recheck). 줄의 칩과 같은 서버 값, 어느 문서를 언제 누가는 툴팁 */
function RemovedChip({ row, t }: { row: MatchRow; t: TFunc }) {
  if (row.removal === null && row.recheck === undefined) return null;
  const chip: Chip = row.removal !== null ? { ...chipOf("targetRemoved"), removal: row.removal } : { ...chipOf("recheck"), recheck: row.recheck };
  return (
    <Tooltip label={formatChipTip(chip, t)}>
      <StatusChip chip={chip} testId={`assign-sheet-match-${row.paragraphId}-removed`} t={t} withTip={false} />
    </Tooltip>
  );
}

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
  onUndo: () => void;
  /** 다른 판에서 짚은 것과 이어진 As-is 문단(호버 연결) - 그 행을 칠한다 */
  linked?: ReadonlySet<number>;
}

export function BottomSheet({ bundleId, revision, paragraphRevision, asisInfos, asisIndex, pick, states, tobeIndex, tobeInfos, pickedTargetId, onMoveTo, onShowTarget, outputLang, canWrite, onSaveTexts, onSaveLevels, onUndo, linked = NO_IDS, isSpaceTaken }: BottomSheetProps) {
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
  const paragraphSheet = paragraphs.isLoading ? null : paragraphs.data;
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
  const matchRows = useMemo(
    () => (isOpen && state.tab === "match" ? buildMatchRows(asisInfos, documentId, states, tobeIndex) : []),
    [isOpen, state.tab, asisInfos, documentId, states, tobeIndex],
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
      const { blob, fileName } =
        state.tab === "result" ? await downloadExport(bundleId, preview.data?.file_name ?? "") : await downloadParagraphExcel(bundleId, paragraphSide, paragraphDocument?.id ?? null, "paragraphs.xlsx");
      saveBlob(blob, fileName);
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
        <span className="bsh-sp" />
        {state.tab === "result" && <MissingToggle writer={writer} testId="assign-sheet-missing-only" />}
        {state.tab === "result" && <RowLayoutToggle bundleId={bundleId} layout={preview.data?.row_layout} canWrite={canWrite} testId="assign-sheet-layout" onChanged={() => setLayoutChanges((n) => n + 1)} />}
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
              <SheetPreview sheet={shownSheet} testId="assign-sheet-result" currentGroups={currentParagraphs} linkedGroups={linked} go={{ onAsis: onMoveTo, onTobe: onShowTarget, onEnter: keepOpen }} cells={writer.cells} steps={levels.steps} />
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
            <SheetPreview sheet={paragraphSheet} testId="assign-sheet-paragraphs" currentGroups={paragraphCurrent} linkedGroups={paragraphSide === "asis" ? linked : NO_IDS} />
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
          <MatchTable rows={matchRows} documentLabel={asisDocument === null ? "" : asisDocument.doc_no || asisDocument.title} currentParagraphs={currentParagraphs} linked={linked} t={t} onMoveTo={onMoveTo} onShowTarget={onShowTarget} />
        )}
      </div>
      <HoverEdge scroller={state.tab === "match" ? ".bsh-body" : ".sv-frame"} links={linked} testId="assign-sheet-hover" />
      {state.tab === "result" && writer.node}
      {state.tab === "result" && levels.node}
    </section>
  );
}

interface MatchTableProps {
  rows: readonly MatchRow[];
  documentLabel: string;
  currentParagraphs: ReadonlySet<number>;
  /** 호버로 짚힌 As-is 문단 */
  linked: ReadonlySet<number>;
  t: TFunc;
  onMoveTo: (paragraphId: number) => void;
  onShowTarget: (paragraphId: number) => void;
}

/** 카드의 표지 - 문서째 물려받음 꼬리표, 또는 바뀜 · 같음(Send 탭 카드와 같은 말)과 빈 칸 점(나무 칩 안 점과 같은 값 · 툴팁) */
/** Match 시트의 As-is 칸 - 긴 원문만 여섯 줄 + 더 보기(행이 시트보다 높아져 To-be 제목이 표 머리 밑에 걸리지 않게). 짧은 글은 감싸지 않는다 */
function LongFrom({ isLong, children }: { isLong: boolean; children: ReactNode }) {
  return isLong ? <ShowMore lines={6}>{children}</ShowMore> : <>{children}</>;
}

function MatchMarks({ row, testId, t }: { row: MatchRow; testId: string; t: TFunc }) {
  if (row.isInherited) {
    return (
      <span className="bsh-mt-marks">
        <span className="bsh-mt-inh" data-testid={`${testId}-inherited`}>
          {t("assign.sheet.matchInherited")}
        </span>
      </span>
    );
  }
  if (row.state === null && row.todos.length === 0) return null;
  const todoTip = formatTodoTip(row.todos, t);
  return (
    <span className="bsh-mt-marks">
      {row.state !== null && (
        <span className="asg-chip pill asg-same" data-state={row.state.tone} data-testid={`${testId}-state`}>
          <span className="asg-chip-text">{t(row.state.labelKey)}</span>
          {row.state.byHuman && <span className="asg-chip-from">{t("assign.unchanged.byHuman")}</span>}
        </span>
      )}
      {row.todos.length > 0 && (
        <Tooltip label={todoTip} align="end">
          <span className="bsh-mt-todo" role="img" aria-label={todoTip} tabIndex={0} data-todo={row.todos.join(" ")} data-testid={`${testId}-todo`} />
        </Tooltip>
      )}
    </span>
  );
}

/** 보낸 곳 카드(= Excel 행) 하나에 한 행 - 그 카드가 덮는 As-is 줄 | → | 간 To-be 문단 · 표지. 문단의 둘째 행부터는 번호 대신 ↳ */
function MatchTable({ rows, documentLabel, currentParagraphs, linked, t, onMoveTo, onShowTarget }: MatchTableProps) {
  if (rows.length === 0) {
    return (
      <p className="bsh-note" data-testid="assign-sheet-match-empty">
        {t("assign.sheet.empty")}
      </p>
    );
  }
  return (
    <table className="bsh-mt" data-testid="assign-sheet-match">
      <colgroup>
        <col className="bsh-mt-src" />
        <col className="bsh-mt-ar" />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th>{t("assign.sheet.matchAsis", { doc: documentLabel })}</th>
          <th aria-hidden />
          <th>{t("assign.sheet.matchWhere")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const id = row.paragraphId;
          const target = row.target;
          // 카드 id는 문단 안에서만 하나다(문서째 카드는 그 문서의 문단마다 같은 id)
          const cardTestId = row.cardId === null ? `assign-sheet-match-${id}-${row.at}` : `assign-sheet-match-${id}-card-${row.cardId}`;
          return (
            <tr
              key={`${id}-${row.at}`}
              data-cur={currentParagraphs.has(id) ? "" : undefined}
              data-linked={linked.has(id) ? "" : undefined}
              data-first={row.at === 0 ? "" : undefined}
              data-end={row.isLast ? "" : undefined}
              data-inherited={row.isInherited ? "" : undefined}
              data-hv={`g:${id}`}
              data-testid={row.at === 0 ? `assign-sheet-match-${id}` : `assign-sheet-match-${id}-${row.at}`}
              onClick={() => onMoveTo(id)}
            >
              <td className="bsh-mt-from">
                <LongFrom isLong={!row.isSameLines && row.text.length > LONG_TEXT_CHARS}>
                  {row.at === 0 ? (
                    <span className="bsh-mt-no">{row.label}</span>
                  ) : (
                    <span className="bsh-mt-cont" aria-hidden>
                      ↳
                    </span>
                  )}
                  {row.isSameLines ? <span className="bsh-mt-same">{t("assign.sheet.matchSameLines")}</span> : row.text}
                </LongFrom>
              </td>
              <td className="bsh-mt-arrow" aria-hidden>
                →
              </td>
              {target === null ? (
                <td className="bsh-mt-empty">
                  {row.isEmpty ? (
                    <StatusChip chip={chipOf("empty")} testId={`assign-sheet-match-${id}-chip`} t={t} />
                  ) : (
                    <>
                      <RemovedChip row={row} t={t} /> {t("assign.sheet.notAssigned")}
                    </>
                  )}
                </td>
              ) : target.kind === "paragraph" && target.targetId !== null ? (
                <td>
                  <div className="bsh-mt-cell">
                    <button
                      type="button"
                      className="bsh-mt-to"
                      data-testid={`${cardTestId}-target-${target.targetId}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (target.targetId !== null) onShowTarget(target.targetId);
                      }}
                    >
                      <span className="bsh-mt-path">{target.path}</span>
                      <span className="bsh-mt-title">
                        <b>{target.title}</b>
                        <RemovedChip row={row} t={t} />
                      </span>
                      {target.text !== "" && <span className="bsh-mt-text">{target.text}</span>}
                    </button>
                    <MatchMarks row={row} testId={cardTestId} t={t} />
                  </div>
                </td>
              ) : (
                <td>
                  <StatusChip chip={chipOf("deleted")} testId={`${cardTestId}-deleted`} t={t} />
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
