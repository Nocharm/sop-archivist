// 배정 화면의 바닥 시트(사용자 결정 2026-12-05 D23, 시안 3-7) - 탭 Result preview(Space) · Match(M) · As-is 문단(A, 오른쪽에 그 문서의 문단 Excel 받기 - 사용자 요청 2026-12-07). Space 누르고 있기 = 보는 동안만, 탁 = 열어 둠, Esc 닫힘.
// Result preview는 Export 미리보기 응답(GET …/export/preview)의 첫 시트를 Export와 같은 표(SheetPreview)로, 커서 묶음이 든 As-is 문서의 행만 보인다 -
// 행은 서버가 지은 그대로이고 문서로 거르기 · 고른 행 칠하기만 화면이 한다. Match는 서버가 푼 대상(GroupState)을 묶음 차례로 편 표다(lib/bottom-sheet-model.ts).
// As-is 문단은 커서 묶음이 든 문서의 문단 Excel 줄(GET …/asis/paragraph-sheet - 칸 Group · Section No. · Text · Lang, 잡음 줄 없음)을 같은 표로 읽기만 한다.
// 열어 둔 채 배정 글쇠(Enter · 1/2/3 · J/K)와 줄 누르기가 그대로 듣는다 - 창(aria-modal)이 아니고, 시트는 커서를 따라간다. 글쇠는 lib/use-bottom-sheet.ts.
// 호버 연결(hv5): 행은 `data-hv`로 짚히고(그 묶음의 As-is 줄 · 원본 문단을 칠한다), As-is 줄에 올리면 그 묶음의 행이 linked로 칠해진다.
"use client";

import { Download, Loader2 } from "lucide-react";
import { useMemo, useRef, useState, type PointerEvent } from "react";

import { HoverEdge } from "@/components/assign/hover-edge";
import { formatChipTip, StatusChip } from "@/components/assign/status-chip";
import { SheetPreview } from "@/components/export/sheet-preview";
import { LoadError } from "@/components/ui/load-error";
import { showToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import type { AsisDocument, GroupState } from "@/lib/api-assign";
import { humanizeApiError, type TFunc } from "@/lib/api-errors";
import { downloadParagraphExcel, getParagraphSheet } from "@/lib/api-asis-edit";
import { downloadExport, getExportPreview } from "@/lib/api-export";
import { formatAssignKey } from "@/lib/assign-keys";
import type { Chip, ChipTone, GroupEntry, NodeIndex, PickState } from "@/lib/assign-model";
import {
  buildMatchRows,
  filterSheetToGroups,
  isSheetCut,
  isSheetOpen,
  listDocumentGroupIds,
  readDragHeight,
  readSheetHeight,
  SHEET_HEIGHT_MAX,
  SHEET_HEIGHT_MIN,
  shouldMoveWindow,
  writeSheetHeight,
  type MatchRow,
  type SheetTab,
} from "@/lib/bottom-sheet-model";
import { useI18n } from "@/lib/i18n";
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

const NO_GROUPS: ReadonlySet<number> = new Set();
const chipOf = (tone: ChipTone): Chip => ({ tone, label: "", more: 0, inherited: null, isPending: false });

/** 보낸 곳의 To-be 문서가 지워진 까닭(D25) - 줄의 Target removed 칩과 같은 서버 값, 어느 문서를 언제 누가는 툴팁 */
function RemovedChip({ row, t }: { row: MatchRow; t: TFunc }) {
  if (row.removal === null) return null;
  const chip: Chip = { ...chipOf("targetRemoved"), removal: row.removal };
  return (
    <Tooltip label={formatChipTip(chip, t)}>
      <StatusChip chip={chip} testId={`assign-sheet-match-${row.groupId}-removed`} t={t} withTip={false} />
    </Tooltip>
  );
}

interface BottomSheetProps {
  bundleId: number;
  /** 매핑 판 - 바뀌면(저장 · 되돌리기) 열린 시트가 미리보기를 다시 받는다 */
  revision: number;
  asis: readonly AsisDocument[];
  entries: readonly GroupEntry[];
  entryById: ReadonlyMap<number, GroupEntry>;
  pick: PickState;
  groups: ReadonlyMap<number, GroupState>;
  /** No justification 칩을 단 묶음(서버 값 - listNoJustificationGroups) */
  noJustification: ReadonlySet<number>;
  nodeIndex: NodeIndex;
  /** Match 행 누르기 - 그 묶음으로 커서를 옮긴다 */
  onMoveTo: (groupId: number) => void;
  /** Match 오른쪽 섹션 누르기 - To-be Tree가 그 마디를 골라 보인다 */
  onShowNode: (nodeId: number) => void;
  /** 다른 판에서 짚은 것과 이어진 묶음(호버 연결) - 그 행을 칠한다 */
  linked?: ReadonlySet<number>;
}

export function BottomSheet({ bundleId, revision, asis, entries, entryById, pick, groups, noJustification, nodeIndex, onMoveTo, onShowNode, linked = NO_GROUPS }: BottomSheetProps) {
  const { t } = useI18n();
  const { sheet: state, dispatch } = useBottomSheet();
  const [height, setHeight] = useState(readSheetHeight);
  const [resize, setResize] = useState<{ startY: number; moved: boolean } | null>(null);
  const [isDownloading, setDownloading] = useState(false);
  // 받은 창의 가운데 묶음 - 처음 열 때의 커서, 그 뒤로는 창 밖 묶음으로 옮겼을 때만 바꾼다(창 안에서 움직이면 다시 받지 않는다)
  const [around, setAround] = useState<number | null>(null);
  // As-is 문단 창의 가운데 묶음 - 결과 시트의 around와 같은 규칙(창 밖 묶음으로 옮겼을 때만 바꾼다)
  const [paragraphAround, setParagraphAround] = useState<number | null>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const isOpen = isSheetOpen(state);
  useSheetInset(sheetRef, isOpen ? height : null);
  // 렌더 중 상태 맞추기 - 받기 이펙트는 맞춘 열쇠 하나만 본다
  if (isOpen && around === null && pick.cursor !== null) setAround(pick.cursor);
  const isParagraphs = isOpen && state.tab === "paragraphs";
  if (isParagraphs && paragraphAround === null && pick.cursor !== null) setParagraphAround(pick.cursor);
  const cursorEntry = pick.cursor === null ? undefined : entryById.get(pick.cursor);
  const asisDocument = cursorEntry?.document ?? entries[0]?.document ?? null;
  const documentId = asisDocument?.id ?? null;

  // As-is 손질도 행을 바꾼다 - 문서마다 마지막 손질 id를 열쇠에 함께 싣는다. 닫혀 있으면 받지 않는다(받아 둔 것은 남아 다시 열면 바로 보인다)
  const loadKey = isOpen ? `${bundleId}|${revision}|${asis.map((document) => document.last_edit_id ?? 0).join(",")}|${around ?? ""}` : null;
  const preview = useLoaded((signal) => getExportPreview(bundleId, signal, around ?? undefined), loadKey, { cacheSize: 2 });
  const loadedSheet = preview.isLoading ? undefined : preview.data?.sheets[0];
  if (isOpen && loadedSheet !== undefined && shouldMoveWindow(loadedSheet, pick.cursor, around)) setAround(pick.cursor);
  // 문단 줄은 묶음 · 잡음만 바꾸는 As-is 손질(문단 Excel 되받기 포함)에 따라 바뀐다 - 매핑 판(revision)은 열쇠에 넣지 않는다
  const paragraphKey = isParagraphs && asisDocument !== null ? `${bundleId}|${asisDocument.id}|${asisDocument.last_edit_id ?? 0}|${paragraphAround ?? ""}` : null;
  const paragraphs = useLoaded((signal) => getParagraphSheet(bundleId, documentId ?? 0, signal, paragraphAround ?? undefined), paragraphKey, { cacheSize: 2 });
  const paragraphSheet = paragraphs.isLoading ? null : paragraphs.data;
  if (isParagraphs && paragraphSheet !== null && shouldMoveWindow(paragraphSheet, pick.cursor, paragraphAround)) setParagraphAround(pick.cursor);
  const documentGroups = useMemo(() => listDocumentGroupIds(entries, documentId), [entries, documentId]);
  const currentGroups = useMemo(() => new Set(pick.groups.length > 0 ? pick.groups : pick.cursor === null ? [] : [pick.cursor]), [pick.groups, pick.cursor]);
  const firstSheet = preview.data?.sheets[0];
  const shownSheet = useMemo(() => (firstSheet === undefined ? null : filterSheetToGroups(firstSheet, documentGroups)), [firstSheet, documentGroups]);
  const matchRows = useMemo(() => (isOpen && state.tab === "match" ? buildMatchRows(entries, documentId, groups, nodeIndex, noJustification) : []), [isOpen, state.tab, entries, documentId, groups, nodeIndex, noJustification]);

  // 고른 묶음의 첫 행이 시트 안에 보이게 - 커서 · 탭 · 받은 행이 바뀔 때 가장 가까운 쪽으로만 굴린다
  const scrollTarget = useMemo<ScrollTarget | null>(() => {
    if (!isOpen) return null;
    if (state.tab === "match") return pick.cursor === null ? null : { selector: `[data-testid="assign-sheet-match-${pick.cursor}"]`, block: "nearest" };
    const sheet = state.tab === "paragraphs" ? paragraphSheet : shownSheet;
    const at = sheet === null ? -1 : sheet.rows.findIndex((row) => row.meta !== null && currentGroups.has(row.meta.group_id));
    return at < 0 ? null : { selector: `[data-testid="assign-sheet-${state.tab}-row-${at}"]`, block: "nearest" };
  }, [isOpen, state.tab, pick.cursor, shownSheet, paragraphSheet, currentGroups]);
  useScrollIntoView(scrollTarget);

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

  /** 받기 - Result preview면 결과 Excel, As-is 문단이면 그 문서의 문단 Excel(As-is 칸 머리 메뉴의 문서 받기와 같은 파일) */
  async function handleDownload() {
    if (state.tab === "result" ? preview.data === null : documentId === null) return;
    setDownloading(true);
    try {
      const { blob, fileName } = state.tab === "result" ? await downloadExport(bundleId, preview.data?.file_name ?? "") : await downloadParagraphExcel(bundleId, documentId, "paragraphs.xlsx");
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
            ? t("assign.sheet.paragraphsScope", { doc: asisDocument === null ? "" : asisDocument.doc_no || asisDocument.title })
            : t(state.tab === "result" ? "assign.sheet.resultScope" : "assign.sheet.matchScope")}
        </span>
        <span className="bsh-sp" />
        {state.tab !== "match" && (
          <button
            type="button"
            className="btn h-7 flex-none"
            data-testid={state.tab === "result" ? "assign-sheet-download" : "assign-sheet-paragraphs-download"}
            disabled={isDownloading || (state.tab === "result" ? preview.data === null : documentId === null)}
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
              <SheetPreview sheet={shownSheet} testId="assign-sheet-result" currentGroups={currentGroups} linkedGroups={linked} />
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
            <SheetPreview sheet={paragraphSheet} testId="assign-sheet-paragraphs" currentGroups={currentGroups} linkedGroups={linked} />
          ) : paragraphs.error !== null ? (
            <LoadError error={paragraphs.error} onRetry={paragraphs.reload} testId="assign-sheet-paragraphs" />
          ) : asisDocument === null ? (
            <p className="bsh-note" data-testid="assign-sheet-paragraphs-empty">
              {t("assign.sheet.empty")}
            </p>
          ) : (
            <div className="grid gap-1.5" aria-busy="true" data-testid="assign-sheet-loading">
              <span className="sk h-6 w-full" />
              <span className="sk h-4 w-full" />
              <span className="sk h-4 w-full" />
            </div>
          )
        ) : (
          <MatchTable rows={matchRows} documentLabel={asisDocument === null ? "" : asisDocument.doc_no || asisDocument.title} currentGroups={currentGroups} linked={linked} t={t} onMoveTo={onMoveTo} onShowNode={onShowNode} />
        )}
      </div>
      <HoverEdge scroller={state.tab === "match" ? ".bsh-body" : ".sv-frame"} links={linked} testId="assign-sheet-hover" />
    </section>
  );
}

interface MatchTableProps {
  rows: readonly MatchRow[];
  documentLabel: string;
  currentGroups: ReadonlySet<number>;
  /** 호버로 짚힌 묶음 */
  linked: ReadonlySet<number>;
  t: TFunc;
  onMoveTo: (groupId: number) => void;
  onShowNode: (nodeId: number) => void;
}

/** As-is 묶음 글 | → | 간 To-be 섹션 - 여러 곳으로 간 묶음은 오른쪽만 여러 행(왼쪽 칸은 rowSpan) */
function MatchTable({ rows, documentLabel, currentGroups, linked, t, onMoveTo, onShowNode }: MatchTableProps) {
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
        {rows.flatMap((row) => {
          const isCurrent = currentGroups.has(row.groupId);
          const span = Math.max(1, row.targets.length);
          return Array.from({ length: span }, (_, at) => {
            const target = row.targets[at];
            return (
              <tr
                key={`${row.groupId}-${at}`}
                data-cur={isCurrent ? "" : undefined}
                data-linked={linked.has(row.groupId) ? "" : undefined}
                data-hv={`g:${row.groupId}`}
                data-testid={at === 0 ? `assign-sheet-match-${row.groupId}` : `assign-sheet-match-${row.groupId}-${at}`}
                onClick={() => onMoveTo(row.groupId)}
              >
                {at === 0 && (
                  <td rowSpan={span} className="bsh-mt-from">
                    <span className="bsh-mt-no">{row.key}</span>
                    {row.text}
                  </td>
                )}
                <td className="bsh-mt-arrow" aria-hidden>
                  →
                </td>
                {target === undefined ? (
                  <td className="bsh-mt-empty">
                    {row.isEmpty ? (
                      <StatusChip chip={chipOf("empty")} testId={`assign-sheet-match-${row.groupId}-chip`} t={t} />
                    ) : (
                      <>
                        <RemovedChip row={row} t={t} /> {t("assign.sheet.notAssigned")}
                      </>
                    )}
                  </td>
                ) : target.kind === "node" && target.nodeId !== null ? (
                  <td>
                    <button
                      type="button"
                      className="bsh-mt-to"
                      data-testid={`assign-sheet-match-${row.groupId}-node-${target.nodeId}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (target.nodeId !== null) onShowNode(target.nodeId);
                      }}
                    >
                      <span className="bsh-mt-path">{target.path}</span>
                      <span className="bsh-mt-title">
                        <b>{target.title}</b>
                        {at === 0 && <RemovedChip row={row} t={t} />}
                        {row.needsJustification && at === 0 && <StatusChip chip={chipOf("noJustification")} testId={`assign-sheet-match-${row.groupId}-nojustification`} t={t} />}
                      </span>
                      {target.text !== "" && <span className="bsh-mt-text">{target.text}</span>}
                    </button>
                  </td>
                ) : (
                  <td>
                    <StatusChip chip={chipOf(target.kind === "node" ? "unassigned" : target.kind)} testId={`assign-sheet-match-${row.groupId}-${target.kind}`} t={t} />
                  </td>
                )}
              </tr>
            );
          });
        })}
      </tbody>
    </table>
  );
}
