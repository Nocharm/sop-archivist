// Assign 화면의 상태 · 데이터 · 동작 - 화면(page.tsx)은 그리기만 한다. 쪼개기 1단계(신뢰 기반 계획 스텝 4): 본문은 page.tsx에서 글자 그대로 옮겼다.

import { Circle, CircleCheck, CircleDashed, CirclePause, ListFilter, type LucideIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { type DestinationManage } from "@/components/assign/destination-tree";
import { type CaptionRefEntry } from "@/components/assign/caption-ref-list";
import { type ChildrenSection } from "@/components/assign/children-panel";
import { type ShapeLine } from "@/components/assign/shape-tools";
import { SplitUnitActions } from "@/components/split/split-unit-actions";
import { type PendingItem } from "@/components/assign/pending-count";
import { createDragLinkLine, type DragLinkLine } from "@/components/assign/drag-link-line";
import { findNewLine, findOldStrip, readNewLineEnd, readOldLineStart } from "@/components/assign/link-lines";
import { PickBar } from "@/components/assign/pick-bar";
import { ASSIGN_ACTION_LABELS } from "@/components/assign/assign-context-menu";
import { type JoinMenuItem } from "@/components/assign/join-menu";
import { type ResetScope } from "@/components/assign/reset-modal";
import { type AiAskItem } from "@/components/manage/ai-ask-menu";
import { flashElement, useUnwrapMotion, type UnwrapHandle, type UnwrapRunOptions } from "@/components/ui/motion";
import { showToast } from "@/components/ui/toast";
import { findUnitElementId, getRoomScrollTop, pickRevealBlock, PICK_BAR_ROOM } from "@/lib/reveal-scroll";
import { ApiError } from "@/lib/api";
import { humanizeApiError } from "@/lib/api-errors";
import { LINK_DROP_DEST_KEYS, LINK_DROP_NOTE_KEYS, isLinkOnlyDrag, buildDropSections, buildOldDragCard, canDragOld, pickDragRows, readLinkDropMode, findAssignDrop, findDropBlock, getSectionKey, isPositionLive, listDraftLines, readSectionDestination, REFUSAL_KEYS, resolveGapDrop, resolveSlotDrop, resolveTreeDrop, type AssignDrop, type DraftLine, type DropSection, type SendDrop, type TreeDrop } from "@/lib/assign-drop-model";
import { buildGapBlocks, buildPlaceSections, findPlaceBlock, formatPlacement, formatPlacementDest, isSpotOpen, listGapSpots, PLACE_REFUSAL_KEYS, readFixedSpot, readObjectParticle, readPlacePosition, resolvePlaceSpot, type Placement, type PlaceSection, type PlaceSpot } from "@/lib/place-spot-model";
import { findUnderPoint, type BoxDragConfig, type DragHover, type DragPoint } from "@/lib/box-drag";
import { DROP_LINE_HALF_PX, type DropLineAt } from "@/lib/drop-line";
import { useDraftingOn } from "@/lib/drafting";
import { useBoxDrag } from "@/lib/use-box-drag";
import { findLastStep } from "@/lib/destination-manage-model";
import { buildDocTools } from "@/lib/doc-tools-model";
import { describeNewTableAsk, readEditAsk, type EditAsk } from "@/lib/edit-ask-model";
import { canHideSection, listHiddenLabels, markHiddenSections, readHiddenLinkCount, type HiddenSectionLabel } from "@/lib/hidden-section-model";
import { isKeyRangeLive, listBulkActions, listKeyWalk, listLinkKeys, listNewLinkIds, listNewRows, listRangeRows, planBulkClear, planBulkLang, planMultiMerge, planMultiUnwrap, pressNewPick, pressOldRow, readNewChecks, readNewFocus, readOldPress, startNewPickRange, startOldKeyRange, stepOldKeyRange, NO_NEW_PICKS, NO_OLD_PICKS, type KeyRange, type MultiRow, type NewPicks, type OldPicks, type OldPress } from "@/lib/multi-pick-model";
import { findSplitBlock, readSplitOffsets } from "@/lib/split-ai-tabs-model";
import { pickPairPiece, planPairLanguages, type JoinKind, type JoinPlan } from "@/lib/split-menu-model";
import { listAppliedSuggestions, requestAi, setSuggestionAdoption, type AiKind, type AiScope } from "@/lib/api-manage";
import { addToBeDoc, addWiStep, acceptSuggestions, MAX_ACCEPT, bulkDecide, confirmPair, createPair, createPairs, deletePair, editUnits, clearDecisions, getChildrenPlan, getComposedDoc, getDocumentView, getGroupByTarget, getUnitRef, getGroupByUnit, getTableCounterpart, getToBe, hideSection, listDocuments, listIdenticalCandidates, listNewCandidates, listSuggestions, listWrittenSentences, redoDecision, listOpenTranslations, removeToBeDoc, removeWiStep, resetAssignments, saveGroup, setTableCounterpart, undoDecision, unhideSection, updateCaptionRef, type AcceptKind, type AiSuggestion, type ChildPair, type ChildrenPlanAsk, type ComposedDoc, type ComposedItem, type DecisionStepResult, type DocumentView, type EditOp, type EditResult, type Group, type GroupSaveInput, type NewCandidate, type OpenTranslation, type PairFollow, type PairFollowChoice, type TableCounterpart, type ToBe, type UndoMeta, type UnitRefDetail, type UnitRow, type ViewUnit, type WrittenSentence } from "@/lib/api-sop";
import { listRefCandidates } from "@/lib/caption-ref-model";
import { isBundleKind, isCaptionGate, listCaptionPendingRowKeys, makeIsLinkedToWritten, type CaptionUnit } from "@/lib/caption-model";
import { buildBlockPlaces, getCaptionMotion, isCaptionableText, listCaptionHolders, resolveCaptionDetach, resolveCaptionDrop, type CaptionDetach, type CaptionDrop } from "@/lib/caption-slot-model";
import { applyJoinedSources, listJoinableIds, shouldAdvanceAfterSave } from "@/lib/join-sentence-model";
import { buildComposedMerge, buildComposedSplit, canEditComposed, findComposedCut, planComposedJoin, stepComposedCut } from "@/lib/composed-ops-model";
import { applySavedTargets, buildComposedRows, isWrittenRow, listHeadingNotes, listSectionMarks, readSectionHead, removeClearedUnits, type NewPaneRow } from "@/lib/composed-model";
import { addPartnerTargets, buildCellPlaces, buildLinkPairs, buildRecommendations, dropHiddenRecommendations, listLinkableRows, listUnsourced, mergeGroups, readConfirmBlockKey, readLinkCardTarget, readPickedRow, stepZoom, type Recommendation } from "@/lib/assign-model";
import { countLiveOffer, splitAcceptIds } from "@/lib/ai-accept-model";
import { buildUseDraft, filterAiItems, findRowSuggestion, indexLiveSuggestions, readSuggestedDestination, readSuggestionPlace } from "@/lib/ai-suggestion-model";
import { buildAssignMenu, buildUnwrappedTableItems, getPairPickBlocker, getPairSetBlocker, planAssignJoin, planLanguageChange, planShapeMode, type AssignMenuAction, type AssignMenuGroups } from "@/lib/assign-context-menu-model";
import { listHeadingBackUnits } from "@/lib/heading-shift-model";
import { readMenuReach, type MenuReach } from "@/lib/menu-reach-model";
import { buildMenuSections, readMenuPlace, type MenuPlace, type MenuSection } from "@/lib/menu-section-model";
import { countDecidedLines, formatLabelBase, getTableName, getUnitUnwrapTable, listUnwrapScopes } from "@/lib/unwrap-model";
import { isOnScreen } from "@/lib/unwrap-motion";
import { resolveLineParam } from "@/lib/assign-line-param";
import { readAssignView, writeAssignView } from "@/lib/assign-view-prefs";
import { loadBundle, useBundle } from "@/lib/bundle-store";
import { describeDecisionStep, getAssignUndoKey, IN_PLACE_EDIT_OPS, isUnitEditStep, pickSaveOp, shouldDropSelectionOnStep } from "@/lib/decision-step-model";
import { buildCellOwners, buildDestinationOptions, buildGroupSave, buildRows, buildSentenceSlots, collectHiddenTargetIds, describeLegacyMove, isStatusRow, findSystemHold, getDestinationId, hasDraftChange, isSentenceUnit, listJoinedTargetIds, listPickOptions, listUnpairedKeys, readDestination, readHiddenPlace, readHumanReason, reopenHiddenUnits, stepInList, type CellSource, type ClassifyFilter, type ClassifyRow, type Destination, type DestinationOption, type DropPosition, type RowDraft } from "@/lib/classify-model";
import { buildDocDashboard } from "@/lib/doc-dashboard-model";
import { isDecisionKind, listEditUnitIds, listTableUnitIds, NO_PICK, NO_PLACE, planReload, readEditKind, readEditPlace, readNewUnit, readPendingLabelKey, toggleNewPick, type NewPick, type OldPick, type Pending, type PendingPlace, type SidePick } from "@/lib/assign-focus-model";
import { readEditLabelKey, readKeyLabelKey, trimReason } from "@/lib/command-label";
import { formatQueueWait, isBarrier, listQueueWaits, listUnsettled, type QueueWait, type QueueWaits } from "@/lib/command-queue";
import { pickDocRevision } from "@/lib/doc-revision";
import { isMousePress, isTypingTarget, LAYER_SELECTOR, readKeyPlace, returnsToPaper, takesPrimaryEnter } from "@/lib/assign-key-target";
import { findAssignKey, formatAssignKey, readKeyName, resolveAssignKey, routeKey, type AssignKeyContext, type AssignKeyId } from "@/lib/assign-keymap";
import { isQueuedKey, isRepeatIgnored, type PressId } from "@/lib/assign-press-model";
import { findJoinNeighbor, stepMergeArm, type MergeArm } from "@/lib/merge-arm-model";
import { planPrimary } from "@/lib/primary-model";
import { isSideFloating } from "@/lib/side-float-model";
import { readMenuKeyTarget, readPanelSide } from "@/lib/side-panel-model";
import { BLANK_STOPS, isCutMarginClick, resolveBlankClick } from "@/lib/blank-click-model";
import { listFollowTableIds, pickOrderAction } from "@/lib/table-follow-model";
import { isUnwrapSuggestionApplicable, isUnwrapSuggestionUnchanged, readUnwrapOrderReason } from "@/lib/unwrap-ai-model";
import { pickNextBox, type PendingOutcome } from "@/lib/next-box-model";
import { listExpectedNumbers, listExpectedShifts, readExpectedNumber, readOpShifts, type SentNumber, type SentShifts } from "@/lib/number-arrival-model";
import { buildReloadAsk, isDocReload, isEmptyReload, mergeReloads, NO_RELOAD_ASK, splitReload, type ReloadAsk } from "@/lib/reload-ask-model";
import { createWriteLog } from "@/lib/write-log";
import type { PaperNumberHandle, PaperPending, QueueChip } from "@/components/paper/paper";
import { setHelpOpen, setHelpTab } from "@/lib/help-prefs";
import { useI18n } from "@/lib/i18n";
import { genId } from "@/lib/id";
import { buildTranslationDecision, isTranslationBlocked, listRowTranslations } from "@/lib/translation-decision";
import { useLeaveGuard } from "@/lib/leave-guard";
import { navigate } from "@/lib/nav-buffer";
import { readUnitNumbers } from "@/lib/original-numbering-model";
import { buildNewOverlay, hasStrayUnit, HEADING_WHY_KEY, readUnlinkableKey } from "@/lib/new-overlay-model";
import { canLinkHeadings } from "@/lib/target-kind";
import { planPairLink } from "@/lib/pair-link-model";
import { readPairFollowOptions, readReleasedKey } from "@/lib/pair-follow-model";
import { listPairSuggestions, type PairSuggestion } from "@/lib/pair-suggest-model";
import { buildPickBar, PICK_TOOL_LABEL_KEYS, readManyNumbers, resolveEnter, type PickLink, type PickMoreId, type PickToolId } from "@/lib/pick-bar-model";
import { buildLinkSave } from "@/lib/link-save-model";
import { MULTI_LINK_OVERFLOW_KEYS, buildMultiLinkSave, listPlanPairs, listPlanTargets, planLinkPairs, planMultiLink, readSaveOverflow, type MultiLinkNew, type MultiLinkOld, type MultiLinkPlan } from "@/lib/multi-link-model";
import { buildPlacePreview } from "@/lib/place-preview-model";
import { buildIdenticalLines, buildIdenticalView, countIdentical, isIdenticalLineOn, listIdenticalTargets, listStaleLines, toggleIdenticalGroup, toggleIdenticalLine } from "@/lib/match-model";
import { NO_CHILD_PICKS, buildChildPlan, buildChildrenView, countChildren, isSectionOpener, listStaleChildLines, resolveChildLines, swapChildMate, toggleChildLine, type ChildPicks } from "@/lib/children-plan-model";
import { EMPTY_FOLD_OPEN, mapFindMatches, type FoldOpen } from "@/lib/paper-fold-model";
import { buildFindDocs, findInNewDocs, listDocHits, stepFindHit, type FindHit } from "@/lib/assign-find-model";
import { buildPaperModel, buildPaperTabs, findNearestCut, isBandHeading, listFigureTabUnitIds, listTabKeys, resolvePickUnit, shouldRecenter, type PaperTabKey } from "@/lib/paper-model";
import { buildPickScope, buildShapeTargets, pickShapeScope, readNavUnit, readRowKeyOf, resolveBoxUnit } from "@/lib/pick-scope-model";
import { applyTableLinkSave, countDroppedCellLinks, planTableLink, readNewTableSide, readTableLinkNote, readWholeTableWhy, type TableLinkPlan, type TableLinkSave } from "@/lib/table-link-model";
import { findUnitTable, isTableWalkUnit, readStepTab } from "@/lib/table-tab-model";
import { useFoldedTables, type FoldedTables } from "@/lib/use-folded-tables";
import { findPairTarget } from "@/lib/pair-hint-model";
import { readPartState, stepPart, withPartState } from "@/lib/part-history";
import { isSameOrder, movePairMember, orderPairCard, readPairSlot } from "@/lib/pair-order-model";
import { moveUnwrapLines, readUnwrapSlot } from "@/lib/unwrap-order-model";
import { useTableFollow } from "@/lib/use-table-follow";
import { useUnwrapAi } from "@/lib/use-unwrap-ai";
import { buildPairColumns, listPairLinks, PAIR_REFUSAL_KEYS, resolveBoxDrop, resolvePairDrop, type BoxDrop, type PairDrop, type PairDropContext } from "@/lib/pair-drop-model";
import { ASSIGN_DOC_PARAM, ASSIGN_UNIT_PARAM, EDIT_ORIGINAL_PARAM, getStageHref, LEFTOVER_TRANSLATIONS_PARAM } from "@/lib/stages";
import { buildTemplateTitles } from "@/lib/template-model";
import { useRegisterAiAcceptOffer } from "@/lib/use-ai-accept-offer";
import { useAiJobs } from "@/lib/use-ai-jobs";
import { useAiPrepare } from "@/lib/use-ai-prepare";
import { useAssignFocus } from "@/lib/use-assign-focus";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { useCutLine } from "@/lib/use-cut-line";
import { pickSheetAnchor, pickSpaceSheet } from "@/lib/space-preview-model";
import { buildAssignProgress } from "@/lib/progress-model";
import { countRefLookups, countRefPending, isRefPending, pickRefUnit } from "@/lib/ref-model";
import { isDeletedUnit } from "@/lib/deleted-fold-model";
import { canSplitInPlace, findShapeOfDoc, findShapeUnit, pickEditTarget, type DocShape, type PickSide } from "@/lib/doc-shape-model";
import { buildNavKeys, buildNoiseBlock, describeNoiseUnit, findNoiseBlock, listNoiseBlocks, readTocNavKey, readUnitNavKey, toTocNavKey, toUnitNavKey } from "@/lib/toc-block-model";
import { isRestoringLines, readNoiseKey } from "@/lib/noise-keys";
import { useEquisPolling } from "@/lib/use-equis-polling";
import { useDocViews, type DocBatch } from "@/lib/use-doc-views";
import { useLoaded } from "@/lib/use-loaded";
import { usePaneSlide } from "@/lib/use-pane-slide";
import { usePaneZoom, type PaneKey, type ZoomDir } from "@/lib/use-pane-zoom";
import { useRouteBundleId } from "@/lib/use-route-bundle-id";

import { readLinkTargets, readPickTools } from "./link-command";
import { buildDecisionPending, CommandRefusal, isRepeatedFollow, isRepeatedSave, useCommandQueue, type AssignCommand, type CommandQueueState, type ConfirmableCommand, type ReplayCommand, type SeenRevisions, type SendContext, type WriteCommand } from "./use-command-queue";


export type Filter = ClassifyFilter;
export const FILTERS: Filter[] = ["unassigned", "ai_suggested", "on_hold", "confirmed", "all"];
// 필터 칩의 아이콘 - 색은 칩 톤(components.css .schip)이 상태 이름으로 정한다
export const FILTER_ICON: Record<Filter, LucideIcon> = {
  unassigned: Circle,
  ai_suggested: CircleDashed,
  on_hold: CirclePause,
  confirmed: CircleCheck,
  all: ListFilter,
};
export type Mode = "old" | "unsourced";

// backend constants.SYSTEM_HOLD_* - 모르는 코드는 "시스템 보류"로 보인다
export const SYSTEM_HOLDS = ["related_unit_changed", "ai_invalid_response"];

/** 화면의 줄 초안 - 사유는 null이면 손대지 않은 것(저장된 값을 보인다), ""이면 사람이 비운 것 */
export interface PageDraft extends Omit<RowDraft, "reason" | "moveCode"> {
  reason: string | null;
  editing: boolean;
  /** Use로 받은 AI 제안 - 저장이 실어 보내 서버가 채택을 남긴다(설계 2026-11-19-ai-suggest-only D2). 다른 곳을 고르면 비운다 */
  suggestionId?: number | null;
}

export const EMPTY_DRAFT: PageDraft = { destination: null, texts: {}, reason: null, editing: false, suggestionId: null };
export const NO_NUMBERS: ReadonlySet<number> = new Set();
const NO_ROW_KEYS: ReadonlySet<string> = new Set();

// 고름 · 처리 중 · 따라가기는 assign-focus-model(설계 2026-11-20 D1) - 편집 중에도 고름은 그대로다

const CHILD_ORDER_STEP = 100_000; // 하위 판의 New 자리 차례 - 문서 줄 순번 사이에 그 표의 칸(행 · 열)을 끼울 간격. 한 표의 칸 수보다 커야 다음 줄과 뒤섞이지 않는다
const CHILD_ROW_STEP = 300; // 같은 표 안 행 사이 간격 - 한 행의 열 수보다 커야 한다
const GROUP_BATCH = 8; // 여러 줄 잇기가 관계 묶음을 한 번에 받는 요청 수 - 브라우저의 호스트당 동시 연결(6) 둘레, 키우면 줄 수백 개일 때 요청이 한꺼번에 선다

// New 문서의 문장에서 연 우클릭 메뉴의 줄 키 자리 - New에는 배정 줄이 없다
export const SOLO_ROW_KEY = "solo";

// Pair view를 끈 뒤 스크롤 자리 맞추기를 멈추는 사람의 입력 - 굴림(휠·스크롤 막대 누름)·글쇠가 이긴다
export const PAIR_RESTORE_STOPS = ["wheel", "pointerdown", "keydown", "touchstart"] as const;

/** 거르기 - "AI 추천"은 상태가 아니라 미배정이면서 살아 있는 제안이 있는 줄이다(설계 §5 2-3). 제외(제목) 줄은 할 일이 아니라 상태 거르기(Unassigned …)에 들지 않는다(F8-R3) */
export function matchesFilter(item: Pick<ClassifyRow, "unitIds" | "status" | "excluded">, next: Filter, liveIndex: ReadonlyMap<number, AiSuggestion>): boolean {
  if (next === "all") return true;
  if (next === "ai_suggested") return findRowSuggestion(item.unitIds, item.status, liveIndex) !== null;
  return isStatusRow(item, next);
}

/** 줄의 단위마다 그룹을 불러 합친다 - 짝의 두 쪽이 서로 다른 관계 묶음일 수 있다 */
export async function loadRowGroup(bundleId: number, unitIds: number[]): Promise<Group> {
  return mergeGroups(await Promise.all(unitIds.map((id) => getGroupByUnit(bundleId, id))));
}

/** 줄의 문장 단위마다 New 후보를 받아 합친다 - 같은 문장은 한 번 */
export async function loadRowCandidates(bundleId: number, unitIds: number[]): Promise<NewCandidate[]> {
  const lists = await Promise.all(unitIds.map((id) => listNewCandidates(bundleId, id)));
  const seen = new Set<number>();
  return lists.flat().filter((item) => !seen.has(item.target_id) && seen.add(item.target_id));
}

/** 고른 곳이 가리키는 New 문서(To-Be 문서 id) - 잇기는 그 문장의 문서, 칸·step은 그 문서, 삭제·이동은 없다 */
export function findDestinationDoc(destination: Destination | null, written: Map<number, WrittenSentence>): number | null {
  if (destination === null) return null;
  if (destination.kind === "link") return written.get(destination.targetIds[0])?.target_doc_id ?? null;
  return "docId" in destination ? destination.docId : null;
}

/** Remark 창 - 고른 줄의 사유(저장이 사유를 요구해 열었으면 확인 뒤 그 저장을 잇는다) 또는 출처 없는 New 문장의 Remark. askId - 장벽 뒤에서 되살린 글쇠가 연 창이면 그 글쇠(답할 때까지 뒤의 글쇠가 기다린다) */
export type RemarkEdit =
  | { kind: "row"; need: "delete" | "hold" | "duplicate" | null; then: "confirm" | "hold" | "link" | null; askId?: string | null; link?: PickLink }
  | { kind: "new"; targetId: number }
  /** 저절로 삭제된 줄의 사유 - 그 문서의 줄들, 지금 적힌 글(갈리면 빈 글), 장벽 뒤에서 되살린 글쇠가 열었으면 그 id */
  | { kind: "noise"; docId: number; unitIds: readonly number[]; initial: string; isMixed: boolean; askId: string | null };

/** 누른 자리를 요소 기준으로 - 키보드로 누르면(detail 0) 포인터 자리가 없다 */
export function readMenuOffset(anchor: HTMLElement, event: MouseEvent | null): { x: number; y: number } | null {
  if (!event || event.detail === 0) return null;
  const rect = anchor.getBoundingClientRect();
  return {
    x: event.clientX - rect.left, y: event.clientY - rect.top,
  };
}

/** 이동해 간 자리를 보이게 - 이미 화면 안이면 움직이지 않는다 */
export function revealElement(el: HTMLElement) {
  const pane = el.closest(".pane-body");
  if (!pane) return;
  const box = el.getBoundingClientRect();
  const frame = pane.getBoundingClientRect();
  if (shouldRecenter(box.top, box.bottom, frame.top, frame.bottom)) el.scrollIntoView({ block: pickRevealBlock(box.height, frame.height), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** 누른 박스 아래에 펼쳐질 단추 줄까지 칸 안에 - 누른 박스는 포인터 밑이라 가운데로 옮기지 않고 아래가 모자란 만큼만 올린다(칸 아래 끝에서 단추 줄 · "Assigned"가 잘린 채 멈췄다) */
function revealPickRoom(el: HTMLElement) {
  const pane = el.closest<HTMLElement>(".pane-body");
  if (!pane) return;
  const top = getRoomScrollTop(pane.getBoundingClientRect(), el.getBoundingClientRect(), pane.scrollTop, PICK_BAR_ROOM);
  if (top !== null) pane.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** 칸(.pane-body) 안의 조각을 보이게 - Old 용지와 Pair view 칸이 같이 쓴다. 조각은 그려지기 전 높이를 어림하므로(content-visibility), 멀리 부드럽게 굴리면
 *  지나가며 그려진 조각이 자라 목표가 밀려 화면 밖에서 멈춘다(잰 값, 극단 자료 OLD-90: Pair view 칸 5,000px, Pair view를 끈 뒤 Old 용지 11,000px 모자랐다).
 *  한 화면 안이면 지금처럼(부드럽게), 더 멀면 바로 옮기고 조각 윗변이 칸 안에 두 프레임 버틸 때까지(길어도 10프레임) 다시 맞춘다 - 다시 그려진 용지는 몇 프레임에 걸쳐 자란다.
 *  isFresh - 방금 다시 그려진 용지(Pair view를 끈 뒤)다. 줄이 아직 모두 어림 높이(46px)라 가까워 보여도 부드럽게 굴리지 않는다: 굴릴 끝이 어림 높이의 끝에 걸리고,
 *  그 뒤 줄이 제 높이로 자라면(두 줄 문장 · 제외(제목) 알림 줄) 용지 끝의 조각이 칸 아래로 밀려 나간다. 바로 옮기고 같은 되맞춤을 돈다 */
export function revealFarElement(el: HTMLElement, isFresh = false) {
  const pane = el.closest(".pane-body");
  if (!pane) return;
  const box = el.getBoundingClientRect();
  const frame = pane.getBoundingClientRect();
  const isOff = shouldRecenter(box.top, box.bottom, frame.top, frame.bottom);
  if (!isFresh) {
    if (!isOff) return;
    if (box.bottom > frame.top - frame.height && box.top < frame.bottom + frame.height) {
      revealElement(el);
      return;
    }
  }
  if (isOff) el.scrollIntoView({ block: pickRevealBlock(box.height, frame.height) });
  let frames = 0;
  let held = 0;
  const check = () => {
    if (!el.isConnected) return;
    const top = el.getBoundingClientRect().top;
    const now = pane.getBoundingClientRect();
    if (top >= now.top && top < now.bottom) held += 1;
    else {
      held = 0;
      el.scrollIntoView({ block: pickRevealBlock(el.getBoundingClientRect().height, now.height) });
    }
    if (held < 2 && ++frames < 10) requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

/** 요소가 칸(.pane-body)의 보이는 범위에 걸치는가 */
function isElementInPane(el: HTMLElement): boolean {
  const pane = el.closest(".pane-body");
  if (!pane) return false;
  const { left, top, bottom } = el.getBoundingClientRect();
  const frame = pane.getBoundingClientRect();
  return isOnScreen({ left, top, bottom }, { top: frame.top, bottom: frame.bottom });
}

/** 편집 뒤 뒤에서 다시 받는 목록의 키 - planReload가 고른 것만 하나씩 오른다(설계 D2) */
const NO_SECTION_KEYS: ReadonlySet<string> = new Set();

const NO_RELOAD_KEYS = { tobe: 0, written: 0, identical: 0, split: 0, suggestions: 0 };
// 같은 글 판이 닫혀 있을 때의 뒤집은 줄 - 없다(위쪽 줄의 수는 기본 체크로 센다)
const NO_TOGGLED: ReadonlySet<string> = new Set();

/** 숨긴 종류의 제안 자리 - 부르지 않고 빈 목록 */
const NO_SUGGESTIONS: Promise<AiSuggestion[]> = Promise.resolve([]);
const NO_COUNTERPARTS: ReadonlyMap<number, TableCounterpart> = new Map();

const NO_TRANSLATIONS: Promise<OpenTranslation[]> = Promise.resolve([]);

/** 누르는 것만으로는 아무 일도 아닌 글쇠 - 무장한 합치기를 풀지 않는다(⇧J의 Shift) */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** 실패 알림 · 대기 칩이 부르는 이름 */
function readCommandLabel(command: WriteCommand, t: Translate): string {
  switch (command.kind) {
    case "save":
      return t(command.action === "hold" ? "assign.step.hold" : command.isPick || command.destination?.kind === "delete" ? "assign.step.delete" : command.destination?.kind === "link" ? "assign.step.link" : "assign.step.confirm");
    case "clear":
      return t("classify.clear");
    case "link":
      return t(command.link === "unlink" ? "assign.step.unlink" : "assign.step.link");
    case "link_many":
      return t("assign.step.link");
    case "bulk":
      return command.action === "clear" ? t("classify.clear") : t("assign.step.delete");
    case "figure":
      return t("assign.step.delete");
    case "edit":
      return t(readEditLabelKey(command.op));
    case "to_pair":
      return t("assign.step.pair");
    case "ai_split":
      return t("assign.step.cut");
    case "pair":
      return t(`assign.step.${command.pairKind}`);
    case "step":
      return t(`assign.queue.act.${command.direction}`);
    case "global":
      return t(command.label);
  }
}

const PRESS_LABEL_KEYS: Record<Extract<ReplayCommand, { kind: "press" }>["act"], string> = {
  confirm: "assign.step.confirm",
  hold: "assign.step.hold",
  delete: "assign.step.delete",
  clear: "classify.clear",
  link: "assign.step.link",
};

/** 대기 칩에 보일 이름 - 장벽 뒤의 고름은 세지 않고(null), 이름 없는 글쇠(이동 등)는 수만 */
function readQueueName(payload: AssignCommand, t: Translate): { name: string | null } | null {
  switch (payload.kind) {
    case "pick":
      return null;
    case "press":
      return { name: t(PRESS_LABEL_KEYS[payload.act]) };
    case "key": {
      const key = readKeyLabelKey(payload);
      return { name: key === null ? null : t(key) };
    }
    default:
      return { name: readCommandLabel(payload, t) };
  }
}

function formatQueueChip(wait: QueueWait, t: Translate): QueueChip {
  const { key, vars } = formatQueueWait(wait);
  return { kind: wait.kind, text: t(key, vars) };
}

const NO_CHIPS: ReadonlyMap<number, QueueChip> = new Map();

/** 처리 중인 일 → 용지의 알약 · 쉬머 · 잠금(설계 2026-11-20 D4). 판단 저장은 빛만 지나가고 잠그지 않으며(A1-R2 · R4), 묶음 전체 일은 알약이 없다 */
function buildPaperPending(pending: readonly Pending[], queue: CommandQueueState, waits: QueueWaits, t: Translate): PaperPending {
  // 아직 보내지 않은 것은 알약("Joining…") 대신 칩("Queued · Merge")이다
  const waitingIds = new Set(queue.waiting.map((command) => command.id));
  const shimmerIds = new Set<number>();
  const lockedIds = new Set<number>();
  const pills: PaperPending["pills"][number][] = [];
  for (const entry of pending) {
    for (const id of entry.unitIds) shimmerIds.add(id);
    if (!isDecisionKind(entry.kind)) for (const id of entry.unitIds) lockedIds.add(id);
    const key = readPendingLabelKey(entry.kind);
    if (key !== null && entry.place.at !== "none" && !waitingIds.has(entry.id)) pills.push({ id: entry.id, kind: entry.kind, label: t(key), place: entry.place });
  }
  // 기다리는 박스가 없으면 늘 같은 빈 값 - 용지를 다시 그리지 않게
  const chips = waits.boxes.size === 0 ? NO_CHIPS : new Map([...waits.boxes].map(([unitId, wait]) => [unitId, formatQueueChip(wait, t)]));
  return { shimmerIds, lockedIds, pills, waits: chips };
}

/** Assign 화면 한 벌의 상태와 동작 - page.tsx가 그리는 데 쓰는 이름을 모두 돌려준다 */
/** 우클릭 메뉴·Del에서 고른 삭제, 또는 고르지 않고 확정한 추천 첫 카드 - 그린 초안 대신 이 값으로 저장한다. before는 그 줄의 앞 초안(없었으면 null) */
interface DecidePick {
  kind: "delete" | "card";
  draft: PageDraft;
  before: PageDraft | null;
}

/** 그 초안이 저장에 실어 보낸 그대로인가 - 사유 창에서 확인한 글은 보낸 사유와 같으면 같은 것이고, 자리는 그 사이 사라질 수 있다 */
function isSentDraft(draft: PageDraft | undefined, sent: PageDraft, reason: string): boolean {
  return (
    draft !== undefined &&
    draft.destination === sent.destination &&
    draft.texts === sent.texts &&
    (draft.otherLang ?? null) === (sent.otherLang ?? null) &&
    (draft.position == null || draft.position === sent.position) &&
    (draft.reason === sent.reason || draft.reason === reason)
  );
}

/** 누른 판단(확정 · 보류 · 삭제 · 배정 취소 · 일괄)인가 */
function isDecisionCommand({ payload }: { payload: AssignCommand }): boolean {
  return payload.kind === "save" || payload.kind === "clear" || payload.kind === "bulk" || payload.kind === "link" || payload.kind === "link_many";
}

/** 아직 응답이 오지 않은 판단이 줄을 어떻게 만드나 - 다음 박스를 고를 때 이미 된 것으로 세고, 삭제는 용지가 바로 접는다 */
function readPendingOutcomes(unsettled: ReadonlyArray<{ payload: AssignCommand }>): ReadonlyMap<string, PendingOutcome> {
  const outcomes = new Map<string, PendingOutcome>();
  for (const { payload } of unsettled) {
    if (payload.kind === "bulk") {
      for (const item of payload.rows) {
        if (payload.action === "clear") outcomes.delete(item.rowKey);
        else outcomes.set(item.rowKey, "deleted");
      }
    }
    else if (payload.kind === "save") outcomes.set(payload.rowKey, payload.action === "hold" ? "held" : payload.destination?.kind === "delete" ? "deleted" : "confirmed");
    else if (payload.kind === "link") outcomes.set(payload.rowKey, "confirmed");
    else if (payload.kind === "link_many") for (const item of payload.rows) outcomes.set(item.rowKey, "confirmed");
    else if (payload.kind === "clear") outcomes.delete(payload.rowKey);
  }
  return outcomes;
}

/** 편집이 풀기 전환(F10)으로 바뀌는 곳 - 표 벗기기 · 다시 표로(바로 안쪽 띠 표도 함께 제목 줄 ↔ 표로 바뀐다, F2, 표 여럿은 표마다를 이어)와 캡션. 아니면 null */
function readUnwrapOptions(op: EditOp, view: DocumentView, followId: number | null): UnwrapRunOptions | null {
  const tables = new Map(view.tables.map((table) => [table.id, table]));
  if (op.type === "set_layout_tables") return { scopes: op.table_ids.flatMap((tableId) => listUnwrapScopes(tables, tableId)), reverse: false };
  return op.type === "set_layout_table" ? { scopes: listUnwrapScopes(tables, op.table_id), reverse: !op.is_layout } : getCaptionMotion(op, followId);
}

/** 다시 읽기 - 판단 저장 · AI 작업 끝 · 일괄 일 뒤(Unit 줄 전체와 판단이 바꾸는 목록 모두). withViews면 Old 문서 보기도(서버가 짝을 정리했다) */
function askAll(withViews: boolean): ReloadAsk {
  return { ...NO_RELOAD_ASK, docs: withViews ? "all" : [], units: "all", lists: true, bundle: true };
}

/** 편집 알림 - 글 그대로, 또는 응답으로 짓는 글(모양 전환 - 그때는 알림에 되돌리기가 붙는다) */
export type EditToast = string | ((result: EditResult) => string);

export function useAssignPage() {

  const { t, lang: uiLang } = useI18n();
  // 새 문서를 만드는 쪽을 켰는가 - 숨긴 동안 숨긴 AI 제안은 받지도 않는다(줄 표시 · 카드 · 알약 · 거르기 수가 함께 빈다)
  const isDrafting = useDraftingOn() === true;
  const bundleId = useRouteBundleId();
  const { bundle } = useBundle(bundleId);
  const canEdit = bundle?.my_role === "author" && bundle.status === "in_progress";
  // 옛 "원문 고치기" 주소(?edit=문서 id 또는 first) - 그 화면은 없어졌다. 그 문서를 한 단으로 열고 주소에서 값을 뗀다(아래 openEditParam)
  const searchParams = useSearchParams();
  const editParam = searchParams.get(EDIT_ORIGINAL_PARAM);
  // 참조 지도의 줄에서 온 주소(?doc=문서 id&unit=Unit id) - 그 줄을 고르고 주소에서 값을 뗀다(아래 openLineParam). edit이 같이 있으면 edit이 이긴다
  const lineDocParam = searchParams.get(ASSIGN_DOC_PARAM);
  const lineUnitParam = searchParams.get(ASSIGN_UNIT_PARAM);
  const router = useRouter();

  // --- 데이터 ---
  const docs = useLoaded(() => listDocuments(bundleId), String(bundleId));
  const oldDocs = (docs.data ?? []).filter((doc) => doc.side === "old" && doc.status === "ready");
  const oldDocIds = oldDocs.map((doc) => doc.id);
  // Old 문서 보기와 Unit 줄 - 문서마다 쥐고, 편집 뒤에는 고친 문서만 다시 받는다(설계 2026-11-20 D2)
  const docViews = useDocViews(bundleId, docs.data === null ? null : oldDocIds);
  // 판단 저장 · AI 작업 끝 · 일괄 일 뒤에 오른다 - 아래 목록이 모두 다시 받는다(무효 제안과 Remark 최근 목록은 이때만, 분류 · 묶기 제안은 편집 뒤 planReload가 고르면 키만 올라 다시 받는다).
  // 편집 뒤에는 오르지 않고 planReload가 고른 목록의 키만 오른다
  const [unitsKey, setUnitsKey] = useState(0);
  // 다시 읽기마다 오른다(무엇을 받든) - Space 미리보기 캐시의 판. 편집 뒤 다시 읽기는 unitsKey를 올리지 않는다(F12-R5)
  const [reloadSeq, setReloadSeq] = useState(0);
  const dataKey = `${bundleId}:${unitsKey}`;
  const [reloadKeys, setReloadKeys] = useState(NO_RELOAD_KEYS);
  const tobeKey = `${dataKey}:${reloadKeys.tobe}`;
  const writtenKey = `${dataKey}:${reloadKeys.written}`;
  // 저장할 때마다 다시 받는다 - 문장이 든 자리 수(sentence_counts)가 보낼 곳 지우기 단추를 잠근다
  const tobe = useLoaded(() => getToBe(bundleId), tobeKey);
  // 이 화면에서 보낼 곳을 더하거나 지운 응답 - 그 뒤에 다시 받은 목록이 올 때까지 이쪽이 더 새롭다
  const [tobeFresh, setTobeFresh] = useState<{ key: string; data: ToBe } | null>(null);
  const tobeData = tobeFresh !== null && (tobeFresh.key === tobeKey || tobe.isLoading) ? tobeFresh.data : tobe.data;
  const [isPlaceBusy, setIsPlaceBusy] = useState(false);
  const writtenList = useLoaded(() => listWrittenSentences(bundleId), writtenKey);
  const identical = useLoaded(() => listIdenticalCandidates(bundleId), `${dataKey}:${reloadKeys.identical}`);
  // 남은 번역(확정하지 않은 AI 번역 · 보류) - 검토 요청을 막는다. 판단을 풀며 문장을 나누고 합치면 생기므로 New 문장 목록과 함께 다시 받는다
  const leftoverList = useLoaded(() => (isDrafting ? NO_TRANSLATIONS : listOpenTranslations(bundleId)), `${writtenKey}:${isDrafting}`);
  const leftovers = useMemo(() => leftoverList.data ?? [], [leftoverList.data]);
  // 남은 번역 목록 창 - 처음 받은 목록에 남은 것이 있고 개요의 새 문장 관문 카드 주소(?translations=1)로 왔을 때만 열린 채로 시작한다
  // (렌더 중 상태 맞추기 한 번 - 나중에 편집으로 생긴 번역이 창을 저절로 열지 않게)
  const [leftoverSheet, setLeftoverSheet] = useState<boolean | null>(null);
  if (leftoverSheet === null && leftoverList.data !== null) setLeftoverSheet(leftovers.length > 0 && searchParams.has(LEFTOVER_TRANSLATIONS_PARAM));
  const isLeftoverOpen = canEdit && leftovers.length > 0 && leftoverSheet === true;
  // AI 작업이 끝나면 단위·제안·New 문장을 다시 불러온다 - 제안이 보이고 다음 저장이 낡은 revision으로 409가 나지 않는다.
  // 원문 보기도 다시 받는다 - 나누기 제안 표시(split_suggestion_id)와 AI가 제안한 한/영 짝이 거기 실려 온다
  const aiJobs = useAiJobs(bundleId, () => {
    // 한 단으로 연 New 문서의 원문 보기도(그 문서의 나누기 제안 표시). 큐가 도는 중이면 비었을 때 한 번에(A1-R6)
    requestReload({ ...askAll(true), solo: true });
  });
  const aiOn = aiJobs.status?.ai_enabled ?? false;
  const aiBusy = (aiJobs.status?.jobs.queued ?? 0) + (aiJobs.status?.jobs.running ?? 0);
  const suggestions = useLoaded(() => (isDrafting ? listSuggestions(bundleId, "classify") : NO_SUGGESTIONS), `${dataKey}:${isDrafting}:${reloadKeys.suggestions}`);
  const matchSuggestions = useLoaded(() => listAppliedSuggestions(bundleId, "match"), `${dataKey}:${reloadKeys.suggestions}`);
  // 답이 무효였던 분류 - 그 줄은 미배정 그대로라 카드 자리에 "고르지 못했다" 한 줄만(설계 §5 2-6)
  const invalidSuggestions = useLoaded(() => (isDrafting ? listSuggestions(bundleId, "classify", "invalid") : NO_SUGGESTIONS), `${dataKey}:${isDrafting}`);

  // 이 화면이 쓴 뒤 아직 다시 읽지 않은 것 - 다음 명령의 revision과 받아 둔 묶음의 쓸모(A1-R4)
  const [writeLog] = useState(createWriteLog);
  // 큐가 비면 한 번에 받을 것
  const reloadAskRef = useRef<ReloadAsk>(NO_RELOAD_ASK);
  /** 다시 읽기를 건다 - 큐가 비었으면(멈췄을 때도) 바로, 도는 중이면 모아 두었다가 비었을 때 한 번(A1-R6) */
  function requestReload(ask: ReloadAsk) {
    reloadAskRef.current = mergeReloads(reloadAskRef.current, ask);
    if (commands.canReload()) flushReload();
  }

  /** 모아 둔 다시 읽기를 한 번에 받는다 */
  function flushReload() {
    const ask = reloadAskRef.current;
    if (isEmptyReload(ask)) return;
    reloadAskRef.current = NO_RELOAD_ASK;
    setReloadSeq((seq) => seq + 1);
    const at = writeLog.now();
    if (isDocReload(ask)) void docViews.reload({ docs: ask.docs, units: ask.units }).then((isPlaced) => (isPlaced && ask.units === "all" ? writeLog.settle(at) : undefined));
    if (ask.solo) setSoloKey((key) => key + 1);
    if (ask.lists) setUnitsKey((key) => key + 1);
    if (ask.tobe || ask.written || ask.identical || ask.split || ask.suggestions) {
      setReloadKeys((prev) => ({ tobe: prev.tobe + Number(ask.tobe), written: prev.written + Number(ask.written), identical: prev.identical + Number(ask.identical), split: prev.split + Number(ask.split), suggestions: prev.suggestions + Number(ask.suggestions) }));
    }
    if (ask.bundle) void loadBundle(bundleId);
    // 저장이 도는 동안 부른 묶음 - 그 저장이 건드린 것이 들었으면 다시 받는다(줄의 판단 revision은 그대로라 열쇠가 바뀌지 않는다)
    if (groupData !== null && !group.isLoading && !writeLog.isFresh(groupData)) group.reload();
    if (pickedGroups.data !== null && !pickedGroups.isLoading && !pickedGroups.data.every(writeLog.isFresh)) pickedGroups.reload();
  }

  /** 결정 칸의 다시 불러오기 */
  function reloadData(withViews = false) {
    requestReload({ ...askAll(withViews), solo: newDocFile !== null });
  }

  /** 관계 묶음을 받는다 - 언제 불렀는지 적어 두어 그 뒤 쓴 것이 들었으면 저장에 쓰지 않는다 */
  async function loadMarked(load: () => Promise<Group>): Promise<Group> {
    const at = writeLog.now();
    const loaded = await load();
    writeLog.mark(loaded, at);
    return loaded;
  }
  // 단위마다 가장 새 분류 답이 무효인 것만 - 그 뒤에 나온 답이 있으면 무효는 지난 일이다
  const invalidUnitIds = useMemo(() => {
    const newest = new Map<number, AiSuggestion>();
    for (const item of [...(suggestions.data ?? []), ...(invalidSuggestions.data ?? [])]) {
      for (const id of item.content.unit_ids ?? []) if ((newest.get(id)?.id ?? 0) < item.id) newest.set(id, item);
    }
    return new Set([...newest].filter(([, item]) => item.result === "invalid").map(([id]) => id));
  }, [suggestions.data, invalidSuggestions.data]);
  // 단위마다 가장 최근의 적용된 제안(분류·짝) - 이유를 보이는 데만 쓴다. 보낼 곳 자체는 저장된 묶음에서 읽는다
  const suggestionOf = useMemo(() => {
    const map = new Map<number, AiSuggestion>();
    for (const item of [...(suggestions.data ?? []), ...(matchSuggestions.data ?? [])]) for (const id of item.content.unit_ids ?? []) if ((map.get(id)?.id ?? 0) < item.id) map.set(id, item);
    return map;
  }, [suggestions.data, matchSuggestions.data]);
  /** 용지 줄의 상태 - 살아 있는 제안이 있는 미배정 단위는 ai_suggested(글 아래 AI 간 곳 줄, readAiPlace). 판단 상태는 바꾸지 않는다 */
  function readMarkStatus(unitId: number): UnitRow["status"] | undefined {
    const status = unitMap.get(unitId)?.status;
    return status === "unassigned" && liveIndex.has(unitId) ? "ai_suggested" : status;
  }
  // 살아 있는 제안(사람이 아직 받거나 버리지 않은 것) - AI는 판단을 쓰지 않으니 줄의 AI 추천은 여기서만 나온다
  const liveIndex = useMemo(() => indexLiveSuggestions([...(suggestions.data ?? []), ...(matchSuggestions.data ?? [])]), [suggestions.data, matchSuggestions.data]);
  // 살아 있는 묶기 제안이 잇자고 한 새 문장 → 그 제안의 Old 단위 - New 칸의 "고른 줄의 AI만" 거르기가 읽는다
  const suggestedTargetUnits = useMemo(() => {
    const map = new Map<number, number[]>();
    for (const item of new Set(liveIndex.values())) {
      if (item.kind !== "match") continue;
      const destination = readSuggestedDestination(item);
      if (destination?.kind === "link") for (const id of destination.targetIds) map.set(id, item.content.unit_ids ?? []);
    }
    return map;
  }, [liveIndex]);

  const unitList = docViews.units;
  // 사람이 숨긴 구역의 New 문장(F9) - 목록에서 빼고(후보 · 잇기 · 끌어 놓기 · 연결선이 모두 written을 읽는다), 그 문장에만 이어진 Old 줄은 다시 할 일로 읽는다(D10).
  // 숨긴 것이 같으면 같은 Set이라 New 문장 목록을 다시 받아도 줄을 다시 세지 않는다
  const hiddenKey = useMemo(() => [...collectHiddenTargetIds(writtenList.data ?? [])].sort((a, b) => a - b).join(","), [writtenList.data]);
  const hiddenTargetIds = useMemo(() => new Set(hiddenKey === "" ? [] : hiddenKey.split(",").map(Number)), [hiddenKey]);
  const unitMap = useMemo(() => new Map(reopenHiddenUnits(unitList ?? [], hiddenTargetIds).map((row) => [row.unit_id, row])), [unitList, hiddenTargetIds]);
  const written = useMemo(() => (writtenList.data ?? []).filter((row) => !row.is_hidden), [writtenList.data]);
  // New 원문의 참조 줄 번호는 이 목록을 읽는 요청이 조회한다(한 번에 10개) - 조회 중인 줄이 남은 동안 다시 읽어 표시가 새로 고침 없이 채워지게 한다
  const refLookups = countRefLookups(written);
  useEquisPolling(refLookups > 0, writtenList.reload, refLookups);
  const writtenMap = useMemo(() => new Map(written.map((row) => [row.target_id, row])), [written]);
  // 칸 새 문장은 목록에 줄이 없다 - 그 칸이 든 표 줄로 문서를 읽는다(시안 2 D5 칸 잇기)
  const cellOwners = useMemo(() => buildCellOwners(written), [written]);
  const findWrittenRow = (targetId: number) => writtenMap.get(targetId) ?? cellOwners.get(targetId);
  const viewList = docViews.views;
  const rows = useMemo(() => (viewList ? buildRows(viewList, unitMap) : []), [viewList, unitMap]);
  const rowMap = new Map(rows.map((row) => [row.key, row]));
  const rowOfUnit = new Map(rows.flatMap((row) => row.unitIds.map((id) => [id, row.key] as const)));
  // 모든 Old 보기의 Unit과 묶인 Unit(칸 문장 · 캡션) → 묶음 - 칸을 골라도 줄은 표다(고름 두 겹, 11-23 명세 C1)
  const viewUnitMap = useMemo(() => new Map((viewList ?? []).flatMap((view) => view.units.map((unit) => [unit.id, unit] as const))), [viewList]);
  const groupOf = useMemo(() => new Map([...viewUnitMap.values()].flatMap((unit) => (unit.group_unit_id === null ? [] : [[unit.id, unit.group_unit_id] as const]))), [viewUnitMap]);
  // 고르는 보낼 곳과 이름을 읽는 보낼 곳 - 새 문서를 숨긴 동안 고를 것은 없어도 이미 보낸 줄의 간 곳 이름은 읽는다
  const options = useMemo(() => (tobeData ? listPickOptions(tobeData, isDrafting) : []), [tobeData, isDrafting]);
  const labelOptions = useMemo(() => (tobeData ? buildDestinationOptions(tobeData) : []), [tobeData]);
  /** Old 줄 아래 AI 간 곳 글 - 살아 있는 제안이 덮는 미배정 줄만. 확정 줄의 간 곳 줄과 같은 자리에 쓴다(줄 끝 ✦ 대신, 사용자 결정 2026-11-20) */
  function readAiPlace(unitIds: number[]): string | null {
    if (!unitIds.some((id) => readMarkStatus(id) === "ai_suggested")) return null;
    const live = findRowSuggestion(unitIds, "unassigned", liveIndex);
    const place = live ? readSuggestionPlace(live, labelOptions) : null;
    return place === "delete" ? t("classify.deleted") : place;
  }
  const ready = viewList !== null && unitList !== null && tobeData !== null && writtenList.data !== null;
  const showSkeleton = useDelayedFlag(!ready && docs.error === null);
  const unsourced = listUnsourced(written);

  // --- 거르기: 누를 때만 다시 줄 세운다(확정한 줄은 그 자리에 남는다). Old 원문은 그대로 두고 ↑↓가 이 순서만 밟는다 ---
  const [mode, setMode] = useState<Mode>("old");
  // 처음에는 All(용지 전부, 안 접힘) - 명세 2026-11-12 §4.4
  const [filter, setFilter] = useState<Filter>("all");
  const [snapshot, setSnapshot] = useState<{ filter: Filter; keys: string[] } | null>(null);
  const counts: Record<Filter, number> = { unassigned: 0, ai_suggested: 0, on_hold: 0, confirmed: 0, all: rows.length };
  for (const row of rows) {
    if (isStatusRow(row, row.status)) counts[row.status] += 1;
    if (matchesFilter(row, "ai_suggested", liveIndex)) counts.ai_suggested += 1;
  }
  const listKeys = useMemo(() => {
    // All은 모든 줄이 맞아 붙잡을 것이 없다 - 편집으로 새로 생긴 줄(표 벗기기의 칸 줄)도 바로 목록에 든다(빠지면 J/K · 삭제 뒤 고름이 그 줄을 놓쳤다, Assign 피드백 2026-11-20 항목 1)
    if (filter === "all") return rows.map((row) => row.key);
    const keys = new Set(rows.map((row) => row.key));
    return snapshot && snapshot.filter === filter ? snapshot.keys.filter((key) => keys.has(key)) : rows.filter((row) => matchesFilter(row, filter, liveIndex)).map((row) => row.key);
  }, [snapshot, filter, rows, liveIndex]);

  // 처음 불러온 순간의 목록을 붙잡는다 - 그래야 확정한 줄이 거르기에서 바로 빠지지 않는다(렌더 중 상태 맞추기)
  if (snapshot === null && rows.length > 0 && unitList !== null) {
    setFilter("all");
    setSnapshot({ filter: "all", keys: rows.map((item) => item.key) });
  }

  // 필터 접기의 펼침 - 필터를 걸 때마다(같은 필터를 다시 눌러도) 모두 접힌다
  const [foldOpen, setFoldOpen] = useState<FoldOpen>(EMPTY_FOLD_OPEN);
  function applyFilter(next: Filter) {
    setMode("old");
    setFilter(next);
    setSnapshot({ filter: next, keys: rows.filter((row) => matchesFilter(row, next, liveIndex)).map((row) => row.key) });
    setFoldOpen(EMPTY_FOLD_OPEN);
  }
  // 접을 때 맞는 Unit - 필터를 건 때의 목록(스냅숏)이라 확정·보류로 상태가 바뀌어도 그 자리에서 접히지 않는다. 출처 없는 New 모드는 Old를 넓게 훑으니 접지 않는다
  const foldMatch = useMemo(() => {
    if (mode !== "old" || filter === "all") return null;
    const unitIdsOf = new Map(rows.map((row) => [row.key, row.unitIds]));
    return new Set(listKeys.flatMap((key) => unitIdsOf.get(key) ?? []));
  }, [mode, filter, listKeys, rows]);

  // 고름(Old · New 쪽마다 하나) · 처리 중 · 따라가기 한 곳 - 처음에는 아무 조각도 고르지 않는다(오른쪽 칸이 범례를 보인다)
  const focusCtl = useAssignFocus();
  const { picks } = focusCtl;
  const { old: oldPick, new: newPick } = picks;
  // 처리 중이거나 기다리는 일이 하나라도 있다
  const isAnyPending = focusCtl.isAnyPending;
  // 한 단으로 연 이미 쓴 New 문서(그 파일의 문서 id) - 고름이 아니라 보기다. Old 원문 자리에 그 원문을 놓고 같은 도구로 다듬는다.
  // Old 문서를 고르거나 양 단으로 펴거나 Old 줄로 가면 닫힌다. 그동안 Old 고름은 남되 세지 않는다(줄이 없다)
  const [soloDocId, setSoloDocId] = useState<number | null>(null);
  const isSolo = soloDocId !== null;
  // 줄은 고른 Unit에서 파생한다 - 짝이 맺히거나 풀려 줄이 다시 묶여도 그 Unit의 줄을 그대로 고른다. 칸을 골랐으면 그 표의 줄
  const activeKey = !isSolo && oldPick.kind === "unit" ? readRowKeyOf(oldPick.unitId, rowOfUnit, groupOf) : null;
  const row: ClassifyRow | null = activeKey ? (rowMap.get(activeKey) ?? null) : null;
  // 고른 줄이 삭제로 확정됨 - 우클릭 메뉴 · 결정 칸이 배정 취소를 "삭제 취소"로 부른다(같은 일)
  const isRowDeleted = row !== null && row.unitIds.length > 0 && row.unitIds.every((id) => isDeletedUnit(unitMap.get(id)));
  /** 사람이 한쪽에서 고른다 - 장벽 뒤에 글쇠가 쌓여 있으면 고름도 그 뒤의 차례를 기다린다(쌓인 글쇠가 나중에 고른 박스에 떨어지지 않게) */
  function pickSide(next: SidePick) {
    if (commands.isPickQueued()) commands.enqueue({ kind: "pick", pick: next });
    else focusCtl.pick(next);
  }
  const pickOld = (pick: OldPick) => pickSide({ side: "old", pick });
  const pickNew = (pick: NewPick) => pickSide({ side: "new", pick });
  // 누른 조각 - 짝 줄이어도 누른 박스 하나다(설계 D3), 아직 표인 표의 칸을 눌렀으면 그 칸(C1-R3). 짝의 다른 구성원은 용지가 곁에 딸린 표시(data-mate)로만 보인다.
  // 단추 줄 · 나눌 선 · 우클릭 · 용지의 진한 쪽은 이것, 줄의 박스(칸이면 표)는 pickedBoxId - J/K · 저장 뒤 다음 박스 · 명령이 잡는 박스
  const pickedId = oldPick.kind === "unit" && row !== null ? oldPick.unitId : null;
  const pickedBoxId = pickedId === null ? null : resolveBoxUnit(pickedId, viewUnitMap);
  // 박스를 누른 차례 - Space 미리보기가 같은 박스를 다시 눌러도 그 행으로 다시 가운데 맞춘다(Assign 피드백 2026-11-20 항목 10)
  const [spacePickSeq, setSpacePickSeq] = useState(0);
  /** 줄 키로 고른다 - unitId가 그 줄의 박스나 그 표의 칸이면 그것(칸은 칸, C1-R3), 줄만 주면 이미 고른 그 줄의 박스를 두고, 처음 고르는 줄이면 첫 박스(J/K · 확정 뒤는 박스, C1-R4). 고른 id를 돌려준다 */
  function pickRowKey(key: string, unitId?: number): number | null {
    const target = rowMap.get(key);
    const boxId = target === undefined ? null : unitId !== undefined && readRowKeyOf(unitId, rowOfUnit, groupOf) === key ? unitId : pickedBoxId !== null && target.unitIds.includes(pickedBoxId) ? pickedBoxId : target.unitIds[0];
    setSoloDocId(null);
    pickOld(target && boxId !== null ? { kind: "unit", docId: target.documentId, unitId: boxId } : NO_PICK);
    return boxId;
  }
  /** Old 줄 고름만 놓는다 - 목차 고름과 New 고름은 그대로 */
  function clearRowPick() {
    if (oldPick.kind === "unit") pickOld(NO_PICK);
  }
  // 지금 보이는 이미 쓴 New 문서(파일의 문서 id) - 한 단이면 연 New 문서, 양 단이면 New 칸의 문서, 엮은 문서면 null(아래 paperFile이 렌더 중에 맞춘다).
  // 양 단의 New 용지와 다듬기(한 단 · 그 자리)가 이 보기 하나를 같이 쓴다
  const [newDocFile, setNewDocFile] = useState<number | null>(null);
  // Pair view - 한/영 따로 문서를 KO | EN 두 칸으로 편 문서 id. 이 화면을 연 동안만 기억한다(새로 고치면 꺼져 있다). 그동안 New 용지가 없다
  const [pairViewDoc, setPairViewDoc] = useState<number | null>(null);
  // 안 보이는 쪽의 고름은 남되 세지 않는다 - 단추 줄 · Enter · 오른쪽 칸은 보이는 쪽만
  const isNewShown = newPick.kind !== "none" && newPick.docId === newDocFile && pairViewDoc === null;
  const newUnitId = isNewShown ? readNewUnit(newPick) : null;
  const panel = readPanelSide(picks, { old: !isSolo, new: newUnitId !== null });
  // 다듬는 쪽이 New인가 - 한 단으로 연 New 문서이거나 마지막에 누른 것이 New 박스다
  const hasSolo = isSolo || panel.side === "new";
  const isNewEdit = hasSolo && !isSolo;
  // 고른 것의 단추를 끈다 - 묶음 전체 일 동안은 모두, 그 밖에는 마지막에 누른 쪽에서 고른 것의 모양이 바뀌는 중일 때만. 판단 저장 중인 줄은 다시 정할 수 있다(설계 D4, A1-R4)
  const busy = focusCtl.isGlobalPending || (hasSolo ? newUnitId !== null && focusCtl.isUnitLocked(newUnitId) : (row?.unitIds.some(focusCtl.isUnitLocked) ?? false));
  // 저절로 삭제된 줄의 블록 고름(MD 1 F6 · F12, 쪼개기 먼저 §7 R3) - 배정 줄(row)이 아니라 남은 수·필터 수에 들지 않는다. 줄이나 New 문서를 고르면 가려진다.
  // unitId가 null이면 블록 전체, 아니면 펼친 블록의 줄 하나. 펼침은 블록 키(첫 줄 단위 id)로 이 화면을 연 동안만 기억한다(처음엔 접힘)
  const tocSel = oldPick.kind === "toc" ? oldPick : null;
  const [tocOpen, setTocOpen] = useState<ReadonlySet<number>>(() => new Set());
  const tocPick = mode === "old" && !isSolo ? tocSel : null;
  // 줄 이동(↑↓·J/K) 순서에 끼우는 블록 - 문서 순 → 원문 순
  const tocBlocks = useMemo(() => (viewList ?? []).flatMap((view) => listNoiseBlocks(view.units).map((block) => ({ ...block, docId: view.document.id }))), [viewList]);
  // 고른 삭제 줄과 그 블록 - 첫 줄을 삭제 취소해 블록의 키가 바뀌어도 고른 줄이 든 블록이다
  const noisePick = useMemo(() => {
    const view = tocPick === null ? undefined : viewList?.find((item) => item.document.id === tocPick.docId);
    const info = tocPick === null || !view ? undefined : findNoiseBlock(listNoiseBlocks(view.units), tocPick);
    if (tocPick === null || !view || !info) return null;
    const unitById = new Map(view.units.map((unit) => [unit.id, unit]));
    const tables = new Map(view.tables.map((table) => [table.id, table]));
    const block = buildNoiseBlock(info.unitIds.flatMap((id) => unitById.get(id) ?? []), (unit) => describeNoiseUnit(unit, tables, t));
    return block === null ? null : { docId: tocPick.docId, unitId: tocPick.unitId, block };
  }, [tocPick, viewList, t]);
  const [soloKey, setSoloKey] = useState(0);
  // 사람이 숨긴 구역의 단위는 받자마자 블록 표시를 단다(F9, markHiddenSections) - 용지 · 메뉴 · 짝 · 나누기가 저절로 숨긴 줄처럼 다룬다
  const newLoad = useLoaded<DocumentView | null>(() => (newDocFile !== null ? getDocumentView(bundleId, newDocFile).then(markHiddenSections) : Promise.resolve(null)), `${bundleId}:${newDocFile ?? ""}:${soloKey}`);
  // 표 벗기기 · 다시 표로의 풀기 전환(걷기 · 펼치기 · 붙이기, F10) - Old 칸 안에서 바뀌는 표를 찾고 잰다.
  // 큐가 누른 순간 시작하고, 받은 보기를 고름에 알릴 때 따라가기 스크롤을 전환 뒤로 미루므로(B3) 둘보다 먼저 둔다
  const oldPaneRef = useRef<HTMLElement | null>(null);
  const unwrapMotion = useUnwrapMotion(oldPaneRef);
  // 누른 순간 걷기를 시작한 풀기 전환(A2-R6), 명령 id마다 - 처리 중과 함께 시작하고, 새 보기를 놓기 전에 끝나면(거절 · 되묻기 · 버림) 거꾸로 돌린다.
  // null은 앞 전환이 아직 돌아 그 뒤에 시작할 것
  const unwrapStarts = useRef(new Map<string, UnwrapHandle | null>());
  function startUnwrap(id: string, command: WriteCommand) {
    const options = command.kind === "edit" && oldDocIds.includes(command.docId) ? readUnwrapOptions(command.op, command.view, command.followId) : null;
    if (options === null) return;
    const begin = () => {
      if (unwrapStarts.current.get(id) !== null || unwrapMotion.afterMotion(begin)) return;
      unwrapStarts.current.set(id, unwrapMotion.begin(options));
    };
    unwrapStarts.current.set(id, null);
    begin();
  }
  /** 누른 순간 시작한 전환(없으면 지금 시작)을 넘겨받는다 - 이 뒤로는 끝나도 거꾸로 돌리지 않는다 */
  function takeUnwrap(id: string, options: UnwrapRunOptions): UnwrapHandle {
    const started = unwrapStarts.current.get(id) ?? unwrapMotion.begin(options);
    unwrapStarts.current.delete(id);
    return started;
  }
  /** 그 일이 고치는 문서의 쪽 - 문서를 모르는 일(되돌리기)은 다듬던 쪽 */
  function readWorkSide(docId: number | null): PickSide {
    if (docId === null) return hasSolo ? "new" : "old";
    return oldDocIds.includes(docId) ? "old" : "new";
  }
  function endCommand(id: string) {
    focusCtl.end(id);
    const started = unwrapStarts.current.get(id);
    unwrapStarts.current.delete(id);
    started?.revert();
  }
  // 모든 쓰기가 지나는 한 줄(A1) - 아래 줄 없는 이펙트가 커밋마다 돌린다
  const commands = useCommandQueue(
    {
      pick: focusCtl.pick,
      readPicks: () => liveRef.current.picks,
      restore: focusCtl.restore,
      readSeen: (unitIds) => readSeen(unitIds),
      start: (pending, command) => {
        focusCtl.start(pending, readWorkSide(pending.docId));
        startUnwrap(pending.id, command);
      },
      end: (id) => endCommand(id),
      dropFollows: focusCtl.dropFollows,
      isSoloLoading: newLoad.isLoading,
      send: (command, ctx) => sendCommand(command, ctx),
      hasTarget: () => liveRef.current.hasTarget,
      replay: (command) => replayPress(command),
      notifyLost: () => showToast(t("assign.queue.lost"), "info"),
      notifyUnsent: (reason, n) => showToast(t("assign.queue.unsent", { n, reason: trimReason(reason) }), "error"),
      readFailure: (err, command) => readCommandFailure(err, command),
      notifyRefusal: (reason) => showToast(reason, "error"),
      notifyDropped: (n) => showToast(t("assign.queue.discarded", { n }), "info"),
      onDrop: (command) => restoreDraft(command),
      flushReload: () => flushReload(),
    },
    (command) => describePending(command),
  );
  // 받은 보기를 고름에 알린다 - 편집 응답에서 건 따라가기가 그 박스를 고르고(고름이 누른 때 그대로일 때만), 사라진 Unit의 고름은 놓는다
  // (렌더 중 상태 맞추기, D1 규칙 3 · 5). Old 문서는 보기와 그 문서 줄을 한 번에 놓은 뒤에(useDocViews) - 줄은 둘 다에서 나와, 새 보기에 옛 줄이 섞인 렌더가 없다.
  // 알리는 문서는 이번에 보기를 놓은 문서만(줄만 다시 받았으면 모든 문서) - 다른 문서의 고름은 그 문서 보기가 오지 않았으니 그대로다
  const [seenLoad, setSeenLoad] = useState<{ placed: number; solo: DocumentView | null }>({ placed: 0, solo: null });
  if (viewList !== null && unitList !== null && docViews.placed !== seenLoad.placed) {
    const placed = docViews.placed;
    const placedIds = docViews.listPlacedSince(seenLoad.placed);
    setSeenLoad((prev) => ({ ...prev, placed }));
    const batchViews = placedIds.length > 0 ? viewList.filter((view) => placedIds.includes(view.document.id)) : viewList;
    const loaded = focusCtl.load({
      type: "loaded",
      side: "old",
      docs: batchViews.map((view) => ({ docId: view.document.id, revision: view.document.revision, unitIds: new Set(view.units.map((unit) => unit.id)) })),
      // 줄이 없는 Unit은 묶음의 줄로 고른다 - 묶인 칸 문장은 칸 그대로(줄은 표, C1-R3), 캡션은 묶음으로
      liftUnit: (unitId) => {
        if (rowOfUnit.has(unitId)) return unitId;
        const groupId = groupOf.get(unitId);
        if (groupId === undefined || !rowOfUnit.has(groupId)) return null;
        return viewUnitMap.get(unitId)?.kind === "cell_sentence" ? unitId : groupId;
      },
    });
    // 편집 뒤에는 거르기 목록도 새 줄로 다시 잡는다 - 따라간 줄은 거르기에 맞지 않아도 남긴다.
    // 판단 저장 뒤(짝을 풀고 남은 문장으로 옮김)는 다시 잡지 않는다 - 확정한 줄이 거르기에서 바로 빠지지 않게
    if (loaded.consumed.some((follow) => follow.kind !== "save")) {
      const key = loaded.picked !== null && loaded.picks.old.kind === "unit" ? (readRowKeyOf(loaded.picks.old.unitId, rowOfUnit, groupOf) ?? undefined) : undefined;
      setSnapshot((prev) => prev && { filter: prev.filter, keys: rows.filter((item) => prev.filter === "all" || item.status === prev.filter || item.key === key).map((item) => item.key) });
    }
    if (loaded.picked !== null) {
      const unitId = loaded.picked.pickUnitId;
      // 표 벗기기 · 다시 표로는 보던 자리를 지킨다(풀기 전환이 되맞춤) - 따라갈 박스가 화면 밖일 때만, 전환이 끝난 뒤 한 번(B3)
      const isLayout = loaded.consumed.some((follow) => follow.kind === "unwrap" || follow.kind === "rewrap");
      if (!isLayout) scrollToUnit(unitId);
      else if (!unwrapMotion.afterMotion(() => scrollToUnit(unitId, true))) scrollToUnit(unitId, true);
    }
  }
  if (newLoad.data !== null && !newLoad.isLoading && newLoad.data !== seenLoad.solo) {
    const soloData = newLoad.data;
    setSeenLoad((prev) => ({ ...prev, solo: soloData }));
    const unitIds = new Set(soloData.units.map((unit) => unit.id));
    const loaded = focusCtl.load({ type: "loaded", side: "new", docs: [{ docId: soloData.document.id, revision: soloData.document.revision, unitIds }], liftUnit: (unitId) => (unitIds.has(unitId) ? unitId : null) });
    if (loaded.picked !== null && isSolo) scrollToUnit(loaded.picked.pickUnitId);
  }
  const [checked, setChecked] = useState<Set<string>>(new Set());
  // Old 여럿 고름의 나머지(F3-R1) - Shift 범위의 기준 줄 · 범위를 얹기 전 고름 · 범위에 쓸려 든 확정/삭제 줄. checked를 다른 곳에서 비우면 낡은 값이라 모델이 읽지 않는다
  const [oldPickMeta, setOldPickMeta] = useState<Omit<OldPicks, "checked">>(NO_OLD_PICKS);
  // 여럿 고름에 마지막으로 든 Old 박스(누른 박스 · ⇧G로 간 박스) - 여러 줄 잇기 띠 · ⇧G 안내가 그 박스 바로 아래에 붙는다(v1.6.50 D8 band=box).
  // 고름이 비면 읽지 않는다(낡은 값) - 다음 여럿 고름의 첫 누름이 다시 적는다
  const [lastOldPress, setLastOldPress] = useState<number | null>(null);
  // New 여럿 고름 - Old와 같은 손짓(Shift 범위 · Ctrl/⌘ 더하기 · ⇧G, 한 단으로 연 New도)이고 곧 이을 New 여럿이다(Old n : New n). 위쪽 바(합치기 · 언어)도 이것.
  // 보이는 New 문서에 그 문서의 New 고름이 있을 때만 센다 - New 고름이 풀리거나 다른 문서로 가면(Esc · 잇기 · 빈 곳 · 이동) 함께 비운다. Old 여럿 고름과 함께 둔다.
  // 장벽 뒤에 고름이 쌓인 동안은 비우지 않는다 - 방금 Ctrl · Shift로 넣은 고름의 New 고름이 아직 오지 않았다(그동안은 readNewChecks가 가린다)
  const [newPicks, setNewPicks] = useState<NewPicks>(NO_NEW_PICKS);
  const newPickDoc = newPick.kind === "unit" ? newPick.docId : null;
  if (newPicks.checked.size > 0 && newPicks.docId !== newPickDoc && !commands.isPickQueued()) setNewPicks(NO_NEW_PICKS);
  const checkedNew = readNewChecks(newPicks, newPickDoc, isNewShown);
  // ⇧G 범위 고르기(F3-R10) - 켜진 동안 J/K가 기준점부터 지금 박스까지를 고른다. 그 쪽 고름이 비었거나(Esc · 잇기 · 그냥 클릭) 다른 쪽을 고르면(New를 고르면) 끝난다 - 고름은 남는다
  const [keyRangeState, setKeyRange] = useState<KeyRange | null>(null);
  const keyRange = isKeyRangeLive(keyRangeState, { side: hasSolo ? "new" : "old", oldCount: checked.size, newCount: checkedNew.size }) ? keyRangeState : null;
  if (keyRangeState !== null && keyRange === null) setKeyRange(null);
  const [selNew, setSelNew] = useState<number | null>(null);
  // 출처 없는 New 문장마다 적는 중인 Remark - 없으면 저장된 값을 보인다
  const [newRemarks, setNewRemarks] = useState<Record<number, string>>({});
  // 이동 - 고른 줄·열린 문서가 다시 그려진 뒤에 그 자리를 찾아 보이고 번쩍인다
  const menuSeq = useRef(0);
  // other - 반대쪽 용지에서 함께 보일 것(같은 글 판의 줄: New 문장과 그 Old 줄)
  const [jump, setJump] = useState<{ side: "old" | "new"; id: number; other?: number } | null>(null);
  // 이을 상대를 기다리는 쪽 - 단추 줄의 "이을 상대 고르기". 반대쪽을 누르거나 Esc로 끝난다
  const [linkWait, setLinkWait] = useState<PickSide | null>(null);
  // 놓인 New 문장을 눌러 연 작은 메뉴(이 문장에 잇기 · 이 줄 다음에 놓기) - 그 문장 줄 상자, 누른 자리. 고른 줄이 바뀌면 닫는다
  // 빈 템플릿 박스 안 나눌 선(스텝 8) - 그 박스가 고른 줄에서 왔을 때만 보인다(Old 선처럼 다른 줄을 고르면 사라진다)
  const [composedCutAt, setComposedCutAt] = useState<{ targetId: number; at: number } | null>(null);
  const [joinMenu, setJoinMenu] = useState<{ seq: number; rowKey: string; targetId: number; anchor: HTMLElement; offset: { x: number; y: number } | null } | null>(null);
  if (joinMenu !== null && joinMenu.rowKey !== activeKey) setJoinMenu(null);
  // Old 문장 우클릭 메뉴 - 누른 Unit, 그 줄 상자, 연 때 고른 박스(boxId, New 문서면 null), 누른 자리와 글자 자리(키보드로 열었으면 없음).
  // 고른 줄이 바뀌거나 같은 짝 줄에서 다른 박스를 고르면 닫는다(설계 D3 - 고름은 박스 하나)
  const [ctxMenu, setCtxMenu] = useState<{ seq: number; unitId: number; boxId: number | null; rowKey: string; anchor: HTMLElement; click: { x: number; y: number } | null; caret: { blockId: number; offset: number } | null; keepsBar: boolean } | null>(null);
  if (ctxMenu !== null && (ctxMenu.rowKey !== (hasSolo ? SOLO_ROW_KEY : activeKey) || (ctxMenu.boxId !== null && ctxMenu.boxId !== pickedId))) setCtxMenu(null);
  // 나눌 선이 놓인 Unit - 고른 줄 안의 것만 산다(줄을 바꾸면 선이 사라진다)
  const [cutUnitId, setCutUnitId] = useState<number | null>(null);
  const focusNew = mode === "unsourced" ? (unsourced.find((item) => item.target_id === selNew)?.target_id ?? unsourced[0]?.target_id ?? null) : null;

  // --- 고른 줄의 관계 묶음·후보와 초안 ---
  // 짝을 풀면 줄 키는 그대로인데 단위가 달라질 수 있다 - 줄의 단위를 키에 넣어 묶음·후보를 다시 받는다
  // 판단이 바뀌면(저장 · 일괄 · 되돌리기) 그 Unit의 판단 revision이 오른다 - 키는 그것으로, 다른 줄 · 다른 문서의 편집 뒤에는 다시 받지 않는다(설계 D2).
  // 그 줄의 문서 보기를 다시 받는 동안과, 처리 중인 일이 그 줄의 Unit을 은퇴시켰을 수 있는 동안(isViewSettled 거짓)은 묶음·후보를 부르지 않는다
  // (서버는 응답 전에 이미 바꿨을 수 있다 - 둘째 Undo가 처리 중일 때 첫 Undo의 다시 받기가 닿으면 은퇴할 줄의 묶음을 불러 404였다, D1 규칙 5.
  // 안 끝나는 약속은 그 자리의 이전 값을 두고 isLoading만 켠다)
  const isViewSettled = row === null || (!docViews.isReloading(row.documentId) && !row.unitIds.some((id) => focusCtl.isUnitUnsettled(row.documentId, id)));
  const rowKey = `${activeKey}:${row?.unitIds.map((id) => `${id}.${unitMap.get(id)?.decision.revision ?? ""}`).join(",") ?? ""}${isViewSettled ? "" : ":wait"}`;
  const group = useLoaded<Group | null>(() => (!row ? Promise.resolve(null) : !isViewSettled ? new Promise<never>(() => undefined) : loadMarked(() => loadRowGroup(bundleId, row.unitIds))), rowKey);
  const groupData = group.data;
  const sentenceUnitIds = (row?.unitIds ?? []).filter((id) => unitMap.get(id)?.kind !== "table" && unitMap.get(id)?.kind !== "figure");
  // 다시 부르는 동안 앞 줄의 후보가 남는다 - 어느 문장들의 것인지 함께 든다(↵가 앞 줄의 카드로 확정하지 않게)
  const similarKey = sentenceUnitIds.join(",");
  const similar = useLoaded<{ key: string; items: NewCandidate[] }>(
    async () => ({ key: similarKey, items: written.length > 0 && sentenceUnitIds.length > 0 ? await (isViewSettled ? loadRowCandidates(bundleId, sentenceUnitIds) : new Promise<never>(() => undefined)) : [] }),
    // 후보는 New 문장 목록에서 고른다 - 그 목록을 다시 받으면(판단 저장 · 판단을 푼 편집) 후보도
    `${rowKey}:${written.length > 0}:${writtenKey}`,
  );
  // 표 칸의 자리 이름(F5-R2) - New 목록의 칸이 실어 온 재료로, 카드(AI 제안 포함) · 띠 · 확정 단추 · 고른 곳이 칸을 "문서 Table 2 · C-3"으로 적는다(칸은 New 목록에 줄이 없다)
  const cellPlaces = useMemo(() => buildCellPlaces(written.flatMap((item) => item.table?.cells ?? []), t), [written, t]);
  const readLinkCard = (targetId: number) => readLinkCardTarget(targetId, writtenMap, cellOwners, cellPlaces);
  const readPicked = (targetId: number) => readPickedRow(targetId, writtenMap, cellOwners);
  const [drafts, setDrafts] = useState<Record<string, PageDraft>>({});
  const draft = (activeKey && drafts[activeKey]) || EMPTY_DRAFT;
  const editing = draft.editing;
  // 고른 줄의 묶음이 아직 오지 않았으면 저장하지 않는다(이전 줄의 묶음으로 요청을 만들게 된다)
  const groupPending = group.isLoading || (row !== null && groupData === null);
  const savedDestination = readDestination(groupData, row?.unitIds ?? []);
  const destination: Destination | null = draft.destination ?? savedDestination;
  const rowUnits: UnitRow[] = (row?.unitIds ?? []).map((id) => unitMap.get(id)).filter((unit): unit is UnitRow => unit !== undefined);
  // 고른 Old 줄이 표다 - 통째로 고른 New 표에 표째로 이을 수 있다(F4)
  const isOldTableRow = rowUnits.some((unit) => unit.kind === "table");
  const rowLangs = rowUnits.map((unit) => unit.lang);
  const firstDecision = rowUnits[0]?.decision;
  // system: 코드는 사람 사유가 아니다 - 사유 칸에 넣지 않고 아래에 사람 말로 보인다(넣으면 삭제가 실제 사유 없이 통과한다)
  const savedReason = rowUnits.map((unit) => readHumanReason(unit.decision)).find(Boolean) ?? "";
  const systemHold = rowUnits.map((unit) => findSystemHold(unit.decision)).find((code) => code !== null) ?? null;
  const reasonNow = draft.reason ?? savedReason;

  function setDraft(patch: Partial<PageDraft>, nextEditing = editing) {
    if (!activeKey) return;
    // 보낼 곳을 바꾸는 길은 모두 여기를 지난다 - Use로 받은 제안은 그 제안의 자리를 고른 채일 때만 산다(그 밖은 받은 것이 아니다)
    const use = "destination" in patch && !("suggestionId" in patch) ? { suggestionId: null } : {};
    // 오른쪽 칸에서 보낼 곳을 골랐다 - 다음에 박스를 누를 때까지 Enter는 잇기가 아니라 확정이다
    if (patch.destination) focusCtl.chooseDestination();
    setDrafts((prev) => ({ ...prev, [activeKey]: { ...draft, ...patch, ...use, editing: nextEditing } }));
  }

  function dropDraft(key: string) {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  /** 저장에 실어 보낸 초안을 버린다 - 응답을 기다리는 사이 그 줄을 다시 골라 고친 초안이면 둔다 */
  function dropSentDraft(key: string, sent: PageDraft, reason: string) {
    setDrafts((prev) => (isSentDraft(prev[key], sent, reason) ? Object.fromEntries(Object.entries(prev).filter(([item]) => item !== key)) : prev));
  }

  /** 버린 저장 - 그 명령이 바꾼 초안(삭제 · 추천 첫 카드)을 그 전으로 돌린다 */
  function restoreDraft(command: WriteCommand) {
    if (command.kind !== "save" || command.before === command.draft) return;
    const { rowKey, draft: sent, before, reason } = command;
    setDrafts((prev) => {
      if (!isSentDraft(prev[rowKey], sent, reason)) return prev;
      const rest = Object.fromEntries(Object.entries(prev).filter(([item]) => item !== rowKey));
      return before === null ? rest : { ...rest, [rowKey]: before };
    });
  }

  // 고른 줄의 확정하지 않은 번역 - 어디로 보낸 줄이든 오른쪽 칸에서 정한다. 줄이 없는 것(출처 은퇴)은 남은 번역 목록에서
  const openTranslations = row === null ? [] : listRowTranslations(leftovers, row.unitIds);
  const translationBlocked = groupData !== null && isTranslationBlocked(openTranslations, groupData);

  // 저장 전 고름·고친 글이 남은 줄이 있으면 다른 화면으로 가기 전에 묻는다(초안은 이 화면의 상태라 나가면 사라진다). 아직 보내지 않은 명령도 같다
  // 누른 판단은 나가도 마저 보내니 그 초안은 세지 않고, 멈춘 것 · 쌓인 글쇠 · 되묻는 것은 나가면 버려지니 센다
  const savingRows = new Set(commands.listSavingRows());
  const { state: queueNow } = commands;
  const heldCount = queueNow.halted !== null || queueNow.asking !== null ? queueNow.waiting.length + 1 : queueNow.waiting.filter((command) => command.kind === "key").length;
  const unsavedCount = Object.entries(drafts).filter(([key, item]) => !savingRows.has(key) && hasDraftChange(item)).length + heldCount;
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  // 보내는 중이면 창을 닫거나 새로 고칠 때만 묻는다 - 앱 안 이동은 큐가 마저 보낸다
  useLeaveGuard(unsavedCount > 0 || queueNow.waiting.length > 0 || listUnsettled(queueNow).some(isDecisionCommand), (href) => {
    if (unsavedCount > 0) setLeaveTo(href);
    else navigate(href, { immediate: true });
  });

  // --- 추천(① 추천 카드) - 같은 글 → 저장된 AI 제안 → 비슷한 문장(F6-R3) ---
  // 줄의 AI 추천 - 미배정 줄을 덮는 살아 있는 제안. 카드를 누르거나 ⇧A(Use)로 받으면 초안이 채워지고 확정은 사람이 한다(설계 §5 2-1)
  const rowLive = row ? findRowSuggestion(row.unitIds, row.status, liveIndex) : null;
  const aiDest = rowLive ? readSuggestedDestination(rowLive) : null;
  const aiWhy = typeof rowLive?.content.reason === "string" ? rowLive.content.reason : "";
  const isAiRow = aiDest !== null;
  const recommendations: Recommendation[] = row
    ? dropHiddenRecommendations(buildRecommendations({
        aiLinks: aiDest?.kind === "link" ? [{ targetIds: aiDest.targetIds, why: aiWhy }] : [],
        aiPlaces: aiDest && aiDest.kind !== "link" ? [{ destination: aiDest, why: aiWhy }] : [],
        identical: listIdenticalTargets(identical.data ?? [], row.unitIds),
        similar: similar.data?.items ?? [],
        headingPlaces: rowUnits.some(isBandHeading),
      }, (ids) => addPartnerTargets(ids, writtenMap)), isDrafting)
    : [];
  // 저장된 곳이 숨긴 새 문서의 자리면 그 번호와 칸 이름 - 읽기만 하고 확정하지 않는다(배정 취소나 잇기로 나간다)
  const hiddenPlace = isDrafting ? null : readHiddenPlace(destination, labelOptions);
  // 이미 다른 Bundle로 이동한 줄(없앤 기능) - 읽기만 하고 확정하지 않는다(배정 취소로 풀면 다시 고를 수 없다)
  // 저장된 판단(unitMap)에서 바로 정한다 - 묶음(group)이 늦게 와도 그동안 Confirm이 켜지지 않고, 짝 한쪽만 이동이어도 읽기 전용이다
  const legacyMove = describeLegacyMove(rowUnits);
  const linkIds = destination?.kind === "link" ? destination.targetIds : [];
  // 고른 문장의 관계 묶음(합쳐진 다른 출처 등)은 고를 때 부른다 - 함께 확정되는 것을 미리 보이고 저장도 같은 묶음으로 한다
  const knownTargets = new Set(groupData?.targets.map((target) => target.id) ?? []);
  const missingIds = listJoinedTargetIds(destination).filter((id) => !knownTargets.has(id));
  const pickedGroups = useLoaded<Group[]>(
    () => (missingIds.length > 0 ? Promise.all(missingIds.map((id) => loadMarked(() => getGroupByTarget(bundleId, id)))) : Promise.resolve([])),
    `${rowKey}:${missingIds.join(",")}`,
  );
  const saveGroupData = groupData ? mergeGroups([groupData, ...(pickedGroups.data ?? [])]) : null;
  const candidateIds = new Set(destination ? [] : recommendations.flatMap((rec) => (rec.destination.kind === "link" ? rec.destination.targetIds : [])));

  // --- 원문 두 칸 ---
  const viewOf = (docId: number | undefined) => (viewList ?? []).find((view) => view.document.id === docId) ?? null;
  const [manualOldDoc, setManualOldDoc] = useState<number | null>(null);
  const newView = newDocFile !== null && newLoad.data?.document.id === newDocFile ? newLoad.data : null;
  // 그 문서의 숨긴 구역 머리(제목 · 문장 수) - 한 단 · 양 단의 New 용지가 같은 것을 그린다
  const hiddenLabels = useMemo(() => (newView ? listHiddenLabels(newView) : NO_HIDDEN_LABELS), [newView]);
  const soloView = isSolo && newView?.document.id === soloDocId ? newView : null;
  const oldView = isSolo ? soloView : viewOf(row?.documentId ?? manualOldDoc ?? oldDocIds[0]);
  // AI 추천 일괄 수락 - 상단 바 AI 알약 메뉴가 연다(그 알약은 묶음을 몰라 이 화면이 묶음·지금 Old 문서의 건수를 올려 둔다, 설계 §5 3-1)
  const [acceptKind, setAcceptKind] = useState<AcceptKind | null>(null);
  const acceptDoc = oldView && oldView.document.side === "old" ? { id: oldView.document.id, label: oldView.document.doc_code || oldView.document.file_name } : null;
  const statusOfUnit = useMemo(() => new Map(rows.flatMap((row) => row.unitIds.map((id) => [id, row.status] as const))), [rows]);
  const acceptCounts = countLiveOffer([...(suggestions.data ?? []), ...(matchSuggestions.data ?? [])], acceptDoc?.id ?? null, statusOfUnit);
  useRegisterAiAcceptOffer(canEdit ? { bundleId, counts: acceptCounts } : null, setAcceptKind);
  const paperModel = useMemo(() => (oldView ? buildPaperModel(oldView) : null), [oldView]);
  // 두 겹 고름 - 용지가 진한 쪽(누른 조각)과 묶음(짝 카드 · 표의 얇은 테 · 꼬리표)을 그리고 J/K가 박스에서 걷는다
  const pickScope = pickedId !== null && row !== null && paperModel ? buildPickScope(pickedId, row.unitIds, paperModel.units, paperModel.tables, t) : null;
  // 처리 중인 일의 알약 · 쉬머 · 잠금 - 같은 목록이면 같은 값이라 용지의 먼 덩어리를 다시 그리지 않는다
  const pendingList = focusCtl.pending;
  const queueState = commands.state;
  // 기다리는 명령의 칩 - 박스를 잡은 것은 용지에, 박스가 없는 것(되돌리기 · 장벽 뒤에 쌓인 글쇠)은 위쪽 줄의 알약 하나에
  const queueWaits = useMemo(() => listQueueWaits(queueState, (command) => readQueueName(command.payload, t)), [queueState, t]);
  const paperPending = useMemo(() => buildPaperPending(pendingList, queueState, queueWaits, t), [pendingList, queueState, queueWaits, t]);
  const queueGlobal = queueWaits.global === null ? null : formatQueueChip(queueWaits.global, t);
  // 누른 순간 보일 것(A2-R6) - 삭제를 눌렀고 아직 저장되지 않은 줄(접힌다, 멈춘 것도 버릴 때까지)과 저장을 기다리는 번호의 기대 글(응답의 보기가 닿으면 그 값이 이긴다).
  // 내용이 같으면 같은 값이다 - 큐가 움직일 때마다 용지의 먼 덩어리를 다시 그리지 않게
  const [sentNumbers, setSentNumbers] = useState<readonly SentNumber[]>([]);
  // 들여쓰기는 그리지 않고 다음 Tab만 읽는다 - 새 보기가 오면 빠진다(listExpectedShifts)
  const sentShiftsRef = useRef<SentShifts[]>([]);
  const pendingDeleteKey = JSON.stringify([...readPendingOutcomes(listUnsettled(queueState))].flatMap(([key, outcome]) => (outcome === "deleted" ? [key] : [])));
  const pendingDeletes = useMemo(() => new Set(JSON.parse(pendingDeleteKey) as string[]), [pendingDeleteKey]);
  const pendingOps = [queueState.running, ...queueState.waiting].flatMap((command) => (command?.payload.kind === "edit" ? [command.payload.op] : []));
  const expectedNumberKey = JSON.stringify(listExpectedNumbers(pendingOps, sentNumbers, viewList ?? []));
  const expectedNumbers = useMemo(() => new Map(JSON.parse(expectedNumberKey) as Array<[number, string | null]>), [expectedNumberKey]);
  // Pair view는 다른 문서·한 단의 New 문서 원문·출처 없는 New로 가면 꺼진다(렌더 중 상태 맞추기)
  const canPairView = mode === "old" && !isSolo && oldView?.document.language_layout === "ko_en_separate";
  const isPairView = canPairView && pairViewDoc === oldView?.document.id;
  if (oldView && pairViewDoc !== null && !isPairView) setPairViewDoc(null);
  const pairColumns = useMemo(() => (isPairView && oldView ? buildPairColumns(oldView) : null), [isPairView, oldView]);
  // 줄 이동(↑↓·J/K) 순서 - 평소는 박스 하나씩, Pair view는 한 줄에 두 언어가 나란하니 줄 하나씩(설계 D3). 목차 블록도 한 자리
  const navKeys = useMemo(() => {
    const position = new Map<number, readonly [number, number, number]>();
    (viewList ?? []).forEach((view, docAt) => {
      for (const unit of view.units) position.set(unit.id, [docAt, unit.pos_seq, unit.spans[0]?.[1] ?? 0]);
    });
    return buildNavKeys(rows, tocBlocks, position, { byUnit: !isPairView });
  }, [viewList, rows, tocBlocks, isPairView]);
  const pairLinks = useMemo(() => (pairColumns ? listPairLinks(pairColumns) : []), [pairColumns]);
  // 켜기 전 Old 용지의 스크롤 자리 - 고른 줄 없이 끄면 이리로 돌아간다
  const pairScrollRef = useRef(0);
  // 고른 줄 없이 끈 뒤 그 자리로 되풀이해 맞추는 중이면 그 멈춤 함수
  const pairRestoreRef = useRef<(() => void) | null>(null);
  // 본문·머리말·꼬리말·그림·표 탭 - 고른 조각이 다른 탭에 있으면 그 탭으로 가고, 사람이 고른 탭은 그 줄에서 그대로 둔다(표 탭은 본문의 표를 다시 모은 것이라 저절로 가지 않는다)
  const partKeys = useMemo(() => (paperModel ? listTabKeys(paperModel) : []), [paperModel]);
  // 그림 탭으로 간 단위(모든 Old 문서) - J/K가 그림 탭에서는 이것만, 다른 탭에서는 이것을 건너뛴다(시안 2 D3)
  const figureTabIds = useMemo(() => new Set((viewList ?? []).flatMap((view) => [...listFigureTabUnitIds(view)])), [viewList]);
  const paperTabs = useMemo(() => (oldView && paperModel ? buildPaperTabs(oldView, paperModel) : null), [oldView, paperModel]);
  // AI 나누기 제안 - 보는 Old 문서의 아직 정하지 않은 것. 문장마다 가장 새 제안 하나(전에는 쪼개기 화면에서만 적용·거절했다)
  const oldDocId = oldView?.document.id ?? null;
  // 접은 본문 표(11-23 명세 E2) - 왼쪽 용지 문서마다 기억
  const oldTableFold = useFoldedTables(oldDocId);
  useAiPrepare(bundleId, { enabled: canEdit && aiOn, documentId: oldDocId, onQueued: (n) => { showToast(t("ai.prepareQueued", { n })); aiJobs.watch(); } });
  const splitSuggestions = useLoaded(() => (isDrafting && aiOn && oldDocId !== null ? listAppliedSuggestions(bundleId, "split", oldDocId) : NO_SUGGESTIONS), `${isDrafting}:${aiOn}:${oldDocId}:${dataKey}:${reloadKeys.split}`);
  // 벗긴 표 AI 순서 제안(B11) - 놓기는 끌기와 같은 편집 한 번(reorder_unwrapped)이라 되돌리기도 한 칸
  const unwrapAi = useUnwrapAi({
    bundleId,
    docId: oldDocId,
    isOn: aiOn,
    status: aiJobs.status,
    dataKey,
    watch: aiJobs.watch,
    reorder: (tableId, order, afterOk) => runUnitEdit(leftShape, { type: "reorder_unwrapped", table_id: tableId, unit_ids: order }, t("assign.unwrapAi.applied"), null, false, null, { at: "table", tableId }, afterOk),
    t,
  });
  // 벗긴 영어 표의 짝 한글 표(11-23 명세 D2-R3) - 보는 Old 문서의 벗긴 영어 표마다 한 번씩. 점수는 원문 표 · 표 언어 · 언어 배치와 사람의 답만 보므로
  // 편집마다 다시 읽지 않고 그것이 바뀔 때만. 고르기는 문서를 바꾸지 않아 큐를 지나지 않고 바로 저장한 뒤 다시 읽는다
  const followTableIds = useMemo(() => (oldView ? listFollowTableIds(oldView) : []), [oldView]);
  // 후보는 표마다 칸 언어와 언어 배치로 정해진다 - 벗기지 않은 표의 언어를 바꾸거나 배치를 바꾸면 다시 읽는다(편집마다는 아니다)
  const followTablesKey = oldView ? `${oldView.document.language_layout}|${oldView.tables.map((table) => `${table.id}${table.lang ?? "-"}`).join(",")}` : "";
  const counterparts = useLoaded(
    async () => {
      if (!canEdit || oldDocId === null || followTableIds.length === 0) return NO_COUNTERPARTS;
      const answers = await Promise.all(followTableIds.map(async (tableId) => [tableId, await getTableCounterpart(bundleId, oldDocId, tableId)] as const));
      return new Map(answers);
    },
    `${canEdit}:${oldDocId}:${followTableIds.join(",")}:${followTablesKey}`,
  );
  // 한글 표처럼 하기(D2-R8) - 제안은 저장되지 않아 문서 revision · 판단이 바뀔 때마다 다시 읽는다. 적용은 편집 한 번(삭제 판단까지 되돌리기 한 칸)
  const followPlan = useTableFollow({
    bundleId,
    docId: oldDocId,
    tableIds: canEdit ? followTableIds : [],
    dataKey: `${dataKey}:${oldView?.document.revision ?? 0}`,
    apply: (tableId, op, afterOk) => {
      if (!isRepeatedFollow(commands.listUnsettled(), tableId)) runUnitEdit(leftShape, op, t("assign.follow.applied"), null, false, null, { at: "table", tableId }, afterOk);
    },
    isAiOn: aiOn,
    status: aiJobs.status,
    watch: aiJobs.watch,
    t,
  });
  const tableFollow = canEdit && oldDocId !== null
    ? {
        answers: counterparts.data ?? NO_COUNTERPARTS,
        plan: followPlan,
        onPick: (tableId: number, sourceTableId: number | null) => {
          // 짝 표는 이름 하나를 함께 쓴다(F10) - 고름 뒤 그 문서 보기도 다시 읽어 머리 줄 · 꼬리표가 새 이름이 된다
          setTableCounterpart(bundleId, oldDocId, tableId, sourceTableId).then(
            () => {
              counterparts.reload();
              requestReload({ ...NO_RELOAD_ASK, docs: [oldDocId] });
            },
            (err: unknown) => showToast(humanizeApiError(err, t), "error"),
          );
        },
      }
    : undefined;
  const splitByUnit = useMemo(() => {
    const map = new Map<number, AiSuggestion>();
    for (const item of splitSuggestions.data ?? []) {
      const unitId = item.content.unit_id;
      // 용지의 그 문장이 아직 이 제안을 달고 있을 때만(이미 잘렸거나 다른 문서의 것은 뺀다)
      if (typeof unitId === "number" && item.adoption === null && paperModel?.units.get(unitId)?.split_suggestion_id === item.id) map.set(unitId, item);
    }
    return map;
  }, [splitSuggestions.data, paperModel]);
  const partOf = paperTabs?.tabOf ?? null;
  // 다듬는 대상의 원문 - 보통은 왼쪽 용지(Old 문서, 또는 한 단으로 연 New 문서)이고, 양 단에서 New 문장을 고쳤으면 그 New 문서다
  // 양 단의 New 용지 - 한 단으로 연 New 문서는 왼쪽 용지(paperModel)가 그린다
  const newModel = useMemo(() => (newView && !isSolo ? buildPaperModel(newView) : null), [newView, isSolo]);
  const newTabs = useMemo(() => (newView && newModel ? buildPaperTabs(newView, newModel) : null), [newView, newModel]);
  // 편집은 어느 문서를 고치는지 인자로 받는다(DocShape) - 왼쪽 용지(Old 문서, 한 단으로 연 New 문서)와 양 단의 New 용지
  const leftShape: DocShape | null = oldView && paperModel && paperTabs ? { side: isSolo ? "new" : "old", view: oldView, model: paperModel, tabs: paperTabs } : null;
  const rightShape: DocShape | null = !isSolo && newView && newModel && newTabs ? { side: "new", view: newView, model: newModel, tabs: newTabs } : null;
  // 양 단 New 용지의 접은 표 - 문서마다 기억(같은 문서를 한 단으로 열면 왼쪽 용지가 같은 기억을 읽는다)
  const newTableFold = useFoldedTables(rightShape?.view.document.id ?? null);
  const shapes = [leftShape, rightShape].filter((item): item is DocShape => item !== null);
  function shapeOf(side: PickSide): DocShape | null {
    return shapes.find((item) => item.side === side) ?? null;
  }
  // 용지마다 쓸 수 있는 손질(lib/doc-tools-model) - 왼쪽 용지(Old, 한 단으로 연 New)와 양 단의 New 용지
  const leftTools = buildDocTools({ place: isSolo ? "new-wide" : "old", canEdit, mode });
  const rightTools = buildDocTools({ place: "new-pair", canEdit, mode });
  // 양 단 New 용지의 벗긴 표 AI 순서 제안 - 문서마다 한 벌(왼쪽 용지의 것은 unwrapAi)
  const newUnwrapAi = useUnwrapAi({
    bundleId,
    docId: rightShape?.view.document.id ?? null,
    isOn: aiOn,
    status: aiJobs.status,
    dataKey,
    watch: aiJobs.watch,
    reorder: (tableId, order, afterOk) => runUnitEdit(rightShape, { type: "reorder_unwrapped", table_id: tableId, unit_ids: order }, t("assign.unwrapAi.applied"), null, false, null, { at: "table", tableId }, afterOk),
    t,
  });
  // 다듬는 문서 - 마지막에 누른 쪽
  const shape = shapeOf(hasSolo ? "new" : "old");
  const shapeView = shape?.view ?? null;
  const shapeModel = shape?.model ?? null;
  const shapeTabs = shape?.tabs ?? null;
  // New 문서에서 고른 문장과 그 짝 - 줄 대신 이것이 "고른 것"이다
  const soloUnit = hasSolo && newUnitId !== null ? (shapeModel?.units.get(newUnitId) ?? null) : null;
  const soloUnits: ViewUnit[] = soloUnit === null ? [] : soloUnit.pair_id === null ? [soloUnit] : (shapeView?.units ?? []).filter((unit) => unit.pair_id === soloUnit.pair_id);
  const cutUnit = cutUnitId !== null && (hasSolo ? soloUnits.some((unit) => unit.id === cutUnitId) : row?.unitIds.includes(cutUnitId)) ? (findShapeUnit(shapes, cutUnitId)?.unit ?? null) : null;
  const cutLine = useCutLine(cutUnit);
  // Old 조각 → 그 조각을 출처로 쓴 New 문장들(연결 배지)
  const linkedTargets = useMemo(() => {
    const map = new Map<number, WrittenSentence[]>();
    for (const item of written) for (const unitId of item.source_unit_ids) map.set(unitId, [...(map.get(unitId) ?? []), item]);
    return map;
  }, [written]);
  // 번호 칸 글쇠(⇧N · Tab)가 부르는 용지들 - 머리말 · 꼬리말은 쪽마다 용지가 따로다
  const numberHandles = useRef(new Set<PaperNumberHandle>());
  const registerNumberHandle = useCallback((handle: PaperNumberHandle | null) => {
    if (handle === null) return;
    const handles = numberHandles.current;
    handles.add(handle);
    return () => void handles.delete(handle);
  }, []);
  const [manualPart, setManualPart] = useState<{ key: string; part: PaperTabKey } | null>(null);
  const partUnitId = row?.unitIds[0] ?? (isSolo ? soloUnit?.id : undefined) ?? -1;
  // 표 탭에서 고른 표 단위는 표 탭에 둔다 - 표의 tabOf는 본문이라 줄이 바뀌어도 표 탭을 지킨다(11-23 명세 E2)
  const isTablesKept = manualPart?.part === "tables" && paperModel !== null && findUnitTable(paperModel.tableBlocks, partUnitId, paperModel.units) !== null;
  const wantedPart = (manualPart?.key === (activeKey ?? "") || isTablesKept ? (manualPart?.part ?? null) : null) ?? partOf?.get(partUnitId) ?? "body";
  const activePart = partKeys.includes(wantedPart) ? wantedPart : (partKeys[0] ?? "body");
  /** 사람이 탭을 바꾼다(누름 · Ctrl+←→) - 뒤로 가기가 보던 탭으로 오게 지금 탭을 적어 두고 같은 주소의 기록을 하나 더한다(B2-R7) */
  function changePart(part: PaperTabKey) {
    if (part !== activePart) {
      window.history.replaceState(withPartState(window.history.state, activePart), "");
      window.history.pushState(withPartState(window.history.state, part), "");
    }
    setManualPart({ key: activeKey ?? "", part });
  }
  // 필터 접기 - 지금 문서·부분에 맞는(또는 고른) Unit이 없으면 용지 대신 빈 상태와 맞는 곳 바로 가기(저절로 옮기지 않는다)
  const isInPart = (unitId: number) => partKeys.length <= 1 || (activePart === "tables" ? partOf?.get(unitId) === "body" && isTableStep(unitId) : partOf?.get(unitId) === activePart);
  /** J/K가 밟을 왼쪽 용지 단위인가 - 표 탭은 그 문서의 표만, 다른 탭은 접힌 표를 건너뛴다(11-23 명세 E2) */
  function isTableStep(unitId: number): boolean {
    return paperModel === null || isTableWalkUnit(paperModel.tableBlocks, paperModel.units, oldTableFold.folded, activePart === "tables", unitId);
  }
  const isFoldEmpty = !isSolo && foldMatch !== null && oldView !== null && !oldView.units.some((unit) => isInPart(unit.id) && (foldMatch.has(unit.id) || (row?.unitIds.includes(unit.id) ?? false)));
  const foldElsewhere = useMemo(() => {
    if (!isFoldEmpty || !viewList) return [];
    const tabOfDoc = new Map<number, Map<number, PaperTabKey>>();
    const readTabOf = (docId: number) => {
      if (!tabOfDoc.has(docId)) {
        const view = viewList.find((item) => item.document.id === docId);
        tabOfDoc.set(docId, view ? buildPaperTabs(view, buildPaperModel(view)).tabOf : new Map());
      }
      return tabOfDoc.get(docId) ?? new Map<number, PaperTabKey>();
    };
    const rowOf = new Map(rows.map((item) => [item.key, item]));
    const places = new Map<string, { docId: number; part: PaperTabKey; count: number }>();
    for (const key of listKeys) {
      const item = rowOf.get(key);
      if (!item) continue;
      const part = readTabOf(item.documentId).get(item.unitIds[0]) ?? "body";
      const place = places.get(`${item.documentId}-${part}`) ?? { docId: item.documentId, part, count: 0 };
      place.count += 1;
      places.set(`${item.documentId}-${part}`, place);
    }
    return [...places.values()];
  }, [isFoldEmpty, viewList, listKeys, rows]);
  const writtenDocs = [...new Map(written.map((item) => [item.target_doc_id, item.doc_code])).entries()];
  // 오른쪽 칸은 항상 열려 있다 - 쓴 New 문서가 없으면 빈 안내
  // 아직 쓰지 않은 문서(To-Be의 Assign 입구) - 오른쪽 칸에 지금까지의 배정으로 엮어 보인다(서버 결과물 C 규칙, 읽기 전용)
  const composedDocs = isDrafting ? (tobeData?.docs ?? []).filter((doc) => doc.entrance === "assign") : [];
  const [manualNewDoc, setManualNewDoc] = useState<{ key: string; docId: number } | null>(null);
  // 방금 확정해 보낸 곳 - 확정 뒤 고른 줄(key)에 있는 동안만 오른쪽 칸을 그 문서에 두고 그 문장을 잇는 선을 진하게. 손으로 고른 문서가 먼저, 다른 줄로 옮기면 평소대로
  const [liveNew, setLiveNew] = useState<{ key: string; docId: number; targetIds: number[]; seq: number } | null>(null);
  const toggleKey = mode === "unsourced" ? "unsourced" : (activeKey ?? "");
  const unsourcedDoc = mode === "unsourced" ? (writtenMap.get(focusNew ?? -1)?.target_doc_id ?? null) : null;
  const liveDoc = liveNew?.key === toggleKey ? liveNew : null;
  // 지금 New 칸에 띄운 문서 - Old 줄을 바꿔도 그대로 둔다(1.2.0 피드백). 추천 카드·나무 항목·New 문장 고르기·끌어 놓기처럼 사람이 고른 곳으로만 옮긴다
  const [heldNewDoc, setHeldNewDoc] = useState<number | null>(null);
  const isNewDocOpen = (docId: number | null) => docId !== null && (writtenDocs.some(([id]) => id === docId) || composedDocs.some((doc) => doc.id === docId));
  const newDocId = (manualNewDoc?.key === toggleKey ? manualNewDoc.docId : null) ?? liveDoc?.docId ?? unsourcedDoc ?? (isNewDocOpen(heldNewDoc) ? heldNewDoc : null) ?? writtenDocs[0]?.[0] ?? composedDocs[0]?.id ?? null;
  if (newDocId !== null && newDocId !== heldNewDoc) setHeldNewDoc(newDocId);
  // AI 제안 알약으로 다른 New 문서를 열기 전에 보던 문서 - 그 줄(key)에 있는 동안 알약이 돌아가기가 된다
  const [newAiReturn, setNewAiReturn] = useState<{ key: string; docId: number } | null>(null);
  const isComposedDoc = newDocId !== null && !writtenDocs.some(([docId]) => docId === newDocId);
  // 이미 쓴 New 문서의 올린 파일(문서) id - 원문 고치기를 그 문서로 연다
  const newFileId = (tobeData?.docs ?? []).find((doc) => doc.id === newDocId)?.document_id ?? null;
  // 방금 보낸 문장을 New 칸에 들인다 - 이미 쓴 문서는 줄이 이미 있어 그 자리로 옮기고 번쩍인다(seq마다 한 번, 렌더 중 상태 맞추기). 엮은 문서는 다시 받아야 줄이 생겨 NewPane이 들인다
  const [revealedSeq, setRevealedSeq] = useState<number | null>(null);
  if (liveDoc !== null && !isComposedDoc && liveDoc.docId === newDocId && liveDoc.seq !== revealedSeq) {
    setRevealedSeq(liveDoc.seq);
    const [targetId] = liveDoc.targetIds;
    if (targetId !== undefined) setJump({ side: "new", id: targetId });
  }
  const composed = useLoaded(
    () => (isComposedDoc && newDocId !== null ? getComposedDoc(bundleId, newDocId, uiLang) : Promise.resolve(null)),
    // 엮은 문서는 New 문장 목록과 함께 바뀐다(판단 저장 · 판단을 푼 편집 · New 문서 편집)
    `${isComposedDoc ? newDocId : ""}:${writtenKey}:${uiLang}`,
  );
  // 저장 응답으로 미리 고친 엮은 문서 - 그때 받아 둔 문서(base)가 그대로인 동안만, 다시 읽은 서버 값이 오면 그것
  const [composedPatch, setComposedPatch] = useState<{ base: ComposedDoc; doc: ComposedDoc } | null>(null);
  const composedData = composed.data?.target_doc_id === newDocId ? composed.data : null;
  const composedDoc = composedData && composedPatch?.base === composedData ? composedPatch.doc : composedData;
  const newRows: NewPaneRow[] = isComposedDoc ? (composedDoc ? buildComposedRows(composedDoc) : []) : written.filter((item) => item.target_doc_id === newDocId);
  // 엮은 문서의 칸 머리 옆 칸 제목 출처 - 이미 쓴 문서에는 칸 제목이 없다
  const headingNotes = isComposedDoc && composedDoc ? listHeadingNotes(composedDoc) : undefined;
  const sectionMarks = isComposedDoc && composedDoc ? listSectionMarks(composedDoc) : undefined;
  // 고른 Old 줄을 더 이을 수 있는 놓인 문장 - 글 단위가 있는 줄(표·그림 줄은 아니다)을 고르고 편집할 수 있을 때만. 누르면 작은 메뉴가 뜬다
  const joinRowUnits = rowUnits.filter((unit) => isSentenceUnit(unit.kind)).map((unit) => ({ id: unit.unit_id, lang: unit.lang }));
  const joinableIds = listJoinableIds(isComposedDoc ? composedDoc : null, joinRowUnits, canEdit && mode === "old" && row !== null && joinRowUnits.length === rowUnits.length);
  // 템플릿 보기의 이름 사전(한글 절반의 6장 절 · 5장 범주 이름, WI 단계 이름) - 문서나 To-Be가 바뀔 때만 다시 짓는다(보기 모양 계산이 이것을 기억 키로 쓴다)
  const composedCode = composedDoc?.code ?? null;
  const templateTitles = useMemo(() => (tobeData && composedCode !== null ? buildTemplateTitles(tobeData, composedCode) : null), [tobeData, composedCode]);
  // 두 문서 사이 이음 - 저장된 출처와 고른 줄의 저장 전 고름
  const oldUnitIds = useMemo(() => new Set(oldView?.units.map((unit) => unit.id) ?? []), [oldView]);

  const [savedView, setView] = useState(readAssignView);
  // 숨긴 동안 템플릿 보기는 없다 - 저장해 둔 값은 그대로 두고 꺼진 것으로 읽는다
  const view = isDrafting ? savedView : { ...savedView, newTemplate: false };
  const paperFile = isSolo ? soloDocId : view.single || isComposedDoc ? null : newFileId;
  if (paperFile !== newDocFile) setNewDocFile(paperFile);
  // New 문장 목록만 새로 왔다(남의 나누기 · 합치기) - 보기에 없는 Unit의 문장이 있으면 보기도 한 번 다시 받는다. 목록 하나에 한 번만 본다(렌더 중 상태 맞추기)
  const [checkedWritten, setCheckedWritten] = useState<{ written: readonly WrittenSentence[]; file: number } | null>(null);
  if (newView !== null && newDocFile !== null && !newLoad.isLoading && !isComposedDoc && newDocFile === newFileId && (checkedWritten?.written !== written || checkedWritten.file !== newDocFile)) {
    setCheckedWritten({ written, file: newDocFile });
    if (hasStrayUnit(written.filter((item) => item.target_doc_id === newDocId), new Set(newView.units.map((unit) => unit.id)))) setSoloKey((key) => key + 1);
  }
  // Space 미리보기의 단위 - 가운데 맞출 단위(누른 박스, 문단 Excel에 없는 머리말 · 꼬리말이면 문서 차례로 가까운 위 본문 단위)가 맨 앞
  const spaceOrder = useMemo(() => {
    if (!oldView) return null;
    const partOfBlock = new Map(oldView.blocks.map((block) => [block.id, block.part]));
    const docOrder = [...oldView.units].sort((a, b) => a.pos_seq - b.pos_seq || (a.spans[0]?.[1] ?? 0) - (b.spans[0]?.[1] ?? 0)).map((unit) => unit.id);
    return { docOrder, bodyIds: new Set(oldView.units.filter((unit) => partOfBlock.get(unit.block_id) === "body").map((unit) => unit.id)) };
  }, [oldView]);
  // 저절로 삭제된 줄을 골랐으면 그 줄(블록이면 첫 줄) - 미리보기는 지운 줄을 고른 동안만 보인다
  const spaceRowIds = isSolo ? soloUnits.map((unit) => unit.id) : (row?.unitIds ?? (noisePick === null ? [] : [noisePick.unitId ?? noisePick.block.key]));
  const spaceAnchor = spaceOrder === null ? null : pickSheetAnchor(spaceRowIds, isSolo ? newUnitId : pickedBoxId, spaceOrder.docOrder, (unitId) => pickSpaceSheet(view.single) !== "paragraphs" || spaceOrder.bodyIds.has(unitId));
  const spaceUnitIds = spaceAnchor === null ? spaceRowIds : [spaceAnchor, ...spaceRowIds.filter((id) => id !== spaceAnchor)];
  // Space 시트 원본 탭이 따라갈 Unit들 - 누른 박스가 맨 앞이고, 시트처럼 가까운 위 본문 단위로 바꾸지 않는다(원본에는 머리말 · 꼬리말도 그려진다)
  const spaceOldPick = isSolo ? newUnitId : pickedBoxId;
  const spaceOriginalIds = spaceOldPick !== null && spaceRowIds.includes(spaceOldPick) ? [spaceOldPick, ...spaceRowIds.filter((id) => id !== spaceOldPick)] : spaceRowIds;
  // 양 단 원본 탭의 오른쪽 - New 칸 용지의 올린 파일(엮은 문서면 null = 원본 없음)과 마지막에 누른 New 박스부터의 고름. New 문서가 없으면 null
  // 원본 탭의 자동 번호 - Assign 번호 칸과 같은 서버 값(문서 보기 units[].number.value)만 보인다, 그리개는 세지 않는다
  const spaceOriginalNumbers = useMemo(() => readUnitNumbers(oldView?.units), [oldView]);
  const spaceNewNumbers = useMemo(() => readUnitNumbers(newView?.units), [newView]);
  const spaceNewOriginal = newDocId === null ? null : { docId: newDocFile, unitIds: isNewShown && newPick.kind === "unit" ? [...newPick.unitIds].reverse() : [], numbers: spaceNewNumbers };
  const paneSlide = usePaneSlide(view.single);
  function changeView(patch: Partial<typeof view>) {
    // 보기 단추(한 단·양 단)·세로선 끝까지 접기는 Pair view를 끄고 눌린 보기로 간다 - 다시 그려진 Old 용지는 고른 조각(없으면 켜기 전 자리)을 보인다
    if (patch.single !== undefined && isPairView) closePairView();
    // 한 단 ↔ 양 단 - 바꾸기 전 Old 용지의 자리를 재 둔다(바뀐 뒤 그 자리에서 미끄러져 온다)
    if (patch.single !== undefined && patch.single !== view.single) paneSlide.capture();
    // 양 단으로 펴면 한 단으로 연 New 문서는 닫힌다(양 단의 왼쪽은 늘 Old 문서다). 한 단으로 접으면 New 칸에서 고르던 문장은 그 문서를 한 단으로 연 것이 된다
    if (patch.single === false) setSoloDocId(null);
    else if (patch.single === true && isNewEdit) setSoloDocId(newDocFile);
    setView((prev) => ({ ...prev, ...patch }));
    writeAssignView(patch);
  }
  function zoomPane(pane: PaneKey, dir: ZoomDir) {
    const name = pane === "old" ? "zoomOld" : "zoomNew";
    changeView({ [name]: stepZoom(view[name], dir) });
  }
  const panesRef = usePaneZoom(zoomPane);
  // 같은 틀을 끌기 층도 쓴다(끌어서 잇기) - 확대 훅은 콜백 ref라 틀 요소를 따로 들고 있는다
  const panesBoxRef = useRef<HTMLDivElement | null>(null);
  const setPanes = useCallback(
    (el: HTMLDivElement | null) => {
      panesBoxRef.current = el;
      panesRef(el);
    },
    [panesRef],
  );

  // --- AI 요청 ---
  async function askAiScope(kind: AiKind, body: AiScope & { direction?: "ko_to_en" | "en_to_ko" }) {
    try {
      const result = await requestAi(bundleId, kind, body);
      showToast(result.queued > 0 ? t("ai.queuedCount", { n: result.queued }) : t("ai.nothingQueued", { n: result.skipped_total }));
      aiJobs.watch();
    } catch (err) {
      showToast(humanizeApiError(err, t), "error");
    }
  }
  const aiAskItems: AiAskItem[] = [];
  if (oldView) aiAskItems.push({ key: "document", label: t("ai.classifyDocument"), run: () => askAiScope("classify", { document_id: oldView.document.id }) });
  if (writtenDocs.length > 0) aiAskItems.push({ key: "match", label: t("ai.kind.match"), run: () => askAiScope("match", {}) });
  if (row && row.status !== "unassigned" && rowLangs.includes("ko")) aiAskItems.push({ key: "to-en", label: t("ai.translateToEn"), run: () => askAiScope("translate", { unit_ids: row.unitIds, direction: "ko_to_en" }) });
  if (row && row.status !== "unassigned" && rowLangs.includes("en")) aiAskItems.push({ key: "to-ko", label: t("ai.translateToKo"), run: () => askAiScope("translate", { unit_ids: row.unitIds, direction: "en_to_ko" }) });
  // 서버가 건너뛸 줄(제목·표, 사람이 정했거나 짝 맞추기 제안이 채운 문장)이면 미리 끄고 까닭을 툴팁으로
  const splitBlock = findSplitBlock(rowUnits.map((unit) => ({ ...unit, suggestionKind: suggestionOf.get(unit.unit_id)?.kind ?? null })));
  if (row) aiAskItems.push({ key: "split", label: t("ai.splitRow"), disabledReason: splitBlock ? t(`ai.splitRowBlocked.${splitBlock}`) : null, run: () => askAiScope("split", { unit_ids: row.unitIds }) });
  // 문서 전체 요청 두 가지 - 전에는 쪼개기 화면 용지 위 막대에만 있었다. 짝 제안은 한글·영어가 따로 적힌 문서에서만
  if (oldView) aiAskItems.push({ key: "split-document", label: t("ai.askSplitShort"), run: () => askAiScope("split", { document_id: oldView.document.id }) });
  if (oldView?.document.language_layout === "ko_en_separate") aiAskItems.push({ key: "pair-document", label: t("ai.askPairShort"), run: () => askAiScope("pair", { document_id: oldView.document.id }) });
  const aiMenuItems = filterAiItems(aiAskItems, isDrafting);

  const [remarkEdit, setRemarkEdit] = useState<RemarkEdit | null>(null);
  /** 사유 창의 확인 - 글을 바꾸지 않고 확인하면 초안을 만들지 않는다(저장 안 한 변경으로 잡혀 나가기 확인·고치기 막힘이 생기지 않게). 저장이 연 창이면 그 저장을 잇는다 */
  function confirmRemark(text: string) {
    if (remarkEdit?.kind !== "row") return;
    const { then, askId = null } = remarkEdit;
    focusAfterRef.current = "assign-primary";
    setRemarkEdit(null);
    if (text !== reasonNow && then !== "link") setDraft({ reason: text });
    const { link } = remarkEdit;
    commands.answerAsk(askId, () => (then === "link" ? link && runLink(link, text) : then ? runSave(then, text) : undefined));
  }
  function closeRemark() {
    const askId = remarkEdit?.kind === "row" ? (remarkEdit.askId ?? null) : null;
    focusAfterRef.current = "assign-primary";
    setRemarkEdit(null);
    commands.cancelAsk(askId);
  }
  /** 삭제된 줄의 사유 창을 연다 - 글쇠 · 단추를 누른 순간의 줄을 잡는다 */
  function openNoiseReason(docId: number, unitIds: readonly number[]) {
    const view = findShapeOfDoc(shapes, docId)?.view ?? viewOf(docId);
    if (!canEdit || !view || unitIds.length === 0) return;
    const ids = new Set(unitIds);
    const reasons = new Set(view.units.filter((unit) => ids.has(unit.id)).map((unit) => unit.noise_reason ?? ""));
    setRemarkEdit({ kind: "noise", docId, unitIds, initial: reasons.size === 1 ? [...reasons][0] : "", isMixed: reasons.size > 1, askId: commands.openAsk() });
  }
  /** 사유 창의 확인 - 빈 글이면 정한 문구로 돌린다. 바뀐 것이 없으면 보내지 않는다 */
  function confirmNoiseReason(text: string) {
    if (remarkEdit?.kind !== "noise") return;
    const { docId, unitIds, initial, isMixed, askId } = remarkEdit;
    setRemarkEdit(null);
    commands.answerAsk(askId, () => {
      if (text !== initial || isMixed) runNoiseEdit(docId, { type: "set_noise_reason", unit_ids: [...unitIds], reason: text }, t("assign.noise.didReason"), null);
    });
  }
  function closeNoiseReason() {
    const askId = remarkEdit?.kind === "noise" ? remarkEdit.askId : null;
    setRemarkEdit(null);
    commands.cancelAsk(askId);
  }
  // Remark 창을 닫은 뒤 포커스를 둘 단추(testid) - 창이 여는 곳으로 되돌린 뒤에 옮겨 ↵가 바로 확정이 되게
  const focusAfterRef = useRef<string | null>(null);
  const firstTextRef = useRef<HTMLTextAreaElement>(null);
  // 배정이 걸린 문장을 자르거나 합치려 할 때 - 서버가 409 confirm_required로 물으면 확인을 받아 배정을 풀며 다시 보낸다(원문 고치기와 같은 규칙, 설계 2026-11-15 §3.5)
  // 다시 보낼 일은 함수가 아니라 값으로 둔다 - 확인하면 큐가 같은 명령을 그 자리에서 다시 보낸다. askId가 null이면 보내기 전에 물은 것이라 새로 세운다
  const [editConfirm, setEditConfirm] = useState<{ ask: EditAsk; command: ConfirmableCommand; askId: string | null } | null>(null);
  // 이음이 다른 두 문장을 짝으로 맺을 때 - 서버가 409 pair_fates_differ로 고를 따르기를 알리면 창이 묻고 고른 대로 같은 맺기를 다시 보낸다(F2-R2 · R6)
  const [pairFollowAsk, setPairFollowAsk] = useState<{ askId: string; options: PairFollow[]; resend: (choice: PairFollowChoice) => WriteCommand } | null>(null);
  // 숨길 구역에 이음이 있을 때 - 서버가 409 hidden_section_has_links로 그 수를 알리면 창이 묻고, 확인하면 같은 숨기기를 confirm을 실어 그 자리에서 다시 보낸다(F9-R4 · D10)
  const [hideAsk, setHideAsk] = useState<{ askId: string; linkCount: number; resend: () => WriteCommand } | null>(null);
  // 칸 단위로 이은 Old 표를 표째로 이을 때 묻는 창(F4-R7) - 바꾸면 칸 이음을 지운다(한 요청이라 되돌리기 한 번). askId는 되살린 글쇠의 창 자리(commands.openAsk)
  const [tableAsk, setTableAsk] = useState<{ askId: string | null; count: number; link: PickLink; remark: string | null; keepPicks: boolean } | null>(null);
  const hideResends = useRef(new WeakMap<WriteCommand, () => WriteCommand>());
  // 끌어 맺기(묶음 전체 명령)를 따르기를 실어 다시 세우는 법 - 보낸 명령 그대로를 열쇠로(큐는 묶음 전체 명령을 바꿔 싣지 않는다)
  const pairDropResends = useRef(new WeakMap<WriteCommand, (choice: PairFollowChoice) => WriteCommand>());
  // 되돌리기 기록은 이 화면을 연 동안만 - 세션 키가 서버 기록을 가른다(설계 2026-11-13-assign-undo §5.1, docs/architecture/decisions.md)
  const undoSession = useRef(genId());
  const [undoState, setUndoState] = useState({ canUndo: false, canRedo: false });
  function buildUndo(extra: Omit<UndoMeta, "session"> = {}): UndoMeta {
    return { session: undoSession.current, ...extra };
  }
  // 하위 따라 잇기(F18 · D8) - 물을 것 하나: 방금 이은 번호 줄(이은 박스 아래 띠가 묻는다) 또는 우클릭 메뉴로 연 줄. panel이 있으면 오른쪽 칸 자리에 판이 뜬다(같은 글 판과 한 자리 - 하나만 열린다).
  // childSeq는 같은 줄을 다시 물어도 지난 계획을 보이지 않게 물을 때마다 올리는 번호
  const [childFollow, setChildFollow] = useState<ChildFollow | null>(null);
  const childSeq = useRef(0);
  /** 띠의 물음은 방금 이은 그 저장의 것이다 - 다른 저장 · 되돌리기가 끼면 거둔다(열어 둔 판은 그대로 - 잇기를 누를 때 낡은 줄을 건너뛴다) */
  function dropChildBand() {
    setChildFollow((prev) => (prev?.panel ? prev : null));
  }
  /** 기록된 저장이 끝남 - 새 단계가 생겼으니 다시 하기 줄은 버려진다 */
  function markRecorded() {
    stepTick.current += 1;
    setUndoState({ canUndo: true, canRedo: false });
    dropChildBand();
  }
  /** 되돌리기 줄이 움직인 횟수(새 단계 · 되돌리기 · 다시 하기) - 알림의 Undo는 제 단계가 아직 맨 끝일 때만 그 단계를 되돌린다 */
  const stepTick = useRef(0);
  /** 누른 판단이 아직 큐에 있나 - 고름은 이미 떠나 저장된 것처럼 보이니 기록이 없어도 Undo가 그 뒤에 선다. 모양 편집은 응답까지 그 자리에 있고
   *  그동안의 Ctrl+Z는 쌓였다가 되살아나니, 단추는 지금처럼 기록이 생긴 뒤(응답)에 켜진다 */
  function hasQueuedStep(): boolean {
    return commands.listUnrecorded().some(isDecisionCommand);
  }
  /** 알림의 되돌리기 - 제 단계가 아직 맨 끝이고 그 뒤에 선 명령이 없을 때만(Ctrl+Z와 같은 줄이라 다른 단계를 되돌리지 않게) */
  function buildUndoAction() {
    const tick = stepTick.current;
    return { label: t("common.undo"), run: () => (stepTick.current === tick && commands.listUnrecorded().length === 0 ? undoStepRef.current("undo") : showToast(t("assign.pairDrag.undoStale"), "info")) };
  }
  const [bulk, setBulk] = useState<"delete" | null>(null);
  // 같은 글 모아 확정 판(F6 · D8) - 열려 있으면 오른쪽 칸 자리에 뜬다. toggled는 사람이 기본(문장 줄 켬 · 표 칸 줄 끔)을 뒤집은 줄, currentKey는 마지막에 누른 줄
  const [identicalPanel, setIdenticalPanel] = useState<{ toggled: ReadonlySet<string>; currentKey: string | null } | null>(null);
  // 판의 줄 - 서버 후보(짝마다 한 줄)를 Old 줄마다 한 줄로(lib/match-model). 위쪽 줄의 '같은 글 n'과 판이 같은 줄을 센다
  const identicalLines = useMemo(() => {
    const rowOf = new Map(rows.flatMap((item) => item.unitIds.map((id) => [id, item.key] as const)));
    return buildIdenticalLines(identical.data ?? [], (unitId) => rowOf.get(unitId));
  }, [identical.data, rows]);
  const identicalToggled = identicalPanel?.toggled ?? null;
  // 판에서 확정할 수 없는 줄 - 꺼진 채 잠기고 켠 수에서 빠진다. 까닭은 줄에 적는다(그 줄은 추천 카드로 잇는다)
  // ① 참조 번호 확인 전 · 이동한 줄(여러 줄 잇기와 같은 판정, readManyBlockKey)
  // ② 줄의 한쪽이 이미 정해진 줄 - 잇기는 짝째라 미배정 쪽만 후보여도 정해 둔 짝 상대의 이음을 걷어 옮긴다(Review Focus 2)
  // ③ 갈 New가 문서 둘에 걸친 줄 - 서버가 Remark 없이는 받지 않고 요청 전체를 거절한다(duplicate_without_reason). 짝 New가 더해진 뒤의 문서로 센다(짝 줄은 두 단위가 모든 New에 실릴 수 있다)
  function isIdenticalRowOpen(rowKey: string): boolean {
    const unitIds = rowMap.get(rowKey)?.unitIds ?? [];
    return unitIds.length > 0 && unitIds.every((id) => unitMap.get(id)?.status === "unassigned");
  }
  const identicalBlocked = new Map(identicalLines.flatMap((line) => {
    // New 문장 목록이 아직 오지 않은 문장은 세지 않는다 - 모르는 문서를 문서 하나로 세면 목록이 늦게 오는 동안 잠깐 잘못 잠긴다
    const docCount = new Set(addPartnerTargets([...line.targetIds], writtenMap).map((id) => findWrittenRow(id)?.target_doc_id).filter((docId) => docId !== undefined)).size;
    const blockKey = readManyBlockKey([line.rowKey]) ?? (!isIdenticalRowOpen(line.rowKey) ? "assign.identical.rowDecided" : docCount > 1 ? "assign.identical.twoDocs" : null);
    return blockKey === null ? [] : [[line.rowKey, blockKey] as const];
  }));
  // 판에 그릴 묶음 - 열려 있을 때만 짓는다(줄마다 자리 미리보기를 New 문장 목록에서 읽는다)
  const identicalDrawn = useMemo(() => {
    if (identicalToggled === null) return [];
    const rowUnits = new Map(rows.map((item) => [item.key, item.unitIds]));
    return buildIdenticalView(identicalLines, identicalToggled, {
      unitOf: (unitId) => unitMap.get(unitId),
      rowUnitsOf: (rowKey) => rowUnits.get(rowKey) ?? [],
      placeOf: (targetId) => {
        const owner = writtenMap.get(targetId) ?? cellOwners.get(targetId);
        // 자리 이름 - 칸이면 칸 자리("Table 2 · C-3"), 문장이면 절 경로의 마지막 마디
        return owner ? { docId: owner.target_doc_id, docCode: owner.doc_code, place: cellPlaces.get(targetId) ?? (owner.section_path.split(" › ").at(-1) ?? "") } : undefined;
      },
      previewOf: (targetId) => buildPlacePreview(targetId, written),
      blockOf: () => null,
    });
  }, [identicalToggled, identicalLines, rows, unitMap, writtenMap, cellOwners, cellPlaces, written]);
  // 막힌 줄은 그린 뒤에 얹는다 - 막힘은 고름 · 보기마다 달라져 위 묶음(자리 미리보기까지 지은 것)을 다시 짓지 않게
  const identicalGroups = identicalBlocked.size === 0 ? identicalDrawn : identicalDrawn.map((group) => ({ ...group, lines: group.lines.map((line) => { const blockKey = identicalBlocked.get(line.rowKey); return blockKey === undefined ? line : { ...line, isOn: false, blockKey }; }) }));
  const identicalCounts = countIdentical(identicalLines, identicalToggled ?? NO_TOGGLED, (rowKey) => identicalBlocked.has(rowKey));
  // 하위 따라 잇기의 계획(F18, 공용 계약 C6) - 물을 것이 바뀔 때마다 서버에 읽는다(하위 찾기 · 짝 짓기는 서버에만 있다). 절을 아직 고르지 않았으면 읽지 않는다
  const childAsk: ChildrenPlanAsk | null =
    childFollow === null ? null : childFollow.targetId !== null ? { old_unit_id: childFollow.unitId, new_target_id: childFollow.targetId } : childFollow.section !== null ? { old_unit_id: childFollow.unitId, new_heading_unit_id: childFollow.section.unitId } : null;
  const childLoad = useLoaded(() => (childAsk === null ? Promise.resolve(NO_CHILD_ROWS) : getChildrenPlan(bundleId, childAsk)), `${bundleId}:${childFollow?.seq ?? 0}`);
  // 그 물음의 응답이 온 뒤에만 읽는다 - 읽는 동안 useLoaded는 앞 물음의 줄을 쥐고 있다
  const childRows = childAsk !== null && !childLoad.isLoading && childLoad.error === null ? childLoad.data : null;
  // New 자리 열쇠 - 한/영 짝 New 문장은 한 자리다
  const childSlotKey = (targetId: number) => Math.min(targetId, writtenMap.get(targetId)?.partner_target_id ?? targetId);
  const childPlan = childRows === null ? null : buildChildPlan(childRows, (unitId) => rowOfUnit.get(unitId), childSlotKey);
  /** 그 줄을 지금 이을 수 없는 까닭 - 같은 글 판과 같은 판정(참조 번호 확인 전 · 이동한 줄, 줄의 한쪽이 이미 정해진 줄) */
  function readChildBlock(rowKey: string): string | null {
    return readManyBlockKey([rowKey]) ?? (isIdenticalRowOpen(rowKey) ? null : "assign.identical.rowDecided");
  }
  /** New 문장(칸 포함)의 글 · 자리 이름 · New 문서 안 차례 - 목록에 아직 없으면 undefined */
  function readChildTarget(targetId: number): { text: string; place: string; order: number; isCell: boolean } | undefined {
    const owner = writtenMap.get(targetId) ?? cellOwners.get(targetId);
    if (!owner) return undefined;
    const cell = writtenMap.has(targetId) ? undefined : owner.table?.cells.find((item) => item.target_id === targetId);
    const place = cellPlaces.get(targetId) ?? (owner.section_path.split(" › ").at(-1) ?? "");
    // 칸은 제 표 줄 안에서 행 · 열 차례 - 한 표의 칸 수보다 넉넉한 간격으로 줄 사이에 끼운다
    return { text: cell?.text ?? owner.text, place: place === "" ? owner.doc_code : `${owner.doc_code} · ${place}`, order: owner.order_index * CHILD_ORDER_STEP + (cell ? cell.row * CHILD_ROW_STEP + cell.col + 1 : 0), isCell: cell !== undefined };
  }
  const childView =
    childFollow?.panel && childPlan !== null
      ? buildChildrenView(childPlan, childFollow.panel.picks, { unitOf: (unitId) => unitMap.get(unitId), rowUnitsOf: (rowKey) => rowMap.get(rowKey)?.unitIds ?? [], targetOf: readChildTarget, blockOf: readChildBlock, slotKeyOf: childSlotKey })
      : null;
  const childCounts = childPlan === null ? null : countChildren(childPlan);
  // 띠 - 판을 열지 않은 채, 양쪽에 아직 잇지 않은 바로 아래 줄이 있을 때만 묻는다(F18-R1). newUnitId는 이은 New 박스(그 아래에 띠를 붙인다)
  const childBand =
    canEdit && childFollow !== null && childFollow.panel === null && childFollow.targetId !== null && childCounts !== null && childCounts.oldCount > 0 && childCounts.newCount > 0
      ? { ...childCounts, unitId: childFollow.unitId, newUnitId: writtenMap.get(childFollow.targetId)?.new_unit_id ?? null }
      : null;
  // 판에 그릴 것 - 절 고르기가 열려 있으면 줄 대신 보이는 New 문서의 제목(F18-R2). 저절로 삭제된 제목과 손으로 숨긴 구역의 제목은 뺀다 -
  // 숨긴 구역은 보기를 받을 때 markHiddenSections가 그 제목과 아래 단위에 noise_kind "hidden"을 달아 두었다
  const childPanel = childFollow?.panel
    ? {
        view: childView,
        hasError: childAsk !== null && !childLoad.isLoading && childLoad.error !== null,
        oldLabel: unitMap.get(childFollow.unitId)?.text ?? "",
        newLabel: childFollow.targetId !== null ? (readChildTarget(childFollow.targetId)?.text ?? null) : (childFollow.section?.text ?? null),
        sections: childFollow.panel.isPickingSection ? (newView?.units ?? []).filter((unit) => unit.kind === "heading" && !unit.noise_kind && unit.group_unit_id === null).map((unit) => ({ unitId: unit.id, text: unit.text })) : null,
        currentKey: childFollow.panel.currentKey,
        swapKey: childFollow.panel.swapKey,
      }
    : null;
  const [resetScope, setResetScope] = useState<ResetScope | null>(null);
  const [openAcc, setOpenAcc] = useState<{ key: string; open: Set<string> }>({ key: "", open: new Set(["rec"]) });
  const accOpen = openAcc.key === toggleKey ? openAcc.open : new Set(["rec"]);
  function toggleAcc(section: string) {
    const next = new Set(accOpen);
    if (next.has(section)) next.delete(section);
    else next.add(section);
    setOpenAcc({ key: toggleKey, open: next });
  }

  const saveUnits = rowUnits.map((unit) => ({ id: unit.unit_id, kind: unit.kind, lang: unit.lang, text: unit.text, content_start: unit.content_start, revision: unit.decision.revision }));
  // 새 문장 칸 - AI가 나눈 문장은 칸 여럿, 합친 문장은 칸 하나다
  const slots = buildSentenceSlots(groupData, saveUnits, draft.otherLang ?? null);
  // Use(⇧A)가 받는 카드 - 줄의 AI 추천 중 첫째
  const aiRecommendation = recommendations.find((rec) => rec.source === "ai") ?? null;
  // AI가 나누거나 합쳐 칸에 채우지 못한 고쳐 쓴 글 - 받을 때 카드에 글을 보여 사람이 옮긴다
  const aiUnfilled = rowLive ? buildUseDraft(rowLive, slots).unfilledLangs : [];

  // 지금 줄의 초안이 열린 엮은 문서의 칸이면 New 칸에 그린다 - 문장 사이에 놓은 자리면 점선 초안, 자리 없이 빈 칸이면 그 자리 표시의 테두리
  const draftPlace = draft.destination?.kind === "slot" || draft.destination?.kind === "step" ? draft.destination : null;
  const draftSectionKey = getSectionKey(draftPlace);
  const draftSection = isComposedDoc && composedDoc && draftPlace && draftPlace.docId === composedDoc.target_doc_id ? (composedDoc.sections.find((section) => section.location_key === draftSectionKey) ?? null) : null;
  const draftPosition = draft.position && draftPlace && draft.position.placeId === getDestinationId(draftPlace) ? draft.position : null;
  // 다시 읽은 문서에서 그 자리의 문장이 사라졌으면 자리만 버린다 - 칸 초안으로 남는다(렌더 중 상태 맞추기)
  if (draftPosition && composedDoc && draftSectionKey !== null && draftPlace?.docId === composedDoc.target_doc_id && !isPositionLive(buildDropSections(composedDoc.sections, (unitId) => rowOfUnit.get(unitId)), draftSectionKey, draftPosition.after)) {
    setDraft({ position: null });
  }
  let newDraft: { anchorKey: string; side: "before" | "after"; lines: DraftLine[] } | null = null;
  let draftSlotKey: string | null = null;
  if (draftSection && draftPosition && draftSection.items.length > 0) {
    // 표·그림 Unit은 글 대신 그 종류 한 줄
    const blockLines: DraftLine[] = rowUnits.flatMap((unit) =>
      unit.kind === "table" ? [{ key: `b${unit.unit_id}`, lang: "neutral" as const, text: t("split.table") }] : unit.kind === "figure" ? [{ key: `b${unit.unit_id}`, lang: "neutral" as const, text: t("assign.newFigure") }] : [],
    );
    const anchor = draftPosition.after !== null ? { anchorKey: `t:${draftPosition.after}`, side: "after" as const } : { anchorKey: `t:${draftSection.items[0].target_id}`, side: "before" as const };
    newDraft = { ...anchor, lines: [...listDraftLines(slots, draft.texts), ...blockLines] };
  } else if (draftSection && draftSection.items.length === 0) draftSlotKey = draftSection.location_key;

  // --- 클릭 배치(MD 2 S3) - 엮은 문서의 자리 목록(끌기와 같은 place-spot-model)과 고른 줄로 본 답. 문서나 고른 줄이 바뀔 때만 다시 짓는다(긴 문서) ---
  const placeUnitKey = row?.unitIds.join(",") ?? "";
  const placeResolved = useMemo(() => {
    if (!composedDoc) return null;
    const keyOf = new Map(rows.flatMap((item) => item.unitIds.map((id) => [id, item.key] as const)));
    const sections = buildPlaceSections(composedDoc.sections, (unitId) => keyOf.get(unitId));
    const blocks = buildGapBlocks(sections);
    const unitIds = placeUnitKey === "" ? [] : placeUnitKey.split(",").map(Number);
    if (unitIds.length === 0) return { sections, blocks, heads: [], gaps: [] };
    // 칸 머리는 그 칸 첫 줄(없으면 빈 칸 자리 표시)의 키로 - New 칸이 칸 머리를 첫 줄 앞에 그린다
    const heads = composedDoc.sections.map((section) => ({
      rowKey: section.items.length > 0 ? `t:${section.items[0].target_id}` : `slot:${section.location_key}`,
      sectionKey: section.location_key,
      placement: resolvePlaceSpot(sections, { kind: "section", sectionKey: section.location_key }, unitIds),
    }));
    const gaps = listGapSpots(sections, blocks).map((gap) => ({ ...gap, placement: resolvePlaceSpot(sections, gap.spot, unitIds) }));
    return { sections, blocks, heads, gaps };
  }, [composedDoc, rows, placeUnitKey]);
  // 자리를 누를 수 있나 - 엮은 문서에 Old 줄을 고른 채 고칠 수 있을 때만(이미 쓴 문서는 지금처럼 문장 잇기만)
  const canPlaceClick = canEdit && mode === "old" && row !== null && isComposedDoc && composedDoc !== null;
  // 누른 자리 - 그 줄의 초안이 그 자리(보낼 곳 · 놓을 자리)인 동안만 칠한다. 다른 길로 고름을 바꾸면 저절로 풀린다
  const [spotPick, setSpotPick] = useState<{ rowKey: string; key: string; placeId: string; after: number | null | "none" } | null>(null);
  const pickedSpotKey = spotPick !== null && spotPick.rowKey === activeKey && draftPlace !== null && getDestinationId(draftPlace) === spotPick.placeId && (draftPosition ? draftPosition.after : "none") === spotPick.after ? spotPick.key : null;

  /** onlyHidden - 칸에 조금이라도 보이면 그대로 둔다(보던 자리를 지키는 편집 뒤). isFresh - 용지가 방금 다시 그려졌다(revealFarElement).
   *  pickRoom - 누른 박스(포인터 밑)라 옮기지 않고, 박스 상자(글 · 단추 줄 · 간 곳 줄)의 아래에 단추 줄 자리만 남긴다(revealPickRoom) */
  function scrollToUnit(unitId: number, onlyHidden = false, isFresh = false, pickRoom = false) {
    requestAnimationFrame(() => {
      if (pickRoom) {
        const box = document.querySelector<HTMLElement>(`[data-testid="assign-paper-piece-${unitId}"]`);
        if (box) revealPickRoom(box);
        return;
      }
      const id = findUnitElementId(unitId, (testId) => document.querySelector(`[data-testid="${testId}"]`) !== null);
      const target = id === null ? null : document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      if (target && !(onlyHidden && isElementInPane(target))) revealFarElement(target, isFresh);
    });
  }

  // 용지에서 끌어 고른 글자 범위 - 그 범위로 새 Unit을 만든다(전에는 쪼개기 화면에서만). 고른 문서에 묶여, 문서를 바꾸면 버려진다
  const [carvePick, setCarvePick] = useState<{ docId: number; blockId: number; start: number; end: number } | null>(null);
  // 글자를 고른 문서 - 왼쪽 용지(Old, 한 단으로 연 New)든 양 단의 New든 그 용지 위에 띠가 서고 그 문서로 보낸다(쪼개기 먼저 §8 4-3)
  const carveShape = carvePick === null ? null : findShapeOfDoc(shapes, carvePick.docId);
  const carve = carveShape !== null ? carvePick : null;
  const carveText = carve && carveShape ? (carveShape.view.blocks.find((block) => block.id === carve.blockId)?.text.slice(carve.start, carve.end) ?? "") : "";
  function clearCarve() {
    setCarvePick(null);
    window.getSelection()?.removeAllRanges();
  }

  /** Pair view를 켠다 - 용지의 도구(나눌 선·긁은 글자·떠 있는 메뉴)는 거둔다. 짝 고르는 중이면 그대로 둔다(띠가 KO 칸 위로 옮겨 간다) */
  function openPairView() {
    if (!oldView) return;
    cutLine.clear();
    clearCarve();
    setCtxMenu(null);
    stopPairRestore();
    pairScrollRef.current = document.querySelector<HTMLElement>('[data-pane="old"] .pane-body')?.scrollTop ?? 0;
    setPairViewDoc(oldView.document.id);
  }

  /** Pair view를 끈다 - 다시 그려진 Old 용지에서 고른 줄의 조각을 보이고, 고른 줄이 없으면 켜기 전 스크롤 자리로.
   *  unitId - 보일 조각(나누기는 나눌 문장). 끄는 길은 모두 여기를 지난다(단추·V·보기 단추·세로선 접기·New 칸으로 보내기·나누기). Old 자리로 뛰는 길(jumpToOld·다른 문서의 줄 고르기)은 그 길이 스크롤하니 상태만 끈다 */
  function closePairView(unitId: number | undefined = pickedBoxId ?? undefined) {
    setPairViewDoc(null);
    if (unitId !== undefined) {
      scrollToUnit(unitId, false, true);
      return;
    }
    // 다시 그려진 용지는 몇 프레임에 걸쳐 높이가 자란다(첫 프레임에 맞추면 그때의 끝에 걸린다, 잰 값) - 자리가 두 프레임 버틸 때까지(길어도 30프레임) 다시 맞춘다.
    // 한 단처럼 용지가 짧아져 그 자리까지 못 가면 끝까지
    // 되풀이는 다시 켜기·화면 떠나기·사람의 굴림·누름·글쇠에서 멈춘다 - 다시 켠 KO 칸도 같은 선택자에 걸려 용지의 자리를 받는다
    stopPairRestore();
    const top = pairScrollRef.current;
    let frames = 0;
    let held = 0;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const type of PAIR_RESTORE_STOPS) window.removeEventListener(type, stop, true);
      if (pairRestoreRef.current === stop) pairRestoreRef.current = null;
    };
    const restore = () => {
      const pane = document.querySelector<HTMLElement>('[data-pane="old"] .pane-body');
      if (pane) {
        const want = Math.min(top, pane.scrollHeight - pane.clientHeight);
        held = Math.abs(pane.scrollTop - want) <= 1 ? held + 1 : 0;
        if (held === 0) pane.scrollTop = want;
      }
      if (held < 2 && ++frames < 30) frame = requestAnimationFrame(restore);
      else stop();
    };
    for (const type of PAIR_RESTORE_STOPS) window.addEventListener(type, stop, { capture: true, passive: true });
    pairRestoreRef.current = stop;
    frame = requestAnimationFrame(restore);
  }
  function stopPairRestore() {
    pairRestoreRef.current?.();
  }
  useEffect(() => () => pairRestoreRef.current?.(), []);
  // Pair view 단추는 켜고 끌 때 다른 칸 머리의 다른 단추로 바뀐다(눌린 단추는 사라진다) - 단추로 바꿨으면 새로 보이는 단추로 포커스를 옮긴다
  const focusPairToggleRef = useRef(false);
  function togglePairViewByButton() {
    focusPairToggleRef.current = true;
    if (isPairView) closePairView();
    else openPairView();
  }
  useEffect(() => {
    if (!focusPairToggleRef.current) return;
    focusPairToggleRef.current = false;
    document.querySelector<HTMLElement>('[data-testid="assign-pair-view"]')?.focus({ preventScroll: true });
  }, [isPairView]);

  // Pair view 동안 고른 줄이 바뀌면 그 줄의 조각을 칸마다 화면 안으로(이미 보이면 움직이지 않는다) - 짝의 두 끝을 한 화면에 들이는 길이다
  const revealPairRow = useEffectEvent(() => {
    for (const unitId of row?.unitIds ?? []) {
      const el = document.querySelector<HTMLElement>(`[data-testid="assign-pair-piece-${unitId}"]`);
      if (el) revealFarElement(el);
    }
  });
  useEffect(() => {
    if (!isPairView || activeKey === null) return;
    const frame = requestAnimationFrame(() => revealPairRow());
    return () => cancelAnimationFrame(frame);
  }, [isPairView, activeKey]);
  // 떨어진 문장과 한/영 짝 맺기 - 메뉴에서 시작하면 다음에 누르는 문장이 짝이 된다(Esc로 거둔다). 문서를 바꾸면 버려진다.
  // 셋 이상이면 Shift+클릭으로 모으고(picked) 마지막 문장을 그냥 누르거나 줄의 단추로 맺는다
  const [pairFrom, setPairFrom] = useState<{ docId: number; unitId: number; picked: number[] } | null>(null);
  // ⇧J ⇧J · ⇧K ⇧K로 무장한 합치기 - 같은 글쇠를 한 번 더 누르면 실행한다. ref는 렌더 사이에 빠르게 이어 누른 글쇠가 보는 값이다
  const [mergeArm, setMergeArmState] = useState<MergeArm | null>(null);
  const mergeArmRef = useRef<MergeArm | null>(null);
  function setMergeArm(next: MergeArm | null) {
    mergeArmRef.current = next;
    setMergeArmState(next);
  }
  // 메뉴의 "참조 줄로 표시"로 번호 칸을 연 문장 - 제안도 확정도 없는 문장에 참조 카드를 띄운다
  const [refEntryId, setRefEntryId] = useState<number | null>(null);
  // 짝 고르기는 시작한 문서의 것이다 - 다른 쪽을 눌러도 이어진다
  const pairShape = pairFrom === null ? null : findShapeOfDoc(shapes, pairFrom.docId);
  const pairSource = pairFrom === null ? null : (pairShape?.model.units.get(pairFrom.unitId) ?? null);
  // 짝을 고르는 문서가 왼쪽 용지인가, 양 단의 New 용지인가 - 그 용지의 누르기만 짝이 된다
  const isLeftPairPick = pairSource !== null && pairShape === leftShape;
  const isRightPairPick = pairSource !== null && pairShape === rightShape;
  // 캡션 자리의 "용지에서 줄 고르기"(B10 8-a) - 다음에 누르는 Old 줄이 그 표·그림의 캡션이 된다(Esc로 거둔다). 문서를 바꾸면 버려진다
  const [captionPick, setCaptionPick] = useState<{ docId: number; bundleId: number } | null>(null);
  const captionShape = captionPick === null ? null : findShapeOfDoc(shapes, captionPick.docId);
  const captionPickBundle = captionPick === null ? null : (captionShape?.model.units.get(captionPick.bundleId) ?? null);

  /** 저절로 삭제된 줄의 블록(unitId null) 또는 그 줄 하나를 고른다 - 배정 줄 고름을 놓고 그 Old 문서를 연다. 결정 칸이 그 블록 칸(F12 G2 · G3)을 보인다 */
  function selectToc(docId: number, key: number, unitId: number | null, scroll = true) {
    setMode("old");
    setChecked(new Set());
    setCtxMenu(null);
    setCarvePick(null);
    setCutUnitId(null);
    setRefEntryId(null);
    setManualOldDoc(docId);
    setSoloDocId(null);
    pickOld({ kind: "toc", docId, key, unitId });
    if (scroll) requestAnimationFrame(() => document.querySelector(`[data-testid="assign-paper-noise-${key}"]`)?.scrollIntoView({ block: "nearest" }));
  }

  /** 줄을 고른다 - unitId를 주면 그 박스(누른 박스, 짝의 다른 구성원이어도 그것), 아니면 pickRowKey의 규칙. 고른 박스 id를 돌려준다 */
  function selectRow(key: string, scroll = true, unitId?: number): number | null {
    // 다른 박스를 고르면 편집 뒤 다시 받기를 기다리던 따라가기는 버려진다(모델의 pick) - 늦게 온 보기가 고름을 편집한 줄로 되돌리지 않게
    setCarvePick(null);
    const boxId = pickRowKey(key, unitId);
    setCtxMenu(null);
    if (key !== activeKey || hasSolo) {
      setCutUnitId(null);
      setRefEntryId(null);
    }
    if (scroll && boxId !== null) scrollToUnit(boxId);
    return boxId;
  }

  /** 양 단의 New 칸에서 그 문장의 줄을 화면에 들인다 */
  function revealNewUnit(unitId: number) {
    const targetId = written.find((item) => item.new_unit_id === unitId)?.target_id;
    const testId = targetId === undefined ? `assign-new-paper-piece-${unitId}` : `assign-new-${targetId}`;
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
      const frame = el?.closest(".pane-body")?.getBoundingClientRect();
      if (el) el.scrollIntoView({ block: frame ? pickRevealBlock(el.getBoundingClientRect().height, frame.height, "nearest") : "nearest" });
    });
  }

  /** New 칸의 그 문장을 고른다 - 원문의 Unit을 모르는 문장(원문 없이 만든 것)은 고르지 않는다 */
  function selectNewSentence(targetId: number): boolean {
    // 이동(연결 배지 · 출처 칩 · 출처 없는 New)은 New 여럿 고름을 푼다 - 남으면 단추 줄은 간 문장 아래인데 잇기 대상은 체크해 둔 박스들이다
    dropNewPicks();
    const item = writtenMap.get(targetId);
    const docId = item ? ((tobeData?.docs ?? []).find((doc) => doc.id === item.target_doc_id)?.document_id ?? null) : null;
    return selectNewUnit(docId, item?.new_unit_id ?? null);
  }

  /** New 문서의 그 박스(Unit)를 고른다 - Old 고름과 New 여럿 고름은 그대로다. 이을 New 문장이 없는 박스(제목 …)도 고른다. 여럿 고르기는 pressNewPicks */
  function selectNewUnit(docId: number | null, unitId: number | null): boolean {
    if (unitId === null || docId === null) return false;
    if (unitId !== newUnitId || !hasSolo) {
        setCtxMenu(null);
      setCarvePick(null);
      setCutUnitId(null);
      setRefEntryId(null);
    }
    pickNew(toggleNewPick(newPick, docId, unitId, false));
    return true;
  }

  /** 오른쪽 칸의 "Old n 고름 · 결정 보기" - 골라 둔 Old 박스를 다시 마지막에 누른 것으로 */
  function showKeptOld() {
    if (oldPick.kind === "unit") pickOld(oldPick);
  }

  /** 출처 없는 New 거르기로 들어간다 - 첫 문장을 New 고름으로(Old 고름은 그대로) */
  function enterUnsourced() {
    setMode("unsourced");
    const first = unsourced.find((item) => item.target_id === selNew) ?? unsourced[0];
    if (first) selectNewSentence(first.target_id);
  }

  /**
   * 양 단 New 용지의 박스를 우클릭(또는 단추 줄 ⋯의 손질) - 그 박스를 고르고 한 단으로 연 New와 같은 메뉴를 연다(Old 고름은 그대로).
   * 문장 · 표 칸 · 표 머리 · 제목 모두 - 구역은 같은 단위의 같은 답이다(lib/menu-section-model). caret은 누른 글자 자리("Split here")
   */
  function openNewCtxMenu(unitId: number, click: { x: number; y: number } | null, caret: { blockId: number; offset: number } | null): boolean {
    const anchor = document.querySelector<HTMLElement>(`[data-pane="new"] [data-strip-unit="${unitId}"]`);
    if (!canEdit || mode !== "old" || !anchor || isBoxLocked(unitId) || !selectNewUnit(newDocFile, unitId)) return false;
    menuSeq.current += 1;
    setCtxMenu({ seq: menuSeq.current, unitId, boxId: null, rowKey: SOLO_ROW_KEY, anchor, click, caret, keepsBar: keepsPickBar(unitId) });
    return true;
  }

  /** New 칸에 그 문서를 연다 - 고른 New 문장이 다른 문서의 것이면 놓는다(오른쪽 칸이 보이지 않는 문장을 가리키지 않게) */
  function showNewDoc(docId: number) {
    setManualNewDoc({ key: toggleKey, docId });
    const fileId = (tobeData?.docs ?? []).find((doc) => doc.id === docId)?.document_id ?? null;
    if (newPick.kind !== "none" && newPick.docId !== fileId) focusCtl.clear("new");
  }

  /** 이미 쓴 New 문서를 한 단으로 연다 - 그 문서의 원문을 넓게 보인다(두 쪽의 고름은 그대로) */
  function openSolo(docId: number) {
    setMode("old");
    setChecked(new Set());
    setCtxMenu(null);
    setCarvePick(null);
    setCutUnitId(null);
    setRefEntryId(null);
    setPairFrom(null);
    setSoloDocId(docId);
    if (!view.single) changeView({ single: true });
  }

  /** 용지의 그 문장으로 간다 - Old 문서면 그 줄을, New 문서면 그 문장을 고른다 */
  function goToUnit(unitId: number) {
    const key = rowOfUnit.get(unitId);
    if (key !== undefined) {
      selectRow(key, true, unitId);
      return;
    }
    if (!selectNewUnit(newDocFile, unitId)) return;
    if (isSolo) scrollToUnit(unitId);
    else revealNewUnit(unitId);
  }

  /** J/K가 밟을 양 단 New 용지 단위인가 - 그 용지가 보는 탭(NewPaper가 data-tab에 적는다)이 표 탭이면 표만, 아니면 접힌 표를 건너뛴다 */
  function isNewTableStep(unitId: number): boolean {
    const newTab = document.querySelector<HTMLElement>('[data-testid="assign-new"][data-tab]')?.dataset.tab;
    return newModel === null || isTableWalkUnit(newModel.tableBlocks, newModel.units, newTableFold.folded, newTab === "tables", unitId);
  }

  function moveRow(step: 1 | -1) {
    if (hasSolo) {
      // 줄이 없는 문서 - 용지 순서로 다음(앞) 박스(제목 포함), 짝은 한 묶음으로, 저절로 삭제된 블록은 한 자리로 건너뛴다
      const held = new Set(soloUnits.map((unit) => unit.id));
      const order = listNewWalk();
      const from = soloUnits.length === 0 ? (step === 1 ? -1 : order.length) : order.indexOf(step === 1 ? soloUnits[soloUnits.length - 1].id : soloUnits[0].id);
      for (let at = from + step; at >= 0 && at < order.length; at += step) {
        if (held.has(order[at])) continue;
        goToUnit(order[at]);
        // ⇧G 범위 고르기 중이면 기준점부터 간 박스까지(F3-R10)
        if (keyRange?.side === "new") setNewPicks((prev) => (prev.docId === null ? prev : pressNewPick(prev, order[at], "range", { docId: prev.docId, active: null, order })));
        return;
      }
      return;
    }
    // ⇧G 범위 고르기 동안은 블록을 건너뛴다 - 블록에 서면(selectToc) 고른 줄이 모두 풀린다
    const walk = listKeyWalk(listWalkKeys(), keyRange?.side === "old", (key) => readTocNavKey(key) !== null);
    const current = noisePick !== null ? toTocNavKey(noisePick.block.key) : isPairView ? activeKey : pickScope !== null ? toUnitNavKey(readNavUnit(pickScope)) : null;
    const next = stepInList(navKeys, walk, current, step);
    const tocKey = next === null ? null : readTocNavKey(next);
    const block = tocKey === null ? undefined : tocBlocks.find((item) => item.key === tocKey);
    const nextUnit = next === null ? null : readUnitNavKey(next);
    const nextRow = nextUnit === null ? next : (rowOfUnit.get(nextUnit) ?? null);
    if (block) selectToc(block.docId, block.key, null);
    else if (nextRow !== null && tocKey === null) {
      const boxId = selectRow(nextRow, true, nextUnit ?? undefined);
      // ⇧G 범위 고르기 중이면 기준점부터 간 박스까지 - 되돌아가면 줄어든다(F3-R10)
      if (keyRange?.side === "old") {
        applyOldPicks(stepOldKeyRange({ ...oldPickMeta, checked }, nextRow, boxId, { order: listRangeOrder(), isSettled: isSettledRow }));
        setLastOldPress(boxId);
      }
    }
  }

  /** New 용지에서 J/K가 밟는 박스 차례 - 한 단으로 연 New는 왼쪽 용지(지금 탭), 양 단은 New 칸. 짝은 박스마다, 저절로 삭제된 블록은 첫 자리 하나. Shift 범위 · ⇧G 범위도 이 차례다 */
  function listNewWalk(): number[] {
    const newShape = shapeOf("new");
    const blockRest = new Set(listNoiseBlocks(newShape?.view.units ?? []).flatMap((block) => block.unitIds.filter((id) => id !== block.key)));
    const order = isSolo ? (paperTabs?.order ?? []).filter((id) => isInPart(id) && isTableStep(id)) : (newTabs?.order ?? []).filter(isNewTableStep);
    return order.filter((id) => !blockRest.has(id));
  }

  /** 줄 이동(J/K)이 밟는 자리 - 지금 거르기 · 탭에서 보이는 박스(와 목차 블록)를 화면 차례로. Shift 범위 고르기도 이 차례를 밟는다(F3-R1) */
  function listWalkKeys(): string[] {
    // 목차 블록도 한 자리로 밟는다(All에서만 - 다른 필터는 상태로 거른 줄 목록이다). 남은 수·필터 수에는 들지 않는다.
    // 평소는 박스 하나씩(떨어진 짝도 제 자리에서), Pair view는 줄 하나씩 - 거르기는 박스의 줄로 본다(설계 D3)
    const listed = new Set(listKeys);
    const isListed = (key: string) => {
      if (readTocNavKey(key) !== null) return filter === "all";
      const unitId = readUnitNavKey(key);
      return listed.has(unitId === null ? key : (rowOfUnit.get(unitId) ?? ""));
    };
    // 그림 탭에서는 그림 카드 차례만, 다른 탭에서는 그림 카드를 건너뛴다(시안 2 D3)
    const isFigureWalk = (key: string) => {
      const unitId = readUnitNavKey(key) ?? rowMap.get(key)?.unitIds[0] ?? null;
      return (unitId !== null && figureTabIds.has(unitId)) === (activePart === "figures");
    };
    // 표 탭에서는 그 문서의 표 차례만, 다른 탭에서는 접힌 표를 건너뛴다(11-23 명세 E2)
    const isTableWalk = (key: string) => {
      const unitId = readUnitNavKey(key) ?? rowMap.get(key)?.unitIds[0] ?? null;
      return unitId === null ? activePart !== "tables" : isTableStep(unitId);
    };
    return navKeys.filter((key) => isListed(key) && isFigureWalk(key) && isTableWalk(key));
  }

  // --- Old 문장 고치기(우클릭 메뉴·두 번 누르기) - Split의 편집을 그대로 부른다. 판단이 없는 문장만(모델이 막는다) ---
  /** 단위(칸 문장이면 묶인 표)의 줄 키 */
  function findRowKey(unitId: number): string | undefined {
    return readRowKeyOf(unitId, rowOfUnit, groupOf) ?? undefined;
  }

  /** 그 단위를 누르면 고를 것 - 그 줄의 박스, 묶인 칸 문장이면 칸 그대로(줄은 표, C1-R3), 캡션이면 그 묶음 */
  function findBoxId(key: string, unitId: number): number | undefined {
    const pick = resolvePickUnit(unitId, viewUnitMap);
    return readRowKeyOf(pick, rowOfUnit, groupOf) === key ? pick : undefined;
  }

  /** 처리 중인 박스인가 - 누른 Unit이나 그 묶음(칸 문장 · 캡션의 표 · 그림)이 잠겼으면 고르기 · 메뉴 · 나눌 선 · 끌기를 받지 않는다(설계 D4) */
  function isBoxLocked(unitId: number): boolean {
    const groupId = findShapeUnit(shapes, unitId)?.unit.group_unit_id ?? null;
    return focusCtl.isUnitLocked(unitId) || (groupId !== null && focusCtl.isUnitLocked(groupId));
  }

  function isUnitDecided(unit: { id: number; group_unit_id: number | null }): boolean {
    const decided = unitMap.get(unit.group_unit_id ?? unit.id);
    return decided !== undefined && (decided.status !== "unassigned" || decided.decision.disposition !== "unassigned");
  }

  function hasUnitDraft(unit: { id: number }): boolean {
    const key = findRowKey(unit.id);
    const pending = key ? drafts[key] : undefined;
    return pending !== undefined && hasDraftChange(pending);
  }

  const ctxFound = ctxMenu ? findShapeUnit(shapes, ctxMenu.unitId) : null;
  const ctxTarget = ctxFound?.unit ?? null;
  // 우클릭한 것이 든 표 단위 - 칸 문장이면 묶인 표, 표를 직접 눌렀으면 그 단위
  /** 그 단위가 든 표 단위 - 칸 문장이면 묶인 표, 표면 그 단위 */
  function findTableOf(shape: DocShape | null, target: ViewUnit | null): ViewUnit | null {
    if (!target || !shape) return null;
    const holder = target.kind === "table" ? target : target.group_unit_id !== null ? (shape.model.units.get(target.group_unit_id) ?? null) : null;
    return holder !== null && holder.kind === "table" ? holder : null;
  }

  /** 그 단위가 속한 묶음(표·그림) - 묶음이면 그 단위, 칸 문장·캡션이면 묶인 묶음, 아니면 null */
  function findBundleOf(shape: DocShape, unit: ViewUnit): ViewUnit | null {
    if (isBundleKind(unit.kind)) return unit;
    const holder = unit.group_unit_id !== null ? shape.model.units.get(unit.group_unit_id) : undefined;
    return holder && isBundleKind(holder.kind) ? holder : null;
  }

  /** 묶음에 이미 있는 캡션의 언어 */
  function listCaptionLangs(shape: DocShape, bundle: ViewUnit): string[] {
    return [...shape.model.units.values()].filter((unit) => unit.kind === "caption" && unit.group_unit_id === bundle.id).map((unit) => unit.lang);
  }

  /** 옛 이행(0020)이 그림 블록 위에 둔 캡션인가 - 떼면 그림 글이 문장이 되어 서버가 막는다(caption_in_figure_block) */
  function isFixedCaption(shape: DocShape | null, unit: ViewUnit): boolean {
    if (unit.kind !== "caption" || !shape) return false;
    const figureBlocks = new Set(shape.view.blocks.filter((block) => block.kind === "figure").map((block) => block.id));
    return unit.spans.some(([blockId]) => figureBlocks.has(blockId));
  }

  /** 용지 순서로 바로 앞·뒤 단위 - 묶음은 칸 문장·캡션까지 한 덩어리로 보고 그 앞·뒤(캡션으로 붙일 글을 찾는 자리) */
  function findNeighbors(shape: DocShape, target: ViewUnit): { prev: ViewUnit | null; next: ViewUnit | null } {
    const { order } = shape.tabs;
    const isBundle = isBundleKind(target.kind);
    const inside = order.flatMap((id, index) => {
      const unit = shape.model.units.get(id);
      return unit && (id === target.id || (isBundle && unit.group_unit_id === target.id)) ? [index] : [];
    });
    if (inside.length === 0) return { prev: null, next: null };
    return { prev: shape.model.units.get(order[Math.min(...inside) - 1]) ?? null, next: shape.model.units.get(order[Math.max(...inside) + 1]) ?? null };
  }

  // 캡션 자리의 블록 자리(문단 · 표 · 그림 하나가 한 자리) - 캡션 후보와 우클릭 "캡션으로 쓰기"를 가까운 순으로 늘어놓는다(서버 caption_slot.py와 같다).
  // 우클릭 메뉴 · 다듬기 줄(buildUnitMenu)이 그리는 중에 읽어 그보다 먼저 둔다
  const slotPlaces = useMemo(() => (shapeView ? buildBlockPlaces(shapeView.blocks, shapeView.tables) : null), [shapeView]);
  /** 그 단위에 할 수 있는 일과 못 하는 까닭 - 우클릭 메뉴와 오른쪽 칸의 다듬기 줄이 같은 답을 쓴다 */
  function buildUnitMenu(shape: DocShape | null, target: ViewUnit): AssignMenuGroups | null {
    if (!shape) return null;
    const { prev, next } = findNeighbors(shape, target);
    const { view, model } = shape;
    const places = view === shapeView ? slotPlaces : null;
    return buildAssignMenu({
      target,
      prev,
      next,
      captionHolders: isCaptionableText(target) ? listCaptionHolders(target, model.units, places ?? buildBlockPlaces(view.blocks, view.tables)) : [],
      listCaptionLangs: (bundle) => listCaptionLangs(shape, bundle),
      isFixedCaption: (unit) => isFixedCaption(shape, unit),
      captionBundle: target.kind === "caption" ? findBundleOf(shape, target) : null,
      canStartBody: view.blocks.find((block) => block.id === target.block_id)?.part === "body",
      canHideSection: canHideSection(target, view.blocks.find((block) => block.id === target.block_id)?.part, view.document.side),
      canFollowChildren: view.document.side === "old" && isSectionOpener(target),
      readOnly: !canEdit,
      rowStatus: row?.status ?? "unassigned",
      isDeleted: isRowDeleted,
      isLegacyMove: legacyMove !== null,
      isDecided: isUnitDecided,
      hasDraft: hasUnitDraft,
      canSplit: findNearestCut(target, Math.floor(target.text.length / 2)) !== null,
      table: findTableOf(shape, target),
      pairMembers: listPairMembers(shape, target),
    });
  }
  /** 그 단위가 든 짝의 구성원(그 단위 포함) - 짝이 아니면 빈 목록 */
  function listPairMembers(shape: DocShape | null, target: ViewUnit): ViewUnit[] {
    if (target.pair_id === null || !shape) return [];
    return [...shape.model.units.values()].filter((unit) => unit.pair_id === target.pair_id);
  }
  const ctxGroups = ctxFound ? buildUnitMenu(ctxFound.shape, ctxFound.unit) : null;
  // 우클릭 메뉴의 구역(C2) - 표 칸이면 이 칸 위 · 이 표 아래, 벗긴 표의 줄이면 이 칸 아래 다시 표로 · AI 순서, 그 밖은 지금 두 묶음
  const ctxTable = findTableOf(ctxFound?.shape ?? null, ctxTarget);
  const ctxUnwrapped = ctxFound && ctxTarget && ctxTarget.kind === "cell_sentence" && ctxTarget.group_unit_id === null && ctxTarget.table_id !== null ? (ctxFound.shape.model.unwrapped.get(ctxTarget.table_id) ?? null) : null;
  const ctxPlace: MenuPlace = ctxFound && ctxTarget ? readMenuPlace(ctxTarget, ctxTable, ctxUnwrapped, new Map(ctxFound.shape.view.blocks.map((block) => [block.id, block])), ctxFound.shape.model.tables, t) : { kind: "text" };
  // 칠은 문서 쪽이 아니라 그린 용지로 - 한 단에서 연 New 문서도 왼쪽 용지(data-pane="old")에 그려진다
  const ctxSide: "old" | "new" = ctxFound?.shape === rightShape ? "new" : "old";
  // New 문서의 단위에는 보낼 곳이 없다 - 고치기 묶음만(양 단 · 한 단 어느 용지든 같은 구역)
  const ctxSections: MenuSection[] | null = ctxGroups && ctxFound
    ? buildMenuSections(ctxGroups, ctxPlace, ctxUnwrapped === null ? [] : buildUnwrappedTableItems({ readOnly: !canEdit, hasDraft: hasUnitDraft(ctxFound.unit), orderReasonKey: readOrderReasonOf(ctxFound.shape, ctxUnwrapped.id) }), ctxFound.shape.side)
    : null;
  /** 메뉴 항목이 닿는 칸 - 올리거나 포커스할 때만 읽는다 */
  function readCtxReach(item: Parameters<typeof readMenuReach>[0]): MenuReach {
    if (!ctxFound || !ctxTarget) return { change: [], touch: [], around: [] };
    const { shape: target, unit } = ctxFound;
    const { prev, next } = findNeighbors(target, unit);
    const tableUnitIds = ctxPlace.kind === "unwrapped" ? [...target.model.unwrapLines].filter(([, tableId]) => tableId === unit.table_id).map(([id]) => id) : ctxTable ? [ctxTable.id] : [];
    const rowUnitIds = target.side === "old" && ctxMenu ? (rowMap.get(ctxMenu.rowKey)?.unitIds ?? [unit.id]) : [unit.id];
    return readMenuReach(item, { target: unit, prev, next, rowUnitIds, pairIds: listPairMembers(target, unit).map((member) => member.id), place: ctxPlace, tableUnitIds });
  }
  // 고른 줄의 문장에 걸린 AI 나누기 제안 - 저장 전 고름이 있으면 다른 문장 고치기처럼 적용을 잠근다(배정이 있으면 적용할 때 묻는다)
  const oldRowUnits = (row?.unitIds ?? []).map((id) => paperModel?.units.get(id)).filter((unit): unit is ViewUnit => unit !== undefined);
  const rowViewUnits = hasSolo ? soloUnits : oldRowUnits;
  const rowSplitUnit: ViewUnit | null = rowViewUnits.find((unit) => splitByUnit.has(unit.id)) ?? null;
  const rowSplit = rowSplitUnit ? (splitByUnit.get(rowSplitUnit.id) ?? null) : null;
  const splitBlocked = rowSplitUnit !== null && hasUnitDraft(rowSplitUnit) ? t("assign.ctx.why.unsaved") : null;
  // 고른 줄의 참조 줄(REF) - 확인이 남은 제안이 먼저다. 제안이 남은 줄은 번호를 확인하거나 물려야 Confirm이 켜진다(이미 확정한 줄은 막지 않는다)
  const rowRefUnit = pickRefUnit(rowViewUnits) ?? rowViewUnits.find((unit) => unit.id === refEntryId) ?? null;
  // 저장 전 고름이 있어도 번호 확인은 된다 - 보낼 곳을 먼저 고른 사람이 확인 때문에 고름을 버리지 않게(단위가 바뀌지 않는 편집이다)
  const refBlocked = rowRefUnit !== null && isUnitDecided(rowRefUnit) ? t("assign.ctx.why.assigned") : null;
  const isRefGate = row !== null && row.status !== "confirmed" && oldRowUnits.some(isRefPending);
  // 새 문서 자리로 보내는 표·그림에 캡션이 없으면 Confirm이 꺼진다(명세 §3.4) - 캡션은 Edit and confirm에서 써 넣는다
  const isCaptionGateFor = (target: Destination | null) => row !== null && paperModel !== null && oldView?.document.id === row.documentId && isCaptionGate(row, target, paperModel.units, draft, groupData);
  const isCaptionGateOn = isCaptionGateFor(destination);
  // Confirm을 막는 까닭 - 결정 칸 단추의 툴팁과 확정(↵)이 같은 답을 쓴다
  const confirmBlockKey = readConfirmBlockKey({ isRefGate, isCaptionGate: isCaptionGateOn, isHiddenPlace: hiddenPlace !== null, isLegacyMove: legacyMove !== null });
  // 오른쪽 칸 1번(다듬기) - 고른 줄의 문장마다 할 수 있는 일. 우클릭 메뉴와 같은 답이다. 고칠 수 없는 사람에게는 줄을 보이지 않는다
  // 표·그림 줄이면 그 묶음의 캡션도 문장처럼 한 줄씩(언어 세 칸·자르기·캡션 떼기) - 용지 순서대로(캡션이 위면 위에)
  const rowBundleSpan = new Set(rowViewUnits.filter((unit) => isBundleKind(unit.kind)).map((unit) => unit.id));
  const rowCaptionUnits = hasSolo || rowBundleSpan.size === 0 ? [] : [...(paperModel?.units.values() ?? [])].filter((unit) => unit.kind === "caption" && unit.group_unit_id !== null && rowBundleSpan.has(unit.group_unit_id));
  const shapeOrder = shapeTabs?.order ?? [];
  const shapeUnits = rowCaptionUnits.length === 0 ? rowViewUnits : [...rowViewUnits, ...rowCaptionUnits].sort((a, b) => shapeOrder.indexOf(a.id) - shapeOrder.indexOf(b.id));
  // 고른 줄의 글(캡션 포함)이 가리키는 표·그림 - 단위마다의 참조를 한 카드에. 다시 이을 후보는 같은 문서의 표·그림 묶음
  const rowCaptionRefs: CaptionRefEntry[] = shapeUnits.flatMap((unit) => unit.caption_refs.map((ref) => ({ ref, from: unit })));
  const refCandidates = rowCaptionRefs.length > 0 && shapeModel !== null ? [...listRefCandidates("table", shapeModel.units), ...listRefCandidates("figure", shapeModel.units)] : [];
  // 표·그림의 캡션은 다듬기 줄 대신 아래 캡션 자리(F7)가 칩으로 보인다 - 캡션의 언어 바꾸기는 우클릭 메뉴에 남는다
  // 누른 박스가 맨 앞(설계 D3) - 나머지는 짝 카드 안 순서(바꾼 적 없으면 문서 순서, lib/pair-order-model). 합치기(switchShapeMode)는 서버가 원문 범위 순서로 잇는다.
  // 아직 표인 표의 칸을 골랐으면 그 칸이 맨 앞이고 표 줄이 아래에 남는다(C1-R3) - 표 벗기기는 표 줄에만
  const shapeFirstId = hasSolo ? (soloUnit?.id ?? null) : pickedId;
  const shapeCardUnits = orderPairCard(rowViewUnits);
  // 오른쪽 칸이 New 쪽이면 Old 고름(pickScope)이 아니라 누른 New 박스로 줄 세운다
  const shapeScope = pickShapeScope(pickScope, shapeFirstId, hasSolo);
  const shapeCell = shapeScope.group?.kind === "table" && shapeScope.unitId !== shapeScope.boxId ? (shapeModel?.units.get(shapeScope.unitId) ?? null) : null;
  const shapeTargets = buildShapeTargets(shapeScope, shapeCardUnits, shapeCell);
  const shapeLines: ShapeLine[] = canEdit && mode === "old" ? shapeTargets.flatMap(({ unit, hidden }) => { const menu = buildUnitMenu(shape, unit); return menu ? [{ unit, items: menu.edit.filter((item) => !hidden.has(item.action)) }] : []; }) : [];
  const slotCellTables = useMemo(() => new Map((shapeView?.blocks ?? []).filter((block) => block.kind === "table_cell").map((block) => [block.id, block.table_id])), [shapeView]);
  // 고른 줄이 한/영 짝이거나 합친 한 문장이면 둘 사이를 바꾸는 전환을 다듬기에 둔다
  const shapeMode = shapeLines.length > 0 ? planShapeMode(rowViewUnits, shapeTabs?.order ?? [], hasUnitDraft) : null;
  // 고른 줄이 제목에서 바꾼 문장이면 다듬기 맨 아래 [제목으로 되돌리기] - 짝이면 두 조항 줄을 함께(F12 D2)
  const headingBackIds = shapeLines.length > 0 ? listHeadingBackUnits(rowViewUnits) : [];
  const headingBack = headingBackIds.length > 0 ? { reasonKey: rowViewUnits.some(hasUnitDraft) ? "assign.ctx.why.unsaved" : null, onBack: () => revertHeadings(shape, headingBackIds) } : null;
  // 고른 줄이 벗긴 표의 줄이면 다듬기 맨 아래 [↺ 다시 표로] - 용지 묶음 머리 단추와 같은 일(F12 A3). 띠 표는 벗긴 표 목록에 없어 아래 [표로 되돌리기]만 선다
  const rewrapTableId = shapeLines.length > 0 && shapeModel ? getUnitUnwrapTable(rowViewUnits, shapeModel.unwrapped) : null;
  const rewrap = rewrapTableId !== null ? { reasonKey: rowViewUnits.some(hasUnitDraft) ? "assign.ctx.why.unsaved" : null, onBack: () => rewrapTable(shape, rewrapTableId) } : null;
  // 고른 줄이 띠 표 제목 줄이면 다듬기 맨 아래 [표로 되돌리기] - 그 띠 표를 표 한 줄로(F4 · F12 G5, 한 편집이라 Ctrl+Z로 다시 제목 줄)
  const bandUnit = shapeLines.length > 0 ? (rowViewUnits.find(isBandHeading) ?? null) : null;
  const bandTableId = bandUnit?.table_id ?? null;
  // 띠 표는 표 머리가 없다 - 처리 중 알약은 그 제목 줄에
  const bandBack = bandUnit !== null && bandTableId !== null
    ? { reasonKey: rowViewUnits.some(hasUnitDraft) ? "assign.ctx.why.unsaved" : null, onBack: () => runUnitEdit(shape, { type: "set_layout_table", table_id: bandTableId, is_layout: false }, t("assign.band.didTable"), null, false, null, { at: "box", unitId: bandUnit.id }) }
    : null;
  const stepBase = shapeLines.length > 0 ? 1 : 0;
  const refPendingIds = (shapeTabs?.order ?? []).filter((id) => isRefPending(shapeModel?.units.get(id)) && (hasSolo || rowOfUnit.has(id)));
  // 문서 대시보드의 Bundle 전체 칸 - 위쪽 수(지금 연 문서)와 달리 모든 Old 문서를 센다
  const bundleRefPending = countRefPending(viewList ?? [], rowOfUnit);
  // 캡션이 필요한 표·그림의 줄 - 머리 줄의 Caption needed와 같은 규칙(lib/caption-model). 위쪽 줄에 남은 수, 누르면 다음 줄
  // 캡션이 필요 없는 묶음(이미 쓴 New 문서를 혼자 연 동안의 그 문서 단위, 그 문서에 이은 묶음) - 위쪽 줄 수와 머리 줄이 같은 판단을 쓴다
  const isLinkedToWritten = useMemo(() => makeIsLinkedToWritten(new Set(isSolo ? (soloView?.units.map((unit) => unit.id) ?? []) : []), linkedTargets), [isSolo, soloView, linkedTargets]);
  const captionPendingKeys = useMemo(() => listCaptionPendingRowKeys(rows, unitMap, isLinkedToWritten), [rows, unitMap, isLinkedToWritten]);
  // Old 칸 문서 대시보드의 수 - 배정 줄이 없는 문서(혼자 연 이미 쓴 New 문서)는 내려받기만 보인다
  const dashDocId = oldView?.document.id ?? null;
  const docDashboard = useMemo(() => {
    if (dashDocId === null || isSolo) return null;
    const codes = new Map<number, string>([...written.map((item): [number, string] => [item.target_doc_id, item.doc_code]), ...(tobeData?.docs ?? []).map((doc): [number, string] => [doc.id, doc.code])]);
    return buildDocDashboard(rows, dashDocId, unitMap, (id) => codes.get(id) ?? "", [...(suggestions.data ?? []), ...(matchSuggestions.data ?? [])]);
  }, [dashDocId, isSolo, rows, unitMap, written, tobeData, suggestions.data, matchSuggestions.data]);
  // 그 줄의 번호에 대한 EQUIS 표시와 새 문장에 쓸 제안 - 참조 카드와 결정 칸의 새 문장이 같은 답을 쓴다. 조회가 도는 동안은 조금 뒤 다시 읽는다
  const rowRefMark = rowRefUnit?.ref ?? null;
  // 묶음 · 후보와 같다 - 처리 중인 일이 그 Unit을 은퇴시켰을 수 있는 동안과 그 문서를 다시 받는 동안은 묻지 않는다(404)
  const isRefSettled = rowRefUnit === null || shapeView === null || (!docViews.isReloading(shapeView.document.id) && !focusCtl.isUnitUnsettled(shapeView.document.id, rowRefUnit.id));
  const refDetail = useLoaded<UnitRefDetail | null>(
    () => (rowRefUnit !== null && rowRefMark !== null && shapeView !== null ? (isRefSettled ? getUnitRef(bundleId, shapeView.document.id, rowRefUnit.id) : new Promise<never>(() => undefined)) : Promise.resolve(null)),
    `${shapeView?.document.id ?? ""}:${rowRefUnit?.id ?? ""}:${rowRefMark?.state ?? ""}:${rowRefMark?.number ?? ""}${isRefSettled ? "" : ":wait"}`,
  );
  // 앞서 고른 줄의 답이 남아 있을 수 있다 - 이 줄의 이 번호에 대한 답만 쓴다
  const refInfo = !refDetail.isLoading && rowRefMark !== null && refDetail.data?.number === rowRefMark.number ? refDetail.data : null;
  useEquisPolling(refInfo?.equis?.refreshing === true, refDetail.reload);
  // 메뉴를 연 뒤 편집으로 그 문장이 사라졌으면 닫는다(렌더 중 상태 맞추기)
  if (ctxMenu !== null && shape !== null && ctxTarget === null) setCtxMenu(null);

  /**
   * 메뉴를 여는 박스에 단추 줄이 이미 펼쳐져 있으면 메뉴가 떠 있는 동안에도 둔다(⋯의 그 밖의 손질은 늘 이 경우).
   * 다른 박스를 우클릭했으면 그 박스의 줄은 메뉴를 닫을 때까지 접어 둔다 - 메뉴는 연 순간의 박스 아래에 서는데, 그 뒤 펼쳐지는 줄이 박스를 늘려 메뉴 밑으로 들어간다
   */
  function keepsPickBar(unitId: number): boolean {
    return pickBar.at !== null && pickBar.at.unitId === unitId;
  }

  /** 우클릭(또는 메뉴 글쇠) - 그 문장의 줄을 고르고 줄 상자 옆에 메뉴를 연다 */
  function openCtxMenu(unitId: number, click: { x: number; y: number } | null, caret: { blockId: number; offset: number } | null) {
    if (mode !== "old" || isBoxLocked(unitId)) return;
    const key = isSolo ? SOLO_ROW_KEY : findRowKey(unitId);
    // 접힌 삭제 줄은 조각이 없다 - 그 줄을 닻으로 열고, 고르면 펼쳐지니 메뉴는 잴 때 펼친 박스(readCover)를 피해 선다
    const anchor =
      document.querySelector<HTMLElement>(`[data-testid="assign-paper-piece-${unitId}"]`) ??
      document.querySelector<HTMLElement>(`[data-testid="assign-paper-unit-${unitId}"]`) ??
      document.querySelector<HTMLElement>(`[data-testid="assign-paper-deleted-u${unitId}"]`);
    if (!key || !anchor) return;
    // 누른 것이 든 박스(칸 문장 · 캡션이면 그 묶음) - 짝의 다른 구성원을 눌렀으면 그 박스로 옮겨 고른다
    const boxId = isSolo ? null : (findBoxId(key, unitId) ?? null);
    const keepsBar = keepsPickBar(unitId);
    let picked = pickedId;
    if (isSolo) selectNewUnit(soloDocId, unitId);
    else if (key !== activeKey || hasSolo || (boxId !== null && boxId !== pickedId)) picked = selectRow(key, false, boxId ?? undefined);
    setChecked(new Set());
    menuSeq.current += 1;
    setCtxMenu({ seq: menuSeq.current, unitId, boxId: isSolo ? null : picked, rowKey: key, anchor, click, caret, keepsBar });
  }

  /**
   * 장벽의 다시 받기(설계 D2) - 고친 문서의 보기와 그 줄만 곧바로 받아 놓고(따라가기가 이것을 기다린다), 나머지 목록은 큐가 빌 때 한 번.
   * ready - 이미 받아 둔 그 문서(같은 문서를 두 번 받지 않는다). Old 문서가 아닌 문서(한 단으로 연 New 문서)는 그 보기를 다시 받는다
   */
  async function placeReload(ask: ReloadAsk, ctx: SendContext, ready: DocBatch | null = null) {
    const { views, rest } = splitReload(ask);
    requestReload(rest);
    if (views.solo) {
      setSoloKey((key) => key + 1);
      ctx.waitSolo();
    }
    // 되돌리기가 먼저 나갔으면 놓지 않는다 - 그 되돌리기가 모두 다시 받는다
    if (ready !== null) docViews.apply(ready);
    else if (isDocReload(views) && !(await docViews.reload({ docs: views.docs, units: views.units }, ctx.isCurrent))) ctx.loseViews();
  }

  /** 장벽이 아닌 편집의 다시 받기(번호 · 순서) - 모두 큐가 빌 때. 장벽이면 placeReload */
  async function reloadAfter(ask: ReloadAsk, ctx: SendContext, isWaited: boolean) {
    if (isWaited) await placeReload(ask, ctx);
    else requestReload(ask);
  }

  /** 편집 한 번 - 끝나면 원문 보기·단위를 다시 받고 followId(없으면 새로 생긴 첫 단위)의 줄을 고른다. confirm은 묻지 않고 하는 모양 전환만 켠다(되묻기의 답은 큐가 켠다) */
  /** thenLang - 참조 줄을 푼 뒤 그 문장을 이 언어로(Shape 언어 세 칸에서 참조 줄의 KO·EN). place - 알약 자리(없으면 편집이 가리키는 곳, 틈의 붙이기는 그 틈) */
  function runUnitEdit(shape: DocShape | null, op: EditOp, okText: EditToast, followId: number | null, confirm = false, thenLang: "ko" | "en" | null = null, place: PendingPlace | null = null, afterOk?: () => Promise<void>) {
    if (!shape) return;
    commands.enqueue(buildEditCommand(shape.view, op, okText, followId, confirm, thenLang, place, afterOk));
  }

  function buildEditCommand(view: DocumentView, op: EditOp, okText: EditToast, followId: number | null, confirm = false, thenLang: "ko" | "en" | null = null, place: PendingPlace | null = null, afterOk?: () => Promise<void>): Extract<WriteCommand, { kind: "edit" }> {
    // 표 바꾸기는 그 표의 Unit 전부를 잡는다(벗기면 표 단위가 은퇴하고 칸 문장이 풀린다) - 표 여럿은 표마다 모은다
    const tableIds = op.type === "set_layout_table" ? [op.table_id] : op.type === "set_layout_tables" ? op.table_ids : null;
    const unitIds = tableIds !== null ? [...new Set(tableIds.flatMap((tableId) => listTableUnitIds(view.units, view.tables, tableId)))] : listEditUnitIds(op);
    return { kind: "edit", docId: view.document.id, view, op, unitIds, okText, followId, confirm, thenLang, place: place ?? readEditPlace(op), afterOk };
  }

  /** 편집의 보내기 - 같은 문서의 앞 쓰기 응답 뒤에 불린다(보낼 revision은 그때 고른다) */
  async function sendUnitEdit({ docId, view: pressedView, op, okText, followId, confirm, thenLang, afterOk }: Extract<WriteCommand, { kind: "edit" }>, ctx: SendContext) {
    const isOld = oldDocIds.includes(docId);
    const view = readLiveView(docId) ?? pressedView;
    // confirm은 판단을 풀며 보낸 편집이다 - 대상(Target)이 지워져 To-Be · New 문장도 다시 받는다
    const ask = buildReloadAsk(planReload(isOld ? { kind: "old_edit", docId, isInPlace: IN_PLACE_EDIT_OPS.has(op.type), isReleased: confirm } : { kind: "new_edit", docId, isReleased: confirm }, { aiOn }), oldDocIds);
    const isWaited = isBarrier({ kind: readEditKind(op), isGlobal: false });
    // 자르기·합치기·언어 바꾸기 모두 Assign 기록에 넣는다(설계 §4.4) - 서버는 Split 편집 기록 번호만 가리킨다
    const undo = buildUndo({ focus_unit_id: op.type === "split" || op.type === "split_sentences" ? op.unit_id : (followId ?? undefined) });
    // 보낸 revision과 같으면 서버가 아무것도 쓰지 않은 편집이다 - 이 탭이 먼저 쓴 값이 화면 값보다 새로울 수 있다(doc-revision.ts, 줄 선 앞 쓰기의 응답 포함)
    const sentRevision = pickDocRevision(docId, view.document.revision);
    const result = await editUnits(bundleId, docId, sentRevision, op, confirm, undo);
    writeLog.noteAll();
    let revision = result.document_revision;
    // 받아 둔 그 문서의 새 보기 · 줄 - 아래에서 그대로 놓아 같은 문서를 또 받지 않는다
    let ready: DocBatch | null = null;
    // 참조를 풀면 서버가 그 전 언어로 돌린다 - 고른 언어와 다를 때만 한 번 더 바꾼다
    if (thenLang !== null && op.type === "clear_ref") {
      ready = isOld ? await docViews.fetch({ docs: [docId], units: [docId] }) : null;
      const restored = (ready?.views[0] ?? (await getDocumentView(bundleId, docId))).units.find((unit) => unit.id === op.unit_id);
      if (restored && restored.lang !== thenLang) {
        revision = (await editUnits(bundleId, docId, revision, { type: "set_language", unit_ids: [op.unit_id], lang: thenLang }, false, buildUndo({ focus_unit_id: op.unit_id }))).document_revision;
        // 언어를 또 바꿨다 - 받아 둔 것은 그 사이 모습이라 놓고(따라가기는 revision이 모자라 기다린다) 다시 받는다
        if (ready !== null) docViews.apply(ready);
        ready = null;
      }
    }
    // 문서가 바뀌지 않은 편집(참조 제안 물리기)은 서버도 단계를 남기지 않는다
    // 한글 표처럼 하기는 삭제만이어도(revision 그대로) 서버가 판단 단계 하나를 남긴다 - 그때는 제안도 다시 읽는다(열쇠의 revision이 그대로다)
    const disposed = (result.disposed_unit_ids?.length ?? 0) > 0;
    if (revision !== sentRevision || disposed) markRecorded();
    if (disposed) followPlan.reload();
    // 번호는 그 자리 편집이라 보기를 큐가 빌 때 받는다 - 그때까지 기대 글을 둔다
    const sentNumber = isOld ? readExpectedNumber(op) : null;
    if (sentNumber !== null) setSentNumbers((prev) => [...prev.filter((item) => item.unitId !== sentNumber.unitId), { docId, revision, ...sentNumber }]);
    const shifts = isOld ? readOpShifts(op) : [];
    if (shifts.length > 0) sentShiftsRef.current = [...sentShiftsRef.current.filter((item) => item.docId === docId), { docId, revision, shifts }];
    // 편집이 받아들여진 뒤에만 하는 일(AI 제안 채택 기록) - 실패하면 afterOk가 스스로 알린다
    await afterOk?.();
    setRefEntryId(null);
    cutLine.clear();
    setCutUnitId(null);
    // 고름은 처리 중에도 그대로 - 응답의 첫 새 Unit(합친 박스 · 나눈 앞 조각, 없으면 followId)을, 고름이 누른 때 그대로면 다시 받은 뒤 고른다.
    // 다시 받기보다 먼저 건다 - 아래 풀기 전환이 기다리는 사이에 새 보기가 닿아도 따라가게(D1 규칙 2 · 3)
    focusCtl.succeed(ctx.id, { docId, revision, pickUnitId: result.created_unit_ids[0] ?? followId });
    // 따라가기를 건 뒤에 알린다 - 바로 이어지는 되돌리기가 그 따라가기를 버릴 수 있게
    ctx.respond(ask.solo);
    // 표 벗기기 · 다시 표로와 캡션 붙이기 · 떼기 · 첫 행 올리기 · 그림 묶기 - 새 원문 보기를 먼저 받아 풀기 전환 안에서 놓는다
    // (F10, 화면 안만 움직이고 움직임 줄이기면 번쩍임만). 캡션은 글이 캡션 자리로 미끄러져 들어간다. 알림은 전환 뒤.
    // 걷기는 누른 순간 이미 시작했다(startUnwrap) - 보기를 놓지 못하고 나가면 처리 중이 끝날 때 거꾸로 돈다
    const motion = readUnwrapOptions(op, view, followId);
    if (motion !== null && isOld) {
      const fresh = ready ?? (await docViews.fetch({ docs: [docId], units: [docId] }).catch(() => null));
      if (fresh !== null && !ctx.isCurrent()) {
        requestReload(splitReload(ask).rest);
        docViews.discard(fresh);
      } else if (fresh === null) {
        requestReload(ask);
        ctx.loseViews();
      } else {
        // 새 보기를 놓는 순간 처리 중을 걷는다 - 잠금 · 알약은 거기까지, 남은 움직임은 보이기만이다(다음 명령은 전환 끝까지 줄에서 기다린다)
        await takeUnwrap(ctx.id, motion).commit(() => {
          // 남은 걷기를 기다리는 사이 되돌리기가 먼저 나갔으면 놓지 않는다 - 그 되돌리기의 보기와 두 번 놓이지 않게
          if (ctx.isCurrent()) void placeReload(ask, ctx, fresh);
          else {
            requestReload(splitReload(ask).rest);
            docViews.discard(fresh);
          }
          focusCtl.end(ctx.id);
        });
      }
    } else if (ready !== null) await placeReload(ask, ctx, ready);
    else await reloadAfter(ask, ctx, isWaited);
    if (typeof okText === "string") showToast(okText);
    // 모양 전환(3-c)은 묻지 않고 했으니 알림이 되돌리기를 준다 - Ctrl+Z와 같은 길, 그 뒤 다른 단계가 없을 때만
    else showToast(okText(result), "ok", revision !== sentRevision ? { action: buildUndoAction() } : undefined);
  }

  /** 표 벗기기(F1) - 누른 표 하나만 벗긴다. 한/영 따로 문서에서 대응 표도 벗기면 서버가 같은 행끼리 짝을 제안한다(F8a) */
  function unwrapTable(shape: DocShape, tableId: number) {
    runUnitEdit(shape, { type: "set_layout_table", table_id: tableId, is_layout: true }, t("assign.unwrap.didUnwrap"), null);
  }

  /** 다시 표로(F1) - 벗긴 표 전체를 표 한 줄로 되돌린다. 그 표의 줄에 배정이 있으면 서버가 되묻고 확인창이 한 번 묻는다(표 밖 줄의 배정은 그대로) */
  function rewrapTable(shape: DocShape | null, tableId: number) {
    const op: EditOp = { type: "set_layout_table", table_id: tableId, is_layout: false };
    const okText = t("assign.unwrap.didRewrap");
    // 판단이 풀릴 줄이 있으면 서버에 보내기 전에 확인창부터 - 확인하면 confirm을 켜고 보낸다(409를 거쳐 되묻지 않는다)
    if (!shape) return;
    const { model } = shape;
    const decided = countDecidedLines(model.units.values(), tableId, (unitId) => unitMap.get(unitId)?.status, model.tables);
    if (decided > 0) setEditConfirm({ ask: { count: decided, linkedCells: null, heldRows: null }, command: buildEditCommand(shape.view, op, okText, null), askId: null });
    else runUnitEdit(shape, op, okText, null);
  }

  // 여럿 고른 줄(위쪽 바, 쪼개기 먼저 설계 §9) - Old는 배정 줄(짝이면 구성원 모두), New는 New 용지(양 단 · 한 단)의 박스와 그 짝. 계획은 lib/multi-pick-model.
  // 둘 다 골랐으면 Old 바다(New 여럿은 이을 New로 남는다) - 한 단으로 연 New에서는 Old 줄이 보이지 않아 New 바다
  const newShape = shapeOf("new");
  const bulkSide: PickSide | null = checked.size > 0 && !(isSolo && checkedNew.size > 0) ? "old" : checkedNew.size > 0 ? "new" : null;
  const bulkRows: MultiRow[] = bulkSide === "old"
    ? [...checked].flatMap((key) => {
      const item = rowMap.get(key);
      const units = viewOf(item?.documentId)?.units ?? [];
      return item ? [{ key, docId: item.documentId, units: item.unitIds.flatMap((unitId) => units.find((unit) => unit.id === unitId) ?? []) }] : [];
    })
    : bulkSide === "new" && newShape ? listNewRows([...checkedNew], newShape.model.units, newShape.view.document.id) : [];
  const bulkShape = bulkRows.length > 0 ? findShapeOfDoc(shapes, bulkRows[0].docId) : null;
  const bulkMerge = bulkRows.length > 0 ? planMultiMerge(bulkRows, bulkShape?.tabs.order ?? [], hasUnitDraft) : null;
  const bulkUnwrap = bulkShape ? planMultiUnwrap(bulkRows, bulkShape.model.tables) : null;
  const bulkClear = bulkSide === "old" ? planBulkClear(bulkRows, unitMap) : null;
  // 이미 배정된 줄 · 저장 전 고름은 언어를 바꾸지 않는다(우클릭 메뉴의 언어 항목과 같은 까닭)
  const isLangLocked = (unit: ViewUnit) => isUnitDecided(unit) || hasUnitDraft(unit);
  const bulkLangKo = bulkRows.length > 0 ? planBulkLang(bulkRows, "ko", isLangLocked) : null;
  const bulkLangEn = bulkRows.length > 0 ? planBulkLang(bulkRows, "en", isLangLocked) : null;
  const bulkActions = bulkSide !== null && bulkRows.length > 0 ? listBulkActions(bulkSide, bulkRows) : [];

  /** 범위에 쓸려 들면 잇기에서 건너뛸 줄 - 확정했거나 삭제한 줄(확정을 덮어쓰지 않는다, F3-R1) */
  function isSettledRow(key: string): boolean {
    const item = rowMap.get(key);
    return item !== undefined && (item.status === "confirmed" || item.unitIds.every((id) => isDeletedUnit(unitMap.get(id))));
  }

  /** 범위가 밟는 자리 - 줄 이동 차례의 박스를 그대로(짝 줄은 박스마다 한 자리, 한/영 따로 문서에서는 떨어져 있다). Shift+클릭과 ⇧G 범위의 J/K가 함께 쓴다 */
  function listRangeOrder() {
    return listRangeRows(listWalkKeys().map((navKey) => { const unitId = readUnitNavKey(navKey); return { key: unitId === null ? navKey : (rowOfUnit.get(unitId) ?? null), boxId: unitId }; }), rowMap);
  }

  /** Old 여럿 고름을 바꾼다 - New 여럿 고름은 그대로 둔다(Old n : New n을 차례대로 잇는다, F3-R3) */
  function applyOldPicks(next: OldPicks) {
    setChecked(new Set(next.checked));
    setOldPickMeta({ anchor: next.anchor, anchorBox: next.anchorBox, base: next.base, skipped: next.skipped });
  }

  /**
   * Old 줄을 눌러 여럿 고름에 넣는다(F3-R1) - Shift+클릭은 마지막에 고른 박스부터의 범위(같은 문서, J/K가 밟는 화면 차례), Ctrl/⌘+클릭은 하나 더하기 · 빼기.
   * 마우스로 고르면 ⇧G 범위 고르기는 끝난다 - 다음 J/K가 누른 줄부터 범위를 다시 재지 않게(고름은 남는다)
   */
  function pressOldChecked(key: string, press: Exclude<OldPress, "one">, boxId: number | null) {
    const order = press === "range" ? listRangeOrder() : [];
    applyOldPicks(pressOldRow({ ...oldPickMeta, checked }, key, press, { active: activeKey, activeBoxId: pickedBoxId, boxId, order, isSettled: isSettledRow }));
    setLastOldPress(boxId);
    setKeyRange(null);
  }

  /**
   * New 박스를 누른 손짓 - Old와 같다(그냥 = 그 박스 하나, Shift = J/K 차례의 범위, Ctrl/⌘ = 하나 더하기 · 빼기). 양 단 New와 한 단으로 연 New가 함께 쓴다.
   * New 고름은 누른 박스로 옮기고(Ctrl로 뺐으면 남은 것의 마지막), 마우스로 고르면 ⇧G 범위 고르기는 끝난다. Old 여럿 고름은 그대로다(Old n : New n 잇기, F3-R3)
   */
  function pressNewPicks(docId: number | null, unitId: number, keys: { shiftKey: boolean; additive: boolean }) {
    const press = readOldPress(keys, { canEdit, isPairView: false });
    if (docId === null) return;
    // 장벽 뒤에 고름이 쌓인 동안은 앞 누름의 New 고름이 아직 오지 않아 checkedNew가 가려져 있다 - 가려진 빈 고름 대신 넣어 둔 고름에 이어 누른다(Ctrl 두 번에 첫 고름이 사라지지 않게)
    const base = commands.isPickQueued() ? newPicks : { ...newPicks, checked: checkedNew };
    const next = pressNewPick(base, unitId, press, { docId, active: newUnitId, order: press === "range" ? listNewWalk() : [] });
    setNewPicks(next);
    setKeyRange(null);
    const focus = readNewFocus(next, unitId, press);
    if (focus === null) pickNew(NO_PICK);
    else selectNewUnit(docId, focus);
  }

  /** New 여럿 고름을 푼다 - New 고름(지금 박스 하나)은 남는다 */
  function dropNewPicks() {
    setNewPicks(NO_NEW_PICKS);
  }

  /** 위쪽 바의 일을 보낼 때 그 바의 고름을 푼다 - Old 바면 Old 여럿 고름만(New 여럿은 이을 New로 남는다), New 바면 New 여럿 고름 */
  function clearBulkPicks() {
    if (bulkSide === "new") dropNewPicks();
    else setChecked(new Set());
  }

  /**
   * ⇧G(F3-R10) - 범위 고르기를 켜거나 끈다. 켜면 지금 박스가 기준점이고 앞 고름에 더한다, 끄면 고름은 남는다.
   * 마지막으로 누른 쪽의 박스 - 한 단으로 연 New 문서도 New 박스 차례로
   */
  function toggleKeyRange() {
    if (keyRange !== null) setKeyRange(null);
    else if (hasSolo && newUnitId !== null && newPickDoc !== null) {
      const started = startNewPickRange({ ...newPicks, checked: checkedNew }, newUnitId, newPickDoc);
      setNewPicks(started);
      setKeyRange({ side: "new", anchor: newUnitId, base: started.base });
    } else if (activeKey !== null) {
      applyOldPicks(startOldKeyRange({ ...oldPickMeta, checked }, activeKey, pickedBoxId, isSettledRow));
      setLastOldPress(pickedBoxId);
      setKeyRange({ side: "old" });
    }
  }

  /** 위쪽 바의 배정 취소 - 누른 순간의 배정된 줄을 잡고 고름을 비운다(Old만). 일괄 삭제와 같은 판단 명령이라 앞 저장 뒤에 차례대로 간다 */
  function runBulkClear() {
    if (!bulkClear?.ok) return;
    const ids = new Set(bulkClear.value.map((item) => item.unit_id));
    const targets = bulkRows.map((item) => ({ rowKey: item.key, unitIds: item.units.map((unit) => unit.id).filter((id) => ids.has(id)) })).filter((item) => item.unitIds.length > 0);
    const sent = targets.flatMap((item) => (drafts[item.rowKey] ? [{ rowKey: item.rowKey, draft: drafts[item.rowKey] }] : []));
    commands.enqueue({ kind: "bulk", action: "clear", rows: targets, seen: readSeen([...ids]), reason: "", skipped: 0, drafts: sent });
    setChecked(new Set());
  }

  /** 위쪽 바의 언어 바꾸기 - 고름을 비우고 set_language 하나(unit_ids 여럿)로, 건너뛴 수는 알림에 */
  function runBulkLang(lang: "ko" | "en") {
    const plan = lang === "ko" ? bulkLangKo : bulkLangEn;
    if (!plan?.ok || !bulkShape) return;
    clearBulkPicks();
    const { unitIds, skipped } = plan.value;
    runUnitEdit(bulkShape, { type: "set_language", unit_ids: [...unitIds], lang }, t(skipped > 0 ? "assign.bulk.didLangSkipped" : "assign.bulk.didLang", { n: unitIds.length, m: skipped }), null);
  }

  /** 위쪽 바의 합치기 - 고름을 비우고 언어마다 합쳐 다시 짝짓는 편집 하나(merge_rows) */
  function runBulkMerge() {
    if (!bulkMerge?.ok || !bulkShape) return;
    clearBulkPicks();
    runUnitEdit(bulkShape, { type: "merge_rows", unit_ids: [...bulkMerge.value] }, t("assign.bulk.didMerge"), null);
  }

  /** 위쪽 바의 표 벗기기 - 고름을 비우고 고른 표 모두를 편집 하나로(set_layout_tables). 확인이 필요하면 서버가 한 번 묻는다 */
  function runBulkUnwrap() {
    if (!bulkUnwrap?.ok || !bulkShape) return;
    clearBulkPicks();
    runUnitEdit(bulkShape, { type: "set_layout_tables", table_ids: [...bulkUnwrap.value] }, t("assign.bulk.didUnwrap", { n: bulkUnwrap.value.length }), null);
  }

  /** 편집 확인창의 글 - New 표면 풀릴 이음 · 보류 줄 수(서버가 실어 준다), 다시 표로면 그 표의 말(표 번호 · 확정된 줄 수, F12 A6), 아니면 판단이 지워진다는 공통 글 */
  function describeEditConfirm({ ask, command }: { ask: EditAsk; command: ConfirmableCommand }): { title: string; summary: string; confirmLabel: string } {
    const { count } = ask;
    const op = command.kind === "edit" ? command.op : null;
    // 표 여럿 벗기기 - New면 표 수와 풀릴 이음 · 보류 줄 수(서버가 모든 표를 합쳐 한 번 묻는다), Old면 아래 공통 글
    const manyAsk = op?.type === "set_layout_tables" ? describeNewTableAsk(ask) : null;
    if (op?.type === "set_layout_tables" && manyAsk) {
      return { title: t("assign.newTable.confirmTitle.unwrapMany", { n: op.table_ids.length }), summary: t(manyAsk.bodyKey, manyAsk.values), confirmLabel: t("assign.bulk.unwrap") };
    }
    const tableOp = op?.type === "set_layout_table" ? op : null;
    const table = tableOp ? [...(viewList ?? []), ...(newView ? [newView] : [])].flatMap((view) => view.tables).find((item) => item.id === tableOp.table_id) : undefined;
    // 표 이름은 서버가 센 문서의 캡션 번호(F10) - ko 을/를은 겹침 표시 " (2)" 앞 이름 끝 번호의 소리, 이름을 모르면 그냥 "표"
    const tableNumber = table ? { n: getTableName(table, t), p: readObjectParticle(formatLabelBase(table.label, t)) } : { n: t("split.table"), p: "를" };
    const newAsk = tableOp ? describeNewTableAsk(ask) : null;
    if (tableOp && newAsk) {
      return {
        title: t(tableOp.is_layout ? "assign.newTable.confirmTitle.unwrap" : "assign.newTable.confirmTitle.rewrap", tableNumber),
        summary: t(newAsk.bodyKey, newAsk.values),
        confirmLabel: t(tableOp.is_layout ? "split.layoutTable" : "assign.unwrap.confirmRun"),
      };
    }
    if (tableOp && !tableOp.is_layout) {
      return {
        // ko는 표 이름 끝자리 소리로 을/를(F12 A6 "표 3을 다시 표로 묶을까요?"), en은 {p}를 쓰지 않는다
        title: t("assign.unwrap.confirmTitle", tableNumber),
        summary: t("assign.unwrap.confirmBody", { m: count }),
        confirmLabel: t("assign.unwrap.confirmRun"),
      };
    }
    // New 문서는 거꾸로다 - New 문장의 이음이 풀리고 보류가 되는 것은 이어져 있던 Old 줄이다
    const isNew = !oldDocIds.includes(command.docId);
    return { title: t("split.confirmTitle"), summary: t(isNew ? "split.confirmBodyNew" : "split.confirmBody", { n: count }), confirmLabel: t("split.confirmRun") };
  }

  /** 확인창의 답 - 되물은 명령을 배정을 풀며 다시 보낸다(보내기 전에 물은 것이면 새로 세운다) */
  function answerEditConfirm() {
    if (editConfirm === null) return;
    const command: ConfirmableCommand = { ...editConfirm.command, confirm: true };
    setEditConfirm(null);
    if (editConfirm.askId === null) commands.enqueue(command);
    else commands.resume(editConfirm.askId, command);
  }

  /** 확인창 취소 - 되묻던 것과 그 뒤에 쌓인 것을 버린다 */
  function cancelEditConfirm() {
    const askId = editConfirm?.askId ?? null;
    setEditConfirm(null);
    commands.cancelAsk(askId);
  }

  /** 삭제된 줄의 편집(삭제 취소 · 사유) - 누른 순간의 문서와 줄을 잡아 줄에 세운다. 결과 박스가 누를 때 정해져 있어 장벽이 아니다 */
  function runNoiseEdit(docId: number, op: EditOp, okText: string, followId: number | null) {
    // New 문서의 삭제된 줄도 같은 편집이다(쪼개기 먼저 §8 4-3) - 용지에 그려진 문서에서 먼저 찾는다
    const view = findShapeOfDoc(shapes, docId)?.view ?? viewOf(docId);
    if (canEdit && view) commands.enqueue(buildEditCommand(view, op, okText, followId));
  }

  /** 삭제 취소(줄 하나 · 블록 전체) - 표시와 사유만 비우는 편집. 고름은 그대로 두고, 다시 받은 뒤 돌아온 첫 줄을 보통 줄로 고른다(그 사이 다른 것을 골랐으면 두고, F12 G4) */
  function clearNoise(docId: number, unitIds: readonly number[]) {
    if (unitIds.length === 0) return;
    // 블록의 첫 줄을 돌리면 키가 다음 줄로 바뀐다 - 남은 줄이 있으면 펼침을 잇고, 블록째 돌렸으면 되돌려 다시 생긴 블록은 처음처럼 접혀 있다
    const cleared = new Set(unitIds);
    // 그 문서의 블록 - New 문서의 블록도(tocBlocks는 Old 문서만이다)
    const noiseView = findShapeOfDoc(shapes, docId)?.view ?? viewOf(docId);
    const rests = (noiseView ? listNoiseBlocks(noiseView.units) : []).flatMap((block) => (tocOpen.has(block.key) && cleared.has(block.key) ? block.unitIds.filter((id) => !cleared.has(id)).slice(0, 1) : []));
    setTocOpen((open) => new Set([...[...open].filter((key) => !cleared.has(key)), ...rests]));
    runNoiseEdit(docId, { type: "clear_noise", unit_ids: [...unitIds] }, t(unitIds.length > 1 ? "assign.noise.didClearAll" : "assign.noise.didClear"), unitIds[0]);
  }

  /**
   * 한/영 짝을 맺거나(kind pair) 푼다(unpair) - Assign 되돌리기 기록에 한 단계로 남는다(B6, Ctrl+Z가 푼 짝 · 맺은 짝을 되돌린다).
   * unitIds - 맺거나 풀 박스(잠긴다), place - 알약 자리(틈에서 맺었으면 그 틈, 아니면 앞 박스)
   */
  function runPairChange(shape: DocShape | null, write: (docId: number, revision: number, undo: UndoMeta) => Promise<{ document_revision: number }>, okText: string, followId: number, kind: "pair" | "unpair", unitIds: readonly number[], place: PendingPlace = { at: "box", unitId: unitIds[0] ?? followId }) {
    if (!shape) return;
    const docId = shape.view.document.id;
    commands.enqueue({ kind: "pair", docId, view: shape.view, unitIds, followId, place, pairKind: kind, okText, write: (revision, undo) => write(docId, revision, undo) });
  }

  async function sendPairChange({ docId, view: pressedView, followId, okText, write }: Extract<WriteCommand, { kind: "pair" }>, ctx: SendContext) {
    const view = readLiveView(docId) ?? pressedView;
    // 보낼 revision은 sendDocWrite가 앞 쓰기의 응답으로 이어 준다. revision이 그대로면 서버가 아무것도 쓰지 않아 단계도 없다
    const sentRevision = pickDocRevision(docId, view.document.revision);
    const result = await write(view.document.revision, buildUndo({ focus_unit_id: followId }));
    const { document_revision } = result;
    writeLog.noteAll();
    const isRecorded = document_revision !== sentRevision;
    if (isRecorded) markRecorded();
    // 짝이 바뀌면 줄이 다시 묶인다 - 고름은 두고(다시 받는 동안 옛 줄은 묶음을 부르지 않는다), 받은 뒤 그 문장의 줄을 고른다
    // 풀기가 번역 이음에서 다른 언어를 뺐으면 그 말과 되돌리기를 함께 알린다(F2-R3)
    const released = "released_unit_ids" in result && Array.isArray(result.released_unit_ids) ? (result.released_unit_ids as number[]) : [];
    const releasedKey = readReleasedKey(released, (unitId) => liveRef.current.unitMap.get(unitId)?.lang);
    if (releasedKey !== null) showToast(t(releasedKey), "ok", isRecorded ? { action: buildUndoAction() } : undefined);
    else showToast(okText);
    focusCtl.succeed(ctx.id, { docId, revision: null, pickUnitId: followId });
    const ask = buildReloadAsk(planReload({ kind: "pair", docId }, { aiOn }), oldDocIds);
    ctx.respond(ask.solo);
    await placeReload(ask, ctx);
  }

  /** 표·그림 참조를 떼거나 다시 잇는다 - 단위는 그대로라 고름을 두고 보기만 다시 받는다. 편집 기록(되돌리기)에는 들어가지 않는다 */
  function runCaptionRefChange(shape: DocShape | null, refId: number, change: { state: "detached" } | { target_unit_id: number }, okText: string) {
    if (!shape) return;
    const { view } = shape;
    const docId = view.document.id;
    commands.enqueue({
      kind: "global",
      label: "assign.queue.act.captionRef",
      pending: { kind: "caption", docId, unitIds: [], place: NO_PLACE, isGlobal: false },
      run: async (ctx) => {
        await updateCaptionRef(bundleId, docId, refId, { revision: (readLiveView(docId) ?? view).document.revision, ...change });
        const ask = buildReloadAsk(planReload({ kind: "caption_ref", docId }, { aiOn }), oldDocIds);
        ctx.respond(ask.solo);
        showToast(okText);
        await placeReload(ask, ctx);
      },
    });
  }

  /** 다듬기의 `One sentence | KO/EN pair` - 짝이면 문서 순서대로 한 문장으로 합치고, 합친 한 문장이면 풀어서 짝으로 맺는다 */
  function switchShapeMode(next: "one" | "pair") {
    if (!shape || shapeMode === null || shapeMode.current === next || shapeMode.reasonKey !== null) return;
    if (next === "pair") {
      switchToPair(shape, rowViewUnits[0]);
      return;
    }
    const { order } = shape.tabs;
    const unitIds = rowViewUnits.map((unit) => unit.id).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    runUnitEdit(shape, { type: "merge", unit_ids: unitIds }, t("split.didMerge"), null);
  }

  /**
   * 합친 한 문장 → 한/영 짝: 합치기를 풀고(배정이 걸렸으면 한 번 묻는다) 되살아난 문장의 언어를 맞춘 뒤 짝으로 맺는다.
   * 풀기와 언어 바꾸기는 되돌리기 기록에 남고 짝 맺기는 남지 않는다(Undo 한 번에 합친 문장으로). 푼 뒤에 실패하면 어디까지 됐는지 알린다.
   */
  function switchToPair(shape: DocShape | null, unit: ViewUnit) {
    if (!shape) return;
    const { view } = shape;
    // 끝 조각 하나가 영어인 한국어 문장이면 서버 편집 하나(B6) - Undo 한 번에 합친 문장, 배정은 묻지 않고 푼다(3-c)
    const piece = oldDocIds.includes(view.document.id) ? pickPairPiece(unit.merge_pieces ?? [], unit.lang) : null;
    if (piece !== null) {
      runShapeSwitch(shape, { type: "switch_language", unit_id: unit.id, lang: piece.lang, piece: piece.piece }, unit.id);
      return;
    }
    commands.enqueue({ kind: "to_pair", docId: view.document.id, view, unit, confirm: false });
  }

  async function sendSwitchToPair({ docId, view: pressedView, unit, confirm }: Extract<WriteCommand, { kind: "to_pair" }>, ctx: SendContext) {
    let restoredIds: number[] | null = null;
    const ask = buildReloadAsk(planReload(oldDocIds.includes(docId) ? { kind: "old_edit", docId, isInPlace: false, isReleased: confirm } : { kind: "new_edit", docId, isReleased: confirm }, { aiOn }), oldDocIds);
    try {
      const undone = await editUnits(bundleId, docId, (readLiveView(docId) ?? pressedView).document.revision, { type: "unmerge", unit_id: unit.id }, confirm, buildUndo({ focus_unit_id: unit.id }));
      writeLog.noteAll();
      restoredIds = undone.created_unit_ids;
      markRecorded();
      const view = await getDocumentView(bundleId, docId);
      const restored = view.units.filter((item) => undone.created_unit_ids.includes(item.id));
      const changes = restored.length < 2 ? null : planPairLanguages(restored);
      if (changes === null) throw new Error(`cannot pair ${restored.length} restored unit(s)`);
      let revision = view.document.revision;
      for (const change of changes) {
        revision = (await editUnits(bundleId, docId, revision, { type: "set_language", unit_ids: change.unitIds, lang: change.lang }, false, buildUndo({ focus_unit_id: change.unitIds[0] }))).document_revision;
      }
      // 짝 맺기는 기록하지 않는다 - Undo 한 번에 합친 한 문장으로 돌아가게(풀기를 되돌리면 짝은 사라진 조각과 함께 없어진다)
      await createPair(bundleId, docId, revision, restored.map((item) => item.id));
      showToast(t("split.didJoin"));
    } catch (err) {
      // 풀기부터 거절됐으면 아무것도 바뀌지 않았다 - 되묻거나 멈춘다. 푼 뒤의 실패는 이미 바뀐 것이 있어 알리고 다시 받는다(다시 보내면 없는 Unit이다)
      if (restoredIds === null) throw err;
      showToast(t("split.join.partly"), "error");
    }
    // 풀린 뒤로는 옛 단위가 없다 - 다시 받은 뒤 되살아난 첫 문장의 줄을 고른다(고름이 그대로일 때)
    setRefEntryId(null);
    cutLine.clear();
    setCutUnitId(null);
    focusCtl.succeed(ctx.id, { docId, revision: null, pickUnitId: restoredIds[0] ?? null });
    ctx.respond(ask.solo);
    await placeReload(ask, ctx);
  }

  /** AI 나누기 제안 적용 - 뒤쪽 위치부터 자르면 앞 조각의 위치가 바뀌지 않는다. 자를 때마다 되돌리기 기록에 한 단계씩 남는다 */
  function applySplitSuggestion(shape: DocShape | null, unit: ViewUnit, suggestion: AiSuggestion) {
    if (!shape) return;
    commands.enqueue({ kind: "ai_split", docId: shape.view.document.id, view: shape.view, unit, suggestion, confirm: false });
  }

  async function sendAiSplit({ docId, view, unit, suggestion, confirm }: Extract<WriteCommand, { kind: "ai_split" }>, ctx: SendContext) {
    let unitId = unit.id;
    let revision = (readLiveView(docId) ?? view).document.revision;
    let isCut = false;
    // 확인 창을 거쳐(confirm) 판단을 풀며 잘랐으면 판단을 푼 편집과 같다
    const ask = buildReloadAsk(planReload(!confirm ? { kind: "split_suggestion", docId, isApplied: true } : oldDocIds.includes(docId) ? { kind: "old_edit", docId, isInPlace: false, isReleased: true } : { kind: "new_edit", docId, isReleased: true }, { aiOn }), oldDocIds);
    try {
      for (const at of readSplitOffsets(suggestion.content.offsets).sort((a, b) => b - a)) {
        const result = await editUnits(bundleId, docId, revision, { type: "split", unit_id: unitId, at }, confirm, buildUndo({ focus_unit_id: unitId }));
        writeLog.noteAll();
        isCut = true;
        revision = result.document_revision;
        unitId = result.created_unit_ids[0] ?? unitId;
      }
      await setSuggestionAdoption(bundleId, suggestion.id, "as_is");
      markRecorded();
      cutLine.clear();
      setCutUnitId(null);
      showToast(t("split.didSplit"));
      focusCtl.succeed(ctx.id, { docId, revision, pickUnitId: unitId });
    } catch (err) {
      // 첫 자르기에서 묻는다(배정이 걸린 것은 자르기 전의 그 문장이다). 자른 뒤의 실패는 이미 바뀐 것이 있어 알리고 다시 받는다
      if (!isCut) throw err;
      markRecorded();
      showToast(humanizeApiError(err, t), "error");
    }
    ctx.respond(ask.solo);
    await placeReload(ask, ctx);
  }

  function dismissSplitSuggestion(suggestion: AiSuggestion) {
    if (!oldView) return;
    const docId = oldView.document.id;
    commands.enqueue({
      kind: "global",
      label: "assign.queue.act.dismissSplit",
      pending: buildDecisionPending("save", docId, suggestion.content.unit_ids ?? []),
      run: async (ctx) => {
        await setSuggestionAdoption(bundleId, suggestion.id, "rejected");
        ctx.respond();
        // 용지의 제안 표시는 문서 보기에서 온다(한 단으로 연 New 문서면 그 보기)
        requestReload(buildReloadAsk(planReload({ kind: "split_suggestion", docId, isApplied: false }, { aiOn }), oldDocIds));
      },
    });
  }

  /** 다음 나누기 제안이 붙은 줄로 - 용지 순서로 지금 줄 다음, 끝이면 처음으로 돈다 */
  // AI 나누기 제안이 붙은 줄 - 용지 순서. 위쪽 줄의 수와 목록 창이 쓴다
  const splitPendingIds = (paperTabs?.order ?? []).filter((id) => splitByUnit.has(id) && (hasSolo || rowOfUnit.has(id)));
  /** 확인할 것 목록 창의 한 줄 - 표시 ID와 글 앞부분 */
  function readPendingItem(unitId: number): PendingItem {
    const unit = unitMap.get(unitId);
    return { unitId, label: unit?.display_id ?? String(unitId), text: unit?.text ?? "" };
  }

  function selectNextSplit() {
    const ids = splitPendingIds;
    if (ids.length === 0) return;
    const current = ids.findIndex((id) => (hasSolo ? soloUnits.some((unit) => unit.id === id) : rowOfUnit.get(id) === activeKey));
    goToUnit(ids[(current + 1) % ids.length]);
  }

  /** 확인이 남은 다음 참조 줄로 - 용지 순서로 지금 줄 다음, 끝이면 처음으로 돈다 */
  function selectNextRef() {
    if (refPendingIds.length === 0) return;
    const current = refPendingIds.findIndex((id) => (hasSolo ? soloUnits.some((unit) => unit.id === id) : rowOfUnit.get(id) === activeKey));
    goToUnit(refPendingIds[(current + 1) % refPendingIds.length]);
  }

  /** 캡션이 필요한 다음 표·그림 줄로 - 문서 순서로 지금 줄 다음, 끝이면 처음으로 돈다 */
  function selectNextCaption() {
    if (captionPendingKeys.length === 0) return;
    const next = captionPendingKeys[(captionPendingKeys.indexOf(activeKey ?? "") + 1) % captionPendingKeys.length];
    const unitId = rowMap.get(next)?.unitIds[0];
    if (unitId !== undefined) goToUnit(unitId);
  }

  function splitAtCut() {
    // Pair view에는 용지(나눌 선)가 없다 - 보이지 않는 자리에서 자르지 않는다
    if (!cutUnit || cutLine.at === null || isPairView) return;
    runUnitEdit(findShapeUnit(shapes, cutUnit.id)?.shape ?? null, { type: "split", unit_id: cutUnit.id, at: cutLine.at }, t("split.didSplit"), null);
  }

  /** 두 번 누른 자리에 나눌 선 - 메뉴의 "Split here"를 쓸 수 있는 문장만. side는 누른 용지의 쪽(한 단으로 연 New는 왼쪽 용지가 "new") */
  function handleDoubleClickIn(side: PickSide, unitId: number, caret: { blockId: number; offset: number } | null) {
    const target = pickEditTarget(shapes, { side, unitId });
    const shapeAt = target === null ? null : findShapeOfDoc(shapes, target.docId);
    const unit = shapeAt?.model.units.get(unitId);
    if (!unit || !shapeAt || !canEdit || mode !== "old" || isBoxLocked(unitId) || hasUnitDraft(unit) || !canSplitInPlace(unit, shapeAt)) return;
    if (cutLine.placeAtCaret(unit, caret)) setCutUnitId(unit.id);
  }
  function handleOldDoubleClick(unitId: number, caret: { blockId: number; offset: number } | null) {
    handleDoubleClickIn(isSolo ? "new" : "old", unitId, caret);
  }
  function handleNewDoubleClick(unitId: number, caret: { blockId: number; offset: number } | null) {
    handleDoubleClickIn("new", unitId, caret);
  }

  function runCtx(action: AssignMenuAction, lang?: "ko" | "en", piece?: number, holderId?: number) {
    const target = ctxTarget;
    const caret = ctxMenu?.caret ?? null;
    setCtxMenu(null);
    const ctxShape = ctxFound?.shape ?? null;
    if (target && action === "caption_of" && holderId !== undefined) attachCaption(ctxShape, target.id, holderId);
    else if (target) runUnitAction(ctxShape, target, action, lang, caret, piece);
  }

  /** 캡션 자리의 "용지에서 줄 고르기"를 연다 - 짝 고르기와 함께 열리지 않는다 */
  function startCaptionPick(shape: DocShape | null, bundleId: number) {
    if (!shape) return;
    setPairFrom(null);
    setCaptionPick({ docId: shape.view.document.id, bundleId });
  }

  /** 줄 고르는 중에 Old 줄을 눌렀다 - 캡션이 될 수 있으면 붙이고 고르기를 닫는다, 아니면 까닭을 알리고 계속 기다린다(끌어 놓기와 같은 판단) */
  function pickCaptionUnit(unitId: number) {
    const unit = captionShape?.model.units.get(unitId);
    if (!unit || !captionPickBundle || !captionShape) return;
    const drop = resolveCaptionDrop([unit], captionPickBundle, captionShape.model.units);
    if (drop.kind === "refused") showToast(t(drop.reasonKey), "error");
    if (drop.kind !== "attach") return;
    setCaptionPick(null);
    attachCaption(captionShape, drop.unitId, drop.bundleId);
  }

  /** 글 한 줄을 표·그림의 캡션으로 붙인다(우클릭 "캡션으로 쓰기" · 캡션 자리의 줄 고르기) - 붙인 뒤 묶음 줄을 고른다 */
  function attachCaption(shape: DocShape | null, unitId: number, bundleId: number) {
    runUnitEdit(shape, { type: "attach_caption", unit_id: unitId, bundle_unit_id: bundleId }, t("assign.ctx.didAttachCaption"), bundleId);
  }

  /**
   * 언어 바꾸기(B6) - 짝을 한 언어로 만들면 모양 전환(switch_language: 이웃이면 합침, 떨어졌으면 짝만 풂), 아니면 보통 언어 바꾸기.
   * Old · New 모두 - New는 이은 문장이면 서버가 묻는다(R4, runShapeSwitch가 confirm 없이 보낸다)
   */
  function changeLanguage(shape: DocShape | null, target: ViewUnit, lang: "ko" | "en") {
    const plan = shape ? planLanguageChange(target, lang, listPairMembers(shape, target), shape.tabs.order) : { kind: "plain" as const };
    if (plan.kind === "plain") runUnitEdit(shape, { type: "set_language", unit_ids: [target.id], lang }, t("common.saved"), target.id);
    else runShapeSwitch(shape, { type: "switch_language", unit_id: target.id, lang, merge_pair: plan.mergePair }, target.id);
  }

  /** 모양 전환 편집 - Old는 묻지 않고 바로(confirm, 3-c), New는 이은 문장이면 서버가 물은 뒤(R4) 하고, 무엇이 됐는지와 풀린 배정 수를 알림에 */
  function runShapeSwitch(shape: DocShape | null, op: Extract<EditOp, { type: "switch_language" }>, followId: number) {
    const isOld = shape?.side === "old";
    const describe = (result: EditResult) => {
      const key = result.shape === "merged" ? "assign.shape.merged" : result.shape === "unpaired" ? "assign.shape.unpaired" : "assign.shape.splitPair";
      // New는 판단이 풀리는 줄이 아니라 이음이 풀려 보류가 된 Old 줄을 센다
      const released = (isOld ? result.detach?.reset_unit_ids : result.detach?.held_unit_ids)?.length ?? 0;
      return `${t(key)}${released > 0 ? t(isOld ? "assign.shape.released" : "assign.shape.held", { n: released }) : ""}`;
    };
    runUnitEdit(shape, op, describe, op.merge_pair ? null : followId, isOld);
  }

  /** 문장 하나에 대한 동작 - 우클릭 메뉴와 오른쪽 칸의 다듬기 줄이 함께 쓴다. caret은 누른 글자 자리(자를 선을 그 가까이에 놓는다) */
  function runUnitAction(shape: DocShape | null, target: ViewUnit, action: AssignMenuAction, lang?: "ko" | "en", caret: { blockId: number; offset: number } | null = null, piece?: number) {
    const table = findTableOf(shape, target);
    if (action === "clear") runClear();
    else if (action === "delete") decideNow({ kind: "delete" });
    // 앱이 제안한 참조 줄(옛 추출의 REF?)은 언어 칸의 REF를 누르면 그 번호로 바로 확정한다(요청서 14) - 확인 단추와 같은 편집
    else if (action === "ref_mark" && target.ref?.state === "proposed") runUnitEdit(shape, { type: "set_ref", unit_id: target.id, number: target.ref.number }, t("assign.ref.didConfirm"), target.id);
    else if (action === "ref_mark") setRefEntryId(target.id);
    else if (action === "ref_clear") runUnitEdit(shape, { type: "clear_ref", unit_id: target.id }, t("assign.ref.didReject"), target.id);
    else if (action === "split") {
      // Pair view에는 용지가 없어 선이 보이지 않는다 - 끄고(고른 조각이 Old 용지에 보인다) 그 용지에 선을 놓는다
      if (isPairView) {
        closePairView(target.id);
        if (cutLine.placeNear(target, caret)) setCutUnitId(target.id);
      }
      // 이미 그 문장에 선이 있으면 바로 나누고, 없으면 누른 자리(키보드면 가운데) 가까이에 선을 놓는다 - 끌거나 ←→로 옮긴 뒤 Split here
      else if (cutUnit?.id === target.id && cutLine.at !== null) splitAtCut();
      // 양 단의 New도 같은 용지라 표 칸까지 그 자리에 선을 놓는다(쪼개기 먼저 §8 4-3)
      else if (cutLine.placeNear(target, caret)) setCutUnitId(target.id);
    } else if (action === "split_sentences") runUnitEdit(shape, { type: "split_sentences", unit_id: target.id }, t("split.didSplit"), null);
    else if ((action === "merge_prev" || action === "merge_next") && shape) {
      const { order } = shape.tabs;
      const other = order[order.indexOf(target.id) + (action === "merge_prev" ? -1 : 1)];
      const ids = action === "merge_prev" ? [other, target.id] : [target.id, other];
      runUnitEdit(shape, { type: "merge", unit_ids: ids }, t("split.didMerge"), null);
    } else if ((action === "pair_prev" || action === "pair_next") && shape) {
      const { order } = shape.tabs;
      const other = order[order.indexOf(target.id) + (action === "pair_prev" ? -1 : 1)];
      runPairChange(shape, (docId, revision, undo) => createPair(bundleId, docId, revision, [target.id, other], undo), t("split.didJoin"), target.id, "pair", [target.id, other]);
    } else if (action === "pair_pick") {
      if (!shape) return;
      clearCarve();
      setCaptionPick(null);
      setPairFrom({ docId: shape.view.document.id, unitId: target.id, picked: [] });
    } else if (action === "unpair") {
      const pairId = target.pair_id;
      // 짝의 구성원 모두가 잠긴다 - 알약은 누른 박스에
      const members = [...(shape?.model.units.values() ?? [])].filter((unit) => unit.pair_id === pairId).map((unit) => unit.id);
      if (pairId !== null) runPairChange(shape, (docId, revision, undo) => deletePair(bundleId, docId, pairId, revision, undo), t("split.pairRemoved"), target.id, "unpair", members.length > 0 ? members : [target.id], { at: "box", unitId: target.id });
    } else if (action === "table_layout" && shape && table && table.table_id !== null) unwrapTable(shape, table.table_id);
    else if (action === "table_rewrap" && shape) {
      const tableId = getUnitUnwrapTable([target], shape.model.unwrapped);
      if (tableId !== null) rewrapTable(shape, tableId);
    } else if (action === "table_ai_order" && shape && target.table_id !== null) askUnwrapOrder(shape, target.table_id);
    else if ((action === "caption_attach_prev" || action === "caption_attach_next") && shape && isBundleKind(target.kind)) {
      // 묶음 대상 - 바로 앞(뒤) 글을 캡션으로 붙인다(글 대상은 "캡션으로 쓰기" 줄들이 맡는다, runCtx). 붙인 뒤 묶음 줄을 고른다
      const neighbor = findNeighbors(shape, target)[action === "caption_attach_prev" ? "prev" : "next"];
      if (neighbor) attachCaption(shape, neighbor.id, target.id);
    } else if (action === "caption_detach" && target.group_unit_id !== null) runUnitEdit(shape, { type: "detach_caption", unit_id: target.id }, t("assign.ctx.didDetachCaption"), target.group_unit_id);
    else if (action === "lang" && lang && target.lang === "ref") runUnitEdit(shape, { type: "clear_ref", unit_id: target.id }, t("common.saved"), target.id, false, lang);
    else if (action === "lang" && lang) changeLanguage(shape, target, lang);
    else if (action === "piece_lang" && lang && piece !== undefined) runShapeSwitch(shape, { type: "switch_language", unit_id: target.id, lang, piece }, target.id);
    else if (action === "to_sentence") runUnitEdit(shape, { type: "set_heading", unit_ids: [target.id], heading: false }, t("assign.headingShift.didSentence"), null);
    else if (action === "to_heading") revertHeadings(shape, [target.id]);
    else if (action === "start_body") runUnitEdit(shape, { type: "start_body", unit_id: target.id }, t("assign.ctx.didStartBody"), target.id);
    else if (action === "hide_section" && shape) hideDocSection(shape.view.document.id, target.id);
    else if (action === "follow_children") openChildrenOf(target);
  }

  /** 벗긴 표의 AI 순서 - ⇧O와 같은 길: 한글 표처럼 하기가 떠 있으면 그것, 놓지 않은 제안이 있으면 알리고, 아니면 AI에 묻는다 */
  function askUnwrapOrder(shape: DocShape, tableId: number) {
    const orderAi = shape === rightShape ? newUnwrapAi : unwrapAi;
    const follow = shape.side === "old" ? followPlan.plans.get(tableId) : undefined;
    if (pickOrderAction({ follow: follow?.mode ?? "none", count: follow?.count ?? 0 }) === "follow") followPlan.onApply(tableId);
    else if (orderAi.previews.has(tableId)) showToast(t("assign.key.why.orderReady"), "info");
    else orderAi.onAsk(tableId);
  }

  /** 제목으로(되돌리기) - 제목에서 바꾼 문장은 서버가 그 조항 줄 전체를 모아 제목 하나로 돌린다(F8b). 한 편집이라 Ctrl+Z 한 번이다 */
  function revertHeadings(shape: DocShape | null, unitIds: number[]) {
    if (unitIds.length === 0) return;
    runUnitEdit(shape, { type: "set_heading", unit_ids: unitIds, heading: true }, t("assign.headingShift.didHeading"), null);
  }

  /** 조각 사이의 붙이기 단추가 할 일 - 같은 언어면 합치기, 한글·영어면 짝(원문 고치기와 같은 규칙에 Assign의 막는 까닭을 더한다) */
  function planJoinIn(shape: DocShape | null, firstId: number, secondId: number): JoinPlan {
    return planAssignJoin(shape?.model.units.get(firstId), shape?.model.units.get(secondId), { isDecided: isUnitDecided, hasDraft: hasUnitDraft });
  }

  function joinIn(shape: DocShape | null, firstId: number, secondId: number, kind: JoinKind) {
    // 처리 중 알약은 누른 틈에(설계 D4)
    const gap: PendingPlace = { at: "gap", firstId, secondId };
    if (kind === "merge") runUnitEdit(shape, { type: "merge", unit_ids: [firstId, secondId] }, t("split.didMerge"), null, false, null, gap);
    else runPairChange(shape, (docId, revision, undo) => createPair(bundleId, docId, revision, [firstId, secondId], undo), t("split.didJoin"), firstId, "pair", [firstId, secondId], gap);
  }

  /** 고른 조각의 글 아래 단추 - 합친 문장 풀기(풀 것이 있을 때만 줄이 생긴다). 짝 풀기는 우클릭 메뉴에 있어 여기 두지 않는다(줄마다 단추 줄이 붙지 않게) */
  function renderOldActions(unitId: number): ReactNode {
    const bar = renderPickBar(isSolo ? "new" : "old", unitId);
    const unit = paperModel?.units.get(unitId);
    if (!canEdit || mode !== "old" || !unit || !unit.can_unmerge || hasUnitDraft(unit)) return bar;
    return (
      <>
      {bar}
      <SplitUnitActions
        key={unit.id}
        testIdPrefix="assign"
        unitId={unit.id}
        canUnpair={false}
        canUnmerge
        busy={busy}
        onUnpair={() => undefined}
        onUnmerge={() => runUnitEdit(leftShape, { type: "unmerge", unit_id: unit.id }, t("split.didUnmerge"), null)}
      />
      </>
    );
  }

  function buildTables(docId: number, unitIds: readonly number[]): Map<number, { rows: number; cols: number; cells: CellSource[] }> {
    return buildTablesOf(readLiveView(docId), unitIds);
  }

  /** 그 보기의 표 단위 → 칸 문장과 표 크기 - 렌더 중에 부를 때는 그려진 보기(viewOf)를 넘긴다(liveRef는 아래에서 만든다) */
  function buildTablesOf(source: DocumentView | null, unitIds: readonly number[]): Map<number, { rows: number; cols: number; cells: CellSource[] }> {
    const tables = new Map<number, { rows: number; cols: number; cells: CellSource[] }>();
    if (!source) return tables;
    for (const unitId of unitIds) {
      const unit = source.units.find((item) => item.id === unitId);
      if (!unit || unit.kind !== "table" || unit.table_id === null) continue;
      const table = source.tables.find((item) => item.id === unit.table_id);
      const cells = source.units
        .filter((item) => item.group_unit_id === unit.id && item.kind === "cell_sentence")
        .map((item) => {
          const block = source.blocks.find((candidate) => candidate.id === item.block_id);
          return { id: item.id, lang: item.lang, text: item.text, row: block?.row_index ?? item.row_index ?? 0, col: block?.col_index ?? 0 };
        });
      tables.set(unit.id, { rows: table?.n_rows ?? 1, cols: table?.n_cols ?? 1, cells });
    }
    return tables;
  }

  /** 줄의 표·그림에 묶인 캡션 단위 - 저장 요청의 캡션 새 문장 출처(buildTables의 칸 문장과 같은 길) */
  function buildCaptions(docId: number, unitIds: readonly number[]): Map<number, CaptionUnit[]> {
    const captions = new Map<number, CaptionUnit[]>();
    const source = readLiveView(docId);
    if (!source) return captions;
    for (const unitId of unitIds) {
      const units = source.units.filter((item) => item.kind === "caption" && item.group_unit_id === unitId);
      if (units.length > 0) captions.set(unitId, units.map((item) => ({ id: item.id, lang: item.lang, text: item.text })));
    }
    return captions;
  }

  /**
   * 묶음 저장 응답의 짝 정리를 화면에 반영한다 - 짝은 서버가 같은 저장 안에서 확정하거나 푼다(제품 명세 §6.5).
   * 푼 짝이 있을 때만 원문 보기를 다시 받는다 - 줄은 보기의 짝에서 나온다. 확정만 됐으면 줄이 그대로이고 이 화면은 짝 상태도 문서 revision도 쓰지 않는다.
   * 이 줄의 짝이 풀렸으면(짝 안의 삭제한 단위 등 - 잇기는 짝을 풀지 않는다, F1) 거르기 자리의 짝 줄을 풀린 줄들로 바꾼다 - 남은 문장이 목록에서 사라지지 않게.
   */
  function applyPairSettle(savedRow: ClassifyRow, saved: Group) {
    const dissolved = saved.pairs_dissolved ?? [];
    if (dissolved.length > 0) requestReload({ ...NO_RELOAD_ASK, docs: "all" });
    if (savedRow.pairId === null || !dissolved.includes(savedRow.pairId)) return;
    setSnapshot((prev) => prev && { ...prev, keys: prev.keys.flatMap((key) => (key === savedRow.key ? listUnpairedKeys(savedRow) : [key])) });
    showToast(t("assign.pairDissolved"));
  }

  /** 이 저장에 사유가 꼭 있어야 하는 까닭 - 없으면 null. 삭제·이동은 선택이다(비면 결과물이 "삭제"·"이동"으로 적는다, 요청서 4번) */
  function readReasonNeed(action: "confirm" | "hold", target: Destination | null = destination): "hold" | "duplicate" | null {
    if (action === "hold") return "hold";
    const ids = target?.kind === "link" ? target.targetIds : [];
    return new Set(ids.map((id) => findWrittenRow(id)?.target_doc_id)).size > 1 ? "duplicate" : null;
  }

  /** 사유 창을 연다 - 장벽 뒤에서 되살린 글쇠가 열었으면 답할 때까지 뒤의 글쇠가 기다린다 */
  function openRemark(need: "hold" | "duplicate", then: "confirm" | "hold") {
    setRemarkEdit({ kind: "row", need, then, askId: commands.openAsk() });
  }

  /**
   * 판단 저장 - 누른 순간의 줄 · Unit · 초안을 잡아 큐에 세우고 고름을 다음 박스로 옮긴다(A1-R2). reasonOverride는 Remark 창에서 방금 확인한 사유,
   * pick은 방금 고른 삭제 · 추천 첫 카드 - 초안 상태가 아직 반영되기 전이라 직접 넘긴다
   */
  function runSave(action: "confirm" | "hold", reasonOverride?: string, pick?: DecidePick) {
    const isDeletePick = pick?.kind === "delete";
    // 앞의 장벽이 어느 박스를 고를지 모른다 - 쌓아 두었다가 그 고름에서 다시 누른다
    if (commands.isDeferring()) {
      commands.enqueue({ kind: "press", act: isDeletePick ? "delete" : action, reason: reasonOverride });
      return;
    }
    if (!row) return;
    const rowDraft = pick?.draft ?? draft;
    // 줄의 묶음을 아직 못 받았으면 저장된 곳도 캡션도 모른다 - 나갈 때 받아서 본다(못 지키면 멈춰 알린다)
    const isLoaded = !isRowLoading;
    const target = rowDraft.destination ?? (isLoaded ? savedDestination : null);
    const isSavedUnknown = target === null && !isLoaded && rowUnits.some((unit) => unit.decision.disposition !== "unassigned");
    // 보낼 곳 없이는 보류만 된다(처분 unassigned + hold, 사유는 hold_reason)
    if (target === null && !isSavedUnknown && action !== "hold") return;
    if (action === "confirm" && hiddenPlace !== null && !isDeletePick) {
      showToast(t("assign.hidden.confirm"), "error");
      return;
    }
    // 이동한 줄은 배정 취소 말고는 저장하지 않는다 - 보류(⇧H)도 짝의 다른 쪽까지 쓰지 못하게 막는다
    if (legacyMove !== null) {
      showToast(t("assign.legacyMove.confirm"), "error");
      return;
    }
    if (action === "confirm" && isRefGate) {
      // 참조 줄 제안이 남았다 - 결정 전에 번호만 확인한다(오른쪽 칸 맨 위 카드). ↵·메뉴·사유 창 뒤 확정이 모두 여기를 지난다
      showToast(t("assign.ref.checkFirst"), "error");
      return;
    }
    // 삭제·이동은 캡션 없이도 된다 - 지금 초안(새 문서 자리)의 캡션 조건을 따르지 않는다
    if (action === "confirm" && isLoaded && isCaptionGateFor(target) && !isDeletePick) {
      // 캡션 없는 표·그림 - 단추는 꺼져 있고, ↵·메뉴 확정도 같은 까닭으로 멈춘다
      showToast(t("assign.caption.needed"), "error");
      return;
    }
    const reason = reasonOverride ?? reasonNow;
    const need = isDeletePick ? null : readReasonNeed(action, target);
    if (need !== null && !reason.trim()) {
      // 알림만 띄우지 않고 사유 창을 연다 - 확인하면 이 저장을 잇는다
      openRemark(need, action);
      return;
    }
    const saveRow = row;
    // 고르지 않은 카드의 문장이 든 묶음은 아직 부르지 않았다 - 나갈 때 받아 전제를 본다
    const isGroupKnown = isLoaded && (pick?.kind !== "card" || listJoinedTargetIds(target).every((id) => knownTargets.has(id)));
    const groups = isGroupKnown && groupData !== null ? [groupData, ...(pickedGroups.data ?? [])] : null;
    const isDelete = target !== null ? target.kind === "delete" : isRowDeleted;
    // 다음 미확정 줄로 - 지금 줄은 거르기 자리에 남는다. 놓인 문장에 잇기는 그 줄에 머문다(MD 1 F12 E4). 짝째 잇기는 짝을 풀지 않아 장벽이 없다(F1)
    const next = shouldAdvanceAfterSave({ action, destinationKind: target?.kind ?? null }) ? pickNextAfterSave(saveRow, isDelete ? "below" : "open") : null;
    const command: Extract<WriteCommand, { kind: "save" }> = {
      kind: "save",
      action,
      docId: saveRow.documentId,
      rowKey: saveRow.key,
      unitIds: saveRow.unitIds,
      boxId: pickedBoxId !== null && saveRow.unitIds.includes(pickedBoxId) ? pickedBoxId : saveRow.unitIds[0],
      destination: rowDraft.destination,
      draft: rowDraft,
      before: pick ? pick.before : rowDraft,
      reason,
      seen: readSeen(saveRow.unitIds),
      groups,
      isChecked: isGroupKnown,
      isPick: isDeletePick,
      nextKey: next?.key ?? null,
      // 엮은 문서의 칸에 놓는 확정은 어디 몇 번이 되는지 알리고 되돌리기를 단다(MD 2 S3) - 저장 전 자리로 센다
      placedNote: action === "confirm" && !pick ? formatPlacedToast() : null,
    };
    // 갈 다음 박스가 없어 머문 줄에서 같은 것을 또 누름 - 이미 줄에 있다
    if (isRepeatedSave(commands.listUnsettled(), command)) return;
    commands.enqueue(command);
    // 저장했으면 메뉴의 고름은 끝났다 - 다음 줄이 없거나 같은 줄에 남아도 닫는다
    if (next === null) return;
    focusCtl.pick({ side: "old", pick: { kind: "unit", docId: saveRow.documentId, unitId: next.unitId } }, true);
    scrollToUnit(next.unitId);
  }

  /** 판단 저장의 보내기 - 판단 revision은 앞 응답의 것이 이기고(A1-R4), 그 뒤 쓴 것이 든 묶음은 다시 받는다 */
  async function sendSave(command: Extract<WriteCommand, { kind: "save" }>, ctx: SendContext) {
    const { action, docId, rowKey, draft, reason, isPick } = command;
    const unitIds = [...command.unitIds];
    const units = unitIds.map((id) => liveRef.current.unitMap.get(id)).filter((unit): unit is UnitRow => unit !== undefined);
    const isUsable = !ctx.isRetry && command.groups !== null && command.groups.every(writeLog.isFresh) && units.every((unit) => writeLog.pickRevision(unit.unit_id, 0) !== null);
    const group = isUsable && command.groups !== null ? mergeGroups([...command.groups]) : await loadSaveGroup(unitIds, command.destination, ctx.isRetry ? [] : (command.groups ?? []));
    const savedPlace = readDestination(group, unitIds);
    const destination = command.destination ?? savedPlace;
    if (destination === null && action !== "hold") throw new CommandRefusal(t("assign.queue.noPlace"));
    if (!command.isChecked && !isPick) checkSave(command, group, destination);
    const revisionOf = (unit: UnitRow) => writeLog.resolveRevision(unit.unit_id, command.seen, group.units.find((item) => item.unit_id === unit.unit_id)?.decision.revision ?? unit.decision.revision);
    // 고친 칸만 글을 보낸다 - 손대지 않은 AI 제안은 글·종류를 비워 보내 제안 그대로 받는다
    const context = {
      units: units.map((unit) => ({ id: unit.unit_id, kind: unit.kind, lang: unit.lang, text: unit.text, content_start: unit.content_start, revision: revisionOf(unit), pair_id: unit.pair_id })),
      group,
      tables: buildTables(docId, unitIds),
      captions: buildCaptions(docId, unitIds),
    };
    const body = buildGroupSave({ ...draft, destination, reason }, context, action, action === "hold" ? reason.trim() : "");
    // Use로 받은 제안을 싣는다 - 서버가 판단에 잇고 채택(그대로·고침·버림)을 남긴다
    if (draft.suggestionId) body.suggestion_id = draft.suggestionId;
    // 끌어 놓은 자리를 실은 저장이면 미리 고침도 그 자리에 넣는다 - 끝에 넣으면 다시 읽을 때 줄이 뛴다
    const sectionKey = getSectionKey(destination);
    const at = draft.position && sectionKey !== null && body.targets.some((target) => target.position !== undefined) ? { sectionKey, after: draft.position.after } : null;
    // 놓인 문장에 잇기도 출처를 잇는 일이라 알림의 되돌리기 이름이 잇기다
    const op = destination?.kind === "join" && action === "confirm" ? "link" : pickSaveOp({ action, destinationKind: destination?.kind ?? null, savedLinkIds: savedPlace?.kind === "link" ? savedPlace.targetIds : [], nextLinkIds: !isPick && destination?.kind === "link" ? destination.targetIds : [] });
    const saved = await saveGroup(bundleId, body, buildUndo({ op, focus_unit_id: unitIds[0] }));
    noteSaved(saved);
    markRecorded();
    if (command.placedNote !== null) showToast(command.placedNote, "ok", { action: { label: t("common.undo"), run: () => undoStepRef.current("undo") } });
    else showToast(action === "hold" ? t("classify.held") : t("classify.confirmed"));
    const savedRow = liveRef.current.rowMap.get(rowKey);
    if (savedRow !== undefined) applyPairSettle(savedRow, saved);
    if (action === "confirm" && destination?.kind === "join" && liveRef.current.activeKey === rowKey) setEditFocus({ key: rowKey });
    if (action === "confirm" && !isPick && destination !== null) showSent(unitIds, destination, saved, command.nextKey ?? rowKey, at);
    // 추천 카드로 New 문장에 이은 확정도 잇기다 - 번호 줄이면 하위를 묻는다(F18-R1)
    if (action === "confirm" && !isPick && destination?.kind === "link") askChildren(docId, rowKey, unitIds, destination.targetIds);
    dropSentDraft(rowKey, draft, reason);
    requestReload(askAll(false));
  }

  /** 저장에 실을 관계 묶음 - 줄의 Unit과 고른 문장들의 것. seen은 누른 때 보고 있던 묶음이라 새 문장의 revision은 그것으로 잠근다 */
  async function loadSaveGroup(unitIds: number[], destination: Destination | null, seen: readonly Group[]): Promise<Group> {
    const group = await loadRowGroup(bundleId, unitIds);
    const known = new Set(group.targets.map((target) => target.id));
    const missing = listJoinedTargetIds(destination).filter((id) => !known.has(id));
    const whole = missing.length === 0 ? group : mergeGroups([group, ...(await Promise.all(missing.map((id) => getGroupByTarget(bundleId, id))))]);
    return { ...whole, targets: writeLog.lockTargets(whole.targets, seen) };
  }

  /** 누를 때 묶음이 없어 보지 못한 전제 - 어기면 보내지 않고 멈춰 까닭을 알린다(참조 줄은 누를 때 보았다) */
  function checkSave(command: Extract<WriteCommand, { kind: "save" }>, group: Group, destination: Destination | null) {
    if (command.action === "confirm" && !liveRef.current.isDrafting && readHiddenPlace(destination, liveRef.current.labelOptions) !== null) throw new CommandRefusal(t("assign.hidden.confirm"));
    const row = liveRef.current.rowMap.get(command.rowKey);
    const view = readLiveView(command.docId);
    if (command.action === "confirm" && row && view && isCaptionGate(row, destination, new Map(view.units.map((unit) => [unit.id, unit])), command.draft, group)) throw new CommandRefusal(t("assign.caption.needed"));
    if (readReasonNeed(command.action, destination) !== null && !command.reason.trim()) throw new CommandRefusal(t("remark.need.duplicate"));
  }

  /** 저장 응답 - 새 판단 revision을 적고 줄에 얹는다(큐가 빌 때 다시 받기 전에 화면이 먼저 안다) */
  function noteSaved(saved: Group) {
    writeLog.noteSaved(saved);
    docViews.patchDecisions(new Map(saved.units.map((unit) => [unit.unit_id, unit.decision])));
  }

  /**
   * 확정 뒤 고를 박스 - 고른 박스 둘레에서 같은 문서 · 같은 탭 · 거르기 목록 안, 되감기 없이(Assign 피드백 2026-11-20 항목 1).
   * 삭제는 바로 아래 박스(이미 삭제한 접힌 줄은 건너뜀), 다른 확정은 아래로 첫 미확정 박스. 저장 중인 것도 센다(lib/next-box-model)
   */
  function pickNextAfterSave(saved: ClassifyRow, mode: "below" | "open"): { key: string; unitId: number } | null {
    return pickNextBox({
      order: navKeys,
      rowMap,
      rowOfUnit,
      listed: new Set(listKeys),
      isByRow: isPairView,
      // 표 탭에서는 다음 박스도 그 문서의 표에서, 다른 탭에서는 접힌 표를 건너뛴다(J/K와 같다, 11-23 명세 E2)
      readTab: (unitId) => (paperModel === null ? (partOf?.get(unitId) ?? "body") : readStepTab(paperModel.tableBlocks, paperModel.units, oldTableFold.folded, activePart === "tables", unitId, partOf?.get(unitId) ?? "body")),
      isDeleted: (key) => rowMap.get(key)?.unitIds.every((id) => isDeletedUnit(unitMap.get(id))) ?? false,
      from: saved.key,
      fromUnitId: pickedBoxId,
      mode,
      pending: readPendingOutcomes(commands.listUnsettled()),
    });
  }

  const isRowLoading = groupPending || pickedGroups.isLoading;

  // 삭제 바로 확정(우클릭 메뉴·Del) - 초안에도 넣어 오른쪽 칸이 따라오고, 저장은 그 초안이 그려지기 전이라 보낼 곳을 직접 넘긴다
  function decideNow(next: Extract<Destination, { kind: "delete" }>) {
    if (!row || !canEdit) return;
    const before = drafts[row.key] ?? null;
    const picked: PageDraft = { ...draft, destination: next, position: null, suggestionId: null };
    if (!commands.isDeferring()) setDrafts((prev) => ({ ...prev, [row.key]: picked }));
    runSave("confirm", undefined, { kind: "delete", draft: picked, before });
  }

  // --- 확정 단추(= ↵)가 지금 할 일 - 단추의 이름 · 색 · 꺼짐과 글쇠가 같은 답을 읽는다(lib/primary-model) ---
  // 묶음을 받는 중인 정한 줄은 저장된 곳이 있다 - 추천 첫 카드로 덮지 않고 나갈 때 저장된 곳을 읽는다
  const isSavedUnknown = isRowLoading && rowUnits.some((unit) => unit.decision.disposition !== "unassigned");
  const isSimilarFresh = similar.data?.key === similarKey;
  // 앞 줄의 비슷한 문장은 화면에만 남는다 - 확정할 카드로 보지 않는다(추천의 차례가 AI · 같은 글 · 비슷한 글이라 남는 것이 앞머리다)
  const primaryCards = isSavedUnknown ? [] : isSimilarFresh ? recommendations : recommendations.filter((rec) => rec.source !== "similar");
  // 고른 줄이 든 벗긴 표에 뜬 AI 순서 미리보기 - 지금 덩이와 같은 줄 집합일 때만 용지에 뜬다
  // 마지막에 누른 쪽의 용지 - 양 단의 New를 눌렀으면 그 문서의 제안(문서마다 한 벌)
  const shapeUnwrapAi = shape !== null && shape === rightShape ? newUnwrapAi : unwrapAi;
  const orderUnitIds = hasSolo ? soloUnits.map((unit) => unit.id) : (row?.unitIds ?? []);
  const orderTableId = canEdit && !isPairView && shapeModel !== null ? (orderUnitIds.map((id) => shapeModel.unwrapLines.get(id)).find((id) => id !== undefined) ?? null) : null;
  // 한글 표처럼 하기는 Old 영어 표에만(table-follow 설계 §9) - 마지막에 누른 쪽이 New 용지면 AI 순서 제안으로
  const orderFollow = orderTableId !== null && shape?.side === "old" ? followPlan.plans.get(orderTableId) : undefined;
  const orderPreview = readOrderPreview(orderTableId);
  function readOrderPreview(tableId: number | null): { tableId: number; order: readonly number[]; isSame: boolean } | null {
    const order = tableId === null ? undefined : shapeUnwrapAi.previews.get(tableId);
    if (tableId === null || order === undefined || shapeModel === null) return null;
    const current = shapeModel.order.filter((id) => shapeModel.unwrapLines.get(id) === tableId);
    return isUnwrapSuggestionApplicable(current, order) ? { tableId, order, isSame: isUnwrapSuggestionUnchanged(current, order) } : null;
  }
  // --- 박스 아래 단추 줄(lib/pick-bar-model) - 단추 줄 · Enter · 확정 단추가 같은 답을 읽는다(쪼개기 먼저 §8) ---
  // 이미 쓴 New 문서의 박스 - 누른 Unit의 새 문장 · 칸인지 · 출처(덩이 모양은 용지의 얹기 층과 같은 규칙)
  const newOverlayBase = useMemo(() => buildNewOverlay({ rows: isComposedDoc ? [] : written.filter((item) => item.target_doc_id === newDocId), candidateIds: NO_NUMBERS, pickedIds: NO_NUMBERS, focusId: focusNew, aiFilter: null, openAiSections: NO_SECTION_KEYS }), [isComposedDoc, written, newDocId, focusNew]);
  const newBoxes = newOverlayBase.boxes;

  // --- 같은 문장 찾기(F7, lib/assign-find-model) - New 칸 위 띠와 인스펙터 보낼 곳의 한 줄. 화면에 받은 New 문장 목록에서 거르고 서버에 묻지 않는다 ---
  // at은 Enter · Shift+Enter로 밟은 찾은 곳(아직이면 null). 띠를 닫으면 null - New 용지가 원래 보기로 돌아간다
  const [find, setFind] = useState<{ query: string; at: number | null } | null>(null);
  // 찾기로 접은 New 용지의 펼침 - 글을 바꾸거나 다시 열면 모두 접힌다(Old 필터 접기와 같은 손잡이)
  const [findFoldOpen, setFindFoldOpen] = useState<FoldOpen>(EMPTY_FOLD_OPEN);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  // 찾을 New 문서 - 문장 목록이 바뀔 때만 문서마다 묶고 글을 미리 정규화한다(숨긴 줄은 모델이 뺀다), 문서 차례는 New 칸 문서 고르개와 같다
  const findDocs = useMemo(() => buildFindDocs(writtenList.data ?? []), [writtenList.data]);
  const findQuery = find?.query ?? null;
  const findResult = useMemo(() => (findQuery === null ? null : findInNewDocs(findQuery, findDocs, hiddenTargetIds)), [findQuery, findDocs, hiddenTargetIds]);
  // 연 New 문서의 걸린 박스 - 걸린 것이 없으면 접지 않는다(빈 용지 대신 원문, 띠가 "이 문서에는 없음"을 알린다). 엮은 문서는 찾지 않는다
  // 연 New 문서의 걸린 새 문장 - New 용지의 AI 거르기가 이 줄들은 접지 않는다(new-overlay-model keepTargetIds)
  const findDocHits = useMemo(() => (findResult === null || isComposedDoc ? NO_FIND_HITS : new Set(listDocHits(findResult, newDocId))), [findResult, isComposedDoc, newDocId]);
  const findMatch = useMemo(() => {
    const unitIds = mapFindMatches(findDocHits, newOverlayBase.unitOfTarget);
    return unitIds.size > 0 ? unitIds : null;
  }, [findDocHits, newOverlayBase]);
  // 찾는 동안 걸린 칸이 든 접은 표는 펴서 그린다 - 그리는 값만이라 접힘 기억(table-fold-prefs)은 그대로, 띠를 닫으면 다시 접혀 보인다. 다른 문서로 가도 그 문서를 받으면 같은 셈
  const findOpenTables = findMatch === null || newModel === null || newTableFold.folded.size === 0 ? null : new Set([...findMatch].flatMap((unitId) => findUnitTable(newModel.tableBlocks, unitId, newModel.units) ?? []).filter((tableId) => newTableFold.folded.has(tableId)));
  const newTableFoldShown: FoldedTables = findOpenTables === null || findOpenTables.size === 0 ? newTableFold : { ...newTableFold, folded: new Set([...newTableFold.folded].filter((tableId) => !findOpenTables.has(tableId))) };
  /** 그 Old 줄에 이어진 새 문장(칸 문장 포함) - 묶음을 받기 전에 New 문장 목록에서 바로 안다 */
  function listRowLinks(unitIds: readonly number[]): number[] {
    const ids = new Set<number>();
    for (const item of written) {
      if (item.source_unit_ids.some((id) => unitIds.includes(id))) ids.add(item.target_id);
      for (const cell of item.table?.cells ?? []) if (cell.source_unit_ids.some((id) => unitIds.includes(id))) ids.add(cell.target_id);
    }
    return [...ids];
  }
  /** 그 New 박스를 지금 이을 수 없는 까닭(제목 · 머리말 …) - 없으면 null. 통째로 고른 New 표는 Old 표 한 줄만 잇는다(F4) */
  function readNewWhy(unitId: number): string | null {
    const unit = newModel?.units.get(unitId);
    if (newBoxes.get(unitId)?.isWholeTable) return readWholeTableWhy({ isOldTable: isOldTableRow, isMany: checked.size > 0 || checkedNew.size > 0 });
    return unit ? readUnlinkableKey(unit, newBoxes.get(unitId), newTabs?.tabOf.get(unitId) ?? "body", canLinkHeadings(newView)) : null;
  }
  // 이을 New - New 여럿 고름이 있으면 그것(Shift · Ctrl · ⇧G), 없으면 New 고름 하나. 범위에 쓸려 든 지금 이을 수 없는 박스는 건너뛰고 센다(모두 그렇다면 막는다)
  const newLink = listNewLinkIds(newPicks, checkedNew, readNewWhy);
  const newSkipped = checkedNew.size > 0 ? newLink.skipped : 0;
  const pickedNewUnits = checkedNew.size > 0 ? newLink.ids : isNewShown && newPick.kind === "unit" ? newPick.unitIds : [];
  const pressedTargets = pickedNewUnits.flatMap((id) => {
    const box = newBoxes.get(id);
    return box?.isLinkable || box?.isWholeTable ? [box.targetId] : [];
  });
  const rowLinks = row ? listRowLinks(row.unitIds) : [];
  const newWhy = pickedNewUnits.map(readNewWhy).find((key) => key !== null) ?? null;
  const lastBoxId = hasSolo ? newUnitId : pickedId;
  const lastUnit = lastBoxId === null ? undefined : shape?.model.units.get(lastBoxId);
  const lastMenu = lastUnit ? buildUnitMenu(shape, lastUnit) : null;
  const barTools = lastMenu ? readPickTools(lastMenu.edit, lastUnit?.kind) : [];
  /** 이은 New 문장(칸 문장 포함)의 언어 - 목록에 아직 없으면 undefined */
  function readTargetLang(targetId: number): ViewUnit["lang"] | undefined {
    return writtenMap.get(targetId)?.lang ?? cellOwners.get(targetId)?.table?.cells.find((cell) => cell.target_id === targetId)?.lang;
  }
  const formatTargetLabel = (targetId: number) => { const target = findWrittenRow(targetId); return target ? `${target.doc_code} ${cellPlaces.get(targetId) ?? (target.section_path || target.order_index)}` : String(targetId); };
  // --- 여러 줄 잇기(F3) - Old 줄을 여럿 고른 채 New를 골랐을 때의 계획. 띠 · Enter · 끌어 놓기가 같은 계획을 쓴다(lib/multi-link-model, 공용 계약 C3) ---
  /** 그 줄들을 잇기에 실을 꼴로 - 문서 순서의 자리와 줄 단위(짝이면 모두). keepLinks면 지금 이음을 남긴다(더해 잇기) */
  function listManyOlds(rowKeys: readonly string[], keepLinks = false): MultiLinkOld[] {
    const place = new Map(rows.map((item, index) => [item.key, index]));
    return rowKeys.flatMap((key) => {
      const item = rowMap.get(key);
      if (!item) return [];
      const units = item.unitIds.flatMap((id) => { const unit = unitMap.get(id); return unit ? [{ id, lang: unit.lang, pair_id: unit.pair_id, disposition: unit.decision.disposition }] : []; });
      return [{ rowKey: key, order: place.get(key) ?? 0, units, ...(keepLinks ? { keep: listRowLinks(item.unitIds) } : {}) }];
    });
  }
  /** 그 새 문장을 New 하나로 - 한/영 짝 문장은 함께 한 자리다(하나로 센다) */
  function buildManyNew(targetId: number, order: number, boxIds: readonly number[]): MultiLinkNew {
    return buildManyNewOf([targetId], order, boxIds);
  }
  /** 그 새 문장들을 한 줄이 갈 New 하나로 - 같은 글이 New 여러 곳에 있을 때(F6 1:다) 한 줄이 그 모두에 이어진다 */
  function buildManyNewOf(targetIds: readonly number[], order: number, boxIds: readonly number[]): MultiLinkNew {
    const targets = addPartnerTargets([...targetIds], writtenMap).map((id) => ({ key: id, lang: readTargetLang(id) ?? ("neutral" as const), partner_target_id: writtenMap.get(id)?.partner_target_id ?? null }));
    // 그 문장에 지금 이어진 Old - 문장당 출처 상한(200)을 셀 때 더한다
    const readSources = (id: number) => writtenMap.get(id)?.source_unit_ids ?? cellOwners.get(id)?.table?.cells.find((cell) => cell.target_id === id)?.source_unit_ids ?? [];
    return { order, targets, boxIds, linked: new Map(targets.map((target) => [target.key, readSources(target.key)])) };
  }
  /** 확정을 막는 줄의 까닭(참조 번호 · 이동한 줄) - 한 줄 잇기의 blockKey와 같은 규칙을 줄마다 본다. 없으면 null */
  function readManyBlockKey(rowKeys: readonly string[]): string | null {
    for (const key of rowKeys) {
      const item = rowMap.get(key);
      if (!item) continue;
      const isRefBlocked = item.status !== "confirmed" && item.unitIds.some((id) => isRefPending(viewUnitMap.get(id)));
      const blockKey = readConfirmBlockKey({ isRefGate: isRefBlocked, isCaptionGate: false, isLegacyMove: describeLegacyMove(item.unitIds.flatMap((id) => unitMap.get(id) ?? [])) !== null });
      if (blockKey !== null) return blockKey;
    }
    return null;
  }
  // 한 단으로 연 New에서는 Old 줄이 보이지 않는다 - 남아 있는 Old 여럿 고름에 잇지 않는다(New 여럿 고름은 위쪽 바의 일만)
  const isManyOn = checked.size > 0 && !isSolo && pickedNewUnits.length > 0;
  const manyKeys = checked.size > 0 ? listLinkKeys({ ...oldPickMeta, checked }) : [];
  const manySkipped = checked.size - manyKeys.length;
  const manyOlds = isManyOn ? listManyOlds(manyKeys) : [];
  const manyNews: MultiLinkNew[] = [];
  if (isManyOn) {
    // 문서 순서 - 원문 자리(pos_seq), 한 문단에서 나뉜 문장은 시작 자리로(줄 이동 차례와 같은 기준)
    const placeOf = (unitId: number) => { const unit = newModel?.units.get(unitId); return [unit?.pos_seq ?? 0, unit?.spans[0]?.[1] ?? 0] as const; };
    const ordered = [...pickedNewUnits].sort((a, b) => placeOf(a)[0] - placeOf(b)[0] || placeOf(a)[1] - placeOf(b)[1]);
    for (const unitId of ordered) {
      const box = newBoxes.get(unitId);
      if (!box?.isLinkable) continue;
      const held = manyNews.find((item) => item.targets.some((target) => target.key === box.targetId));
      // 짝 New의 두 박스를 모두 골랐으면 한 자리다 - 번호만 두 박스에 붙는다
      if (held) held.boxIds = [...(held.boxIds ?? []), unitId];
      else manyNews.push(buildManyNew(box.targetId, manyNews.length, [unitId]));
    }
  }
  const manyPlan = isManyOn ? planMultiLink(manyOlds, manyNews) : null;
  const manyNumbers = manyPlan === null ? null : readManyNumbers(manyOlds, manyNews);
  const pickBar = buildPickBar({
    canEdit: canEdit && !isPairView,
    mode,
    isPicking: pairSource !== null || captionPickBundle !== null,
    // New만 여럿 고른 때도 단추 줄이 없다(위쪽 바가 맡는다) - Old 줄을 하나 골랐으면 그 줄을 고른 New 모두에 잇는 단추 줄이다
    isMultiPick: checked.size > 0 || (checkedNew.size > 0 && row === null),
    many: manyPlan === null ? null : { plan: manyPlan, labelOf: (target) => formatTargetLabel(target.targets[0]?.key ?? -1), blockKey: readManyBlockKey(manyKeys), whyKey: newWhy, skipped: manySkipped },
    // 칸 박스 - 손질은 더보기로만(칸 안은 폭이 좁다). 아직 표인 표의 칸을 고른 Old도 같다(C1-R3)
    isCell: hasSolo ? newUnitId !== null && newBoxes.get(newUnitId)?.kind === "cell" : panel.side === "old" && pickScope?.group?.kind === "table",
    // Old 줄을 Shift로 여럿 고르는 중이면 Old 쪽 - 일괄 확정은 확정 단추가 맡는다
    last: checked.size > 0 ? "old" : isSolo ? (newUnitId !== null ? "new" : null) : panel.side,
    act: picks.act,
    old: row !== null && pickedId !== null ? { rowKey: row.key, unitId: pickedId, isConfirmed: row.status === "confirmed", savedTargetIds: rowLinks, blockKey: readConfirmBlockKey({ isRefGate, isCaptionGate: false, isLegacyMove: legacyMove !== null }) } : null,
    new: newUnitId !== null ? { unitId: newUnitId, targetIds: readLinkTargets(pressedTargets, rowLinks, writtenMap), additive: checkedNew.size > 0, hasSources: pickedNewUnits.some((id) => (newBoxes.get(id)?.sourceIds.length ?? 0) > 0), whyKey: newWhy, isTable: newBoxes.get(newUnitId)?.isWholeTable ?? false } : null,
    tools: barTools,
  });
  const barLink = pickBar.link;
  // 짝째 잇기가 옮기는 짝의 다른 이음(F1-R4) - 띠에 "짝 EN도 C-7 → C-3"으로 미리 보이고 Enter가 함께 옮긴다. 고른 박스 자신의 바꿔 잇기는 단추가 말한다
  const barLangs = barLink !== null && barLink.kind !== "unlink" ? barLink.result.map(readTargetLang) : [];
  const pairMoves = barLink === null || barLangs.length === 0 || barLangs.some((lang) => lang === undefined) ? [] : planPairLink({
    olds: rowUnits.map((unit) => ({ id: unit.unit_id, lang: unit.lang, pair_id: unit.pair_id, disposition: unit.decision.disposition })),
    news: barLink.result.map((id, index) => ({ key: id, lang: barLangs[index] ?? "neutral", partner_target_id: null })),
    links: new Map(rowUnits.map((unit) => [unit.unit_id, listRowLinks([unit.unit_id])])),
  }).moved.filter((move) => move.unitId !== pickedId);
  // 표째 잇기의 미리보기(F4-R3) - "표째 · 변경 없음" · "표째 · 수정 · 칸 n개 다름" · "격자가 다름(3x2 → 4x2)"
  const barTable = barLink?.isTable && barLink.kind !== "unlink" && row !== null ? planWholeTable(row.documentId, row.unitIds, barLink.targetIds) : null;
  // 단추 줄의 한 줄 알림 - 표째 잇기의 미리보기, 짝째 잇기가 함께 옮기는 이음과, New 범위에서 건너뛴 이을 수 없는 박스 수
  const pairMoveNote = [
    ...(barTable === null ? [] : [t(readTableLinkNote(barTable.plan).key, readTableLinkNote(barTable.plan).vars)]),
    ...pairMoves.map((move) => t("assign.pick.pairMoves", { lang: (unitMap.get(move.unitId)?.lang ?? "").toUpperCase(), from: formatTargetLabel(move.from), to: formatTargetLabel(move.to) })),
    ...(barLink !== null && barLink.kind !== "unlink" && newSkipped > 0 ? [t("assign.multi.skippedNew", { n: newSkipped })] : []),
  ].join(" · ");
  // 확정 단추가 잇기다 - 양쪽을 고른 채 박스를 눌렀을 때(이름 "잇기 → New n", ↵ 표시는 단추 줄에)
  const primaryLink = barLink !== null && barLink.kind !== "unlink" && pickBar.enter.kind !== "confirm" ? barLink : null;
  const primaryLinkLabel = primaryLink === null || !findWrittenRow(primaryLink.targetIds[0] ?? -1) ? "" : formatTargetLabel(primaryLink.targetIds[0] ?? -1);
  const draftLinkIds = barLink !== null && barLink.kind !== "unlink" ? barLink.targetIds : draft.destination?.kind === "link" ? draft.destination.targetIds : null;
  const linkPairs = buildLinkPairs(listLinkableRows(newRows.filter(isWrittenRow)), oldUnitIds, draftLinkIds !== null ? { units: rowUnits.map((unit) => ({ id: unit.unit_id, lang: unit.lang })), targetIds: [...draftLinkIds] } : null);
  const primaryPlan = planPrimary({
    canEdit,
    hasRow: row !== null,
    isDeletedLine: noisePick !== null,
    destination,
    recommendations: primaryCards,
    isSuggestedLoading: similar.isLoading && !isSimilarFresh,
    // 처음 받는 동안만 - 다시 받는 동안은 앞의 것이 있고, 오류로 비었으면 막지 않는다
    isFirstCardUnknown: [suggestions, matchSuggestions, identical].some((load) => load.data === null && load.isLoading),
    blockKey: destination !== null ? confirmBlockKey : readConfirmBlockKey({ isRefGate, isCaptionGate: isCaptionGateFor(primaryCards[0]?.destination ?? null), isHiddenPlace: hiddenPlace !== null, isLegacyMove: legacyMove !== null }),
    orderPreviewTableId: orderPreview !== null && !orderPreview.isSame ? orderPreview.tableId : null,
  });

  /** New 문장(칸 포함)마다 그 출처 - 표째 잇기가 걷을 Old 칸 이음을 센다 */
  function listWrittenLinks(): Array<{ targetId: number; sourceIds: readonly number[] }> {
    return written.flatMap((item) => [{ targetId: item.target_id, sourceIds: item.source_unit_ids }, ...(item.table?.cells ?? []).map((cell) => ({ targetId: cell.target_id, sourceIds: cell.source_unit_ids }))]);
  }

  /**
   * 표째 잇기(F4) - Old 줄의 표를 고른 New 표에 통째로 이을 때의 판정과 같은 요청에 실을 칸 이음. 표 단위는 짝이 없어(언어 중립, 짝 맺기가 거절) 줄의 표는 하나다(F4-R6 해당 없음). 고른 것에 이미 쓴 New 표가 없거나 Old 줄에 표가 없으면 null.
   * 판정은 서버 table_link.plan_table_link의 사본이고, dropped는 표째로 바꾸면 걷힐 칸 이음 수(R7 묻는 창)
   */
  function planWholeTable(docId: number, unitIds: readonly number[], targetIds: readonly number[]): { plan: TableLinkPlan; save: TableLinkSave; dropped: number } | null {
    // 번호 칸 번호 뒤 자리 - New 칸은 제 New 단위가 그 칸 글과 같을 때만(서버 load_new_cell_starts), Old 칸은 제 번호 열
    const newStartOf = (cell: { new_unit_id?: number | null; text: string }) => { const unit = cell.new_unit_id == null ? undefined : newModel?.units.get(cell.new_unit_id); return unit && unit.text === cell.text ? (unit.number?.content_start ?? 0) : 0; };
    const news = targetIds.flatMap((id) => { const target = writtenMap.get(id); return target?.kind === "table" && target.table ? [readNewTableSide(target.table, newStartOf)] : []; });
    // 렌더 중(단추 줄 미리보기)에도 부른다 - 그려진 보기에서 읽는다(buildTables의 liveRef는 이 아래에서 만들어져 렌더 중에는 아직 없다)
    const olds = [...buildTablesOf(viewOf(docId), unitIds).values()].map((old) => ({ ...old, cells: old.cells.map((cell) => ({ ...cell, content_start: viewUnitMap.get(cell.id)?.number?.content_start ?? 0 })) }));
    if (news.length === 0 || olds.length === 0) return null;
    const plans = olds.flatMap((old) => news.map((next) => planTableLink(old, next)));
    const taken = new Set<number>();
    // 한 New 칸에는 Old 칸 하나 - 고른 New 표가 여럿이어도 같은 칸을 두 번 싣지 않는다
    const cellLinks = plans.flatMap((plan) => plan.cellLinks).filter(([targetId]) => !taken.has(targetId) && taken.add(targetId));
    const save: TableLinkSave = { cellLinks, oldCellIds: olds.flatMap((old) => old.cells.map((cell) => cell.id)) };
    const plan = plans.find((item) => item.changeType === "rewritten") ?? plans[0];
    return { plan, save, dropped: countDroppedCellLinks(save, listWrittenLinks()) };
  }

  /**
   * 잇기 · 바꿔 잇기 · 더해 잇기 · 끊기 - 누른 순간의 줄과 문장을 잡아 줄에 세우고 즉시 다음 박스로(판단 저장과 같은 규칙). 잇고 나면 New 고름을 비운다.
   * 그 줄의 저장 안 한 초안은 버리고 알린다. 다른 New 문서 둘에 걸치면 사유 창을 거친다. keepPicks면 고름을 옮기지 않는다(칸 칩 × · 더보기의 끊기 · 끌어 놓기의 고른 줄)
   */
  function runLink(link: PickLink, remark: string | null = null, keepPicks = false, isTableAsked = false) {
    if (!keepPicks && commands.isDeferring()) {
      commands.enqueue({ kind: "press", act: "link" });
      return;
    }
    const linkRow = rowMap.get(link.rowKey);
    if (!linkRow || !canEdit || blockLegacyMove(linkRow.key)) return;
    if (link.reasonKey !== null) {
      showToast(t(link.reasonKey), "error");
      return;
    }
    const isUnlink = link.kind === "unlink";
    if (!isUnlink && remark === null && readReasonNeed("confirm", { kind: "link", targetIds: [...link.result] }) !== null && !(linkRow.key === activeKey ? reasonNow : "").trim()) {
      setRemarkEdit({ kind: "row", need: "duplicate", then: "link", link, askId: commands.openAsk() });
      return;
    }
    // 표째 잇기(F4) - 칸 ↔ 칸 이음을 같은 요청에 싣는다. 칸 단위로 이은 것이 있으면 묻고(R7), 표째를 끊으면 Old 칸 이음도 함께 걷는다
    const table = link.isTable ? planWholeTable(linkRow.documentId, linkRow.unitIds, isUnlink ? link.targetIds : link.result) : null;
    if (table !== null && !isUnlink && !isTableAsked && table.dropped > 0) {
      setTableAsk({ askId: commands.openAsk(), count: table.dropped, link, remark, keepPicks });
      return;
    }
    // 표째 끊기 - 남는 이음(link.result)에 표째로 이은 New 표가 또 있으면 그 칸 이음은 다시 싣는다(그 밖의 Old 칸 이음만 걷는다)
    const kept = isUnlink && table !== null ? planWholeTable(linkRow.documentId, linkRow.unitIds, link.result) : null;
    const tableSave = table === null ? null : isUnlink ? { cellLinks: kept?.save.cellLinks ?? [], oldCellIds: table.save.oldCellIds } : table.save;
    const next = isUnlink || keepPicks || mode === "unsourced" ? null : pickNextAfterSave(linkRow, "open");
    const pending = drafts[linkRow.key];
    if (pending !== undefined && hasDraftChange(pending)) {
      dropDraft(linkRow.key);
      showToast(t("assign.pick.linkedDropDraft"), "info");
    }
    commands.enqueue({ kind: "link", docId: linkRow.documentId, rowKey: linkRow.key, unitIds: linkRow.unitIds, boxId: resolveBoxUnit(link.unitId, viewUnitMap), targetIds: link.targetIds, result: link.result, link: link.kind, remark: remark ?? (linkRow.key === activeKey && draft.reason !== null ? draft.reason : null), seen: readSeen(linkRow.unitIds), nextKey: next?.key ?? null, table: tableSave });
    if (keepPicks) return;
    // 이은 New 여럿 고름은 다 썼다 - 출처 없는 New는 다음 문장을 같은 문서에서 고르니 New 고름이 풀리기를 기다리지 않는다
    dropNewPicks();
    if (mode === "unsourced") {
      // 출처 없는 New는 New가 이끈다 - 다음 출처 없는 문장을 고른다(누른 것이 아니라 Enter는 아직 잇기가 아니다)
      const after = unsourced.find((item) => !link.targetIds.includes(item.target_id));
      const fileId = after ? ((tobeData?.docs ?? []).find((doc) => doc.id === after.target_doc_id)?.document_id ?? null) : null;
      if (after && fileId !== null && after.new_unit_id != null) {
        setSelNew(after.target_id);
        focusCtl.pick({ side: "new", pick: { kind: "unit", docId: fileId, unitIds: [after.new_unit_id], additive: false } }, true);
      } else focusCtl.clear("new");
      return;
    }
    focusCtl.clear("new");
    if (next === null) return;
    focusCtl.pick({ side: "old", pick: { kind: "unit", docId: linkRow.documentId, unitId: next.unitId } }, true);
    scrollToUnit(next.unitId);
  }

  /**
   * 여러 줄 잇기(F3-R4) - 누른 순간의 계획을 잡아 명령 하나로 세운다(요청 하나 · 되돌리기 한 번). 이은 뒤 여럿 고름과 New 고름을 비운다.
   * 그 줄들의 저장 안 한 초안은 버리고 알린다(한 줄 잇기와 같다). 앞의 장벽이 고름을 바꿀 수 있으면 ↵를 쌓아 두었다가 그 고름에서 다시 누른다
   */
  function runLinkMany(plan: MultiLinkPlan, from: "enter" | "drop" | "panel") {
    if (!canEdit) return;
    if (from === "enter" && commands.isDeferring()) {
      if (commands.canQueueKey()) commands.enqueue({ kind: "key", key: "enter", shift: false, ctrl: false });
      return;
    }
    const sent = listPlanPairs(plan).flatMap(({ old }) => { const item = rowMap.get(old.rowKey); return item ? [{ rowKey: item.key, docId: item.documentId, unitIds: item.unitIds }] : []; });
    if (sent.length === 0) return;
    const stale = sent.filter((item) => { const pending = drafts[item.rowKey]; return pending !== undefined && hasDraftChange(pending); });
    for (const item of stale) dropDraft(item.rowKey);
    if (stale.length > 0) showToast(t("assign.pick.linkedDropDraft"), "info");
    const unitIds = sent.flatMap((item) => item.unitIds);
    commands.enqueue({ kind: "link_many", plan, rows: sent, boxId: resolveBoxUnit(sent[0].unitIds[0], viewUnitMap), seen: readSeen(unitIds) });
    setChecked(new Set());
    setCtxMenu(null);
    // 끌어 놓기는 New 고름과 상관없이 놓은 문장에 이었다 - 골라 둔 New는 그대로 둔다(한 줄 끌어 놓기와 같다)
    if (from === "enter") focusCtl.clear("new");
  }

  /** 띠의 잇기 단추 · Enter - 막는 까닭이 있으면 알리기만 한다 */
  function pressLinkMany() {
    const many = pickBar.many;
    if (many === null) return;
    if (many.reason !== null) showToast(t(many.reason.key, many.reason.vars), "info");
    else runLinkMany(many.plan, "enter");
  }

  /** 끌어 놓아 잇기 - 놓는 즉시 잇고 확정한다(1.2.0 피드백). 이미 이은 문장이면 알리기만, 막는 까닭이 있으면 알린다 */
  function dropLinkOn(rowKey: string, targetId: number, isAdding = false, isTable = false) {
    const dropRow = rowMap.get(rowKey);
    if (!dropRow) return;
    const saved = listRowLinks(dropRow.unitIds);
    const isRefBlocked = dropRow.status !== "confirmed" && dropRow.unitIds.some((id) => isRefPending(paperModel?.units.get(id)));
    const bar = buildPickBar({
      canEdit, mode: "old", isPicking: false, isMultiPick: false, isCell: false, last: "new", act: "pick",
      old: { rowKey, unitId: dropRow.unitIds[0], isConfirmed: dropRow.status === "confirmed", savedTargetIds: saved, blockKey: readConfirmBlockKey({ isRefGate: isRefBlocked, isCaptionGate: false, isLegacyMove: describeLegacyMove(dropRow.unitIds.flatMap((id) => unitMap.get(id) ?? [])) !== null }) },
      // 끄는 도중 Ctrl(⌘)을 누른 채 놓았으면 있던 이음에 더한다(F3-R8) - 단추 줄의 Ctrl+클릭 "더해 잇기"와 같은 판단
      // New 표 머리 줄에 놓았으면 표째(F4-R8) - 클릭과 같은 판단(isTable)
      new: { unitId: -1, targetIds: readLinkTargets([targetId], saved, writtenMap), additive: isAdding, hasSources: false, whyKey: null, isTable },
      tools: [],
    });
    selectRow(rowKey, false);
    if (bar.link === null) return;
    if (bar.enter.kind === "noop") showToast(t(bar.enter.noticeKey), bar.link.kind === "unlink" ? "info" : "error");
    else runLink(bar.link, null, true);
    if (bar.enter.kind !== "noop") {
      const next = pickNextAfterSave(dropRow, "open");
      if (next !== null) {
        focusCtl.pick({ side: "old", pick: { kind: "unit", docId: dropRow.documentId, unitId: next.unitId } }, true);
        scrollToUnit(next.unitId);
      }
    }
  }

  /**
   * 고른 줄 여럿을 끌어 New 문장에 놓았다(F3-R7) - 놓는 New는 하나라 모두 거기에, 요청 하나로 잇고 확정한다. 끄는 도중 Ctrl(⌘)이면 줄마다 있던 이음을 남기고 더한다(F3-R8).
   * 확정을 막는 줄(참조 번호 · 이동한 줄)이 섞였거나, 더해 잇기가 두 New 문서에 걸쳐 사유가 꼭 필요하면 잇지 않고 까닭을 알린다(여러 줄에는 사유 창을 열지 않는다)
   */
  function dropLinkMany(rowKeys: readonly string[], targetId: number, isAdding: boolean) {
    const blockKey = readManyBlockKey(rowKeys);
    if (blockKey !== null) {
      showToast(t(blockKey), "error");
      return;
    }
    const olds = listManyOlds(rowKeys, isAdding);
    const target = buildManyNew(targetId, 0, []);
    const isReasonNeeded = isAdding && olds.some((old) => readReasonNeed("confirm", { kind: "link", targetIds: [...(old.keep ?? []), ...target.targets.map((item) => item.key)] }) !== null);
    if (isReasonNeeded) {
      showToast(t("assign.multi.addNeedsRemark"), "error");
      return;
    }
    const plan = planMultiLink(olds, [target]);
    if (plan.kind === "too_many") {
      showToast(t(MULTI_LINK_OVERFLOW_KEYS[plan.of], { n: plan.limit }), "error");
      return;
    }
    runLinkMany(plan, "drop");
  }

  /** 잇기 · 끊기의 보내기 - 그 줄과 결과 문장의 묶음을 보낼 때 새로 읽는다(줄 묶음을 기다리지 않는다), 판단 revision은 앞 응답의 것이 이긴다 */
  async function sendLink(command: Extract<WriteCommand, { kind: "link" }>) {
    const { docId, rowKey, result, targetIds, remark } = command;
    const unitIds = [...command.unitIds];
    const group = await loadSaveGroup(unitIds, { kind: "link", targetIds: [...result] }, []);
    const units = unitIds.flatMap((id) => {
      const unit = liveRef.current.unitMap.get(id);
      if (!unit) return [];
      const fresh = group.units.find((item) => item.unit_id === id)?.decision ?? unit.decision;
      return [{ ...unit, decision: { ...fresh, revision: writeLog.resolveRevision(id, command.seen, fresh.revision) } }];
    });
    const reason = remark ?? units.map((unit) => readHumanReason(unit.decision)).find(Boolean) ?? "";
    const built = buildLinkSave({ row: { unitIds }, units, groups: [group], result, reason, tables: buildTables(docId, unitIds) });
    // 표째 잇기(F4) - 칸 ↔ 칸 이음을 싣고 Old 칸의 다른 이음을 걷는다(같은 요청 = 되돌리기 한 번)
    const save = built.kind === "save" && command.table ? { ...built, body: applyTableLinkSave(built.body, command.table) } : built;
    const focus = targetIds[0] === undefined ? { focus_unit_id: unitIds[0] } : { focus_unit_id: unitIds[0], focus_target_id: targetIds[0] };
    const savedRow = liveRef.current.rowMap.get(rowKey);
    if (save.kind === "clear") {
      if (save.units.length > 0) {
        writeLog.noteUnknown([...unitIds, ...(await clearDecisions(bundleId, save.units, buildUndo({ step_key: genId(), ...focus })))]);
        markRecorded();
      }
      showToast(t("assign.cellLink.unlinked"));
    } else {
      const saved = await saveGroup(bundleId, save.body, buildUndo({ op: command.link === "unlink" ? "unlink" : "link", ...focus }));
      noteSaved(saved);
      markRecorded();
      showToast(t(command.link === "unlink" ? "assign.cellLink.unlinked" : "match.linked"));
      if (savedRow !== undefined) applyPairSettle(savedRow, saved);
      if (command.link !== "unlink") showSent(unitIds, { kind: "link", targetIds: [...result] }, saved, command.nextKey ?? rowKey, null);
      if (command.link !== "unlink") askChildren(docId, rowKey, unitIds, result);
    }
    requestReload(askAll(false));
  }

  /**
   * 여러 줄 잇기에 실을 관계 묶음 - 계획의 모든 줄 단위와 새 문장의 것을 합친다(닫힘). 이미 받은 묶음에 든 단위 · 문장은 다시 받지 않고,
   * 한 번에 GROUP_BATCH개씩만 받는다(줄 수백 개를 한꺼번에 부르지 않게). 새 문장의 revision은 앞 응답의 것으로 잠근다
   */
  async function loadManyGroup(unitIds: readonly number[], targetIds: readonly number[]): Promise<Group> {
    let whole: Group = { units: [], targets: [] };
    const load = async <T,>(ids: readonly T[], isKnown: (id: T) => boolean, fetchOne: (id: T) => Promise<Group>) => {
      for (let at = 0; at < ids.length; at += GROUP_BATCH) {
        const batch = ids.slice(at, at + GROUP_BATCH).filter((id) => !isKnown(id));
        if (batch.length > 0) whole = mergeGroups([whole, ...(await Promise.all(batch.map(fetchOne)))]);
      }
    };
    await load(unitIds, (id) => whole.units.some((unit) => unit.unit_id === id), (id) => getGroupByUnit(bundleId, id));
    await load(targetIds, (id) => whole.targets.some((target) => target.id === id), (id) => getGroupByTarget(bundleId, id));
    return { ...whole, targets: writeLog.lockTargets(whole.targets, []) };
  }

  /**
   * 여러 줄 잇기의 보내기(F3-R4) - 계획의 줄들과 새 문장들의 묶음을 보낼 때 새로 읽어 groups/save 한 요청으로. 판단 revision은 앞 응답의 것이 이긴다.
   * 하나라도 낡았으면 서버가 통째 409 - 아무 줄도 이어지지 않고 화면은 다시 읽는다(readCommandFailure). 상한을 넘으면 보내지 않는다(일부 저장 없음)
   */
  async function sendLinkMany(command: Extract<WriteCommand, { kind: "link_many" }>) {
    const { plan, rows: sent } = command;
    const unitIds = sent.flatMap((item) => [...item.unitIds]);
    const targetIds = listPlanTargets(plan);
    const group = await loadManyGroup(unitIds, targetIds);
    const units = unitIds.flatMap((id) => {
      const unit = liveRef.current.unitMap.get(id);
      if (!unit) return [];
      const fresh = group.units.find((item) => item.unit_id === id)?.decision ?? unit.decision;
      return [{ id, kind: unit.kind, lang: unit.lang, text: unit.text, content_start: unit.content_start, revision: writeLog.resolveRevision(id, command.seen, fresh.revision), pair_id: unit.pair_id }];
    });
    const tables = new Map(sent.flatMap((item) => [...buildTables(item.docId, item.unitIds)]));
    const body = buildMultiLinkSave(plan, { units, group, tables });
    const over = readSaveOverflow(body);
    if (over !== null) throw new CommandRefusal(t(MULTI_LINK_OVERFLOW_KEYS[over.of], { n: over.limit }));
    const focusTarget = listPlanPairs(plan)[0]?.target.targets[0]?.key;
    const saved = await saveGroup(bundleId, body, buildUndo({ op: "link", focus_unit_id: unitIds[0], ...(focusTarget === undefined ? {} : { focus_target_id: focusTarget }) }));
    noteSaved(saved);
    markRecorded();
    showToast(t("assign.multi.linked", { n: sent.length }));
    for (const item of sent) {
      const savedRow = liveRef.current.rowMap.get(item.rowKey);
      if (savedRow !== undefined) applyPairSettle(savedRow, saved);
    }
    if (sent[0] !== undefined) showSent(unitIds, { kind: "link", targetIds }, saved, sent[0].rowKey, null);
    // 한 줄만 이었으면 한 줄 잇기와 같다 - 판에서 하위 하나를 이어도 그 줄에서 다시 묻는다(F18-R7). 여러 줄은 어느 줄에 물을지 정할 수 없어 묻지 않는다(우클릭 메뉴로 연다)
    if (sent.length === 1) askChildren(sent[0].docId, sent[0].rowKey, sent[0].unitIds, targetIds);
    requestReload(askAll(false));
  }

  /** 단추 줄의 ⋯ 메뉴 - 이은 줄 보기(반대쪽 용지를 옮기기만, 고름 그대로) · 끊기 · 그 밖의 손질(우클릭 메뉴) */
  function runPickMore(id: PickMoreId) {
    const at = pickBar.at;
    if (at === null) return;
    const box = at.side === "new" ? newBoxes.get(at.unitId) : undefined;
    if (id === "tools") {
      if (at.side === "new" && !isSolo) openNewCtxMenu(at.unitId, null, null);
      else openCtxMenu(at.unitId, null, null);
    } else if (id === "show_linked") {
      if (at.side === "old" && rowLinks[0] !== undefined) showInNew(rowLinks[0]);
      else if (box && box.sourceIds[0] !== undefined) showOldSource(box.sourceIds[0], box.targetId);
    } else if (at.side === "old" && row !== null) unlinkFrom(row.key, rowLinks);
    else if (box) {
      // 그 New 문장을 출처 줄마다 뗀다
      const rowKeys = new Set(box.sourceIds.flatMap((unitId) => rowOfUnit.get(unitId) ?? []));
      for (const key of rowKeys) unlinkFrom(key, readLinkTargets([box.targetId], listRowLinks(rowMap.get(key)?.unitIds ?? []), writtenMap));
    }
  }

  /** 출처 Old 조각을 보인다 - 고름은 그대로(보던 Old 문서면 그 자리로 굴리기만, 다른 문서면 그 줄을 고른다) */
  function showOldSource(unitId: number, targetId: number) {
    const sourceRow = rowMap.get(rowOfUnit.get(unitId) ?? "");
    if (sourceRow && sourceRow.documentId === oldView?.document.id) {
      if (isPairView) closePairView(unitId);
      else scrollToUnit(unitId);
      setJump({ side: "old", id: unitId });
    } else jumpToOld(unitId, targetId, { quiet: true });
  }

  /** 손질 단추 - 다듬기 메뉴의 그 일 */
  function runPickTool(id: PickToolId) {
    const tool = barTools.find((item) => item.id === id);
    // 흐린 단추를 눌러도 까닭을 알린다 - 호버 툴팁을 못 보는 터치 · 키보드도 같은 문장을 읽는다
    if (tool?.reasonKey) {
      showToast(t(tool.reasonKey), "info");
      return;
    }
    if (tool?.action && lastUnit) runUnitAction(shape, lastUnit, tool.action);
  }

  /** 반대쪽에서 이을 상대를 고른다 - 안내 띠를 띄우고 기다린다(Esc · 반대쪽 누르기로 끝) */
  function startLinkWait(to: PickSide) {
    if (to === "new" && view.single) changeView({ single: false });
    if (to === "old" && isSolo) setSoloDocId(null);
    setLinkWait(to);
  }

  /** 두 용지의 빈 곳을 누름(.assign-panes의 누르기 하나) - 선 → 고르는 중 → 고름 전부 차례로 거둔다. 초안 · 사유는 그 줄에 남는다 */
  function handleBlankClick(event: MouseEvent<HTMLElement>) {
    if (!isMousePress(event) || !(event.target instanceof Element)) return;
    const body = event.target.closest<HTMLElement>(".pane-body");
    // 스크롤 막대 - 누른 x가 칸의 글 폭(clientWidth) 밖
    const isScrollbar = body !== null && event.clientX - body.getBoundingClientRect().left > body.clientWidth;
    const action = resolveBlankClick({
      isSheetArea: body !== null && !isScrollbar,
      isOnBox: event.target.closest(BLANK_STOPS) !== null,
      hasTextSelection: !(window.getSelection()?.isCollapsed ?? true),
      isDragging: document.querySelector("[data-drag-src]") !== null,
      hasCut: cutLine.at !== null || composedCut !== null,
      isPicking: pairSource !== null || captionPickBundle !== null || linkWait !== null,
    });
    if (action === "clear_cut") {
      cutLine.clear();
      setComposedCutAt(null);
    } else if (action === "end_mode") {
      setPairFrom(null);
      setCaptionPick(null);
      setLinkWait(null);
    } else if (action === "clear_all") {
      focusCtl.clear("all");
      setChecked(new Set());
      setNewPicks(NO_NEW_PICKS);
      setCtxMenu(null);
    }
  }

  /** 그 박스 아래의 단추 줄 - 마지막에 누른 쪽 용지의 그 박스에만 */
  function renderPickBar(side: PickSide, unitId: number): ReactNode {
    const at = pickBar.at;
    // 우클릭 메뉴가 떠 있는 동안은 연 순간 이미 펼쳐져 있던 줄만 둔다(keepsPickBar)
    if (at === null || at.unitId !== unitId || at.side !== side || (ctxMenu !== null && !ctxMenu.keepsBar)) return null;
    return (
      <PickBar
        bar={pickBar}
        toolLabel={(toolId) => { const action = barTools.find((item) => item.id === toolId)?.action; return t(action && action in ASSIGN_ACTION_LABELS ? ASSIGN_ACTION_LABELS[action as keyof typeof ASSIGN_ACTION_LABELS] : PICK_TOOL_LABEL_KEYS[toolId]); }}
        keyOf={(toolId) => (toolId === "split" ? formatAssignKey("split") : null)}
        busy={busy}
        testId="assign-pick-bar"
        note={pairMoveNote}
        onLink={() => barLink && runLink(barLink)}
        onStartLink={startLinkWait}
        onTool={runPickTool}
        onMore={runPickMore}
      />
    );
  }

  /** 고르지 않고 추천 첫 카드로 바로 확정 - AI 카드면 Use와 같이 고쳐 쓴 글과 제안 id를 명령에 싣는다(B1-R3). 초안에도 넣어 오른쪽 칸이 따라온다 */
  function confirmCard(rec: Recommendation) {
    if (!row) return;
    const before = drafts[row.key] ?? null;
    const use = rec.source === "ai" && rowLive ? { texts: { ...draft.texts, ...buildUseDraft(rowLive, slots).texts }, suggestionId: rowLive.id } : { suggestionId: null };
    const picked: PageDraft = { ...draft, destination: rec.destination, position: null, ...use };
    setDrafts((prev) => ({ ...prev, [row.key]: picked }));
    markRecHover([]);
    runSave("confirm", undefined, { kind: "card", draft: picked, before });
  }

  /**
   * 확정한 곳을 오른쪽 칸에 바로 보인다 - 그 문서로 옮기고(다음 줄에서도, 손으로 고른 문서가 없을 때), 엮은 문서면 저장 응답으로 칸에 미리 넣는다.
   * 그 문장이 그려지면 화면에 들이고(이미 쓴 문서는 revealedSeq, 엮은 문서는 NewPane), 잇는 선은 진하게 그린다. at은 저장이 실은 놓은 자리(칸 끝 대신 그 자리에 넣는다)
   */
  function showSent(unitIds: readonly number[], destination: Destination, saved: Group, nextKey: string, at: { sectionKey: string; after: number | null } | null) {
    const docId = destination.kind === "slot" || destination.kind === "step" || destination.kind === "join" ? destination.docId : destination.kind === "link" ? (findWrittenRow(destination.targetIds[0])?.target_doc_id ?? null) : null;
    if (docId === null) return;
    const isMine = (target: Group["targets"][number]) => target.source_unit_ids.some((id) => unitIds.includes(id)) || (target.translation_source_unit_id !== null && unitIds.includes(target.translation_source_unit_id));
    const targetIds = destination.kind === "link" ? destination.targetIds : destination.kind === "join" ? [destination.targetId] : saved.targets.filter((target) => target.target_doc_id === docId && target.parent_target_id === null && isMine(target)).map((target) => target.id);
    setLiveNew((prev) => ({ key: nextKey, docId, targetIds, seq: (prev?.seq ?? 0) + 1 }));
    // 엮은 문서는 응답이 온 때 열려 있는 것 - 누른 뒤 다른 문서로 옮겼을 수 있다
    const { composedData: base } = liveRef.current;
    if (base?.target_doc_id === docId && destination.kind === "join") {
      // 놓인 문장은 그 자리에서 출처만 늘고 번호·글은 그대로다 - 칸 끝에 다시 넣지 않는다
      const joined = saved.targets.find((target) => target.id === destination.targetId);
      if (joined) patchComposed(base, (doc) => applyJoinedSources(doc, joined.id, joined.source_unit_ids));
    } else if (base?.target_doc_id === docId) {
      const textOf = (ids: number[]) => ids.map((id) => liveRef.current.unitMap.get(id)?.text ?? "").join(" ");
      // 앞 저장의 미리 고침 위에 얹는다 - 다시 읽기가 오기 전에 연달아 확정해도 앞 문장이 빠지지 않게
      patchComposed(base, (doc) => applySavedTargets(doc, saved.targets, textOf, at));
    }
  }

  /** 열린 엮은 문서를 미리 고친다 - 그때 받아 둔 문서(base)가 그대로인 동안만 산다 */
  function patchComposed(base: ComposedDoc, change: (doc: ComposedDoc) => ComposedDoc) {
    setComposedPatch((prev) => ({ base, doc: change(prev?.base === base ? prev.doc : base) }));
  }

  /** 보낼 판단 revision - 본 것과 앞 응답의 것(모르는 것만 묶음에서). 화면 줄이 그보다 낡았으면 판단이 남았는지도 묶음에서 읽는다. 없는 Unit은 빠진다 */
  async function readRevisions(unitIds: readonly number[], seen: SeenRevisions): Promise<Array<{ unit_id: number; revision: number; isDecided: boolean }>> {
    const units = unitIds.map((id) => liveRef.current.unitMap.get(id)).filter((unit): unit is UnitRow => unit !== undefined);
    const isKnown = units.every((unit) => writeLog.pickRevision(unit.unit_id, seen.get(unit.unit_id) ?? unit.decision.revision) === unit.decision.revision);
    if (isKnown) return units.map((unit) => ({ unit_id: unit.unit_id, revision: unit.decision.revision, isDecided: unit.decision.disposition !== "unassigned" || unit.status !== "unassigned" }));
    const group = await loadRowGroup(bundleId, units.map((unit) => unit.unit_id));
    return group.units
      .filter((unit) => unitIds.includes(unit.unit_id))
      .map((unit) => ({
        unit_id: unit.unit_id,
        revision: writeLog.resolveRevision(unit.unit_id, seen, unit.decision.revision),
        isDecided: unit.decision.disposition !== "unassigned" || unit.decision.status !== "unassigned",
      }));
  }

  /** 누른 때 화면에 있던 판단 revision */
  function readSeen(unitIds: readonly number[]): SeenRevisions {
    return new Map(unitIds.flatMap((id) => { const unit = liveRef.current.unitMap.get(id); return unit ? [[id, unit.decision.revision] as const] : []; }));
  }

  /** 배정 취소 - 누른 순간의 줄을 잡는다. 고름은 지금처럼 그 줄에 머문다 */
  function runClear() {
    if (commands.isDeferring()) {
      commands.enqueue({ kind: "press", act: "clear" });
      return;
    }
    if (!row) return;
    const isDecided = rowUnits.some((unit) => unit.decision.disposition !== "unassigned" || unit.status !== "unassigned");
    // 방금 누른 판단이 아직 저장 중인 줄도 취소할 것이 있다
    const isSaving = commands.listUnsettled().some(({ payload, unitIds }) => (payload.kind === "save" || payload.kind === "bulk" || payload.kind === "figure" || payload.kind === "link" || payload.kind === "link_many") && unitIds.some((id) => row.unitIds.includes(id)));
    if (!isDecided && !isSaving) return;
    commands.enqueue({ kind: "clear", docId: row.documentId, rowKey: row.key, unitIds: row.unitIds, boxId: pickedBoxId ?? row.unitIds[0], seen: readSeen(row.unitIds), draft: drafts[row.key] ?? null, newDocId: isComposedDoc ? newDocId : null, toggleKey });
  }

  async function sendClear({ rowKey, unitIds, seen, draft: sent, newDocId: docId, toggleKey: key }: Extract<WriteCommand, { kind: "clear" }>) {
    const decided = (await readRevisions(unitIds, seen)).filter((unit) => unit.isDecided);
    if (decided.length > 0) {
      writeLog.noteUnknown([...unitIds, ...(await clearDecisions(bundleId, decided.map(({ unit_id, revision }) => ({ unit_id, revision })), buildUndo({ step_key: genId(), focus_unit_id: unitIds[0] })))]);
      markRecorded();
    }
    // 엮은 문서에서 그 문장을 바로 뺀다 - 오른쪽 칸은 그 문서에 머물러(배정이 없어져 저절로 다른 문서로 가지 않게) 접히며 사라지는 것이 보이고, 다시 읽은 값이 맞춘다
    const { composedData: base } = liveRef.current;
    if (docId !== null && base?.target_doc_id === docId) {
      setLiveNew((prev) => ({ key, docId, targetIds: [], seq: (prev?.seq ?? 0) + 1 }));
      patchComposed(base, (doc) => removeClearedUnits(doc, new Set(unitIds)));
    }
    showToast(t("classify.cleared"));
    if (sent !== null) dropSentDraft(rowKey, sent, sent.reason ?? "");
    requestReload(askAll(false));
  }

  /** 일괄 삭제 - 이미 이동한 줄(없앤 기능)은 읽기 전용이라 빼고 나머지만 지운다, 뺀 수는 알린다 */
  function runBulkDelete(unitIds: readonly number[], reason: string) {
    const picked = unitIds.map((id) => unitMap.get(id)).filter((unit): unit is UnitRow => unit !== undefined);
    const byRow = new Map<string, number[]>();
    for (const unit of picked) {
      if (unit.decision.disposition === "move_external") continue;
      const key = rowOfUnit.get(unit.unit_id) ?? `u${unit.unit_id}`;
      byRow.set(key, [...(byRow.get(key) ?? []), unit.unit_id]);
    }
    setBulk(null);
    if (byRow.size === 0) {
      showToast(t("assign.legacyMove.confirm"), "error");
      return;
    }
    const targets = [...byRow].map(([rowKey, ids]) => ({ rowKey, unitIds: ids }));
    commands.enqueue({ kind: "bulk", action: "delete", rows: targets, seen: readSeen(picked.map((unit) => unit.unit_id)), reason, skipped: picked.length - targets.reduce((sum, item) => sum + item.unitIds.length, 0) });
    setChecked(new Set());
  }

  /** 일괄 배정 취소 - 누른 순간 잡은 줄 가운데 지금도 판단이 남은 것만 요청 하나로(되돌리기 한 칸). 같은 묶음의 나머지는 서버가 보류로 두니 줄을 다시 받는다 */
  async function sendBulkClear({ rows: targets, seen, drafts: sentDrafts = [] }: Extract<WriteCommand, { kind: "bulk" }>) {
    const decided = (await readRevisions(targets.flatMap((item) => item.unitIds), seen)).filter((unit) => unit.isDecided);
    if (decided.length > 0) {
      noteDecisions(await bulkDecide(bundleId, { action: "clear", reason: "", move_target_code: "", units: decided.map(({ unit_id, revision }) => ({ unit_id, revision })) }, buildUndo()));
      markRecorded();
    }
    // 이미 다 미배정이면 바뀐 것이 없다 - "0개" 알림을 띄우지 않는다
    if (decided.length > 0) showToast(t("assign.bulk.didClear", { n: decided.length }));
    for (const { rowKey, draft: sent } of sentDrafts) dropSentDraft(rowKey, sent, sent.reason ?? "");
    requestReload(askAll(true));
  }

  async function sendBulk(command: Extract<WriteCommand, { kind: "bulk" }>) {
    if (command.action === "clear") return sendBulkClear(command);
    const { rows: targets, seen, reason, skipped } = command;
    const units = await readRevisions(targets.flatMap((item) => item.unitIds), seen);
    const done = await bulkDecide(bundleId, { action: "delete", reason, move_target_code: "", units: units.map(({ unit_id, revision }) => ({ unit_id, revision })) }, buildUndo());
    noteDecisions(done);
    markRecorded();
    const n = t("classify.bulkDone", { n: units.length });
    showToast(skipped > 0 ? `${n} ${t("assign.legacyMove.skipped", { n: skipped })}` : n);
    // 한 번에 삭제도 서버가 짝을 정리하지만 어느 짝인지 알려 주지 않는다 - 짝 모양·문서 revision을 다시 받는다
    requestReload(askAll(true));
  }

  function noteDecisions(decisions: ReadonlyArray<{ unit_id: number; decision: UnitRow["decision"] }>) {
    writeLog.noteDecisions(decisions);
    docViews.patchDecisions(new Map(decisions.map((item) => [item.unit_id, item.decision])));
  }

  /** 남은 번역을 확정하거나 지운다(오른쪽 칸은 고른 줄의 것 모두, 목록은 하나) - 줄의 판단은 그대로, 되돌리기 한 번 */
  function settleTranslations(items: readonly OpenTranslation[], action: "confirm" | "remove") {
    const acting = action === "confirm" ? items.filter((item) => item.can_confirm) : [...items];
    if (acting.length === 0) return;
    const rowIds = [...new Set(acting.flatMap((item) => (item.row_unit_id === null ? [] : [item.row_unit_id])))];
    commands.enqueue({
      kind: "global",
      label: action === "confirm" ? "assign.queue.act.translation" : "assign.step.drop_translation",
      pending: buildDecisionPending("save", acting[0].document_id, rowIds),
      run: async () => {
        // 칸 번역은 닫힌 표 묶음을 실어야 한다 - 보내는 때의 묶음을 새로 읽는다
        const cells = acting.filter((item) => item.parent_target_id !== null);
        const closure = cells.length > 0 ? mergeGroups(await Promise.all(cells.map((item) => getGroupByTarget(bundleId, item.id)))) : null;
        const body = buildTranslationDecision(acting, closure, action);
        if (body === null) throw new CommandRefusal(t("assign.hidden.translationBlocked"));
        // 출처 줄이 없으면 되돌린 뒤 갈 자리도 없다(번역은 New 칸에 줄이 없다)
        const focus = rowIds.length > 0 ? { focus_unit_id: rowIds[0] } : {};
        noteSaved(await saveGroup(bundleId, body, buildUndo({ op: action === "confirm" ? "confirm" : "drop_translation", ...focus })));
        markRecorded();
        showToast(t(action === "confirm" ? "classify.confirmed" : "assign.hidden.translationRemoved"));
        // 마지막 하나까지 정했으면 창은 닫힌 것으로 - 나중에 다시 생겨도 저절로 열리지 않게
        if (acting.length >= liveRef.current.leftovers.length) setLeftoverSheet(false);
        // 문장 번역의 저장은 단위를 싣지 않아 판단 판(revision)이 그대로다 - 묶음의 열쇠가 바뀌지 않으니 직접 다시 받는다
        group.reload();
        requestReload(askAll(false));
      },
    });
  }

  /** 남은 번역 목록에서 그 출처 줄로 - 창을 닫고 그 줄을 고른다 */
  function goToTranslation(item: OpenTranslation) {
    const key = item.row_unit_id === null ? undefined : rowOfUnit.get(item.row_unit_id);
    if (key === undefined) return;
    setLeftoverSheet(false);
    setMode("old");
    selectRow(key);
  }

  /** 묶음 전체 일 하나 - 장벽이라 응답 뒤 줄(withViews면 원문 보기도 - 서버가 짝을 정리하지만 어느 짝인지 알려 주지 않는다)을 다시 받을 때까지 다음 명령이 기다린다 */
  function runGlobal(label: string, action: () => Promise<unknown>, message: string | (() => string), withViews = false) {
    commands.enqueue({
      kind: "global",
      label,
      pending: { kind: "bulk", docId: null, unitIds: [], place: NO_PLACE, isGlobal: true },
      run: async (ctx) => {
        await action();
        ctx.respond();
        writeLog.noteAll();
        showToast(typeof message === "string" ? message : message());
        await placeReload(askAll(withViews), ctx);
      },
    });
  }

  /** 숨기기 · 풀기의 끝 - 되돌리기 한 단계로 남았고, 줄(다시 할 일이 된 Old 줄) · New 문장 · 그 New 문서 보기를 다시 받는다 */
  async function finishHiddenChange(ctx: SendContext, okText: string) {
    writeLog.noteAll();
    markRecorded();
    ctx.respond(true);
    showToast(okText, "ok", { action: buildUndoAction() });
    await placeReload({ ...askAll(false), solo: true }, ctx);
  }

  /** New 문서의 구역 숨기기(F9) - 표시 한 행만 쓰는 묶음 전체 일이라 장벽이다(New 문장 목록과 Old 줄의 상태가 함께 바뀐다). 이음이 있으면 서버가 먼저 묻는다 */
  function buildHideCommand(docId: number, headingUnitId: number, confirm: boolean): WriteCommand {
    const command: WriteCommand = {
      kind: "global",
      label: "assign.step.hide_section",
      pending: { kind: "bulk", docId: null, unitIds: [], place: NO_PLACE, isGlobal: true },
      run: async (ctx) => {
        await hideSection(bundleId, docId, headingUnitId, { confirm, undo: buildUndo() });
        // 우클릭이 고른 제목은 이제 접힌 블록 안이다 - 그려지지 않는 박스를 고른 채 두지 않는다
        focusCtl.clear("new");
        await finishHiddenChange(ctx, t("assign.hideSection.didHide"));
      },
    };
    if (!confirm) hideResends.current.set(command, () => buildHideCommand(docId, headingUnitId, true));
    return command;
  }

  function hideDocSection(docId: number, headingUnitId: number) {
    if (canEdit) commands.enqueue(buildHideCommand(docId, headingUnitId, false));
  }

  /** 숨김 풀기 - 손으로 숨긴 구역(저절로 숨긴 줄은 편집 clear_noise - clearNoise) */
  function unhideDocSection(docId: number, hiddenId: number) {
    if (!canEdit) return;
    commands.enqueue({
      kind: "global",
      label: "assign.step.unhide_section",
      pending: { kind: "bulk", docId: null, unitIds: [], place: NO_PLACE, isGlobal: true },
      run: async (ctx) => {
        await unhideSection(bundleId, docId, hiddenId, buildUndo());
        await finishHiddenChange(ctx, t("assign.hideSection.didUnhide"));
      },
    });
  }

  /** 숨기기 확인 창의 답 - 같은 숨기기를 그 자리에서 다시 보낸다(한 요청 · 되돌리기 한 단계) */
  function answerHideAsk() {
    if (hideAsk === null) return;
    setHideAsk(null);
    commands.resume(hideAsk.askId, hideAsk.resend());
  }

  /** 숨기기 확인 창 취소 - 숨기지 않고, 물은 것과 그 뒤에 쌓인 것을 버린다(편집 확인창과 같다) */
  function cancelHideAsk() {
    const askId = hideAsk?.askId ?? null;
    setHideAsk(null);
    commands.cancelAsk(askId);
  }

  /** 표째 잇기 묻는 창의 답(F4-R7) - 칸 이음을 걷고 표째로 잇는다(요청 하나 · 되돌리기 한 번) */
  function answerTableAsk() {
    if (tableAsk === null) return;
    const { askId, link, remark, keepPicks } = tableAsk;
    setTableAsk(null);
    commands.answerAsk(askId, () => runLink(link, remark, keepPicks, true));
  }

  /** 표째 잇기 묻는 창 취소 - 잇지 않고 칸 이음을 그대로 둔다 */
  function cancelTableAsk() {
    const askId = tableAsk?.askId ?? null;
    setTableAsk(null);
    commands.cancelAsk(askId);
  }

  /** 되돌리기·다시 하기 - 다시 받은 뒤 그 단계의 줄(없으면 New 문장)을 고른다. 거절은 기록을 그대로 두고 이유만 알린다 */
  /** 칸에 놓는 확정의 알림 글 - "확정함 · OLD-7-015 → 6.1. Filter change · 6.1.2"(번호를 세지 않는 칸은 번호 없이). 지금 초안이 열린 엮은 문서의 칸 · step이 아니면 null */
  function formatPlacedToast(): string | null {
    if (!row || !draftPlace || !composedDoc || !placeResolved || draftPlace.docId !== composedDoc.target_doc_id || draftSectionKey === null) return null;
    const section = composedDoc.sections.find((candidate) => candidate.location_key === draftSectionKey);
    const place = readPlacePosition(placeResolved.sections, draftSectionKey, draftPosition ? draftPosition.after : undefined);
    if (!section || !place) return null;
    const vars = { id: unitMap.get(row.unitIds[0])?.display_id ?? "", head: readSectionHead(section) };
    return place.position.kind === "number" ? t("assign.place.toastNumber", { ...vars, n: place.position.numbers.becomes }) : t("assign.place.toast", vars);
  }

  // 알림의 되돌리기는 화면을 넘어 남는다 - 그 렌더의 함수를 붙들지 않게 가장 최근의 것을 미러한다(use-box-drag의 최신 config와 같은 짜임)
  const undoStepRef = useRef(runUndoStep);
  // 큐가 보낼 때 읽는 화면 값 - 명령은 누른 때의 것(줄 · Unit · 초안)만 싣고 나머지는 나갈 때의 값으로 보낸다(앞 응답 뒤의 값)
  const live = { bundle, picks, undoDocId: isSolo ? soloDocId : isNewEdit ? newDocFile : null, hasTarget: row !== null || hasSolo || newUnitId !== null || noisePick !== null, mode, activeKey, unitMap, rowMap, rowOfUnit, views: viewList, soloView: newLoad.data, newDocFile, isNewLoading: newLoad.isLoading, writtenMap, composedData, leftovers, isDrafting, labelOptions };
  const liveRef = useRef(live);
  // 커밋마다 큐를 한 번 돌린다(새 이펙트를 두지 않는다) - 장벽 · 되살린 글쇠가 세운 고름이 그려진 이 커밋의 값으로 다음 명령을 낸다
  useEffect(() => {
    undoStepRef.current = runUndoStep;
    liveRef.current = live;
    const leave = commands.mount();
    commands.pump();
    return leave;
  });

  /** 지금 화면이 든 그 문서의 보기 - Old 문서나 한 단으로 연 New 문서, 닫았으면 null */
  function readLiveView(docId: number): DocumentView | null {
    const { views, soloView: newView } = liveRef.current;
    return (views ?? []).find((view) => view.document.id === docId) ?? (newView?.document.id === docId ? newView : null);
  }

  /** 명령의 처리 중 표시와 잠금 */
  function describePending(command: WriteCommand): Omit<Pending, "id"> {
    switch (command.kind) {
      case "save":
      case "clear":
      case "link":
        return buildDecisionPending("save", command.docId, command.unitIds);
      case "bulk":
      case "link_many":
        return buildDecisionPending("bulk", null, command.rows.flatMap((item) => item.unitIds));
      case "figure":
        return { kind: "figure", docId: null, unitIds: command.unitIds, place: { at: "box", unitId: command.unitId }, isGlobal: false };
      case "edit":
        return { kind: readEditKind(command.op), docId: command.docId, unitIds: command.unitIds, place: command.place, isGlobal: false };
      case "to_pair":
        return { kind: "pair", docId: command.docId, unitIds: [command.unit.id], place: { at: "box", unitId: command.unit.id }, isGlobal: false };
      case "ai_split":
        return { kind: "split", docId: command.docId, unitIds: [command.unit.id], place: { at: "box", unitId: command.unit.id }, isGlobal: false };
      case "pair":
        return { kind: command.pairKind, docId: command.docId, unitIds: command.unitIds, place: command.place, isGlobal: false };
      case "step":
        return { kind: "undo", docId: null, unitIds: [], place: NO_PLACE, isGlobal: true };
      case "global":
        return command.pending;
    }
  }

  /** 실패 알림 한 줄 */
  function describeFailure(command: WriteCommand, reason: string, n: number): string {
    const unitId = readCommandUnit(command);
    const no = unitId === null ? undefined : unitMap.get(unitId)?.display_id;
    const vars = { action: readCommandLabel(command, t), reason: trimReason(reason), n };
    return no === undefined ? t("assign.queue.failedAll", vars) : t("assign.queue.failed", { ...vars, no });
  }

  /** 실패한 명령의 박스 - 없으면(되돌리기 · 묶음 전체 일) null */
  function readCommandUnit(command: WriteCommand): number | null {
    switch (command.kind) {
      case "save":
      case "clear":
      case "link":
      case "link_many":
        return command.boxId;
      case "figure":
        return command.unitId;
      case "to_pair":
      case "ai_split":
        return command.unit.id;
      case "bulk":
        return command.rows[0]?.unitIds[0] ?? null;
      case "edit":
      case "pair":
        return command.unitIds[0] ?? command.followId;
      case "step":
        return null;
      case "global":
        return command.pending.unitIds[0] ?? null;
    }
  }

  /** 큐의 보내기 - 판단이 걸린 단위를 바꾸는 편집은 한 번 묻고, 확인하면 배정을 풀며 다시 보낸다 */
  async function sendCommand(command: WriteCommand, ctx: SendContext): Promise<"done" | "asking"> {
    try {
      await runCommand(command, ctx);
      return "done";
    } catch (err) {
      const follows = readPairFollowOptions(err);
      const resend = follows === null ? null : readPairResend(command);
      if (follows !== null && resend !== null) {
        setPairFollowAsk({ askId: ctx.id, options: follows, resend });
        return "asking";
      }
      const linkCount = readHiddenLinkCount(err);
      const resendHide = linkCount === null ? undefined : hideResends.current.get(command);
      if (linkCount !== null && resendHide !== undefined) {
        setHideAsk({ askId: ctx.id, linkCount, resend: resendHide });
        return "asking";
      }
      const ask = readEditAsk(err);
      if (ask === null || !("confirm" in command) || command.confirm) throw err;
      setEditConfirm({ ask, command, askId: ctx.id });
      return "asking";
    }
  }

  /** 짝 맺기를 따르기를 실어 다시 세우는 법 - 맺는 명령(짝 줄 · 틈 · 짝 고르기 · 메뉴)과 끌어 맺기만. 따르기를 이미 실은 맺기는 서버가 다시 묻지 않는다 */
  function readPairResend(command: WriteCommand): ((choice: PairFollowChoice) => WriteCommand) | null {
    if (command.kind === "global") return pairDropResends.current.get(command) ?? null;
    if (command.kind !== "pair" || command.pairKind !== "pair") return null;
    return (choice) => ({ ...command, write: (revision, undo) => createPair(bundleId, command.docId, revision, [...command.unitIds], undo, choice) });
  }

  /** 따르기 창의 답 - 같은 맺기를 고른 따르기로 그 자리에서 다시 보낸다(한 요청 · 되돌리기 한 단계) */
  function answerPairFollow(choice: PairFollowChoice) {
    if (pairFollowAsk === null) return;
    setPairFollowAsk(null);
    commands.resume(pairFollowAsk.askId, pairFollowAsk.resend(choice));
  }

  /** 따르기 창 취소 - 맺지 않고, 물은 것과 그 뒤에 쌓인 것을 버린다(편집 확인창과 같다) */
  function cancelPairFollow() {
    const askId = pairFollowAsk?.askId ?? null;
    setPairFollowAsk(null);
    commands.cancelAsk(askId);
  }

  function runCommand(command: WriteCommand, ctx: SendContext): Promise<void> {
    switch (command.kind) {
      case "save":
        return sendSave(command, ctx);
      case "clear":
        return sendClear(command);
      case "link":
        return sendLink(command);
      case "link_many":
        return sendLinkMany(command);
      case "bulk":
        return sendBulk(command);
      case "figure":
        return sendFigure(command, ctx);
      case "edit":
        return sendUnitEdit(command, ctx);
      case "to_pair":
        return sendSwitchToPair(command, ctx);
      case "ai_split":
        return sendAiSplit(command, ctx);
      case "pair":
        return sendPairChange(command, ctx);
      case "step":
        return sendUndoStep(command.direction, command.docId, ctx);
      case "global":
        return command.run(ctx);
    }
  }

  /** 실패를 사람 말로 - 무엇이 바뀌었는지 모르니 보기까지 다시 받는다(멈춘 동안 낡은 revision을 들고 있지 않게) */
  function readCommandFailure(err: unknown, command: WriteCommand): { reason: string; isRefusal: boolean } {
    writeLog.noteAll();
    requestReload({ ...askAll(true), solo: liveRef.current.newDocFile !== null });
    if (err instanceof CommandRefusal) return { reason: err.message, isRefusal: true };
    const rule = err instanceof ApiError ? err.rule : null;
    const isRefusal = err instanceof ApiError && err.status >= 400 && err.status < 500;
    // 되물을 수 없는 일(짝 · 되돌리기)에 판단이 걸렸다 - 묻지 않고 거절한다(설계 §4.4)
    if (rule?.code === "confirm_required") return { reason: t("assign.ctx.why.assigned"), isRefusal };
    if (command.kind === "step" && rule?.code === "undo_conflict") return { reason: formatUndoRefusal(rule.unit_ids, command.direction), isRefusal };
    return { reason: humanizeApiError(err, t), isRefusal };
  }

  /** 장벽 뒤에 쌓인 글쇠 · 판단 단추를 지금 고름에서 다시 누른다 */
  function replayPress(press: Exclude<ReplayCommand, { kind: "pick" }>): boolean {
    if (press.kind === "key") {
      if (!press.ctrl) return pressKey(press.key, press.shift);
      pressUndo(press.shift ? "redo" : "undo");
      return true;
    }
    if (row === null) return false;
    if (press.act === "link") {
      if (barLink === null) return false;
      runLink(barLink);
      return true;
    }
    if (press.act === "clear") runClear();
    else if (press.act === "delete") decideNow({ kind: "delete" });
    else runSave(press.act, press.reason);
    return true;
  }

  /** 되돌리기는 장벽이고 대상이 없다 - 앞의 저장이 끝난 뒤 그 끝 단계를 되돌린다. 응답의 focus로 따로 따라간다 */
  function runUndoStep(direction: "undo" | "redo") {
    // 누른 때 다듬던 New 문서 - 응답 때 다시 읽으면 그 사이 누른 New 박스의 문서로 따라가기가 걸려 Old 쪽 따라가기가 끝나지 않는다
    if (canEdit) commands.enqueue({ kind: "step", direction, docId: liveRef.current.undoDocId });
  }

  async function sendUndoStep(kind: "undo" | "redo", undoDocId: number | null, ctx: SendContext) {
    let result: DecisionStepResult;
    try {
      result = await (kind === "undo" ? undoDecision : redoDecision)(bundleId, undoSession.current);
    } catch (err) {
      const code = err instanceof ApiError ? err.rule?.code : undefined;
      if (code === "nothing_to_undo") setUndoState((prev) => ({ ...prev, canUndo: false }));
      else if (code === "nothing_to_redo") setUndoState((prev) => ({ ...prev, canRedo: false }));
      throw err;
    }
    writeLog.noteAll();
    stepTick.current += 1;
    setUndoState({ canUndo: result.can_undo, canRedo: result.can_redo });
    dropChildBand();
    setCtxMenu(null);
    setChecked(new Set());
    // 되돌린 줄의 초안은 바뀌기 전 판단 위의 고름이다
    for (const key of new Set(result.unit_ids.map((id) => liveRef.current.rowOfUnit.get(id)).filter((key) => key !== undefined))) dropDraft(key);
    // 모양 편집(자르기·합치기·제목↔문장·캡션·그림 묶기 …)을 거꾸로·다시 하면 Unit이 은퇴할 수 있다 - 그 Unit에 놓인 나눌 선을 거둔다.
    // 고름은 둔다 - 다시 받은 보기에 없으면 모델이 놓는다(D1 규칙 5)
    if (shouldDropSelectionOnStep(result)) {
      cutLine.clear();
      setCutUnitId(null);
    }
    // 응답은 문서를 알려 주지 않는다 - 누른 때 New를 다듬던 중이면 그 문서에서, 아니면 다시 받은 Old 문서 어디서든 찾는다
    if (liveRef.current.mode === "unsourced" && result.focus_target_id !== null) setSelNew(result.focus_target_id);
    else if (result.focus_unit_id !== null) focusCtl.succeed(ctx.id, { docId: undoDocId, revision: null, pickUnitId: result.focus_unit_id });
    else if (result.focus_target_id !== null) showInNew(result.focus_target_id);
    ctx.respond(undoDocId !== null);
    showToast(formatDecisionStep(result, kind));
    // Old 원문 편집의 되돌리기는 판단이 그대로라 Old 문서 보기 · 줄과 같은 글자 후보만(응답이 문서를 알려 주지 않아 모든 Old 문서, 설계 D2).
    // 판단 저장 단계 · New 문서를 고른 채는 모두 - 짝 모양이 바뀌었을 수 있어 원문 보기도. 편집 단계도 그 편집이 판단(배정 · 짝)을 바꿨으면 되살렸다 - 그때는 판단 단계처럼 모두(B6)
    const isEditOnly = undoDocId === null && isUnitEditStep(result.op) && !result.restored_decisions;
    // 양 단에 보이는 New 문서는 고르지 않았어도 그 문서의 편집을 되돌린 것일 수 있다 - 기다리지 않고 큐가 빌 때 그 보기와 New 문장을
    if (undoDocId === null && liveRef.current.newDocFile !== null) requestReload({ ...NO_RELOAD_ASK, solo: true, written: true });
    await placeReload(isEditOnly ? buildReloadAsk(planReload({ kind: "edit_undo", docId: null }, { aiOn }), oldDocIds) : { ...askAll(true), solo: undoDocId !== null }, ctx);
  }

  /** 되돌리기 거절 알림 - 어느 줄이 걸렸는지 번호로(3개까지). 지금 목록에 없는 Unit(은퇴한 조각)은 빼고, 남는 것이 없으면 번호 없이 */
  function formatUndoRefusal(unitIds: unknown, kind: "undo" | "redo"): string {
    const ids = Array.isArray(unitIds) ? unitIds.filter((id): id is number => typeof id === "number") : [];
    const labels = [...new Set(ids.map((id) => liveRef.current.unitMap.get(id)?.display_id).filter((label): label is string => label !== undefined))];
    const rows = labels.length === 0 ? "" : ` (${labels.slice(0, 3).join(", ")}${labels.length > 3 ? ` +${labels.length - 3}` : ""})`;
    return t(kind === "undo" ? "assign.undoRefused" : "assign.redoRefused", { rows });
  }

  /** 되돌리기·다시 하기 알림 - Split formatStep과 같은 꼴(무엇 · 대상) */
  function formatDecisionStep(result: DecisionStepResult, kind: "undo" | "redo"): string {
    const message = describeDecisionStep(
      result,
      kind,
      (unitId) => unitMap.get(unitId)?.display_id ?? null,
      (targetId) => {
        const target = writtenMap.get(targetId);
        return target ? `${target.doc_code} ${target.section_path || target.order_index}` : null;
      },
    );
    const { action, target } = message.vars;
    let label = "";
    if (typeof target === "number") label = t("assign.step.lines", { n: target });
    else if (target === "assign.step.wholeBundle") label = t(target);
    else if (target !== undefined) label = String(target);
    return t(message.key, { action: t(String(action)), target: label === "" ? "" : ` · ${label}` });
  }

  // --- 같은 글 모아 확정 판(F6-R4, D8) - 오른쪽 칸 자리에 열고, 켠 줄을 여러 줄 잇기 한 요청으로 확정한다(되돌리기 한 번) ---
  function openIdentical() {
    setIdenticalPanel({ toggled: new Set(), currentKey: null });
    // 두 판은 오른쪽 칸 한 자리를 함께 쓴다 - 하나만 열린다
    setChildFollow(null);
    setCtxMenu(null);
    unfoldSide();
  }
  function closeIdentical() {
    setIdenticalPanel(null);
  }
  function toggleIdenticalRow(rowKey: string) {
    const line = identicalLines.find((item) => item.rowKey === rowKey);
    if (line) setIdenticalPanel((prev) => (prev === null ? prev : { ...prev, toggled: toggleIdenticalLine(line, prev.toggled) }));
  }
  function toggleIdenticalDoc(groupKey: string) {
    const keys = new Set(identicalGroups.find((group) => group.key === groupKey)?.lines.map((line) => line.rowKey) ?? []);
    // 잠긴 줄은 묶음 체크로도 켜지지 않는다 - 켤 수 있는 줄만 뒤집는다
    const lines = identicalLines.filter((line) => keys.has(line.rowKey) && !identicalBlocked.has(line.rowKey));
    setIdenticalPanel((prev) => (prev === null ? prev : { ...prev, toggled: toggleIdenticalGroup(lines, prev.toggled) }));
  }
  /** 판의 줄을 누름 - 그 Old 줄을 고르고 양쪽 용지를 그 자리로 보낸다(New 문장은 고르지 않는다 - 판을 연 동안 Enter는 판의 확정이다) */
  function showIdenticalLine(rowKey: string) {
    const line = identicalLines.find((item) => item.rowKey === rowKey);
    const unitId = line?.unitIds[0];
    const targetId = line?.targetIds[0];
    if (unitId === undefined || targetId === undefined) return;
    setIdenticalPanel((prev) => (prev === null ? prev : { ...prev, currentKey: rowKey }));
    const docId = findWrittenRow(targetId)?.target_doc_id;
    setPairViewDoc(null);
    setMode("old");
    pickRowKey(rowKey, unitId);
    setChecked(new Set());
    setCtxMenu(null);
    // New 칸은 그 문장의 문서로 - 줄이 바뀌어도 이 문서에 머문다(jumpToOld와 같다)
    if (docId !== undefined) setManualNewDoc({ key: rowKey, docId });
    if (view.single) changeView({ single: false });
    setJump({ side: "new", id: targetId, other: unitId });
  }
  /** 그 New 문장(칸 포함)에 지금 이어진 Old 단위 - 목록에 아직 없으면 undefined(출처가 없다고 치지 않는다) */
  function readTargetSources(targetId: number): readonly number[] | undefined {
    return writtenMap.get(targetId)?.source_unit_ids ?? cellOwners.get(targetId)?.table?.cells.find((cell) => cell.target_id === targetId)?.source_unit_ids;
  }
  /**
   * 켠 줄을 확정한다 - 여러 줄 잇기와 같은 명령 하나(link_many: groups/save 한 요청 = 되돌리기 한 번, 변경 종류는 서버가 정한다).
   * 판을 연 뒤 이미 정해진 줄은 건너뛰고 수를 알린다(Review Focus 2), 지금 확정할 수 없는 줄(참조 번호 확인 전 등)은 처음부터 담기지 않는다. 한 요청 상한을 넘으면 일부만 보내지 않고 막는다(Review Focus 5)
   */
  function confirmIdentical() {
    if (identicalPanel === null || !canEdit) return;
    const picked = identicalLines.filter((line) => !identicalBlocked.has(line.rowKey) && isIdenticalLineOn(line, identicalPanel.toggled));
    if (picked.length === 0) return;
    const stale = new Set(listStaleLines(picked, isIdenticalRowOpen, (targetId) => readTargetSources(targetId)?.length === 0).map((line) => line.rowKey));
    const live = picked.filter((line) => !stale.has(line.rowKey));
    const skipped = picked.length - live.length;
    const olds = new Map(listManyOlds(live.map((line) => line.rowKey)).map((old) => [old.rowKey, old]));
    const plan = planLinkPairs(live.flatMap((line, index) => { const old = olds.get(line.rowKey); return old ? [{ old, target: buildManyNewOf(line.targetIds, index, []) }] : []; }));
    if (plan.kind === "too_many") {
      showToast(t(MULTI_LINK_OVERFLOW_KEYS[plan.of], { n: plan.limit }), "error");
      return;
    }
    if (plan.kind === "in_order") runLinkMany(plan, "panel");
    setIdenticalPanel(null);
    if (skipped > 0) showToast(t("assign.identical.skipped", { n: skipped }), "info");
  }

  // --- 하위 따라 잇기(F18, D8) - 번호 줄을 이으면 이은 박스 아래 띠가 묻고, 판은 오른쪽 칸 자리에 연다. 켠 줄은 여러 줄 잇기 한 요청으로 잇는다(되돌리기 한 번) ---
  /**
   * 이은 뒤 하위를 묻는다(F18-R1 · R7) - 한 줄을 New 문서의 문장에 이었고 그 Old 줄이 번호 줄(제목 · 숫자 번호)일 때만 계획을 읽는다. 하위 줄 하나를 이어도 같은 길이라 한 단계씩 내려간다.
   * 판이 열려 있으면 그대로 둔다(보던 계획을 바꾸지 않는다). 계획에 양쪽 열린 줄이 있을 때만 띠가 뜬다(childBand)
   */
  function askChildren(docId: number, rowKey: string, unitIds: readonly number[], targetIds: readonly number[]) {
    const opener = unitIds.flatMap((id) => readLiveView(docId)?.units.find((unit) => unit.id === id) ?? []).find(isSectionOpener);
    const targetId = targetIds.find((id) => writtenMap.get(id)?.new_unit_id != null);
    if (opener === undefined || targetId === undefined) return;
    childSeq.current += 1;
    const seq = childSeq.current;
    setChildFollow((prev) => (prev?.panel ? prev : { seq, rowKey, unitId: opener.id, targetId, section: null, panel: null }));
  }
  /** 우클릭 '하위 따라 잇기…'(F18-R2) - 그 줄이 New 문서의 문장에 이어져 있으면 그 문장의 하위와, 아니면(New 제목은 이을 대상이 아니다) 판에서 New 절을 고른다 */
  function openChildrenOf(unit: ViewUnit) {
    const rowKey = rowOfUnit.get(unit.id);
    if (rowKey === undefined || !canEdit) return;
    const linked = listRowLinks(rowMap.get(rowKey)?.unitIds ?? []).find((id) => writtenMap.get(id)?.new_unit_id != null);
    childSeq.current += 1;
    setIdenticalPanel(null);
    setChildFollow({ seq: childSeq.current, rowKey, unitId: unit.id, targetId: linked ?? null, section: null, panel: { ...NEW_CHILD_PANEL, isPickingSection: linked === undefined } });
    setCtxMenu(null);
    unfoldSide();
  }
  /** 띠의 [미리 보기] - 방금 읽은 계획을 판으로 연다 */
  function openChildren() {
    setIdenticalPanel(null);
    setChildFollow((prev) => (prev === null ? prev : { ...prev, panel: { ...NEW_CHILD_PANEL, isPickingSection: false } }));
    unfoldSide();
  }
  function closeChildren() {
    setChildFollow(null);
  }
  function editChildPanel(change: (panel: NonNullable<ChildFollow["panel"]>) => NonNullable<ChildFollow["panel"]>) {
    setChildFollow((prev) => (prev?.panel ? { ...prev, panel: change(prev.panel) } : prev));
  }
  function toggleChildRow(rowKey: string) {
    editChildPanel((panel) => {
      const line = childPlan === null ? undefined : resolveChildLines(childPlan, panel.picks).find((item) => item.rowKey === rowKey);
      return line ? { ...panel, picks: toggleChildLine(panel.picks, line) } : panel;
    });
  }
  /** New 글을 누름 - 그 줄의 짝을 바꿀 자리를 펼친다(다시 누르면 접는다) */
  function openChildSwap(rowKey: string) {
    editChildPanel((panel) => ({ ...panel, swapKey: panel.swapKey === rowKey ? null : rowKey }));
  }
  function swapChild(rowKey: string, targetIds: readonly number[]) {
    editChildPanel((panel) => (childPlan === null ? panel : { ...panel, picks: swapChildMate(childPlan, panel.picks, rowKey, targetIds, childSlotKey), swapKey: null }));
  }
  function openChildSections() {
    editChildPanel((panel) => ({ ...panel, isPickingSection: true, swapKey: null }));
  }
  /** 고른 New 절의 하위로 계획을 다시 읽는다 - 앞 계획에서 바꾼 것은 버린다 */
  function pickChildSection(section: ChildrenSection) {
    childSeq.current += 1;
    const seq = childSeq.current;
    setChildFollow((prev) => (prev?.panel ? { ...prev, seq, targetId: null, section, panel: { ...NEW_CHILD_PANEL, isPickingSection: false } } : prev));
  }
  /** 판의 Old 글을 누름 - 그 Old 줄을 고르고 양쪽 용지를 그 자리로 보낸다(같은 글 판과 같다 - New 문장은 고르지 않는다, 판을 연 동안 Enter는 판의 잇기다) */
  function showChildLine(rowKey: string) {
    const line = childPlan === null || !childFollow?.panel ? undefined : resolveChildLines(childPlan, childFollow.panel.picks).find((item) => item.rowKey === rowKey);
    const unitId = line?.unitIds[0];
    if (line === undefined || unitId === undefined) return;
    editChildPanel((panel) => ({ ...panel, currentKey: rowKey }));
    setPairViewDoc(null);
    setMode("old");
    pickRowKey(rowKey, unitId);
    setChecked(new Set());
    setCtxMenu(null);
    const targetId = line.mateIds[0];
    if (targetId === undefined) return;
    const docId = findWrittenRow(targetId)?.target_doc_id;
    if (docId !== undefined) setManualNewDoc({ key: rowKey, docId });
    if (view.single) changeView({ single: false });
    setJump({ side: "new", id: targetId, other: unitId });
  }
  /**
   * 켠 줄을 잇는다(F18-R5) - 여러 줄 잇기와 같은 명령 하나(link_many: groups/save 한 요청 = 되돌리기 한 번, 짝째 · 변경 종류는 서버가 정한다).
   * 판을 연 뒤 이미 정해진 줄은 건너뛰고 수를 알린다(Review Focus 2), 한 요청 상한을 넘으면 일부만 보내지 않고 막는다(Review Focus 5)
   */
  function confirmChildren() {
    if (!childFollow?.panel || childFollow.panel.isPickingSection || childPlan === null || !canEdit) return;
    const picked = resolveChildLines(childPlan, childFollow.panel.picks).filter((line) => line.isOn && readChildBlock(line.rowKey) === null);
    if (picked.length === 0) return;
    const stale = new Set(listStaleChildLines(picked, isIdenticalRowOpen, (targetId) => readTargetSources(targetId)?.length === 0).map((line) => line.rowKey));
    const live = picked.filter((line) => !stale.has(line.rowKey));
    const skipped = picked.length - live.length;
    const olds = new Map(listManyOlds(live.map((line) => line.rowKey)).map((old) => [old.rowKey, old]));
    const plan = planLinkPairs(live.flatMap((line, index) => { const old = olds.get(line.rowKey); return old ? [{ old, target: buildManyNewOf(line.mateIds, index, []) }] : []; }));
    if (plan.kind === "too_many") {
      showToast(t(MULTI_LINK_OVERFLOW_KEYS[plan.of], { n: plan.limit }), "error");
      return;
    }
    if (plan.kind === "in_order") runLinkMany(plan, "panel");
    setChildFollow(null);
    if (skipped > 0) showToast(t("assign.identical.skipped", { n: skipped }), "info");
  }

  /** 고른 AI 추천을 한 번에 받는다 - 서버가 제안마다 사람의 저장 경로로 확정하고 한 되돌리기 단계로 남긴다. 그 사이 바뀐 것은 건너뛴 수로 알린다 */
  function acceptAll(kind: AcceptKind, ids: number[], deleteReason: string) {
    setAcceptKind(null);
    const out = { accepted: 0, skipped: 0 };
    // 받은 줄의 짝을 서버가 정리한다 - 짝 모양·문서 revision도 다시 받는다(같은 글자 한 번에 확정과 같다)
    runGlobal("assign.step.accept_ai", async () => {
      out.accepted = 0;
      out.skipped = 0;
      // 서버 상한(2000)씩 차례로 - 나눠 보낸 요청 모두가 같은 step_key라 Ctrl+Z 한 번에 한꺼번에 되돌아간다
      const undo = buildUndo({ step_key: genId() });
      for (const batch of splitAcceptIds(ids, MAX_ACCEPT)) {
        const done = await acceptSuggestions(bundleId, { kind, suggestion_ids: batch, delete_reason: deleteReason }, undo);
        out.accepted += done.accepted;
        out.skipped += done.skipped;
      }
      if (out.accepted > 0) markRecorded();
    }, () => t(out.skipped > 0 ? "aiAccept.doneSkipped" : "aiAccept.done", { n: out.accepted, skipped: out.skipped }), true);
  }

  /** 배정 초기화(더보기) - 창이 센 묶음 revision으로 보내고, 다시 시도면 지금 revision으로. 지운 범위의 저장 전 초안은 낡은 판단 위의 고름이라 버린다 */
  function runReset(scope: ResetScope, revision: number) {
    const documentId = scope.kind === "document" ? scope.documentId : undefined;
    const undo = buildUndo(scope.kind === "document" ? { scope_label: scope.label } : {});
    setResetScope(null);
    commands.enqueue({
      kind: "global",
      label: "assign.step.reset",
      pending: { kind: "bulk", docId: null, unitIds: [], place: NO_PLACE, isGlobal: true },
      run: async (ctx) => {
        const result = await resetAssignments(bundleId, { revision: ctx.isRetry ? (liveRef.current.bundle?.revision ?? revision) : revision, document_id: documentId }, undo);
        ctx.respond();
        writeLog.noteAll();
        markRecorded();
        showToast(t("assign.reset.done", { n: result.unassigned_units }));
        setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => documentId !== undefined && liveRef.current.rowMap.get(key)?.documentId !== documentId)));
        await placeReload(askAll(false), ctx);
      },
    });
  }

  /** 출처 없는 New 문장을 신규로 확정 - Remark를 같이 싣는다(단위 판단이 없어 새 문장이 글을 담는다, 제품 명세 §7.7) */
  function markNew() {
    const target = writtenMap.get(focusNew ?? -1);
    if (!target) return;
    const remark = (newRemarks[target.target_id] ?? target.remark).trim();
    const body: GroupSaveInput = {
      action: "confirm",
      hold_reason: "",
      units: [],
      targets: [{ key: `t${target.target_id}`, id: target.target_id, revision: target.revision, source_unit_ids: [], remark }],
      removed_target_ids: [],
    };
    runGlobal("assign.step.mark_new", async () => {
      // 앞 명령이 이 문장을 바꿨을 수 있다 - 지금 받아 둔 목록의 revision으로(다시 시도도 같다)
      const revision = liveRef.current.writtenMap.get(target.target_id)?.revision ?? target.revision;
      await saveGroup(bundleId, { ...body, targets: body.targets.map((item) => ({ ...item, revision })) }, buildUndo({ op: "mark_new", focus_target_id: target.target_id }));
      markRecorded();
    }, t("match.newDone"));
  }

  /** 칸 칩의 × - 그 Old 줄을 그 칸에서 뗀다(시안 2 D5). 단추 줄의 끊기와 같은 명령이고 고름은 옮기지 않는다 */
  function unlinkCell(cellId: number, unitId: number) {
    const key = rowOfUnit.get(unitId);
    if (key !== undefined) unlinkFrom(key, [cellId]);
  }

  /** 그 줄에서 이 문장들의 이음만 뗀다 - 남는 이음이 없으면 배정을 지운다 */
  function unlinkFrom(rowKey: string, targetIds: readonly number[]) {
    const sourceRow = rowMap.get(rowKey);
    if (!sourceRow) return;
    const saved = listRowLinks(sourceRow.unitIds);
    runLink({ kind: "unlink", rowKey, unitId: sourceRow.unitIds[0], targetIds, result: saved.filter((id) => !targetIds.includes(id)), reasonKey: null, isEnter: false }, null, true);
  }

  /** 보낼 곳 한 줄을 더하거나 지운다 - 응답의 새 목록을 바로 쓰고, 묶음 revision이 올랐으니 묶음도 다시 읽는다 */
  async function writePlace(write: () => Promise<ToBe>, okText: string): Promise<ToBe | null> {
    if (isPlaceBusy) return null;
    setIsPlaceBusy(true);
    try {
      const next = await write();
      setTobeFresh({ key: tobeKey, data: next });
      void loadBundle(bundleId);
      showToast(okText);
      return next;
    } catch (err) {
      showToast(humanizeApiError(err, t), "error");
      return null;
    } finally {
      setIsPlaceBusy(false);
    }
  }

  const placeManage: DestinationManage | undefined =
    canEdit && isDrafting && tobeData
      ? {
          tobe: tobeData,
          busy: isPlaceBusy,
          onAddDoc: async (draft) =>
            (await writePlace(() => addToBeDoc(bundleId, { code: draft.code, doc_type: draft.docType }), t("assign.tree.added", { name: draft.code }))) !== null,
          onAddStep: async (doc, title) => {
            const next = await writePlace(() => addWiStep(bundleId, doc.id, title), t("assign.tree.added", { name: doc.code }));
            return next ? findLastStep(next, doc.code) : null;
          },
          onRemoveDoc: async (doc) => {
            if ((await writePlace(() => removeToBeDoc(bundleId, doc.id), t("assign.tree.removed", { name: doc.code }))) === null) return false;
            // 오른쪽 칸에 열어 둔 문서였거나 아직 저장하지 않은 고름이 그 문서였으면 놓는다 - 없어진 곳으로 확정하지 않게
            setManualNewDoc((prev) => (prev?.docId === doc.id ? null : prev));
            setLiveNew((prev) => (prev?.docId === doc.id ? null : prev));
            if (destination !== null && "docId" in destination && destination.docId === doc.id) setDraft({ destination: null });
            return true;
          },
          onRemoveStep: async (doc, stepNo) => {
            const name = `${doc.code} · ${t("assign.tree.stepName", { n: stepNo })}`;
            if ((await writePlace(() => removeWiStep(bundleId, doc.id, stepNo), t("assign.tree.removed", { name }))) === null) return false;
            if (destination?.kind === "step" && destination.docId === doc.id && destination.step === stepNo) setDraft({ destination: null });
            return true;
          },
        }
      : undefined;

  /** use - Use로 받은 AI 제안의 초안(고쳐 쓴 글)과 제안 id. 없으면 다른 곳을 고른 것이라 받은 제안을 비운다 */
  /** 이동한 줄(없앤 기능)에는 아무것도 새로 정하지 않는다 - 막았으면 안내를 띄우고 true. key는 놓은 줄(없으면 고른 줄) */
  function blockLegacyMove(key: string | null = row?.key ?? null): boolean {
    const target = key === null ? undefined : rowMap.get(key);
    const moved = target ? describeLegacyMove(target.unitIds.map((id) => unitMap.get(id)).filter((unit): unit is UnitRow => unit !== undefined)) : null;
    if (moved === null) return false;
    showToast(t("assign.legacyMove.confirm"), "error");
    return true;
  }

  function pickDestination(next: Destination, use: Pick<PageDraft, "texts" | "suggestionId"> | null = null) {
    if (blockLegacyMove()) return;
    // 보낼 곳을 다시 고르면 끌어 놓은 자리는 버린다
    setDraft({
      destination: next.kind === "link" ? { kind: "link", targetIds: addPartnerTargets(next.targetIds, writtenMap) } : next,
      position: null,
      suggestionId: use?.suggestionId ?? null,
      ...(use ? { texts: { ...draft.texts, ...use.texts } } : {}),
    });
    // 고른 곳의 New 문서로 칸을 옮긴다 - Old 줄을 바꾸는 것만으로는 옮기지 않으니 여기가 따라가는 길이다
    const docId = findDestinationDoc(next, writtenMap);
    if (docId !== null && docId !== newDocId && isNewDocOpen(docId)) setManualNewDoc({ key: toggleKey, docId });
  }

  /** New 문장 고르기 - 고른 곳이 바뀌었으면 true */
  function pickNewSentence(targetId: number, additive: boolean): boolean {
    if (mode === "unsourced") {
      setSelNew(targetId);
      selectNewSentence(targetId);
      return false;
    }
    if (!row || !canEdit || blockLegacyMove()) return false;
    // 이 줄에 없는 언어의 New 문장도 잇는다 - 줄의 조각이 출처가 되어 번역이 된다(제품 명세 §7.7)
    const current = destination?.kind === "link" ? destination.targetIds : [];
    const isRemoving = additive && current.includes(targetId);
    const next = additive ? (isRemoving ? current.filter((id) => id !== targetId) : [...current, targetId]) : [targetId];
    if (next.length === 0) setDraft({ destination: null });
    // 함께 골라진 짝 문장을 Ctrl로 빼면 다시 붙이지 않는다 - 뺀 문장은 출처 없이 남아 신규가 된다(제품 명세 §7.7)
    else if (isRemoving) setDraft({ destination: { kind: "link", targetIds: next } });
    else pickDestination({ kind: "link", targetIds: next });
    return next.length > 0;
  }

  /** New 용지의 박스를 누름 - 그 쪽 고름만 바꾼다(Old 고름 · 초안은 그대로). 짝 · 캡션 고르는 중이면 그 박스가 짝 · 캡션이 된다. Shift는 범위, Ctrl은 더하거나 뺀다(Old와 같다) */
  function pressNewBox(unitId: number, targetId: number | null, additive: boolean, shiftKey = false) {
    if (isRightPairPick) {
      pickPairUnit(unitId, shiftKey);
      return;
    }
    if (captionPickBundle !== null && captionShape === rightShape) {
      pickCaptionUnit(unitId);
      return;
    }
    if (mode === "unsourced" && targetId !== null) setSelNew(targetId);
    if (linkWait === "new") setLinkWait(null);
    pressNewPicks(newDocFile, unitId, { shiftKey, additive });
  }

  /** 놓인 New 문장을 누름(엮은 문서) - 그 줄 옆에 작은 메뉴를 연다. 고르기만 하고 저장은 결정 칸의 Confirm이 한다 */
  function handleJoinPick(targetId: number, anchor: HTMLElement, event: MouseEvent) {
    if (activeKey === null) return;
    setJoinMenu((prev) => ({ seq: (prev?.seq ?? 0) + 1, rowKey: activeKey, targetId, anchor, offset: readMenuOffset(anchor, event) }));
  }

  /** 엮은 문서의 박스 - 화면 문서(기다리는 편집을 얹은 것)에서 찾는다 */
  function findComposedItem(targetId: number): ComposedItem | undefined {
    for (const section of composedDoc?.sections ?? []) for (const item of section.items) if (item.target_id === targetId) return item;
    return undefined;
  }
  const composedCutItem = composedCutAt ? findComposedItem(composedCutAt.targetId) : undefined;
  const composedCut = composedCutAt && composedCutItem && row && composedCutItem.source_unit_ids.some((id) => row.unitIds.includes(id)) ? composedCutAt : null;

  /** 빈 템플릿 박스를 두 번 누름 - 그 박스의 Old 줄을 고르고 누른 자리 가까이에 나눌 선(Old 두 번 누르기와 같다). 첫 누름이 연 잇기 메뉴는 닫는다 */
  function handleComposedDoubleClick(targetId: number, at: number | null) {
    const item = findComposedItem(targetId);
    if (!item || !canEdit || mode !== "old" || isAnyPending || !canEditComposed(item)) return;
    const cut = findComposedCut(item.text, at ?? Math.floor(item.text.length / 2));
    if (cut === null) return;
    setJoinMenu(null);
    window.getSelection()?.removeAllRanges();
    const key = rowOfUnit.get(item.source_unit_ids[0]);
    if (key !== undefined && key !== activeKey) selectRow(key);
    setComposedCutAt({ targetId, at: cut });
  }

  function dragComposedCut(pos: number | "start" | "end") {
    if (!composedCut || !composedCutItem) return;
    const text = composedCutItem.text;
    const next = findComposedCut(text, pos === "start" ? 0 : pos === "end" ? text.length : pos);
    if (next !== null && next !== composedCut.at) setComposedCutAt({ targetId: composedCut.targetId, at: next });
  }

  /** 나눌 선에서 둘로 - 그 박스의 관계 묶음을 받아 앞 글 · 뒤 글 두 새 문장으로 확정한다(종류 나눔은 서버가) */
  function splitComposedAtCut() {
    if (!composedCut || !composedCutItem || !canEdit) return;
    const { targetId, at } = composedCut;
    const item = composedCutItem;
    runGlobal("assign.step.split_new", async () => {
      const body = buildComposedSplit(await getGroupByTarget(bundleId, targetId), targetId, item.text, at);
      await saveGroup(bundleId, body, buildUndo({ op: "split_new", focus_unit_id: item.source_unit_ids[0], focus_target_id: targetId }));
      markRecorded();
      setComposedCutAt(null);
    }, t("assign.composedOps.didSplit"));
  }

  /** 이웃한 두 박스의 틈 - 같은 언어면 합치기, 한/영이면 두 Old 줄을 짝으로(planComposedJoin) */
  function planComposedGap(upperId: number, lowerId: number): JoinPlan | null {
    const upper = findComposedItem(upperId);
    const lower = findComposedItem(lowerId);
    if (!upper || !lower || !canEdit || mode !== "old") return null;
    return planComposedJoin(upper, lower, (unitId) => paperModel?.units.get(unitId));
  }

  function joinComposed(upperId: number, lowerId: number, kind: JoinKind) {
    const upper = findComposedItem(upperId);
    const lower = findComposedItem(lowerId);
    if (!upper || !lower || !canEdit) return;
    if (kind === "pair") {
      const ids = [upper.source_unit_ids[0], lower.source_unit_ids[0]];
      runPairChange(shapeOf("old"), (docId, revision, undo) => createPair(bundleId, docId, revision, ids, undo), t("split.didJoin"), ids[0], "pair", ids);
      return;
    }
    runGlobal("assign.step.merge_new", async () => {
      const group = mergeGroups(await Promise.all([getGroupByTarget(bundleId, upperId), getGroupByTarget(bundleId, lowerId)]));
      const body = buildComposedMerge(group, { id: upperId, text: upper.text }, { id: lowerId, text: lower.text });
      await saveGroup(bundleId, body, buildUndo({ op: "merge_new", focus_unit_id: upper.source_unit_ids[0], focus_target_id: upperId }));
      markRecorded();
    }, t("assign.composedOps.didMerge"));
  }

  /** 놓인 문장 뒤에 놓으면 - 끌어 놓기와 같은 규칙(그 문장이 든 의미 묶음 뒤, 고른 줄이 이미 그 칸에 있으면 자리를 못 바꾼다) */
  function readJoinAfter(targetId: number): SendDrop {
    const section = composedDoc ? buildDropSections(composedDoc.sections, (unitId) => rowOfUnit.get(unitId)).find((candidate) => candidate.items.some((item) => item.targetId === targetId)) : undefined;
    return section && row ? resolveGapDrop(section, targetId, false, row.unitIds) : { kind: "none" };
  }

  /** 작은 메뉴의 항목 - "이 문장에 잇기"는 그 문장이 보낼 곳이 되고, "이 줄 다음에 놓기"는 그 칸의 그 자리가 된다. 둘 다 ↵가 확정한다 */
  function pickJoinMenu(item: JoinMenuItem, isMouse: boolean) {
    const target = joinMenu?.targetId;
    setJoinMenu(null);
    if (target === undefined || !composedDoc) return;
    if (item === "join") pickDestination({ kind: "join", docId: composedDoc.target_doc_id, targetId: target });
    else {
      const drop = readJoinAfter(target);
      const destination = drop.kind === "gap" ? readSectionDestination(composedDoc.target_doc_id, drop.sectionKey) : null;
      if (drop.kind !== "gap" || destination === null) return;
      setDraft({ destination, position: { placeId: getDestinationId(destination), after: drop.after } });
    }
    focusAfterPress(isMouse);
  }

  /**
   * 고르거나 누른 뒤의 포커스 - 글쇠로 눌렀으면 결정 칸의 Confirm, 마우스면 Old 용지로 돌려 Space가 미리보기다(단추에 남으면 그 단추를 다시 누른다).
   */
  function focusAfterPress(isMouse: boolean) {
    requestAnimationFrame(() => {
      if (!isMouse) document.querySelector<HTMLElement>('[data-testid="assign-primary"]')?.focus({ preventScroll: true });
      else if (!document.querySelector(LAYER_SELECTOR)) focusPaper();
    });
  }

  function focusPaper() {
    document.querySelector<HTMLElement>('[data-pane="old"] .pane-body')?.focus({ preventScroll: true });
  }

  /**
   * 오른쪽 칸 · 위쪽 도구 줄 · 문서 머리의 단추를 마우스로 눌렀다 - 포커스를 바로 돌린다(거르기를 누르고 J · ↵로 이어 가게): 그 누름이 여는 창은 닫힐 때 용지로 돌아오고(연 단추에 남으면 Space가 창을 다시 연다),
   * 글 칸은 뒤에 포커스를 가져간다
   */
  function handleFramePress(event: MouseEvent<HTMLElement>) {
    if (!isMousePress(event) || !(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return;
    const pressed = event.target.closest("button, a, [role='button']");
    if (pressed === null || !returnsToPaper(pressed)) return;
    if (document.activeElement === pressed || document.activeElement === document.body) focusPaper();
  }

  /** New 칸의 자리를 누름(클릭 배치, MD 2 S3) - 고르기만 한다. 끌기와 같은 자리 목록의 답으로 보낼 곳과 자리(position)를 정하고, 확정은 Confirm(↵) */
  function pickPlaceSpot(spot: PlaceSpot, key: string, isMouse: boolean) {
    if (!row || !composedDoc || !placeResolved) return;
    const placement = resolvePlaceSpot(placeResolved.sections, spot, row.unitIds);
    if (placement.kind !== "place") return;
    const destination = readSectionDestination(composedDoc.target_doc_id, placement.sectionKey);
    if (destination === null) return;
    const placeId = getDestinationId(destination);
    // 빈 칸은 자리 없이(position 키를 넣지 않는다), 칸 끝 · 틈은 그 자리 - 저장 꼴은 TargetPosition 약속 그대로
    if (placement.position === null) pickDestination(destination);
    else setDraft({ destination, position: { placeId, after: placement.position.after } });
    setSpotPick({ rowKey: row.key, key, placeId, after: placement.position ? placement.position.after : "none" });
    focusAfterPress(isMouse);
  }

  /** 고른 줄 자신의 AI 제안 줄을 누름 - 오른쪽 AI 추천 카드를 누른 것과 같다(MD 2 §9-7). 카드가 없으면 그 칸을 고른다 */
  function pickOwnAiLine(targetId: number, isMouse: boolean) {
    if (!composedDoc) return;
    const docId = composedDoc.target_doc_id;
    const section = composedDoc.sections.find((candidate) => candidate.items.some((item) => item.target_id === targetId));
    if (!section) return;
    const rec = recommendations.find((item) => item.source === "ai" && "docId" in item.destination && item.destination.docId === docId && getSectionKey(item.destination) === section.location_key);
    if (rec) {
      pickRecommendation(rec, isMouse);
      return;
    }
    const destination = readSectionDestination(docId, section.location_key);
    if (destination === null) return;
    pickDestination(destination);
    focusAfterPress(isMouse);
  }

  /** Old 조각 아래 "→ 간 곳"을 누름 - 그 줄을 고르고 New 문서(닫혀 있거나 다른 문서면 열어서)의 그 문장으로 간다 */
  function jumpToNew(unitId: number, targetId: number) {
    const key = rowOfUnit.get(unitId);
    const docId = findWrittenRow(targetId)?.target_doc_id;
    if (!key || docId === undefined) return;
    setMode("old");
    pickRowKey(key);
    setChecked(new Set());
    setManualNewDoc({ key, docId });
    // New 칸의 그 문장으로 가는 길이라 한 단이면 양 단으로 편다. 그 문장도 골라 단추 줄이 그 박스에 뜬다(이어진 둘이라 끊기)
    if (view.single) changeView({ single: false });
    selectNewSentence(targetId);
    setJump({ side: "new", id: targetId });
  }

  /** 문서 대시보드의 받는 New 문서를 누름 - 그 문서를 New 칸에 연다 */
  function openNewDoc(docId: number) {
    if (!isNewDocOpen(docId)) return; // 숨긴 새 문서는 New 칸에 열지 않는다
    if (isPairView) closePairView();
    showNewDoc(docId);
    if (view.single) changeView({ single: false });
  }

  /** Old 조각의 연결 배지를 누름 - 고름·메뉴는 그대로 두고 오른쪽 칸을 그 문장으로 보내 번쩍이게만 한다 */
  function showInNew(targetId: number) {
    if (isPairView) closePairView();
    const docId = findWrittenRow(targetId)?.target_doc_id;
    if (docId !== undefined) showNewDoc(docId);
    if (view.single) changeView({ single: false });
    setJump({ side: "new", id: targetId });
  }

  /** F · Ctrl+F - 찾기 띠를 연다(열려 있으면 글을 바꾸고 칸에 포커스). 글이 있으면 바로 첫 찾은 곳으로 간다(연 문서에 있으면 거기서) */
  function openFind(query: string) {
    if (isPairView) closePairView();
    // New 칸이 보여야 띠와 걸러 보이기가 보인다 - 한 단이면 양 단으로(한 단으로 연 New 문서도 닫힌다)
    if (view.single) changeView({ single: false });
    const result = findInNewDocs(query, findDocs, hiddenTargetIds);
    const at = stepFindHit(result, null, 1, newDocId);
    setFind({ query, at });
    setFindFoldOpen(EMPTY_FOLD_OPEN);
    if (at !== null) goToFindHit(result.hits[at]);
    // 이미 열린 띠 - 새로 그리지 않아 autoFocus가 다시 돌지 않는다
    findInputRef.current?.focus();
    findInputRef.current?.select();
  }

  /** F - 고른 Old 박스의 글(표 · 그림 박스는 글이 아니라 빈 띠) */
  function readFindText(): string {
    const unit = oldPick.kind === "unit" ? viewUnitMap.get(oldPick.unitId) : undefined;
    return unit && unit.kind !== "table" && unit.kind !== "figure" ? unit.text : "";
  }

  /** 띠의 글을 고침 - 걸러 보이기가 바로 따라오고, 밟은 차례와 펼침은 처음부터 */
  function changeFindQuery(query: string) {
    setFind({ query, at: null });
    setFindFoldOpen(EMPTY_FOLD_OPEN);
  }

  /** Enter(1) · Shift+Enter(-1) · 띠의 ↑↓ · 보낼 곳의 문서 줄 - 다른 문서의 찾은 곳이면 그 문서를 연다 */
  function stepFind(step: 1 | -1) {
    if (find === null || findResult === null) return;
    const at = stepFindHit(findResult, find.at, step, newDocId);
    if (at === null) return;
    setFind({ query: find.query, at });
    goToFindHit(findResult.hits[at]);
  }

  /** 보낼 곳의 '찾기' 문서 줄 - 그 문서의 첫 찾은 곳으로 */
  function goToFindDoc(docId: number) {
    if (find === null || findResult === null) return;
    const at = findResult.hits.findIndex((hit) => hit.docId === docId);
    if (at < 0) return;
    setFind({ query: find.query, at });
    goToFindHit(findResult.hits[at]);
  }

  /** 찾은 곳을 New 칸에 들이고 번쩍인다 - 고름은 그대로(눌러 잇거나 끌어 놓는 것은 사람이) */
  function goToFindHit(hit: FindHit) {
    showInNew(hit.targetId);
  }

  /** Esc · 띠의 × - 띠를 닫고 New 용지를 원래 보기로 */
  function closeFind() {
    setFind(null);
    setFindFoldOpen(EMPTY_FOLD_OPEN);
  }

  /**
   * New 문장의 "← 출처" 칩을 누름 - 그 출처 줄을 고르고(다른 Old 문서면 그 문서로) Old의 그 조각으로 간다.
   * keep.docId는 엮은 문서(템플릿 보기)에서 그대로 둘 New 문서, keep.quiet면 그 New 문장은 고르지 않는다(출처 줄만 고른다)
   */
  function jumpToOld(unitId: number, targetId: number, keep: { docId?: number; quiet?: boolean } = {}) {
    setPairViewDoc(null);
    const key = rowOfUnit.get(unitId);
    const docId = keep.docId ?? findWrittenRow(targetId)?.target_doc_id;
    if (!key) return;
    setMode("old");
    // 그 New 문장을 먼저 고르고 출처 줄을 고른다 - 단추 줄은 마지막에 고른 Old 박스에 뜬다(이어진 둘이라 끊기)
    if (!keep.quiet) selectNewSentence(targetId);
    pickRowKey(key);
    setChecked(new Set());
    // 지금 보던 New 문서를 그대로 둔다 - 줄이 바뀌어도 이 문장 옆에서 이어 보게
    if (docId !== undefined) setManualNewDoc({ key, docId });
    setJump({ side: "old", id: unitId });
  }

  /** 템플릿 보기의 줄을 누름 - 출처 칩과 같은 길로 그 줄의 Old 출처를 고른다(지금 New 문서와 보기는 그대로) */
  function pickTemplateLine(item: ComposedItem, event: { detail: number }) {
    // 클릭 배치 중의 AI 제안 줄 - 고른 줄 자신의 것은 그 AI 추천을 고르고, 다른 줄의 것(확정 전)은 누를 수 없다
    if (canPlaceClick && item.status === "ai_suggested") {
      if (row && item.source_unit_ids.some((id) => row.unitIds.includes(id))) pickOwnAiLine(item.target_id, isMousePress(event));
      return;
    }
    const unitId = item.source_unit_ids[0];
    if (unitId !== undefined && newDocId !== null) jumpToOld(unitId, item.target_id, { docId: newDocId });
  }

  // 놓인 문장에 잇고 난 뒤 - 그 줄의 결정 칸이 다시 그려지면(묶음을 다시 받기까지 몇 프레임) 문장 줄의 연필(Rewrite)로 포커스
  const [editFocus, setEditFocus] = useState<{ key: string } | null>(null);
  useEffect(() => {
    if (editFocus === null) return;
    let tries = 0;
    let frame = requestAnimationFrame(function step() {
      const button = document.querySelector<HTMLButtonElement>('[data-testid="assign-edit"]');
      if (button && !button.disabled) {
        button.focus();
        setEditFocus(null);
        return;
      }
      tries += 1;
      if (tries < 180) frame = requestAnimationFrame(step);
      else setEditFocus(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [editFocus]);

  // "번역 없음" 자리를 누른 뒤 - 고른 줄의 결정 칸이 그려지면(관계 묶음이 오기까지 몇 프레임) 번역 만들기(없으면 직접 쓰기) 단추로 포커스
  const [fillOtherSeq, setFillOtherSeq] = useState(0);
  useEffect(() => {
    if (fillOtherSeq === 0) return;
    let tries = 0;
    let frame = requestAnimationFrame(function step() {
      const button = document.querySelector<HTMLButtonElement>('[data-testid="assign-make-other"], [data-testid="assign-write-other"]');
      if (button && !button.disabled) {
        button.focus();
        return;
      }
      tries += 1;
      if (tries < 60) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [fillOtherSeq]);

  /** 템플릿 보기의 "번역 없음" 자리를 누름 - 비춘 줄의 Old 출처를 메뉴 없이 고르고, 빠진 언어는 지금 있는 번역 만들기 · 직접 쓰기로 채운다 */
  function fillTemplateMissing(source: ComposedItem) {
    const unitId = source.source_unit_ids[0];
    if (unitId === undefined || newDocId === null) return;
    unfoldSide();
    jumpToOld(unitId, source.target_id, { docId: newDocId, quiet: true });
    setFillOtherSeq((seq) => seq + 1);
  }

  // 이동한 뒤 - 그 자리가 그려지면 보이게 하고 번쩍인다(다른 문서를 받는 중이면 몇 프레임 기다린다)
  useEffect(() => {
    if (!jump) return;
    // 자리마다 따로 기다린다 - 양쪽을 함께 보일 때 한쪽이 늦거나 없어도(거르기로 가려진 Old 줄) 다른 쪽은 제때 보인다
    const left: Array<{ side: "old" | "new"; id: number; tries: number }> = [{ side: jump.side, id: jump.id, tries: 0 }];
    if (jump.other !== undefined) left.push({ side: jump.side === "new" ? "old" : "new", id: jump.other, tries: 0 });
    let frame = requestAnimationFrame(function step() {
      for (const spot of [...left]) {
        const el = spot.side === "new" ? findNewLine(document, spot.id) : findOldStrip(document, spot.id);
        if (el) {
          revealElement(el);
          flashElement(el);
        } else {
          // 받는 중인 New 문서는 올 때까지 기다린다
          if (spot.side !== "new" || !liveRef.current.isNewLoading) spot.tries += 1;
          if (spot.tries < 60) continue;
        }
        left.splice(left.indexOf(spot), 1);
      }
      if (left.length === 0) setJump(null);
      else frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [jump]);

  // --- 끌어서 보내기(3걸음) - New · from Assign 문서의 두 문장 사이·빈 칸에 놓으면 그 줄의 초안이 된다(저장은 하지 않는다). 잇기와 같이 관계 묶음이 온 뒤 렌더 중에 푼다 ---
  // position은 문장 사이에 놓은 자리(없으면 빈 칸 - 클릭과 같은 pickDestination). menu면 이어서 점선 초안(빈 칸이면 그 자리 표시)에 그 자리 메뉴를 띄운다
  // anchor는 템플릿 보기에 놓았을 때 메뉴를 띄울 자리(그 보기에는 점선 초안이 없다)
  const [dropPlace, setDropPlace] = useState<{ rowKey: string; destination: Destination; position: DropPosition | null; menu: boolean; anchor?: string } | null>(null);
  // 나무 줄에 놓은 뒤 - 그 칸이 보낼 곳이 된 다음 렌더에서 바로 확정한다
  const [treeConfirm, setTreeConfirm] = useState<string | null>(null);
  const [draftMenu, setDraftMenu] = useState<{ rowKey: string; anchor?: string } | null>(null);
  if (dropPlace !== null && activeKey !== dropPlace.rowKey) setDropPlace(null);
  else if (dropPlace !== null && !groupPending) {
    setDropPlace(null);
    if (dropPlace.position === null) pickDestination(dropPlace.destination);
    else setDraft({ destination: dropPlace.destination, position: dropPlace.position });
    if (dropPlace.menu) setDraftMenu({ rowKey: dropPlace.rowKey, anchor: dropPlace.anchor });
    else setTreeConfirm(dropPlace.rowKey);
  }
  if (treeConfirm !== null && treeConfirm !== activeKey) setTreeConfirm(null);
  // 메뉴를 띄우기 전에 다른 줄을 고르면 버린다 - 그 줄의 초안 자리 표시를 대신 찾아 번쩍이지 않게
  if (draftMenu !== null && draftMenu.rowKey !== activeKey) setDraftMenu(null);
  // 놓은 뒤 - 점선 초안(없으면 초안이 든 빈 칸 자리 표시)이 그려지면 보이게 하고 번쩍인 뒤 그 옆에 메뉴(jump 이펙트와 같은 짜임)
  useEffect(() => {
    if (!draftMenu) return;
    let tries = 0;
    let frame = requestAnimationFrame(function step() {
      const el = draftMenu.anchor ? document.querySelector<HTMLElement>(draftMenu.anchor) : (document.querySelector<HTMLElement>('[data-testid="assign-new-draft"]') ?? document.querySelector<HTMLElement>(".new-slot-empty[data-draft]"));
      if (!el) {
        tries += 1;
        if (tries < 60) frame = requestAnimationFrame(step);
        else setDraftMenu(null);
        return;
      }
      revealElement(el);
      flashElement(el);
      settleDrop();
      setDraftMenu(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [draftMenu]);
  /** 끌어 놓은 고름 - 막는 까닭(참조 번호 · 캡션)이 없으면 바로 확정하고, 있으면 그 까닭을 알린다. 사유가 필요하면 확정이 사유 창을 연다 */
  const settleDrop = useEffectEvent(() => {
    if (confirmBlockKey === null) runSave("confirm");
    else showToast(t(confirmBlockKey), "error");
  });
  const confirmTreeDrop = useEffectEvent(() => {
    setTreeConfirm(null);
    if (confirmBlockKey === null) runSave("confirm");
  });
  useEffect(() => {
    if (treeConfirm !== null) confirmTreeDrop();
  }, [treeConfirm]);
  // 끄는 동안 New 문장에 잇는 자리에서만 따라오는 점선(설계 2026-11-20 D7) - React 상태가 아니다
  const dragLineRef = useRef<DragLinkLine | null>(null);
  // 끄는 동안 엮은 문서의 칸 목록 - 끌기마다 한 번(그 사이 문서가 바뀌면 다시) 짓는다. React 상태가 아니다
  const dropSectionsRef = useRef<{ doc: ComposedDoc; sections: DropSection[] } | null>(null);
  function readDropSections(): DropSection[] {
    if (!isComposedDoc || !composedDoc) return [];
    if (dropSectionsRef.current?.doc !== composedDoc) dropSectionsRef.current = { doc: composedDoc, sections: buildDropSections(composedDoc.sections, (unitId) => rowOfUnit.get(unitId)) };
    return dropSectionsRef.current.sections;
  }
  /** 포인터 밑의 New 칸 줄 상자와 거기 놓으면 보낼 곳 - 엮은 문서는 문장 사이(의미 묶음 상자의 중간선으로 앞·뒤)·빈 칸, 이미 쓴 문서는 문장 상자 밖이면 거절 */
  function readSendAt(point: DragPoint, dragUnitIds: readonly number[]): { drop: SendDrop; item: HTMLElement | null } {
    // 이미 쓴 문서 - 문장 밖의 줄 · 틈이면 까닭, 용지의 빈 곳이면 조용히 그만둔다
    if (findUnderPoint(point, '[data-pane="new"] .new-paper')) {
      const isRefused = findUnderPoint(point, ".new-paper :is(.strip-row, .strip-gap)") !== null && findUnderPoint(point, ".new-line") === null;
      return { drop: isRefused ? { kind: "refused", reason: "written_doc" } : { kind: "none" }, item: null };
    }
    const item = findUnderPoint(point, '[data-pane="new"] .new-item[data-row]:not([data-leave])');
    if (!item) return { drop: { kind: "none" }, item: null };
    const key = item.dataset.row ?? "";
    const sections = readDropSections();
    if (key.startsWith("slot:")) {
      const section = sections.find((candidate) => candidate.key === key.slice("slot:".length));
      return { drop: section ? resolveSlotDrop(section) : { kind: "none" }, item };
    }
    const hoverId = Number(key.slice("t:".length));
    const section = sections.find((candidate) => candidate.items.some((entry) => entry.targetId === hoverId));
    const block = section ? findDropBlock(section, hoverId) : null;
    if (!section || !block) return { drop: { kind: "none" }, item };
    const sheet = item.parentElement;
    const first = sheet?.querySelector(`.new-item[data-row="t:${block.firstId}"]:not([data-leave])`) ?? item;
    const last = sheet?.querySelector(`.new-item[data-row="t:${block.lastId}"]:not([data-leave])`) ?? item;
    const middle = (first.getBoundingClientRect().top + last.getBoundingClientRect().bottom) / 2;
    return { drop: resolveGapDrop(section, hoverId, point.y < middle, dragUnitIds), item };
  }
  /** 문장 사이의 놓을 자리 선 - 기준 줄 상자의 그 변, 왼쪽 끝·폭은 그 줄의 문장 상자. New 칸 화면 밖이면 없다(선을 감춘다) */
  function readDropGap(drop: SendDrop, item: HTMLElement | null): DropLineAt | null {
    const edgeItem = drop.kind === "gap" ? item?.parentElement?.querySelector(`.new-item[data-row="t:${drop.edge.targetId}"]:not([data-leave])`) : null;
    const box = edgeItem?.querySelector(".new-line, .new-block")?.getBoundingClientRect();
    const frame = edgeItem?.closest(".pane-body")?.getBoundingClientRect();
    if (drop.kind !== "gap" || !edgeItem || !box || !frame) return null;
    const rect = edgeItem.getBoundingClientRect();
    const y = drop.edge.side === "top" ? rect.top : rect.bottom;
    if (y < frame.top || y > frame.bottom) return null;
    return { left: box.left, top: y - DROP_LINE_HALF_PX, width: box.width };
  }
  /** 보내기의 상태 글과 테두리 - 문장 사이·빈 칸은 "→ 칸 머리 글", 거절은 이유(N/A는 그 자리 표시, 같은 칸은 올린 줄의 문장 상자에 테두리) */
  function readSendHover(drop: SendDrop, item: HTMLElement | null): DragHover {
    if (drop.kind === "gap" || drop.kind === "slot") {
      const section = composedDoc?.sections.find((candidate) => candidate.location_key === drop.sectionKey);
      const note = section ? `→ ${readSectionHead(section)}` : undefined;
      return drop.kind === "slot" ? { state: "ok", note, dest: note, target: item?.querySelector<HTMLElement>(".new-slot-empty") } : { state: "ok", note, dest: note };
    }
    if (drop.kind === "refused") {
      const target = drop.reason === "written_doc" ? null : (item?.querySelector<HTMLElement>(".new-slot-empty, .new-line, .new-block") ?? null);
      return { state: "refused", note: t(REFUSAL_KEYS[drop.reason]), target };
    }
    return { state: "none" };
  }
  /** 문장 사이·빈 칸에 놓음 - 잇기와 같은 줄 고르기 뒤 초안 적용은 관계 묶음이 온 뒤(dropPlace) */
  function applySendDrop(rowKey: string, drop: SendDrop) {
    if ((drop.kind !== "gap" && drop.kind !== "slot") || newDocId === null || blockLegacyMove(rowKey)) return;
    const destination = readSectionDestination(newDocId, drop.sectionKey);
    if (destination === null) return;
    setChecked(new Set());
    setCtxMenu(null);
    selectRow(rowKey, false);
    setManualNewDoc({ key: rowKey, docId: newDocId });
    setDropPlace({ rowKey, destination, position: drop.kind === "gap" ? { placeId: getDestinationId(destination), after: drop.after } : null, menu: true });
  }
  // --- 템플릿 보기에 끌어 놓기(MD 1 F9) - 자리 목록 모델(place-spot-model)이 기본 보기와 같은 규칙으로 판단한다. 놓으면 기본 보기와 같이 바로 확정 ---
  const placeSectionsRef = useRef<{ doc: ComposedDoc; sections: PlaceSection[] } | null>(null);
  function readPlaceSections(): PlaceSection[] {
    if (!isComposedDoc || !composedDoc) return [];
    if (placeSectionsRef.current?.doc !== composedDoc) placeSectionsRef.current = { doc: composedDoc, sections: buildPlaceSections(composedDoc.sections, (unitId) => rowOfUnit.get(unitId)) };
    return placeSectionsRef.current.sections;
  }
  // 끄는 동안 결정 칸의 보낼 곳 목록 대신 놓는 법 글 - 끌기를 시작·끝낼 때만 바뀐다(포인터가 움직일 때는 그리지 않는다)
  const [isTemplateDrag, setTemplateDrag] = useState(false);
  /** 템플릿 줄의 의미 묶음 상자 - 같은 절반 안의 첫·끝 줄(짝의 반대 언어 줄은 다른 절반에 있어 없으면 올린 줄) */
  interface TemplateBox {
    first: Element;
    last: Element;
  }
  /** 템플릿 자리 요소가 가리키는 자리 - 줄은 의미 묶음 상자의 중간선으로 앞·뒤를 정한다 */
  function readTemplateSpot(el: HTMLElement, point: DragPoint, sections: readonly PlaceSection[]): { spot: PlaceSpot | null; box: TemplateBox | null } {
    const kind = el.dataset.tplSpot;
    if (kind === "fixed") {
      const what = readFixedSpot(el.dataset.tplFixed);
      return { spot: what ? { kind: "fixed", what } : null, box: null };
    }
    if (kind === "section") return { spot: el.dataset.section ? { kind: "section", sectionKey: el.dataset.section } : null, box: null };
    if (kind !== "line") return { spot: null, box: null };
    const targetId = Number((el.dataset.row ?? "").slice("t:".length));
    const block = findPlaceBlock(sections, targetId);
    const half = el.closest(".tpl-half");
    const first = (block && half?.querySelector(`[data-tpl-spot="line"][data-row="t:${block.firstId}"]`)) || el;
    const last = (block && half?.querySelector(`[data-tpl-spot="line"][data-row="t:${block.lastId}"]`)) || el;
    const middle = (first.getBoundingClientRect().top + last.getBoundingClientRect().bottom) / 2;
    return { spot: { kind: "line", targetId, isUpperHalf: point.y < middle }, box: { first, last } };
  }
  /** 포인터 밑의 템플릿 자리와 거기 놓으면 - 템플릿 보기가 아니면 none */
  function readTemplateAt(point: DragPoint, dragUnitIds: readonly number[]): { placement: Placement; el: HTMLElement | null; box: TemplateBox | null } {
    const el = findUnderPoint(point, '[data-pane="new"] .tpl-paper [data-tpl-spot]');
    if (!el) return { placement: { kind: "none" }, el: null, box: null };
    const sections = readPlaceSections();
    const { spot, box } = readTemplateSpot(el, point, sections);
    return { placement: spot ? resolvePlaceSpot(sections, spot, dragUnitIds) : { kind: "none" }, el, box };
  }
  /** 템플릿 줄 사이 선 - 올린 절반의 묶음 상자 그 변(위면 첫 줄 위, 아래면 끝 줄 아래). 칸 화면 밖이면 없다(선을 감춘다) */
  function readTemplateGap(placement: Placement, box: TemplateBox | null): DropLineAt | null {
    const edge = placement.kind === "place" ? placement.edge : null;
    const edgeEl = edge && box ? (edge.side === "top" ? box.first : box.last) : null;
    const frame = edgeEl?.closest(".pane-body")?.getBoundingClientRect();
    if (!edge || !edgeEl || !frame) return null;
    const rect = edgeEl.getBoundingClientRect();
    const y = edge.side === "top" ? rect.top : rect.bottom;
    if (y < frame.top || y > frame.bottom) return null;
    return { left: rect.left, top: y - DROP_LINE_HALF_PX, width: rect.width };
  }
  /** 템플릿 자리의 상태 글과 테두리 - 칸 자리는 그 자리에, 줄 사이는 선만(테두리 없음) */
  function readTemplateHover(placement: Placement, el: HTMLElement | null): DragHover {
    if (placement.kind === "place") return { state: "ok", note: formatPlacement(placement, t), dest: formatPlacementDest(placement), target: placement.edge ? null : el };
    if (placement.kind === "refused") return { state: "refused", note: t(PLACE_REFUSAL_KEYS[placement.reason]), target: el };
    return { state: "none" };
  }
  /** 템플릿 자리에 놓음 - 기본 보기 보내기와 같은 길(줄 고르기 → 관계 묶음이 온 뒤 초안 → 바로 확정). 막는 까닭이 있으면 메뉴를 그 자리 옆에 띄운다 */
  function applyTemplateDrop(rowKey: string, placement: Placement, el: HTMLElement | null) {
    if (placement.kind !== "place" || newDocId === null || blockLegacyMove(rowKey)) return;
    const destination = readSectionDestination(newDocId, placement.sectionKey);
    if (destination === null) return;
    const scope = '[data-testid="assign-new-tpl"]';
    const anchor = placement.edge ? `${scope} [data-tpl-spot="line"][data-row="t:${placement.edge.targetId}"]` : `${scope} [data-tpl-spot="section"][data-section="${CSS.escape(el?.dataset.section ?? placement.sectionKey)}"]`;
    setChecked(new Set());
    setCtxMenu(null);
    selectRow(rowKey, false);
    setManualNewDoc({ key: rowKey, docId: newDocId });
    setDropPlace({ rowKey, destination, position: placement.position ? { placeId: getDestinationId(destination), after: placement.position.after } : null, menu: true, anchor });
  }
  /** 끌기를 시작하면 놓을 수 있는 칸 자리를 칠한다 - DOM에 바로 달아 끄는 동안 종이를 다시 그리지 않는다 */
  function lightTemplateSpots(root: HTMLElement, dragUnitIds: readonly number[]): boolean {
    const paper = root.querySelector<HTMLElement>('[data-pane="new"] .tpl-paper');
    if (!paper) return false;
    const sections = readPlaceSections();
    for (const el of paper.querySelectorAll<HTMLElement>('[data-tpl-spot="section"]')) {
      const key = el.dataset.section;
      if (key && isSpotOpen(sections, { kind: "section", sectionKey: key }, dragUnitIds)) el.dataset.tplOpen = "";
    }
    return true;
  }
  /** 포인터 밑의 옆 패널 All 나무 줄과 거기 놓으면 할 일 - 칸·step 줄만 받고 N/A는 거절(클릭이 받는 그대로). 칸 제목 줄은 모델이 none으로 본다 */
  function readTreeAt(point: DragPoint): { drop: TreeDrop; row: HTMLElement | null; option: DestinationOption | undefined } {
    const row = findUnderPoint(point, ".dest-tree .tree-row[data-place]");
    const option = row ? options.find((candidate) => candidate.id === row.dataset.place) : undefined;
    return { drop: resolveTreeDrop(option), row, option };
  }
  /** 나무 줄에 놓음 - 그 줄을 누른 것과 같다(관계 묶음이 온 뒤 클릭과 같은 pickDestination, 자리·그 자리 메뉴 없음). New 칸의 문서는 바꾸지 않는다 */
  function applyTreeDrop(rowKey: string, destination: Destination) {
    if (blockLegacyMove(rowKey)) return;
    setChecked(new Set());
    setCtxMenu(null);
    selectRow(rowKey, false);
    setDropPlace({ rowKey, destination, position: null, menu: false });
  }
  const isOldDrag = canDragOld({ canEdit, mode, isPairPicking: pairSource !== null && pairFrom !== null, isSolo });
  /**
   * 포인터 밑의 New 줄과 거기 놓으면 할 일 - 이미 쓴 문서의 이을 수 있는 문장과 표 칸만 받는다. 표의 칸 밖(머리 줄, data-drop="table")은 끄는 줄이 Old 표면 표째 잇기(F4-R8)
   */
  function readDropAt(point: DragPoint, isOldTable = false): { line: HTMLElement | null; drop: AssignDrop } {
    // 이미 쓴 문서 표의 칸 상자(data-drop="cell")도 문장처럼 받는다(시안 2 D5)
    const cell = findUnderPoint(point, '[data-pane="new"] [data-drop="cell"][data-cell-target]');
    if (cell) return { line: cell, drop: findAssignDrop({ targetId: Number(cell.dataset.cellTarget), isReadOnly: false, isLinkable: true }) };
    const head = findUnderPoint(point, '[data-pane="new"] [data-drop="table"][data-table-target]');
    if (head) return { line: head, drop: findAssignDrop({ targetId: Number(head.dataset.tableTarget), isReadOnly: false, isLinkable: true, isTable: true }, isOldTable) };
    const line = findUnderPoint(point, '[data-pane="new"] .new-line[data-target]');
    const hit = line ? { targetId: Number(line.dataset.target), isReadOnly: line.closest(".pg[data-read-only]") !== null, isLinkable: line.dataset.linkable !== undefined } : null;
    return { line, drop: findAssignDrop(hit) };
  }
  /** 이미 올린 New 문서의 제목 위에 놓았나(F8-R6) - 놓이지 않고 "다시 올린 문서부터 제목을 이을 수 있습니다"를 알린다. 새로 올린 문서의 제목은 문장처럼 받는다(readDropAt) */
  function warnHeadingDrop(point: DragPoint): boolean {
    const box = findUnderPoint(point, '[data-pane="new"] :is([data-strip-unit], .su[data-unit])');
    const unitId = Number(box?.dataset.stripUnit ?? box?.dataset.unit);
    if (!Number.isFinite(unitId) || readNewWhy(unitId) !== HEADING_WHY_KEY) return false;
    showToast(t(HEADING_WHY_KEY), "info");
    return true;
  }
  /** 포인터 밑의 Old 캡션 자리(표 머리 줄 · 그림 아래)와 끈 줄을 거기 놓으면 할 일(F7 - 캡션이 될 수 있는 글 한 줄이면 붙인다, 거리 제한 없음) */
  function readCaptionDropAt(point: DragPoint, unitIds: readonly number[]): { drop: CaptionDrop; el: HTMLElement } | null {
    const el = findUnderPoint(point, '[data-pane="old"] [data-caption-slot]');
    const units = shapeOf("old")?.model.units;
    const bundle = el ? units?.get(Number(el.dataset.captionSlot)) : undefined;
    if (!el || !bundle || !units) return null;
    return { drop: resolveCaptionDrop(unitIds.flatMap((id) => units.get(id) ?? []), bundle, units), el };
  }
  /** 캡션 칩을 끈 곳 - 제 캡션 자리 밖 Old 용지 위면 떼서 문장으로(F7) */
  function readCaptionDetachAt(point: DragPoint, captionId: number): { detach: CaptionDetach; bundleId: number | null } {
    const caption = shapeOf("old")?.model.units.get(captionId);
    if (!caption || caption.group_unit_id === null) return { detach: { kind: "none" }, bundleId: null };
    const slot = findUnderPoint(point, '[data-pane="old"] [data-caption-slot]');
    const detach = resolveCaptionDetach({
      captionBundleId: caption.group_unit_id,
      slotBundleId: slot ? Number(slot.dataset.captionSlot) : null,
      // Old 칸 어디든(용지 여백 포함) - 칩을 놓은 곳이 글 위가 아니어도 뗀다
      isOverOld: findUnderPoint(point, '[data-pane="old"]') !== null,
      isFixed: isFixedCaption(shapeOf("old"), caption),
    });
    return { detach, bundleId: caption.group_unit_id };
  }
  // 끄는 줄 가운데 이미 이은 줄이 있나 - 끌기 시작 때 한 번 읽는다(포인터가 움직일 때마다 새 문장 목록을 훑지 않는다). 놓기의 뜻(바꾸기 · 더하기)이 이것에 달렸다(F3-R8)
  const dragHasLinksRef = useRef(false);
  // 표째로 놓을 New 표의 미리보기 글(F4-R8) - 같은 표 위에서 움직이는 동안 판정을 다시 하지 않는다
  const tableHoverRef = useRef<{ targetId: number; note: string } | null>(null);
  /** 끄는 줄이 Old 표 한 줄인가 - New 표 머리 줄에 놓으면 표째다 */
  const isTableDragRow = (rowKeys: readonly string[]) => rowKeys.length === 1 && (rowMap.get(rowKeys[0])?.unitIds ?? []).some((id) => unitMap.get(id)?.kind === "table");
  /** rowKey는 누른 줄, rowKeys는 끄는 줄(고른 줄 안을 눌렀으면 고른 줄 모두 - 문서 순서, F3-R7), unitIds는 그 줄들의 Unit, keepsPick이면 놓은 뒤에도 여럿 고름을 둔다 */
  const dragConfig: BoxDragConfig<{ rowKey: string; rowKeys: string[]; unitIds: number[]; captionId: number | null; keepsPick: boolean }> = {
    pick: (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const box = target?.closest<HTMLElement>('[data-pane="old"] [data-drag-box]');
      if (!target || !box) return null;
      // 캡션 칩은 칩째 끈다 - 제 자리 밖에 놓으면 떼어져 문장으로 돌아간다(F7). 칩의 줄은 그 묶음의 줄이다
      const chipId = Number(target.closest<HTMLElement>("[data-caption-chip]")?.dataset.captionChip);
      const chipBundle = Number.isFinite(chipId) ? shapeOf("old")?.model.units.get(chipId)?.group_unit_id : null;
      const chipKey = chipBundle != null ? rowOfUnit.get(chipBundle) : undefined;
      // 처리 중인 박스는 끌리지 않는다(설계 D4) - 용지도 그 박스에 끌기 표시를 달지 않는다
      if (chipKey !== undefined) return isBoxLocked(chipId) ? null : { rowKey: chipKey, rowKeys: [chipKey], unitIds: [chipId], captionId: chipId, keepsPick: true };
      // 누른 곳의 가장 안쪽 Unit(글 조각·표 칸 조각·캡션), 없으면 그 조각의 Unit. 묶음에 든 칸·캡션은 그 묶음 박스로 올린다(resolveBoxUnit) - 칸을 눌러 칸이 골라져도 끄는 것은 표째다
      const holder = target.closest<HTMLElement>("[data-unit], [data-strip-unit]");
      const pressedId = Number(holder?.dataset.unit ?? holder?.dataset.stripUnit ?? box.dataset.stripUnit);
      const unitId = paperModel ? resolveBoxUnit(pressedId, paperModel.units) : pressedId;
      const key = rowOfUnit.get(unitId) ?? rowOfUnit.get(Number(box.dataset.stripUnit));
      if (key === undefined || !rowMap.has(key)) return null;
      // 고른 줄 안을 눌러 끌면 고른 줄 모두, 밖을 누르면 그 줄 하나(고름은 남는다, F3-R7). 범위에 쓸려 든 확정 · 삭제 줄은 함께 끌리지 않는다 - 그 줄을 누르면 그 줄 하나다
      const picked = checked.has(key) ? new Set(listLinkKeys({ ...oldPickMeta, checked })) : NO_ROW_KEYS;
      const place = picked.size > 1 ? new Map(rows.map((item, index) => [item.key, index])) : null;
      const { rowKeys, keepsPick } = pickDragRows(key, picked, (rowKey) => place?.get(rowKey) ?? 0);
      const unitIds = rowKeys.flatMap((rowKey) => rowMap.get(rowKey)?.unitIds ?? []);
      return unitIds.length > 0 && !unitIds.some(focusCtl.isUnitLocked) ? { rowKey: key, rowKeys, unitIds, captionId: null, keepsPick } : null;
    },
    getCard: ({ unitIds, rowKeys }) => {
      const card = buildOldDragCard(unitIds.flatMap((id) => unitMap.get(id) ?? []), (count) => t("assign.drag.units", { count }), { count: rowKeys.length, label: (count) => t("assign.drag.rows", { count }) });
      // 끄는 표에 격자 크기(F4-R8) - New 표 머리 줄에 놓으면 표째로 잇는다
      const tableId = rowKeys.length === 1 ? unitIds.map((id) => paperModel?.units.get(id)).find((unit) => unit?.kind === "table")?.table_id : null;
      const grid = tableId == null ? undefined : paperModel?.tables.get(tableId);
      return grid && card.count === null ? { ...card, count: t("assign.tableLink.grid", { grid: `${grid.n_rows}x${grid.n_cols}` }) } : card;
    },
    // 옆 패널(두 문서 틀 밖)의 스크롤 칸도 넣는다 - 긴 나무가 끄는 동안 가장자리에서 스스로 스크롤하게
    getScrollers: () => [...(panesBoxRef.current?.querySelectorAll<HTMLElement>(".pane-body") ?? []), ...document.querySelectorAll<HTMLElement>(".assign-side :is(.assign-side-body, .assign-pick)")],
    onStart: ({ unitIds, rowKeys }) => {
      const root = panesBoxRef.current;
      if (!root) return;
      dragHasLinksRef.current = rowKeys.some((rowKey) => listRowLinks(rowMap.get(rowKey)?.unitIds ?? []).length > 0);
      for (const id of unitIds) findOldStrip(root, id)?.setAttribute("data-drag-src", "");
      // 끌기 직전에 올려 둔 조각의 이음 강조는 끄는 동안 남기지 않는다(G10) - LinkLines는 끄는 동안 올림을 읽지 않는다
      for (const el of root.querySelectorAll<HTMLElement>("[data-link-hover], [data-link-hot]")) {
        delete el.dataset.linkHover;
        delete el.dataset.linkHot;
      }
      dragLineRef.current = createDragLinkLine(root);
      dropSectionsRef.current = null;
      placeSectionsRef.current = null;
      if (!isLinkOnlyDrag(rowKeys) && lightTemplateSpots(root, unitIds)) setTemplateDrag(true);
    },
    onMove: ({ unitIds, captionId, rowKeys }, point, _start, keys) => {
      // 출발 → 포인터 점선은 New 문장에 잇는 자리에서만 - 놓은 뒤 남는 이음 선과 같은 뜻이라서(설계 2026-11-20 D7). 그 밖의 자리에서는 감춘다
      const unlinked = (hover: DragHover): DragHover => {
        dragLineRef.current?.update(null, point);
        return hover;
      };
      // 캡션 칩 - 제 자리 밖 Old 용지 위면 "떼서 문장으로", 그 밖은 놓을 자리가 아니다
      if (captionId !== null) {
        const { detach } = readCaptionDetachAt(point, captionId);
        if (detach.kind === "detach") return unlinked({ state: "ok", note: t("assign.captionSlot.drag.detach"), dest: t("assign.drag.dest.sentence") });
        return unlinked(detach.kind === "refused" ? { state: "refused", note: t(detach.reasonKey) } : { state: "none" });
      }
      /** New 문장에 잇는 자리 - 점선과 표 끝 글. 이미 이은 줄이면 그냥 놓기 = 바꾸기, 끄는 도중 Ctrl(⌘) = 더하기(F3-R8) */
      const linkHover = (line: HTMLElement): DragHover => {
        // 점선의 시작 - 이음 선과 같은 자리, 출발 조각이 Old 칸 화면 밖이면 감춘다
        const root = panesBoxRef.current;
        const strip = root ? findOldStrip(root, unitIds[0]) : null;
        const frame = root?.querySelector<HTMLElement>('[data-pane="old"] .pane-body')?.getBoundingClientRect();
        const start = strip ? readOldLineStart(strip) : null;
        const isStartShown = start !== null && frame !== undefined && start.y >= frame.top && start.y <= frame.bottom;
        dragLineRef.current?.update(isStartShown ? start : null, readNewLineEnd(line, unitIds[0]));
        const mode = readLinkDropMode(dragHasLinksRef.current, keys.add);
        return { state: "ok", note: t(LINK_DROP_NOTE_KEYS[mode]), dest: t(LINK_DROP_DEST_KEYS[mode]), target: line };
      };
      // 고른 줄 여럿을 함께 끌면 놓을 곳은 New 문장뿐이다(모두 여기, F3-R7) - 캡션 · 보내기 · 합치기 · 짝 맺기는 한 줄씩 한다
      if (isLinkOnlyDrag(rowKeys)) {
        const many = readDropAt(point);
        return many.drop.kind === "link" && many.line !== null ? linkHover(many.line) : unlinked({ state: "none" });
      }
      // Old 캡션 자리 위면 캡션으로 붙이기(그 자리에 테두리) - 그 묶음 자신을 끌어 왔으면 다른 놓을 곳을 본다
      const slot = readCaptionDropAt(point, unitIds);
      if (slot !== null && slot.drop.kind !== "none") {
        return unlinked(slot.drop.kind === "attach" ? { state: "ok", note: t("assign.captionSlot.drag.attach"), dest: t("assign.drag.dest.caption"), target: slot.el } : { state: "refused", note: t(slot.drop.reasonKey), target: slot.el });
      }
      // 옆 패널 나무를 먼저 본다 - 칸·step 줄이면 "→ 문서 번호 · 칸 이름", N/A면 이유. 줄 상자에 테두리
      const tree = readTreeAt(point);
      if (tree.drop.kind !== "none") {
        if (tree.drop.kind === "refused") return unlinked({ state: "refused", note: t(REFUSAL_KEYS[tree.drop.reason]), target: tree.row });
        const note = tree.option ? `→ ${tree.option.docCode} · ${tree.option.label}` : undefined;
        return unlinked({ state: "ok", note, dest: note, target: tree.row });
      }
      const { line, drop } = readDropAt(point, isTableDragRow(rowKeys));
      if (drop.kind === "link" && line !== null) return linkHover(line);
      // New 표 머리 줄 - 표째 잇기와 그 미리보기 "→ 표째 · 변경 없음"(F4-R8)
      if (drop.kind === "link_table" && line !== null) {
        const hover = linkHover(line);
        const held = tableHoverRef.current;
        const docId = rowMap.get(rowKeys[0])?.documentId;
        const plan = held?.targetId === drop.targetId || docId === undefined ? null : planWholeTable(docId, unitIds, [drop.targetId]);
        const note = held?.targetId === drop.targetId ? held.note : plan === null ? "" : t(readTableLinkNote(plan.plan).key, readTableLinkNote(plan.plan).vars);
        tableHoverRef.current = { targetId: drop.targetId, note };
        return { ...hover, note: t("assign.tableLink.drop"), dest: t("assign.tableLink.dest", { note }) };
      }
      // Old 박스 위면 같은 언어 이웃은 합치기, 한/영 두 언어 문서의 다른 언어는 짝 맺기(B6, 틈의 Join과 같은 규칙)
      const box = readBoxAt(point, unitIds);
      if (box.drop.kind !== "none") return unlinked(readBoxHover(box.drop, box.target, box.el));
      // 템플릿 보기의 자리 - 줄 사이면 놓을 자리 선
      const tpl = readTemplateAt(point, unitIds);
      if (tpl.placement.kind !== "none") return unlinked({ ...readTemplateHover(tpl.placement, tpl.el), line: readTemplateGap(tpl.placement, tpl.box) });
      // 이음도 짝도 아니면 보내기 - 문장 사이면 놓을 자리 선
      const send = readSendAt(point, unitIds);
      return unlinked({ ...readSendHover(send.drop, send.item), line: readDropGap(send.drop, send.item) });
    },
    onDrop: ({ rowKey, rowKeys, unitIds, captionId, keepsPick }, point, _start, keys) => {
      if (captionId !== null) {
        const { detach, bundleId } = readCaptionDetachAt(point, captionId);
        if (detach.kind === "detach") runUnitEdit(shapeOf("old"), { type: "detach_caption", unit_id: captionId }, t("assign.ctx.didDetachCaption"), bundleId);
        return;
      }
      // 고른 줄 여럿 - New 문장에 놓으면 모두 거기에(요청 하나), 그 밖의 곳에 놓으면 아무 일도 없다
      if (isLinkOnlyDrag(rowKeys)) {
        const many = readDropAt(point);
        if (many.drop.kind === "link" && many.line !== null) dropLinkMany(rowKeys, many.drop.targetId, keys.add);
        else warnHeadingDrop(point);
        return;
      }
      const slot = readCaptionDropAt(point, unitIds);
      if (slot !== null && slot.drop.kind !== "none") {
        if (slot.drop.kind === "attach") runUnitEdit(shapeOf("old"), { type: "attach_caption", unit_id: slot.drop.unitId, bundle_unit_id: slot.drop.bundleId }, t("assign.ctx.didAttachCaption"), slot.drop.bundleId);
        return;
      }
      const tree = readTreeAt(point).drop;
      if (tree.kind === "place") applyTreeDrop(rowKey, tree.destination);
      if (tree.kind !== "none") return;
      const { line, drop } = readDropAt(point, isTableDragRow(rowKeys));
      if ((drop.kind !== "link" && drop.kind !== "link_table") || line === null) {
        if (warnHeadingDrop(point)) return;
        // 합치기 · 짝 맺기는 줄을 고르지 않는다 - 저장 뒤 따라가기가 합친 박스 · 새 짝 줄을 고른다. 거절이면 아무 일도 없다
        const box = readBoxAt(point, unitIds).drop;
        if (box.kind === "merge") runUnitEdit(shapeOf("old"), { type: "merge", unit_ids: box.unitIds }, t("split.didMerge"), null, false, null, { at: "box", unitId: box.unitIds[0] });
        if (box.kind === "pair" || box.kind === "confirm") runPairDrop(box);
        if (box.kind !== "none") return;
        const tpl = readTemplateAt(point, unitIds);
        if (tpl.placement.kind !== "none") {
          applyTemplateDrop(rowKey, tpl.placement, tpl.el);
          return;
        }
        applySendDrop(rowKey, readSendAt(point, unitIds).drop);
        return;
      }
      if (blockLegacyMove(rowKey)) return;
      // 고른 줄 밖의 줄을 끌어 놓았으면 여럿 고름은 그대로 남는다(F3-R7) - 고른 그 줄 하나를 끌었으면 이은 것이라 푼다
      if (!keepsPick) setChecked(new Set());
      setCtxMenu(null);
      // 다른 줄을 골라도 New 칸은 놓은 문서에 둔다 - "→ 간 곳"과 같이(그 줄의 추천 문서로 넘어갔다 돌아오지 않게)
      const docId = findWrittenRow(drop.targetId)?.target_doc_id;
      if (docId !== undefined) setManualNewDoc({ key: rowKey, docId });
      dropLinkOn(rowKey, drop.targetId, keys.add, drop.kind === "link_table");
    },
    onEnd: () => {
      tableHoverRef.current = null;
      for (const el of panesBoxRef.current?.querySelectorAll("[data-drag-src]") ?? []) el.removeAttribute("data-drag-src");
      dragLineRef.current?.remove();
      dragLineRef.current = null;
      for (const el of panesBoxRef.current?.querySelectorAll<HTMLElement>("[data-tpl-open]") ?? []) delete el.dataset.tplOpen;
      setTemplateDrag(false);
    },
  };
  // 두 문서 틀은 불러온 뒤에야 그려진다 - 그려지면 다시 붙도록 조건에 넣는다. Pair view에서는 짝 끌기만 붙는다(KO 칸도 data-pane="old"라 둘이 한 누름을 다투지 않게)
  useBoxDrag(panesBoxRef, isOldDrag && ready && rows.length > 0 && !isPairView ? dragConfig : null);

  // --- Pair view 끌기(끌어다 놓기 4걸음) - 조각을 맞은편 언어의 조각에 놓아 짝 맺기·제안 확정. 바로 저장하고 알림의 Undo가 푼다 ---
  const pairOfUnit = useMemo(() => new Map((oldView?.pairs ?? []).flatMap((pair) => pair.unit_ids.map((unitId) => [unitId, pair] as const))), [oldView]);
  /** 짝 놓기가 보는 지금 상태 - 렌더마다 한 번 짓는다(포인터가 움직일 때마다 짓지 않는다) */
  const pairDropCtx: PairDropContext = { pairOf: (unitId) => pairOfUnit.get(unitId), isDecided: isUnitDecided, hasDraft: hasUnitDraft };
  /** Pair view - 포인터 밑의 조각과 거기 놓으면 할 일 */
  function readPairViewAt(source: ViewUnit, point: DragPoint): { drop: PairDrop; target: ViewUnit | undefined; el: HTMLElement | null } {
    const el = findUnderPoint(point, "[data-pair-col] .pair-piece[data-unit]");
    const target = el ? paperModel?.units.get(Number(el.dataset.unit)) : undefined;
    return { drop: resolvePairDrop([source], target, pairDropCtx), target, el };
  }
  /**
   * 가까운 줄(5걸음 · B6) - 평소 Old 칸에서 포인터 밑의 가장 안쪽 조각과 거기 놓으면 할 일. 끄는 것은 줄 전부(짝 카드는 한 장)다.
   * 같은 언어 이웃은 어느 문서에서나 합치기, 짝은 한/영 두 언어 문서(연달아·따로, 설계 2026-11-20 D8)에서만 - 한 언어 문서에서 다른 언어 박스 위는 놓을 자리 밖
   */
  function readBoxAt(point: DragPoint, unitIds: readonly number[]): { drop: BoxDrop; el: HTMLElement | null; target: ViewUnit | undefined } {
    const nowhere = { drop: { kind: "none" } as const, el: null, target: undefined };
    if (!paperModel || !paperTabs) return nowhere;
    const sources = unitIds.flatMap((id) => paperModel.units.get(id) ?? []);
    // 줄의 Unit이 그 문서에 다 없으면 한 Unit만으로 맺게 되니 놓을 자리 밖
    if (sources.length !== unitIds.length) return nowhere;
    const el = findUnderPoint(point, '[data-pane="old"] :is(.cell-piece, .strip)[data-strip-unit]');
    const target = el ? paperModel.units.get(Number(el.dataset.stripUnit)) : undefined;
    const layout = oldView?.document.language_layout;
    const canPair = layout === "ko_en_interleaved" || layout === "ko_en_separate";
    return { drop: resolveBoxDrop(sources, target, { ...pairDropCtx, order: paperTabs.order, canPair }), el, target };
  }
  /** 용지 박스 놓기의 상태 글과 테두리 - merge는 "Merge with <번호>", 짝은 Pair view와 같은 글, refused는 이유 */
  function readBoxHover(drop: BoxDrop, target: ViewUnit | undefined, el: HTMLElement | null): DragHover {
    if (drop.kind === "merge") return { state: "ok", note: t("assign.boxDrag.merge", { id: target?.display_id ?? "" }), dest: t("assign.drag.dest.merge"), target: el };
    if (drop.kind === "refused") return { state: "refused", note: t(drop.reasonKey), target: el };
    return readPairHover(drop, target, el);
  }
  /** 짝 놓기의 상태 글과 테두리 - pair는 "Pair with <번호>", confirm은 "Confirm this suggested pair", refused는 이유, none은 놓을 자리 밖 */
  function readPairHover(drop: PairDrop, target: ViewUnit | undefined, el: HTMLElement | null): DragHover {
    if (drop.kind === "pair") return { state: "ok", note: t("assign.pairDrag.pair", { id: target?.display_id ?? "" }), dest: t("assign.drag.dest.pair"), target: el };
    if (drop.kind === "confirm") return { state: "ok", note: t("assign.pairDrag.confirm"), dest: t("assign.drag.dest.pair"), target: el };
    if (drop.kind === "refused") return { state: "refused", note: t(PAIR_REFUSAL_KEYS[drop.reason]), target: el };
    return { state: "none" };
  }
  const findPairPiece = (root: ParentNode, unitId: number) => root.querySelector<HTMLElement>(`[data-pair-col] .pair-piece[data-unit="${unitId}"]`);
  const pairDragConfig: BoxDragConfig<{ unit: ViewUnit }> = {
    pick: (event) => {
      const el = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-pair-col] .pair-piece[data-drag-box]") : null;
      const unit = el ? paperModel?.units.get(Number(el.dataset.unit)) : undefined;
      return unit && !focusCtl.isUnitLocked(unit.id) ? { unit } : null;
    },
    getCard: ({ unit }) => buildOldDragCard([unit], (count) => t("assign.drag.units", { count })),
    getScrollers: () => [...(panesBoxRef.current?.querySelectorAll<HTMLElement>(".pane-body") ?? [])],
    onStart: ({ unit }) => {
      const root = panesBoxRef.current;
      if (root) findPairPiece(root, unit.id)?.setAttribute("data-drag-src", "");
    },
    // 점선은 따라오지 않는다 - New 문장에 잇는 끌기에서만 그린다(설계 2026-11-20 D7). 놓을 조각의 테두리가 자리를 말한다
    onMove: ({ unit }, point) => {
      const { drop, target, el } = readPairViewAt(unit, point);
      return readPairHover(drop, target, el);
    },
    onDrop: ({ unit }, point) => {
      const { drop } = readPairViewAt(unit, point);
      if (drop.kind === "pair" || drop.kind === "confirm") runPairDrop(drop);
    },
    onEnd: () => {
      for (const el of panesBoxRef.current?.querySelectorAll("[data-drag-src]") ?? []) el.removeAttribute("data-drag-src");
    },
  };
  useBoxDrag(panesBoxRef, isPairView && isOldDrag && ready ? pairDragConfig : null);

  // --- 짝 카드 안 순서(설계 D8) - 고른 박스 왼쪽 손잡이를 끌어 카드 안 자리를 바꾼다. 박스 전체 끌기(잇기 · 보내기 · 짝)는 손잡이 밖의 누름만 받는다 ---
  /** 손잡이를 그릴 박스 - 배정이 걸린 짝은 순서를 바꾸지 않는다(서버도 409 unit_has_decision) */
  const pairGrip = canEdit && mode === "old" && !isSolo && !isPairView
    ? { isAllowed: (unitId: number) => { const unit = paperModel?.units.get(unitId); return unit !== undefined && !isUnitDecided(unit); } }
    : undefined;
  /** 손잡이를 끈 자리 - 끄는 박스를 뺀 카드 상자들의 가운데 y로 자리를 세고, 그 자리에 놓은 새 순서와 놓일 선. 카드 위아래 밖이면 놓을 자리 밖 */
  function readGripDrop(source: { unitId: number; order: number[] }, point: DragPoint): { order: number[]; line: DropLineAt } | null {
    const root = panesBoxRef.current;
    if (!root) return null;
    const boxes = source.order.map((id) => ({ id, rect: findOldStrip(root, id)?.getBoundingClientRect() }));
    if (boxes.some((box) => box.rect === undefined) || findUnderPoint(point, '[data-pane="old"]') === null) return null;
    const rects = boxes.map((box) => box.rect as DOMRect);
    const reach = 24; // 카드 위아래로 이만큼까지 - 맨 위 · 맨 아래 자리를 카드 가장자리 바로 바깥에서도 잡는다
    if (point.y < rects[0].top - reach || point.y > rects[rects.length - 1].bottom + reach) return null;
    const others = boxes.filter((box) => box.id !== source.unitId).map((box) => box.rect as DOMRect);
    const slot = readPairSlot(others.map((rect) => (rect.top + rect.bottom) / 2), point.y);
    const y = slot === 0 ? others[0].top : others[slot - 1].bottom;
    return { order: movePairMember(source.order, source.unitId, slot), line: { left: rects[0].left, top: y - DROP_LINE_HALF_PX, width: rects[0].width } };
  }
  const gripConfig: BoxDragConfig<{ unitId: number; pairId: number; order: number[] }> = {
    handleOnly: true,
    pick: (event) => {
      const grip = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-pane="old"] [data-grip-unit]') : null;
      const unit = grip ? paperModel?.units.get(Number(grip.dataset.gripUnit)) : undefined;
      if (!unit || unit.pair_id === null || !oldView || focusCtl.isUnitLocked(unit.id)) return null;
      const pairId = unit.pair_id;
      const order = orderPairCard(oldView.units.filter((member) => member.pair_id === pairId)).map((member) => member.id);
      return order.some(focusCtl.isUnitLocked) ? null : { unitId: unit.id, pairId, order };
    },
    getCard: ({ unitId }) => buildOldDragCard([unitId].flatMap((id) => unitMap.get(id) ?? []), (count) => t("assign.drag.units", { count })),
    getScrollers: () => [...(panesBoxRef.current?.querySelectorAll<HTMLElement>(".pane-body") ?? [])],
    onStart: ({ unitId }) => {
      const root = panesBoxRef.current;
      if (root) findOldStrip(root, unitId)?.setAttribute("data-drag-src", "");
    },
    onMove: (source, point) => {
      const drop = readGripDrop(source, point);
      if (drop === null || isSameOrder(drop.order, source.order)) return { state: "none" };
      return { state: "ok", note: t("assign.pairOrder.drag"), dest: t("assign.drag.dest.order"), line: drop.line };
    },
    onDrop: (source, point) => {
      const drop = readGripDrop(source, point);
      if (drop === null || isSameOrder(drop.order, source.order)) return;
      runUnitEdit(shapeOf("old"), { type: "reorder_pair", pair_id: source.pairId, unit_ids: drop.order }, t("assign.pairOrder.done"), source.unitId, false, null, { at: "box", unitId: source.unitId });
    },
    onEnd: () => {
      for (const el of panesBoxRef.current?.querySelectorAll("[data-drag-src]") ?? []) el.removeAttribute("data-drag-src");
    },
  };
  useBoxDrag(panesBoxRef, isOldDrag && ready && rows.length > 0 && !isPairView ? gripConfig : null);

  // --- 벗긴 표 덩이 안 줄 순서(시안 2 D2) - 덩이 안에서는 용지가 짝 카드 손잡이 대신 이 손잡이를 그린다. 같은 엔진 · 같은 모양, 판단은 막지 않는다 ---
  // 왼쪽 용지(Old, 한 단으로 연 New)와 양 단의 New 용지 모두 - 칸(data-pane)이 고치는 문서를 정한다(쪼개기 먼저 §8 4-3)
  type UnwrapGripSource = { pane: "old" | "new"; unitId: number; tableId: number; order: number[]; moving: number[] };
  const paneShapeOf = (pane: "old" | "new") => (pane === "new" ? rightShape : leftShape);
  /** 그 칸의 줄 상자 - Old 칸은 연결선과 같은 찾기(findOldStrip), New 칸은 용지 줄(data-strip-unit) */
  function findPaneStrip(root: ParentNode, pane: "old" | "new", unitId: number): HTMLElement | null {
    if (pane === "old") return findOldStrip(root, unitId);
    return root.querySelector<HTMLElement>(`[data-pane="new"] :is(.strip, .cell-piece)[data-strip-unit="${unitId}"]`);
  }
  /** 손잡이를 누른 줄의 덩이 - 지금 덩이 줄 차례(J/K와 같은 model.order)와 함께 움직일 줄(이어 붙은 짝 카드면 구성원 전부) */
  function readUnwrapSource(pane: "old" | "new", unitId: number): UnwrapGripSource | null {
    const model = paneShapeOf(pane)?.model;
    const tableId = model?.unwrapLines.get(unitId);
    if (!model || tableId === undefined) return null;
    const order = model.order.filter((id) => model.unwrapLines.get(id) === tableId);
    const pairId = model.units.get(unitId)?.pair_id ?? null;
    const card = pairId === null ? [] : order.filter((id) => model.units.get(id)?.pair_id === pairId);
    const isCard = card.length > 1 && order.indexOf(card[card.length - 1]) - order.indexOf(card[0]) === card.length - 1;
    return { pane, unitId, tableId, order, moving: isCard ? card : [unitId] };
  }
  /** 손잡이를 끈 자리 - 끄는 줄을 뺀 덩이 줄의 가운데 y로 자리를 세고(lib/unwrap-order-model), 새 차례와 놓일 선. 덩이 위아래 밖이면 놓을 자리 밖 */
  function readUnwrapDrop(source: UnwrapGripSource, point: DragPoint): { order: number[]; line: DropLineAt } | null {
    const root = panesBoxRef.current;
    if (!root || findUnderPoint(point, `[data-pane="${source.pane}"]`) === null) return null;
    const rectOf = (id: number) => findPaneStrip(root, source.pane, id)?.getBoundingClientRect() ?? null;
    const reach = 24; // 덩이 위아래로 이만큼까지 - 맨 위 · 맨 아래 자리를 덩이 가장자리 바로 바깥에서도 잡는다(화면 밖 끝 줄은 재지 않는다)
    const first = rectOf(source.order[0]);
    const last = rectOf(source.order[source.order.length - 1]);
    if ((first && point.y < first.top - reach) || (last && point.y > last.bottom + reach)) return null;
    const rects = source.order.filter((id) => !source.moving.includes(id)).map(rectOf);
    const slot = readUnwrapSlot(rects.map((rect) => (rect ? (rect.top + rect.bottom) / 2 : null)), point.y);
    const above = slot > 0 ? rects[slot - 1] : null;
    const at = above ?? rects[slot] ?? null;
    if (!at) return null;
    const y = above ? above.bottom : at.top;
    return { order: moveUnwrapLines(source.order, source.moving, slot), line: { left: at.left, top: y - DROP_LINE_HALF_PX, width: at.width } };
  }
  const unwrapGripConfig: BoxDragConfig<UnwrapGripSource> = {
    handleOnly: true,
    pick: (event) => {
      const grip = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-pane] [data-unwrap-grip-unit]") : null;
      const pane = grip?.closest<HTMLElement>("[data-pane]")?.dataset.pane;
      const source = grip && canEdit && (pane === "old" || pane === "new") ? readUnwrapSource(pane, Number(grip.dataset.unwrapGripUnit)) : null;
      return source === null || source.order.some(focusCtl.isUnitLocked) ? null : source;
    },
    getCard: ({ pane, moving }) => buildOldDragCard(moving.flatMap((id) => paneShapeOf(pane)?.model.units.get(id) ?? []), (count) => t("assign.drag.units", { count })),
    getScrollers: () => [...(panesBoxRef.current?.querySelectorAll<HTMLElement>(".pane-body") ?? [])],
    onStart: ({ pane, moving }) => {
      const root = panesBoxRef.current;
      for (const id of moving) if (root) findPaneStrip(root, pane, id)?.setAttribute("data-drag-src", "");
    },
    onMove: (source, point) => {
      const drop = readUnwrapDrop(source, point);
      if (drop === null || isSameOrder(drop.order, source.order)) return { state: "none" };
      return { state: "ok", note: t("assign.unwrapOrder.drag"), dest: t("assign.drag.dest.order"), line: drop.line };
    },
    onDrop: (source, point) => {
      const drop = readUnwrapDrop(source, point);
      if (drop === null || isSameOrder(drop.order, source.order)) return;
      runUnitEdit(paneShapeOf(source.pane), { type: "reorder_unwrapped", table_id: source.tableId, unit_ids: drop.order }, t("assign.unwrapOrder.done"), source.unitId, false, null, { at: "table", tableId: source.tableId });
    },
    onEnd: () => {
      for (const el of panesBoxRef.current?.querySelectorAll("[data-drag-src]") ?? []) el.removeAttribute("data-drag-src");
    },
  };
  // 손잡이는 용지가 손질 표(lineGrip)를 따라 그린다 - 한 단으로 연 New에도 서므로 Old 끌기(isOldDrag)와 따로 켠다
  useBoxDrag(panesBoxRef, canEdit && mode === "old" && !(pairSource !== null && pairFrom !== null) && ready && !isPairView ? unwrapGripConfig : null);

  /** 놓아서 맺기·확정 - 바로 저장하고 Undo가 든 알림을 띄운다. 이음이 다른 두 문장이면 서버가 묻고 따르기 창이 뜬다(F2-R6, choice를 실어 다시 세운다) */
  function runPairDrop(drop: Extract<PairDrop, { kind: "pair" | "confirm" }>) {
    if (oldView) commands.enqueue(buildPairDropCommand(drop, oldView));
  }

  function buildPairDropCommand(drop: Extract<PairDrop, { kind: "pair" | "confirm" }>, docView: DocumentView, choice?: PairFollowChoice): WriteCommand {
    // 문서와 revision은 보던 Old 문서에서 - 양 단에서 New 문장을 다듬는 중이면 shapeView는 New 문서다
    const doc = docView.document;
    const unitIds = drop.kind === "pair" ? drop.unitIds : [...(paperModel?.units.values() ?? [])].filter((unit) => unit.pair_id === drop.pairId).map((unit) => unit.id);
    // 놓은 것은 Old 조각을 누른 것이다 - Old 쪽을 마지막에 누른 쪽으로 세워, 따라간 짝 줄이 오른쪽 칸에 서고 New 다듬기는 닫힌다(New 고름은 남는다)
    if (unitIds.length > 0 && choice === undefined) pickOld({ kind: "unit", docId: doc.id, unitId: unitIds[0] });
    const command: WriteCommand = {
      kind: "global",
      label: drop.kind === "pair" ? "assign.step.pair" : "assign.step.confirm_pair",
      pending: { kind: "pair", docId: doc.id, unitIds, place: unitIds.length > 0 ? { at: "box", unitId: unitIds[0] } : NO_PLACE, isGlobal: false },
      run: async (ctx) => {
        const undo = buildUndo({ focus_unit_id: unitIds[0] });
        const revision = (readLiveView(doc.id)?.document ?? doc).revision;
        const sentRevision = pickDocRevision(doc.id, revision);
        const { pair, document_revision } = drop.kind === "pair" ? await createPair(bundleId, doc.id, revision, drop.unitIds, undo, choice) : await confirmPair(bundleId, doc.id, drop.pairId, revision, undo);
        writeLog.noteAll();
        if (pair !== null) {
          // 이미 확정이던 짝의 확정은 서버가 아무것도 쓰지 않아 되돌릴 단계가 없다 - Undo를 주지 않는다(주면 앞 단계를 되돌린다)
          const isRecorded = document_revision !== sentRevision;
          if (isRecorded) markRecorded();
          // 알림은 같은 글이면 앞의 것을 지운다 - 번호를 적어 잇달아 맺어도 알림마다 제 Undo가 남게. Undo는 Ctrl+Z와 같은 길이다(그 뒤 다른 단계가 없을 때만)
          const ids = pair.unit_ids.flatMap((unitId) => liveRef.current.unitMap.get(unitId)?.display_id ?? []).join(" + ");
          showToast(t(drop.kind === "pair" ? "assign.pairDrag.done" : "assign.pairDrag.confirmed", { ids }), "ok", isRecorded ? { action: buildUndoAction() } : undefined);
          focusCtl.succeed(ctx.id, { docId: doc.id, revision: null, pickUnitId: pair.unit_ids[0] });
        }
        ctx.respond();
        await placeReload(buildReloadAsk(planReload({ kind: "pair", docId: doc.id }, { aiOn }), oldDocIds), ctx);
      },
    };
    if (drop.kind === "pair" && choice === undefined) pairDropResends.current.set(command, (next) => buildPairDropCommand(drop, docView, next));
    return command;
  }

  /**
   * 짝 제안 맺기(F2-R4 · R5) - 칩 하나는 그 짝을, '한 번에 맺기'는 연 문서의 제안 모두를 한 요청 · 되돌리기 한 단계로.
   * 제안은 이음이 갈리지 않는 줄만이라 따르기를 묻지 않는다(그 사이 바뀌었으면 서버가 거절하고 알린다)
   */
  function acceptPairSuggestions(list: readonly PairSuggestion[]) {
    const shapeAt = shapeOf("old");
    if (!canEdit || !shapeAt || list.length === 0) return;
    if (list.length === 1) {
      const ids = [...list[0].unitIds];
      runPairChange(shapeAt, (docId, revision, undo) => createPair(bundleId, docId, revision, ids, undo), t("split.didJoin"), ids[0], "pair", ids);
      return;
    }
    const doc = shapeAt.view.document;
    const groups = list.map((item) => [...item.unitIds]);
    const unitIds = groups.flat();
    commands.enqueue({
      kind: "global",
      label: "assign.pairSuggest.all",
      pending: { kind: "pair", docId: doc.id, unitIds, place: { at: "box", unitId: unitIds[0] }, isGlobal: false },
      run: async (ctx) => {
        const revision = (readLiveView(doc.id)?.document ?? doc).revision;
        const sentRevision = pickDocRevision(doc.id, revision);
        const { document_revision, pairs } = await createPairs(bundleId, doc.id, revision, groups, buildUndo({ focus_unit_id: unitIds[0] }));
        writeLog.noteAll();
        const isRecorded = document_revision !== sentRevision;
        if (isRecorded) markRecorded();
        showToast(t("assign.pairSuggest.didAll", { n: pairs.length }), "ok", isRecorded ? { action: buildUndoAction() } : undefined);
        ctx.respond();
        await placeReload(buildReloadAsk(planReload({ kind: "pair", docId: doc.id }, { aiOn }), oldDocIds), ctx);
      },
    });
  }

  /** 짝 고르기를 맺는다 - 처음 문장과 고른 문장들이 한 짝이 된다. 맺을 수 없으면 까닭을 알리고 고르던 것을 그대로 둔다 */
  function finishPairPick(pickedIds: number[]) {
    if (!pairSource || pickedIds.length === 0) return;
    const others = pickedIds.map((id) => pairShape?.model.units.get(id)).filter((unit): unit is ViewUnit => unit !== undefined);
    const blocker = others.map((unit) => getPairPickBlocker(unit, { isDecided: isUnitDecided, hasDraft: hasUnitDraft })).find((reason) => reason !== null) ?? getPairSetBlocker([pairSource, ...others]);
    if (blocker !== null) {
      showToast(t(blocker), "error");
      return;
    }
    const unitIds = [pairSource.id, ...others.map((unit) => unit.id)];
    setPairFrom(null);
    runPairChange(pairShape, (docId, revision, undo) => createPair(bundleId, docId, revision, unitIds, undo), t("split.didJoin"), unitIds[0], "pair", unitIds);
  }

  /** 짝 고르는 중에 문장을 눌렀다 - 그냥 누르면 그 문장까지 넣어 맺고, Shift+클릭은 모은다(Old 용지와 양 단의 New 칸이 같이 쓴다) */
  function pickPairUnit(unitId: number, shiftKey: boolean) {
    const other = pairShape?.model.units.get(unitId);
    if (!pairSource || !pairFrom || !other || other.id === pairSource.id) return;
    const { picked } = pairFrom;
    if (!shiftKey) {
      // 그냥 누르면 그 문장까지 넣어 바로 맺는다 - 둘뿐인 흔한 경우는 누르기 한 번이다
      finishPairPick(picked.includes(other.id) ? picked : [...picked, other.id]);
      return;
    }
    // Shift+클릭은 모으기 - 다시 누르면 뺀다. 넣을 수 없는 문장은 까닭을 알리고 계속 기다린다
    if (picked.includes(other.id)) {
      setPairFrom({ ...pairFrom, picked: picked.filter((id) => id !== other.id) });
      return;
    }
    const blocker = getPairPickBlocker(other, { isDecided: isUnitDecided, hasDraft: hasUnitDraft });
    if (blocker !== null) showToast(t(blocker), "error");
    else setPairFrom({ ...pairFrom, picked: [...picked, other.id] });
  }

  /** isMargin - 문단 상자의 글 밖(여백·앞머리)을 눌렀다(용지만 안다, 짝 칸은 넘기지 않는다) */
  function handleOldClick(unitId: number, keys: { shiftKey: boolean; additive?: boolean }, isMargin = false) {
    // 나눌 선이 있는 문단 상자의 글 밖을 누르면 선을 거둔다 - 선을 풀 길이 Esc · 취소 단추뿐이라 어려웠다(사용자 보고 2026-11-19)
    if (isCutMarginClick({ isMargin, shiftKey: keys.shiftKey }, { hasLine: cutLine.at !== null && cutUnitId !== null, isSameRow: cutUnitId !== null && findRowKey(unitId) === findRowKey(cutUnitId) })) {
      cutLine.clear();
      return;
    }
    // 처리 중인 박스는 고르지 않는다 - 다른 박스는 그대로 고른다(설계 D4)
    if (isBoxLocked(unitId)) return;
    if (linkWait === "old") setLinkWait(null);
    // 캡션 줄 고르는 중 - 누른 줄이 그 표·그림의 캡션이 된다(고름은 그대로)
    if (captionPickBundle) {
      pickCaptionUnit(unitId);
      return;
    }
    // 짝 고르는 중 - New 문장의 짝을 고르는 중이면 Old 용지의 누르기는 평소처럼 그 줄을 고른다(짝은 같은 문서 안에서만 맺는다)
    if (isLeftPairPick) {
      pickPairUnit(unitId, keys.shiftKey);
      return;
    }
    // 한 단으로 연 New - 양 단 New와 같은 손짓(Shift 범위 · Ctrl/⌘ 더하기 · 빼기)
    if (isSolo) {
      pressNewPicks(soloDocId, unitId, { shiftKey: keys.shiftKey, additive: keys.additive === true });
      return;
    }
    const key = findRowKey(unitId);
    if (!key) return;
    // Shift = 범위, Ctrl/⌘ = 하나 더하기 · 빼기(F3-R1) - 그냥 누르면 그 줄 하나로 바뀐다. 범위는 Assign 용지에서만이고 Pair view의 Shift+클릭은 지금처럼 하나씩 넣고 뺀다
    const press = readOldPress(keys, { canEdit, isPairView });
    if (press !== "one") {
      pressOldChecked(key, press, resolveBoxUnit(unitId, viewUnitMap));
      return;
    }
    setChecked(new Set());
    setCtxMenu(null);
    setSpacePickSeq((seq) => seq + 1);
    // 누른 박스를 고른다 - 짝의 아래 박스를 눌러도 위 박스가 잡히지 않는다(설계 D3). 칸 아래 끝의 박스면 펼쳐질 단추 줄 자리만큼 올린다
    const boxId = selectRow(key, false, findBoxId(key, unitId));
    if (boxId !== null) scrollToUnit(boxId, false, false, true);
  }

  /** 그림 탭 카드의 삭제 확정 - 그 그림 줄(캡션 포함)을 삭제로(Remark 선택, 한 번에 삭제와 같은 저장 - 되돌리기로 돌린다, 시안 2 D3) */
  async function deleteFigure(unitId: number, reason: string) {
    const key = rowOfUnit.get(unitId);
    const unitIds = (key === undefined ? undefined : rowMap.get(key)?.unitIds) ?? [unitId];
    commands.enqueue({ kind: "figure", unitId, unitIds, seen: readSeen(unitIds), reason });
  }

  async function sendFigure({ unitId, unitIds, seen, reason }: Extract<WriteCommand, { kind: "figure" }>, ctx: SendContext) {
    const units = await readRevisions(unitIds, seen);
    const done = await bulkDecide(bundleId, { action: "delete", reason, move_target_code: "", units: units.map(({ unit_id, revision }) => ({ unit_id, revision })) }, buildUndo({ focus_unit_id: unitId }));
    noteDecisions(done);
    markRecorded();
    ctx.respond();
    showToast(t("figures.deleted"), "ok", { action: { label: t("common.undo"), run: () => undoStepRef.current("undo") } });
    await placeReload(askAll(true), ctx);
  }
  // 그림 탭 카드 - 지우기는 Old 문서의 줄에만(한 단으로 연 New 문서는 줄이 없다)
  const figureTab = leftTools.figureDelete ? { onDelete: deleteFigure } : undefined;

  /** 떼어 접어 둔 오른쪽 칸을 편다 - 그 안의 칸 · 단추로 이어지는 글쇠를 눌렀을 때(안 보이는 채 시작하지 않게) */
  function unfoldSide() {
    if (view.sideFloat && view.sideFolded) changeView({ sideFolded: false });
  }

  /** Enter와 확정 단추 - 양쪽을 고른 채 박스를 눌렀으면 잇기, 아니면 확정(resolveEnter). 할 것이 없으면 false */
  function pressEnter(): boolean {
    const enter = resolveEnter(pickBar, primaryPlan);
    if (enter.kind === "link") {
      if (barLink !== null) runLink(barLink);
      return true;
    }
    if (enter.kind === "link_many") {
      pressLinkMany();
      return true;
    }
    if (enter.kind === "noop" && pickBar.enter.kind === "noop") {
      showToast(t(enter.noticeKey, enter.vars), "info");
      return true;
    }
    if (enter.kind === "none" || !canEdit || !row || mode !== "old") return false;
    handlePrimary();
    return true;
  }

  function handlePrimary() {
    // 앞의 장벽이 어느 박스를 고를지 모른다 - ↵를 쌓아 두었다가 그 고름에서 다시 누른다
    if (commands.isDeferring()) {
      if (commands.canQueueKey()) commands.enqueue({ kind: "key", key: "enter", shift: false, ctrl: false });
      return;
    }
    if (primaryPlan.kind === "apply_order") {
      if (orderPreview !== null) shapeUnwrapAi.onApply(orderPreview.tableId, orderPreview.order);
      return;
    }
    if (isSavedUnknown || (primaryPlan.kind === "confirm" && primaryPlan.from === "draft")) {
      runSave("confirm");
      return;
    }
    // 접어 둔 칸의 카드는 보이지 않는다 - 펴서 어디로 가는지 보인 뒤 다음 ↵가 확정한다
    const isSideHidden = view.sideFolded && isSideFloating(window.innerWidth, view.sideFloat);
    if (isSideHidden) unfoldSide();
    if (primaryPlan.kind === "confirm") {
      const card = primaryCards[primaryPlan.cardIndex ?? 0];
      if (!isSideHidden && card) confirmCard(card);
      return;
    }
    showToast(t(primaryPlan.reasonKey), "error");
    if (primaryPlan.reasonKey !== "assign.primary.pickFirst") return;
    const list = document.querySelector<HTMLElement>(".assign-pick .dest-acc");
    if (list) flashElement(list);
  }

  /** 고쳐 쓰기를 닫는다 - 직접 쓰는 다른 언어 칸이 비어 있으면 그 칸도 걷어 "쓰기" 단추가 다시 나오게 한다 */
  function closeEditing() {
    const other = draft.otherLang ?? null;
    const isOtherEmpty = other !== null && !(draft.texts[`x${other.unitId}`] ?? "").trim();
    setDraft(isOtherEmpty ? { otherLang: null } : {}, false);
  }

  function startEdit() {
    if (hiddenPlace !== null || !destination || (destination.kind !== "slot" && destination.kind !== "step")) return;
    unfoldSide();
    setDraft({}, true);
    requestAnimationFrame(() => firstTextRef.current?.focus());
  }

  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    // 무장한 합치기 - Esc는 무장만 거두고(다른 Esc보다 먼저), 다른 글쇠는 무장을 풀고 제 일을 한다. Shift 같은 조합 글쇠를 누르는 것은 ⇧J의 앞부분이다
    if (mergeArmRef.current !== null) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMergeArm(null);
        return;
      }
      const hit = findAssignKey(event);
      const isMerge = hit?.kind === "run" && (hit.entry.id === "merge_next" || hit.entry.id === "merge_prev");
      if (!isMerge && !MODIFIER_KEYS.has(event.key)) setMergeArm(null);
    }
    // 짝 고르기 · 캡션 줄 고르기 중의 Esc는 그것부터 거둔다
    if (event.key === "Escape" && (pairSource || captionPickBundle) && !isTypingTarget(event.target) && !document.querySelector('[role="dialog"],[role="menu"],[role="listbox"]')) {
      event.preventDefault();
      setPairFrom(null);
      setCaptionPick(null);
      return;
    }
    // 짝 고르는 중에 모은 문장이 있으면 ↵가 맺는다(확정의 ↵보다 먼저)
    if (event.key === "Enter" && pairSource && pairFrom && pairFrom.picked.length > 0 && !isTypingTarget(event.target) && !document.querySelector('[role="dialog"],[role="menu"],[role="listbox"]')) {
      event.preventDefault();
      finishPairPick(pairFrom.picked);
      return;
    }
    // 메뉴 글쇠·Shift+F10 - 마지막에 누른 쪽의 박스(Old 줄 · 양 단의 New · 한 단으로 연 New, 나눌 선이 있으면 그 문장)에서 우클릭과 같은 메뉴를 연다
    const isMenuKey = event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
    const menuAt = isMenuKey ? readMenuKeyTarget({ side: panel.side, isSolo, cutId: cutUnit?.id ?? null, oldId: row ? (pickedId ?? row.unitIds[0]) : null, newId: newUnitId }) : null;
    if (menuAt && mode === "old" && !bulk && !isTypingTarget(event.target) && !document.querySelector('[role="dialog"],[role="menu"],[role="listbox"]')) {
      event.preventDefault();
      if (menuAt.pane === "new") openNewCtxMenu(menuAt.unitId, null, null);
      else openCtxMenu(menuAt.unitId, null, null);
      return;
    }
    // 모달 · 떠 있는 메뉴 · 고르기 목록이 떠 있으면 화면 단축키를 쓰지 않는다(그 안의 키는 그 층이 먼저 받는다)
    if (bulk || isTypingTarget(event.target) || document.querySelector(LAYER_SELECTOR)) {
      if (event.key === "Escape" && editing) closeEditing();
      // 고치는 중에는 Enter가 줄바꿈이라 Ctrl+Enter로 저장한다
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && editing && isTypingTarget(event.target)) {
        event.preventDefault();
        if (!event.repeat) runSave("confirm");
      }
      return;
    }
    // Ctrl/⌘+Z·+Shift - 글자 입력 중이거나 층이 열려 있으면 위에서 이미 돌아갔다(브라우저 글자 되돌리기)
    const undoKind = getAssignUndoKey(event, { typing: isTypingTarget(event.target), layerOpen: document.querySelector(LAYER_SELECTOR) !== null, canEdit });
    if (undoKind !== null) {
      event.preventDefault();
      // 누르고 있어 되풀이된 것은 받지 않는다 - 한 번에 하나씩 저장되는 줄에 되돌리기가 쌓인다
      if (event.repeat) return;
      if (!commands.isDeferring()) pressUndo(undoKind);
      else if (commands.canQueueKey()) commands.enqueue({ kind: "key", key: "z", shift: undoKind === "redo", ctrl: true });
      return;
    }
    const hit = findAssignKey(event);
    const key = readKeyName(event);
    if (hit?.kind === "run" && (hit.entry.id === "part_prev" || hit.entry.id === "part_next")) {
      event.preventDefault();
      // Pair view에는 탭이 없다
      if (!event.repeat && !isPairView) changePart(stepPart(partKeys, activePart, hit.entry.id === "part_next" ? 1 : -1));
      return;
    }
    // Ctrl+F(⌘F) - Assign 안에서는 브라우저 찾기 대신 빈 찾기 띠(F7-R1). 글 칸 · 층이 열려 있으면 위에서 이미 돌아갔다
    // New 문서가 없으면 가로채지 않는다(띠를 보일 New 칸이 없다) - 브라우저 찾기 그대로
    if (hit?.kind === "run" && hit.entry.id === "find_blank" && newDocId !== null) {
      event.preventDefault();
      if (!event.repeat) openFind("");
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // 고쳐 쓰기(E)는 숨긴 기능이라 글쇠 목록에 없다
    const id: PressId | null = hit === null ? (isDrafting && key === "e" && !event.shiftKey ? "edit" : null) : hit.kind === "run" ? hit.entry.id : null;
    // 용지 · 오른쪽 칸의 Enter는 포커스가 다른 단추에 있어도 확정 단추다(B1-R1). 그 밖의 단추·링크의 Enter와 모든 단추의 Space는 그 단추를 누른다
    const isPrimaryEnter = id === "confirm" && !event.defaultPrevented && takesPrimaryEnter(readKeyPlace(event.target), event.target);
    if (event.key === "Enter" && !isPrimaryEnter) return;
    // Space 미리보기는 SpacePreview가 받는다
    if (id === "preview") return;
    // 세로선에 포커스가 있으면 ←→는 폭이다
    if (event.target instanceof HTMLElement && event.target.closest(".pane-divider")) return;
    // Tab(= J · K)은 용지에서만 - 단추 줄 · 오른쪽 칸 · 위쪽 줄에서는 브라우저 기본(포커스 옮기기)이다(접근성)
    const focusIn = event.target instanceof Element && event.target.closest(".pick-bar") ? "pick-bar" : readKeyPlace(event.target) === "paper" ? "paper" : "other";
    if (event.key === "Tab" && routeKey(event.key, { last: picks.last, focusIn, shift: event.shiftKey }).id === null) return;
    // 용지의 Tab은 옮길 박스가 없어도 포커스를 용지 밖으로 내보내지 않는다
    if (event.key === "Tab") event.preventDefault();
    // ` · ⇧`(들여쓰기)는 용지에서 번호 칸이 있는 박스를 고른 동안만(B2-R5)
    if ((id === "indent" || id === "outdent") && !(hasNumberCell && event.target instanceof Element && event.target.closest('[data-pane="old"], [data-pane="new"]') && readKeyPlace(event.target) === "paper")) return;
    if (hit?.kind === "hint") {
      // Shift를 빠뜨렸다 - 아무것도 하지 않고 글쇠만 알린다(B2-R3)
      if (canEdit && !event.repeat) showToast(t("assign.key.hint", { key: formatAssignKey(hit.entry.id), label: t(hit.entry.labelKey) }), "info");
      return;
    }
    if (id === null) return;
    // 누르고 있어 되풀이된 것은 이동만 받는다
    if (event.repeat && isRepeatIgnored(id)) {
      // 막지 않으면 포커스가 있는 단추를 브라우저가 되풀이해 누른다
      if (isPrimaryEnter) event.preventDefault();
      return;
    }
    // 앞에 장벽이 있으면 어느 박스의 글쇠인지 아직 모른다 - 쌓아 두었다가 장벽이 세운 고름에서 차례로 다시 누른다(A1-R3)
    if (commands.isDeferring() && isQueuedKey(id)) {
      event.preventDefault();
      if (commands.canQueueKey()) commands.enqueue({ kind: "key", key, shift: event.shiftKey, ctrl: false });
      return;
    }
    if (pressKey(key, event.shiftKey)) event.preventDefault();
  });

  /** Ctrl+Z - 기록이 아직 없어도 저장 중인 판단이 있으면 그 뒤에 선다 */
  function pressUndo(kind: "undo" | "redo") {
    if (kind === "undo" ? undoState.canUndo || hasQueuedStep() : undoState.canRedo) runUndoStep(kind);
  }

  /** 고른 삭제 줄을 되돌리는 중인가 - 삭제 취소의 응답이나 새 보기를 기다린다 */
  function isRestoringPick(): boolean {
    if (noisePick === null) return false;
    const ops = commands.listUnsettled().flatMap(({ payload }) => (payload.kind === "edit" ? [payload.op] : []));
    return docViews.isReloading(noisePick.docId) || isRestoringLines(ops, noisePick.unitId === null ? noisePick.block.unitIds : [noisePick.unitId]);
  }

  // --- 글쇠(lib/assign-keymap) - 고른 박스에서 할 수 있는 일. 못 하는 까닭은 다듬기 줄 · 우클릭 메뉴와 같은 답이다 ---
  const keyUnit = hasSolo ? soloUnit : (shapeModel?.units.get(pickedId ?? row?.unitIds[0] ?? -1) ?? null);
  const keyItems = shapeLines.find((line) => line.unit.id === keyUnit?.id)?.items ?? [];
  const langTo = keyUnit?.lang === "ko" ? "en" : "ko";
  const langKeyItem = keyUnit?.lang === "neutral" ? undefined : keyItems.find((item) => item.action === "lang");
  // 칸을 골랐으면 표 벗기기는 표 줄의 항목이다(칸 줄에서는 숨긴다)
  const tableKeyItem = keyItems.find((item) => item.action === "table_layout") ?? shapeLines.find((line) => line.unit.id === shapeScope.boxId)?.items.find((item) => item.action === "table_layout");
  // 번호 칸 글쇠는 마지막에 누른 쪽의 용지에서 - New도 같은 번호 칸이다(쪼개기 먼저 §8 4-3)
  const shapeTools = shape !== null && shape === rightShape ? rightTools : leftTools;
  const hasNumberCell = shapeTools.numberCell && !isPairView && (hasSolo || activePart !== "figures") && (shapeModel?.hasNumberRanges ?? false) && (keyUnit?.number ?? null) !== null;

  /** G가 갈 박스 - 누를 때만 찾는다(단위 전부를 훑는다) */
  function findPairBox(): number | null {
    return keyUnit !== null && shape !== null ? findPairTarget(keyUnit.id, listPairMembers(shape, keyUnit), shape.tabs.order) : null;
  }

  /** 그 벗긴 표에 AI 순서를 물을 수 없는 까닭 - ⇧O · 머리 단추 · 우클릭 메뉴가 같은 판정(unwrap-ai-model) */
  function readOrderReasonOf(target: DocShape, tableId: number): string | null {
    const ai = target === rightShape ? newUnwrapAi : unwrapAi;
    return readUnwrapOrderReason({
      hasFollow: target.side === "old" && followPlan.plans.get(tableId) !== undefined,
      isAiOn: ai.enabled,
      isBusy: ai.busy.has(tableId),
      current: target.model.order.filter((id) => target.model.unwrapLines.get(id) === tableId),
      suggested: ai.previews.get(tableId),
    });
  }

  function readOrderReason(): string | null {
    if (shape === null || orderTableId === null) return shapeUnwrapAi.enabled ? "assign.key.why.notUnwrapped" : "assign.unwrapAi.offTip";
    return readOrderReasonOf(shape, orderTableId);
  }

  function readKeyContext(): AssignKeyContext {
    return {
      // 출처 없는 New를 보는 동안은 고른 줄이 가려져 있다 - 가려진 줄을 정하지 않는다
      hasRow: row !== null && mode === "old",
      hasBox: keyUnit !== null && mode === "old",
      isDeletedLine: noisePick !== null,
      canEdit,
      hasCut: composedCut !== null || cutLine.at !== null,
      hasPair: findPairBox() !== null,
      isText: langKeyItem !== undefined,
      langReasonKey: langKeyItem?.reasonKey ?? langKeyItem?.langReasons?.[langTo] ?? null,
      shapeMode,
      hasNumberCell,
      hasAi: aiRecommendation !== null,
      unwrappedTableId: rewrapTableId,
      orderReasonKey: readOrderReason(),
      tableId: tableKeyItem === undefined ? null : (findTableOf(shape, keyUnit)?.table_id ?? null),
      tableReasonKey: (tableKeyItem === undefined ? rewrap?.reasonKey : tableKeyItem.reasonKey) ?? null,
      isLocked: busy,
    };
  }

  /** 글쇠 하나를 지금 고름에서 - 했으면(못 하는 까닭을 알렸으면) true. 누를 때와, 장벽 뒤에 쌓아 두었다가 되살릴 때 함께 쓴다 */
  function pressKey(key: string, shift: boolean): boolean {
    const hit = findAssignKey({ key, shiftKey: shift, ctrlKey: false, metaKey: false, altKey: false });
    if (hit === null) {
      if (!isDrafting || key !== "e" || shift || !canEdit || !row) return false;
      startEdit();
      return true;
    }
    if (hit.kind === "hint") return false;
    // 같은 글 판이 열려 있으면 Enter · Esc는 그 판의 것이다 - 확정 단추가 결정 단추 자리에 있다(D8)
    if (identicalPanel !== null && (hit.entry.id === "confirm" || hit.entry.id === "escape")) {
      if (hit.entry.id === "confirm") confirmIdentical();
      else closeIdentical();
      return true;
    }
    // 하위 따라 잇기 판도 같다 - Enter는 켠 줄 잇기, Esc는 펼친 짝 바꾸기부터 접고 그다음 판을 닫는다
    if (childFollow?.panel && (hit.entry.id === "confirm" || hit.entry.id === "escape")) {
      if (hit.entry.id === "confirm") confirmChildren();
      else if (childFollow.panel.swapKey !== null) openChildSwap(childFollow.panel.swapKey);
      else closeChildren();
      return true;
    }
    // 장벽 뒤에 쌓아 두었다가 되살린 글쇠도 같은 규칙이다 - 합치기 글쇠가 아니면 무장을 푼다
    if (hit.entry.id !== "merge_next" && hit.entry.id !== "merge_prev" && mergeArmRef.current !== null) setMergeArm(null);
    const noise = readNoiseKey(hit.entry.id, noisePick);
    // 마지막으로 누른 것이 저절로 삭제된 줄 - 판단 글쇠보다 먼저(삭제 · 보류 · 확정은 아무것도 하지 않는다)
    if (noise !== null && noisePick !== null) {
      if (noise.kind === "clear") clearNoise(noisePick.docId, canEdit ? noise.unitIds : []);
      // 삭제 취소가 끝나 보통 줄로 돌아오기 전에 누른 것 - 조용히 사라지지 않게 알린다
      else if (isRestoringPick()) showToast(t("assign.noise.restoring"), "info");
      else if (noise.kind === "reason") openNoiseReason(noisePick.docId, noise.unitIds);
      return true;
    }
    const plan = resolveAssignKey(hit.entry, readKeyContext());
    if ("run" in plan) return runKey(plan.run);
    showToast(t(plan.refuseKey), "info");
    return true;
  }

  /** ⇧J(1) · ⇧K(-1) - 첫 누름은 계획을 보아 무장하고(막히면 까닭만), 같은 박스 · 같은 쪽의 두 번째 누름이 합치거나 짝을 맺는다 */
  function pressMerge(dir: 1 | -1) {
    if (keyUnit === null || shapeTabs === null || shapeModel === null) return;
    const toId = findJoinNeighbor(shapeTabs.order, keyUnit.id, dir);
    // 이웃이 바뀌는 중이면 낡은 언어로 계획을 세우지 않는다 - 고른 박스와 같은 까닭으로 막는다
    if (toId !== null && isBoxLocked(toId)) {
      setMergeArm(null);
      showToast(t("assign.key.why.busy"), "info");
      return;
    }
    const [firstId, secondId] = dir === 1 ? [keyUnit.id, toId] : [toId, keyUnit.id];
    const plan = toId === null ? { kind: null } : planAssignJoin(shapeModel.units.get(firstId ?? -1), shapeModel.units.get(secondId ?? -1), { isDecided: isUnitDecided, hasDraft: hasUnitDraft });
    const step = stepMergeArm(mergeArmRef.current, { type: "key", dir, fromId: keyUnit.id, toId, plan });
    setMergeArm(step.arm);
    if (step.refuseKey !== null) showToast(t(step.refuseKey), "info");
    // 합치기 · 짝 맺기는 우클릭 메뉴와 같은 길이다(확인창 · 되돌리기 한 칸 · 장벽)
    if (step.run !== null) runUnitAction(shape, keyUnit, step.run.kind === "merge" ? (dir === 1 ? "merge_next" : "merge_prev") : dir === 1 ? "pair_next" : "pair_prev");
  }

  /** 할 수 있는 글쇠(resolveAssignKey가 run)의 일 - 브라우저에 맡길 것이면 false */
  function runKey(id: AssignKeyId): boolean {
    switch (id) {
      case "move_next":
      case "move_prev":
        moveRow(id === "move_next" ? 1 : -1);
        return true;
      case "escape":
        // 이을 상대 기다리기를 먼저, 그다음 AI 순서 미리보기(Keep as is), 나눌 선이 있으면 선을 거둔다(Split과 같다)
        if (linkWait !== null) setLinkWait(null);
        else if (orderPreview !== null) shapeUnwrapAi.onKeep(orderPreview.tableId, orderPreview.isSame);
        else if (composedCut) setComposedCutAt(null);
        else if (cutLine.at !== null) cutLine.clear();
        // New 여럿 고름을 먼저 푼다(New 고름은 남는다 - Old의 Esc와 같다), 그다음 양 단의 New 고름, 그다음 Old 여럿 고름
        else if (checkedNew.size > 0) dropNewPicks();
        else if (isNewShown && !isSolo) focusCtl.clear("new");
        else setChecked(new Set());
        return true;
      case "find":
      case "find_blank":
        // New 문서가 없으면 아무 일도 하지 않는다(띠를 보일 New 칸이 없다)
        if (newDocId === null) return false;
        openFind(id === "find" ? readFindText() : "");
        return true;
      case "view":
        // Pair view 동안은 보기를 바꾸지 않고 Pair view만 끈다 - 켜기 전 보기로 돌아간다
        if (isPairView) closePairView();
        else changeView({ single: !view.single });
        return true;
      case "help":
        setHelpTab("assign", "keys");
        setHelpOpen("assign", true);
        unfoldSide();
        return true;
      case "split":
        if (composedCut) splitComposedAtCut();
        else splitAtCut();
        return true;
      case "cut_left":
      case "cut_right": {
        const step = id === "cut_left" ? -1 : 1;
        if (canEdit && composedCut && composedCutItem) setComposedCutAt({ ...composedCut, at: stepComposedCut(composedCutItem.text, composedCut.at, step) });
        else if (canEdit && isNewEdit && cutLine.at !== null) cutLine.nudge(step);
        else return false;
        return true;
      }
      case "confirm":
        // 양쪽을 고른 채면 잇기. 출처 없는 New를 보는 동안은 오른쪽 칸에 확정 단추가 없다 - 가려진 줄을 확정하지 않는다
        return pressEnter();
      case "use_ai":
        // Use - 줄의 AI 추천을 초안으로 받는다
        if (aiRecommendation) pickRecommendation(aiRecommendation, false);
        return true;
      case "hold":
        runSave("hold");
        return true;
      case "clear":
        runClear();
        return true;
      case "delete":
        decideNow({ kind: "delete" });
        return true;
      case "remark":
        // 이동한 줄(없앤 기능)은 읽기만 한다 - 오른쪽 칸의 Remark 연필도 없다
        if (legacyMove !== null) showToast(t("assign.legacyMove.confirm"), "error");
        else setRemarkEdit({ kind: "row", need: null, then: null, askId: commands.openAsk() });
        return true;
      case "go_pair": {
        const pairBox = findPairBox();
        if (pairBox !== null) goToUnit(pairBox);
        return true;
      }
      case "lang":
        if (keyUnit !== null) changeLanguage(shape, keyUnit, langTo);
        return true;
      case "split_sentences": {
        // 못 하는 까닭(배정 확인 · 목차 줄 · 나눌 자리 없음)은 메뉴 항목과 같은 답이다 - 단추 줄에서 숨은 항목은 짧은 문장의 까닭
        const item = keyItems.find((entry) => entry.action === "split_sentences");
        if (keyUnit !== null && item?.enabled) runUnitAction(shape, keyUnit, "split_sentences");
        else showToast(t(item?.reasonKey ?? "assign.ctx.why.nothingToSplit"), "info");
        return true;
      }
      case "shape_mode":
        if (shapeMode !== null) switchShapeMode(shapeMode.current === "one" ? "pair" : "one");
        return true;
      case "number":
        if (keyUnit !== null && ![...numberHandles.current].some((handle) => handle.openNumber(keyUnit.id))) showToast(t("assign.key.why.noNumber"), "info");
        return true;
      case "indent":
      case "outdent": {
        const delta = id === "indent" ? 1 : -1;
        const ops = commands.listUnsettled().flatMap(({ payload }) => (payload.kind === "edit" ? [payload.op] : []));
        const shifts = listExpectedShifts(ops, sentShiftsRef.current, viewList ?? []);
        const results = keyUnit === null ? [] : [...numberHandles.current].map((handle) => handle.requestIndent(keyUnit.id, delta, shifts));
        if (!results.includes("done")) showToast(t(results.includes("end") ? (delta > 0 ? "assign.key.why.indentEnd" : "assign.key.why.outdentEnd") : "assign.key.why.noNumber"), "info");
        return true;
      }
      case "table":
        if (keyUnit !== null && tableKeyItem !== undefined) runUnitAction(shape, keyUnit, "table_layout");
        else rewrap?.onBack();
        return true;
      case "ask_order":
        if (orderTableId !== null && pickOrderAction({ follow: orderFollow?.mode ?? "none", count: orderFollow?.count ?? 0 }) === "follow") followPlan.onApply(orderTableId);
        else if (orderTableId !== null) shapeUnwrapAi.onAsk(orderTableId);
        return true;
      case "multi_pick":
        toggleKeyRange();
        return true;
      case "merge_next":
      case "merge_prev":
        pressMerge(id === "merge_next" ? 1 : -1);
        return true;
      // 나머지는 다른 자리가 받는다 - 미리보기는 SpacePreview, 탭 · 되돌리기는 handleKey, 블록 글쇠는 noise-keys
      default:
        return false;
    }
  }

  // 뒤로 · 앞으로 - 그 기록에 적힌 탭으로. 적힌 것이 없으면 원래 뒤로 가기다(Next가 맡는다)
  const handlePopState = useEffectEvent((event: PopStateEvent) => {
    const part = readPartState(event.state);
    if (part !== null) setManualPart({ key: activeKey ?? "", part });
  });

  // 무장한 합치기는 마우스로 누르면 풀린다(누른 것은 제 일을 한다)
  const handlePointerDown = useEffectEvent(() => {
    if (mergeArmRef.current !== null) setMergeArm(null);
  });

  useEffect(() => {
    window.addEventListener("keydown", handleKey);
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, []);

  // 옛 "원문 고치기" 주소로 들어옴 - 그 문서를 한 단으로 연다(Old 문서면 배정하던 그대로 넓게, 이미 쓴 New 문서면 그 원문). 없는 문서면 그냥 배정 화면이다
  const openEditParam = useEffectEvent((param: string) => {
    const doc = param === "first" ? oldDocs[0] : (docs.data ?? []).find((item) => String(item.id) === param && item.status === "ready");
    if (doc?.side === "new") openSolo(doc.id);
    else if (doc) {
      setSoloDocId(null);
      setManualOldDoc(doc.id);
      clearRowPick();
      if (!view.single) changeView({ single: true });
    }
    router.replace(getStageHref(bundleId, "assign"), { scroll: false });
  });
  const hasDocs = docs.data !== null;
  useEffect(() => {
    if (editParam !== null && hasDocs) openEditParam(editParam);
  }, [editParam, hasDocs]);

  // 참조 지도의 줄에서 들어옴 - 그 Unit이 든 줄을 고르고 그 조각으로 간다. 보기(한 단·양 단)는 바꾸지 않는다(edit과 달리 줄을 가리킬 뿐이다).
  // 그 줄이 그사이 사라졌으면(쪼개기 편집·다른 문서의 Unit) 문서만 열고 알린다. 이 Bundle의 읽힌 Old 문서가 아니면 아무 일도 없다. 어느 쪽이든 주소에서 값을 뗀다
  const openLineParam = useEffectEvent((docParam: string, unitParam: string | null) => {
    const lineUnits = (viewList ?? []).flatMap((item) => item.units.map((unit) => ({ docId: item.document.id, groupId: unit.group_unit_id, id: unit.id })));
    const target = resolveLineParam({
      doc: docParam,
      unit: unitParam,
      oldDocIds,
      docOfUnit: (unitId) => lineUnits.find((unit) => unit.id === unitId)?.docId,
      // 칸 문장은 묶인 표의 줄이다 - 편집 뒤 따라가기(liftUnit)와 같은 식
      findRowKey: (unitId) => {
        const groupId = lineUnits.find((unit) => unit.id === unitId)?.groupId ?? null;
        return rowOfUnit.get(unitId) ?? (groupId !== null ? rowOfUnit.get(groupId) : undefined);
      },
    });
    if (target.kind === "row") {
      selectRow(target.rowKey, false);
      // 이펙트에서 바꾼 상태는 누름과 달리 다음 작업에서 그려진다 - 다른 문서의 줄이면 그 용지가 그려진 뒤에 조각을 찾도록 두 프레임 미룬다.
      // 표로 옮긴 줄은 글 조각(unit)이 없어 조각 상자(piece)로 간다 - scrollToUnit은 글 조각만 찾는다
      const { unitId } = target;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const el = document.querySelector<HTMLElement>(`[data-testid="assign-paper-unit-${unitId}"]`) ?? document.querySelector<HTMLElement>(`[data-testid="assign-paper-piece-${unitId}"]`);
          if (el) revealFarElement(el);
        }),
      );
    } else if (target.kind === "document") {
      setSoloDocId(null);
      setManualOldDoc(target.docId);
      clearRowPick();
      if (target.isGone) showToast(t("map.assign.gone"));
    }
    router.replace(getStageHref(bundleId, "assign"), { scroll: false });
  });
  // 용지가 그려진 뒤에(ready) 한 번 - 그 전에는 갈 조각이 화면에 없다
  useEffect(() => {
    if (lineDocParam !== null && editParam === null && ready) openLineParam(lineDocParam, lineUnitParam);
  }, [lineDocParam, lineUnitParam, editParam, ready]);

  // 출처 없는 New 문장을 고르면 New 원문이 그 문장을 보이게. Old 줄을 바꿀 때는 New 칸을 움직이지 않는다(1.2.0 피드백) - 추천 카드를 누를 때만 그리로 간다
  const newFocusId = focusNew;
  const isNewPaperReady = newModel !== null;
  useEffect(() => {
    if (newFocusId === null || newDocId === null) return;
    const frame = requestAnimationFrame(() => document.querySelector(`[data-testid="assign-new-${newFocusId}"]`)?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [newFocusId, newDocId, isNewPaperReady]);

  // Remark 창이 닫히고(창을 거친 저장이면 저장이 끝난 뒤) 확정 단추로 포커스 - 꺼진 단추면 창이 되돌린 자리 그대로
  useEffect(() => {
    const testId = focusAfterRef.current;
    if (testId === null || remarkEdit !== null || busy) return;
    focusAfterRef.current = null;
    const button = document.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
    if (button && !button.disabled) button.focus({ preventScroll: true });
  }, [remarkEdit, busy]);

  /** 추천을 누름 - 고르고 New 칸을 그 자리로 옮긴다(다른 문서면 넘긴다). 확정은 결정 칸의 Confirm 하나 - 카드 옆 확정 메뉴는 띄우지 않는다(1.2.0 피드백).
   *  글쇠로 골랐으면 포커스는 Confirm으로, 마우스면 Old 용지로 */
  function pickRecommendation(rec: Recommendation, isMouse: boolean) {
    if (rec.source === "ai" && rowLive) {
      const use = buildUseDraft(rowLive, slots);
      pickDestination(rec.destination, { texts: use.texts, suggestionId: rowLive.id });
    } else pickDestination(rec.destination);
    markRecHover([]);
    setRevealPick({ destination: rec.destination, rowKey: activeKey });
    focusAfterPress(isMouse);
  }

  /** 추천 카드 ↔ New 상자를 같이 밝힌다 - 표시만 붙였다 뗀다(호버마다 화면을 다시 그리지 않게, 긴 문서) */
  function markRecHover(els: HTMLElement[]) {
    for (const el of document.querySelectorAll("[data-rec-hover]")) el.removeAttribute("data-rec-hover");
    for (const el of els) el.setAttribute("data-rec-hover", "");
  }

  // 누른 추천의 자리로 New 칸을 옮긴 뒤 - 그 자리가 그려지면(다른 문서·엮은 문서는 받아 온 뒤) 보이게 하고 번쩍인다. 다른 줄을 고르면 버린다
  const [revealPick, setRevealPick] = useState<{ destination: Destination; rowKey: string | null } | null>(null);
  const progress = buildAssignProgress(rows, unitMap);

  function renderPlaceLabel(dest: Destination): { title: string; text: string } {
    const option = labelOptions.find((item) => getDestinationId(item.destination) === getDestinationId(dest));
    return { title: option?.docCode ?? "", text: option?.label ?? "" };
  }

  /** 고른 곳이 New 칸에 그려진 상자 - 잇기는 그 문장(짝 포함), 엮은 문서의 칸·step은 그 칸의 줄(비었으면 빈 칸 자리). 지금 칸에 없으면 빈 목록 */
  function listDestinationEls(dest: Destination): HTMLElement[] {
    const find = (id: number) => document.querySelector<HTMLElement>(`[data-pane="new"] :is([data-testid="assign-new-${id}"], [data-testid="assign-new-cell-${id}"])`);
    let els: (HTMLElement | null)[] = [];
    if (dest.kind === "link") els = addPartnerTargets(dest.targetIds, writtenMap).map(find);
    else if (dest.kind === "join") els = composedDoc?.target_doc_id === dest.docId ? [find(dest.targetId)] : [];
    else if ("docId" in dest && composedDoc?.target_doc_id === dest.docId) {
      const key = dest.kind === "step" ? getSectionKey(dest) : dest.slotKey;
      const section = composedDoc.sections.find((item) => item.location_key === key);
      if (section && section.items.length > 0) els = section.items.map((item) => find(item.target_id));
      else if (section) els = [document.querySelector<HTMLElement>(`[data-pane="new"] [data-testid="assign-new-slot-${CSS.escape(section.location_key)}"]`)];
    }
    return els.filter((el): el is HTMLElement => el !== null);
  }

  const canClear = row !== null && row.status !== "unassigned";
  // 실패해 멈춘 명령의 알림 - 어느 박스의 무엇이 왜, 뒤에 몇 개가 멈췄나
  const { halted } = commands.state;
  const haltedCommand = halted !== null && "kind" in halted.command.payload ? halted.command.payload : null;
  const queueFailure = halted === null || haltedCommand === null || haltedCommand.kind === "key" || haltedCommand.kind === "press" || haltedCommand.kind === "pick" ? null : describeFailure(haltedCommand, halted.reason, commands.state.waiting.length);
  // 저장 중인 판단이 있으면 기록이 아직 없어도 되돌리기가 그 뒤에 선다
  const canUndoNow = undoState.canUndo || listUnsettled(commands.state).some(isDecisionCommand);

  const error = docs.error ?? docViews.error ?? tobe.error ?? writtenList.error;
  // 짝 제안(F2-R4) - 연 Old 문서 안에서만(R5), 혼자 연 New 문서와 New 모드에는 없다. 읽을 때 계산하고 저장하지 않는다(R6)
  const pairSuggestions = canEdit && mode === "old" && !isSolo && oldView ? listPairSuggestions({ units: oldView.units, written, hasDraft: (unitId) => hasUnitDraft({ id: unitId }) }) : NO_PAIR_SUGGESTIONS;

  return {
    t, bundleId, bundle, canEdit, docs, oldDocs, oldDocIds, docViews, unitsKey, reloadSeq, reloadData, tobe, tobeData, writtenList, identical,
    aiJobs, aiOn, aiBusy, suggestions, invalidUnitIds, readMarkStatus, readAiPlace, suggestedTargetUnits, unitMap, written, writtenMap, rows, rowMap,
    rowOfUnit, options, labelOptions, isDrafting, hiddenPlace, legacyMove, leftovers, isLeftoverOpen, setLeftoverSheet, openTranslations, translationBlocked, settleTranslations, goToTranslation, ready, showSkeleton, unsourced, mode, setMode, filter, counts, foldOpen, setFoldOpen, applyFilter, foldMatch,
    clearRowPick, activeKey, row, pickedId, pickScope, keptOldId: panel.keptOldId, showKeptOld, enterUnsourced, spaceUnitIds, spaceOriginalIds, spaceOriginalNumbers, spaceNewOriginal, spacePickSeq, picks, newPick, newUnitId, panel, soloDocId, setSoloDocId, isSolo, isNewEdit, hasSolo, tocOpen, setTocOpen, tocPick, tocBlocks, checked,
    setChecked, newRemarks, setNewRemarks, joinMenu, setJoinMenu, ctxMenu, setCtxMenu, cutUnitId, focusNew,
    groupData, setDrafts, draft, editing, groupPending, savedDestination, destination, rowUnits, rowLangs, firstDecision, systemHold,
    reasonNow, setDraft, unsavedCount, leaveTo, setLeaveTo, rowLive, aiDest, aiWhy, isAiRow, recommendations, readLinkCard, readPicked, linkIds,
    pickedGroups, saveGroupData, candidateIds, viewOf, setManualOldDoc, oldView, acceptKind, setAcceptKind, acceptDoc,
    paperModel, canPairView, isPairView, pairColumns, pairLinks, partKeys, oldDocId, splitByUnit, shape, leftShape, shapeView, shapeModel, soloUnit,
    soloUnits, cutUnit, cutLine, linkedTargets, registerNumberHandle, setManualPart, changePart, activePart, isInPart, lastOldPress, isFoldEmpty, foldElsewhere, writtenDocs, composedDocs,
    setManualNewDoc, toggleKey, liveDoc, isNewDocOpen, newDocId, newAiReturn, setNewAiReturn, isComposedDoc, newFileId, newLoad, newView, newModel, newTabs, composedDoc,
    newRows, headingNotes, sectionMarks, joinableIds, templateTitles, linkPairs, view, changeView, zoomPane, setPanes, askAiScope,
    aiMenuItems, remarkEdit, setRemarkEdit, focusAfterRef, firstTextRef, busy, isAnyPending, isGlobalPending: focusCtl.isGlobalPending, paperPending, pendingDeletes, expectedNumbers, editConfirm, answerEditConfirm, cancelEditConfirm, canUndoNow, queueFailure, queueGlobal, retryCommand: commands.retry, discardCommands: commands.discard,
    oldPaneRef, undoState, bulk, setBulk, identicalPanel, identicalGroups, identicalCounts, openIdentical, closeIdentical, toggleIdenticalRow, toggleIdenticalDoc, showIdenticalLine, confirmIdentical, runBulkDelete, bulkMerge, bulkUnwrap, runBulkMerge, runBulkUnwrap, bulkClear, bulkLangKo, bulkLangEn, bulkActions, runBulkClear, runBulkLang, runReset, confirmRemark, closeRemark,
    resetScope, setResetScope, accOpen, toggleAcc, saveUnits, slots, aiUnfilled, draftPlace, draftSectionKey, draftPosition, newDraft,
    draftSlotKey, placeResolved, canPlaceClick, pickedSpotKey, setCarvePick, carve, carveText, clearCarve, togglePairViewByButton,
    pairFrom, setPairFrom, mergeArm, keyRange, setRefEntryId, pairSource, isLeftPairPick, isRightPairPick, captionPickBundle, setCaptionPick, startCaptionPick, selectToc, selectRow, openNewCtxMenu, openSolo, goToUnit, moveRow, hasUnitDraft,
    isFixedCaption, ctxSections, ctxSide, readCtxReach, rowViewUnits, rowSplitUnit, rowSplit, splitBlocked, rowRefUnit, refBlocked, isCaptionGateOn,
    confirmBlockKey, rowCaptionRefs, refCandidates, shapeLines, shapeFirstId, slotPlaces, slotCellTables, shapeMode, headingBack, rewrap, bandBack,
    stepBase, refPendingIds, bundleRefPending, isLinkedToWritten, captionPendingKeys, docDashboard, refDetail, refInfo, openCtxMenu, runUnitEdit,
    rewrapTable, unwrapTable, unwrapAi, newUnwrapAi, tableFollow, leftTools, rightTools, rightShape, describeEditConfirm, pairGrip, clearNoise, openNoiseReason, confirmNoiseReason, closeNoiseReason, noisePick, runCaptionRefChange, switchShapeMode, switchToPair,
    applySplitSuggestion, dismissSplitSuggestion, splitPendingIds, readPendingItem, selectNextSplit, selectNextRef, selectNextCaption,
    splitAtCut, handleOldDoubleClick, handleNewDoubleClick, carveShape, runCtx, runUnitAction, revertHeadings, planJoinIn, joinIn, renderOldActions, readReasonNeed,
    runSave, runClear, runUndoStep, acceptAll, markNew, placeManage, pickDestination, pickNewSentence, pressNewBox, showNewDoc, jump, unlinkCell, pickBar, renderPickBar, linkWait, setLinkWait, handleBlankClick, checkedNew, newSkipped, bulkSide, pressEnter, primaryLink, primaryLinkLabel, pressLinkMany, manyNumbers,
    handleJoinPick, readJoinAfter, pickJoinMenu, pickPlaceSpot, pickOwnAiLine, jumpToNew, openNewDoc, showInNew, jumpToOld,
    pickTemplateLine, fillTemplateMissing, isTemplateDrag, isOldDrag, finishPairPick, handleOldClick, handlePrimary, startEdit,
    pickRecommendation, handleFramePress, primaryPlan, markRecHover, revealPick, setRevealPick, progress, renderPlaceLabel, listDestinationEls,
    canClear, isRowDeleted, error, figureTab, composedCut, setComposedCutAt, handleComposedDoubleClick, dragComposedCut, splitComposedAtCut, planComposedGap, joinComposed,
    oldTableFold, newTableFold, pairFollowAsk, answerPairFollow, cancelPairFollow, pairSuggestions, acceptPairSuggestions,
    hiddenLabels, unhideDocSection, hideAsk, answerHideAsk, cancelHideAsk, tableAsk, answerTableAsk, cancelTableAsk,
    childPanel, childBand, openChildren, closeChildren, toggleChildRow, showChildLine, openChildSwap, swapChild, openChildSections, pickChildSection, confirmChildren,
    find, findResult, findMatch, findDocHits, newTableFoldShown, findFoldOpen, setFindFoldOpen, findInputRef, changeFindQuery, stepFind, goToFindDoc, closeFind,
  };
}

const NO_PAIR_SUGGESTIONS: readonly PairSuggestion[] = [];
const NO_CHILD_ROWS: readonly ChildPair[] = [];
// 하위 따라 잇기 판을 막 연 모습 - 사람이 바꾼 것 없음
const NEW_CHILD_PANEL = { picks: NO_CHILD_PICKS, swapKey: null, currentKey: null };

/**
 * 하위 따라 잇기(F18)에서 물을 것 하나 - Old 번호 줄과 New 쪽(이은 문장 targetId 또는 고른 절 section). seq는 계획을 읽는 열쇠(물을 때마다 오른다).
 * panel은 판을 연 동안의 것(켬 · 짝 바꿈 picks, 짝을 바꾸려고 펼친 줄 swapKey, 마지막에 누른 줄 currentKey, 절 고르기) - null이면 띠만 묻는다
 */
interface ChildFollow {
  seq: number;
  rowKey: string;
  unitId: number;
  targetId: number | null;
  section: ChildrenSection | null;
  panel: { picks: ChildPicks; swapKey: string | null; currentKey: string | null; isPickingSection: boolean } | null;
}
const NO_FIND_HITS: ReadonlySet<number> = new Set();
const NO_HIDDEN_LABELS: ReadonlyMap<number, HiddenSectionLabel> = new Map();

export type AssignPageState = ReturnType<typeof useAssignPage>;
