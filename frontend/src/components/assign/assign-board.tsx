// Assign 단계의 본문 - 진행 띠 아래 배치 B(사용자 결정 2026-12-05 D12): [찾기 줄 + As-is Tree │ 선 띠 │ To-be Tree] [경계] [오른쪽 칸](components/assign/assign-columns.tsx).
// 첫 그림은 세 읽기(/asis · /tobe · /mappings)를 나란히 받고, 섹션 추천은 고른 묶음이 든 100개 덩이를 따로 묻는다(lib/use-recommendations.ts). 물려받은 칩 · Split · 진행 수는 서버가 푼 값을 그리고(G15), 사람이 고른
// 것만 응답 전에 먼저 보인다: 보낸 대상의 칩과 커서 이동(K2). 쓰기는 한 줄로 서서 나가고(lib/use-assign-queue.ts), 다른 사람이 먼저 고쳤으면
// 다시 읽은 뒤 이어 보낸다(K1). 글쇠는 표 하나(lib/assign-keys.ts)가 정한다. As-is 손질(묶음 우회 도구 · 줄 다듬기 · 표 읽기)은 왼쪽 칸 메뉴에서
// 같은 쓰기 줄에 서서 나간다(components/assign/asis-edit-tools.tsx) - Ctrl+Z는 이 화면에서 마지막으로 한 쓰기(매핑 저장이든 손질이든)를 되돌린다.
// 오른쪽 칸(components/assign/right-column.tsx)은 탭 Send(S) · Preview(O) · Batch(B - 글자까지 같은 묶음 한꺼번에, components/assign/batch-panel.tsx)와 아래에 붙은 판단 단추다. Preview는 위 As-is 원본(커서 묶음을 칠해 따라간다) / 아래 To-be 판이고
// (components/assign/preview-split.tsx), 탭 · 떠 있는 창 · 2240px부터 옆 칸 가운데 한 자리에만 붙는다 - 탭 · 보기 · 자리 상태는 lib/use-assign-preview.ts.
// 호버 연결(D24, hv1~hv8)은 판 전체에 듣는 곳 하나(lib/use-hover-links.ts) - 판마다 짚힌 id 집합만 내려보낸다.
"use client";

import { Files } from "lucide-react";
import { useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from "react";

import { useAsisEdit } from "@/components/assign/asis-edit-tools";
import { AsisNotice, ParagraphExcelTool } from "@/components/assign/asis-notice";
import { AsisTree, type LineClickHow } from "@/components/assign/asis-tree";
import { AssignColumns } from "@/components/assign/assign-columns";
import { AssignHelp } from "@/components/assign/assign-help";
import { PickPanel, type PanelSubject } from "@/components/assign/pick-panel";
import { AxisNotice } from "@/components/assign/axis-notice";
import { BatchJustificationPanel } from "@/components/assign/batch-justification-panel";
import { BatchPanel } from "@/components/assign/batch-panel";
import { BatchTab } from "@/components/assign/batch-tab";
import { BottomSheet } from "@/components/assign/bottom-sheet";
import { IconsNotice } from "@/components/assign/icons-notice";
import { LinkGutter } from "@/components/assign/link-gutter";
import { OriginalPane } from "@/components/assign/original-pane";
import { PreviewFloat } from "@/components/assign/preview-float";
import { PreviewModeSwitch } from "@/components/assign/preview-mode-switch";
import { PreviewSide } from "@/components/assign/preview-side";
import { PreviewSplit } from "@/components/assign/preview-split";
import { PreviewTools } from "@/components/assign/preview-tools";
import { ProgressStrip } from "@/components/assign/progress-strip";
import { RightColumn } from "@/components/assign/right-column";
import type { SourceAction } from "@/components/assign/source-menu";
import { TobePreviewPane } from "@/components/assign/tobe-preview-pane";
import { useTobeEdit } from "@/components/assign/tobe-edit-tools";
import { TobeTree } from "@/components/assign/tobe-tree";
import { TreeSearchBar } from "@/components/assign/tree-search-bar";
import { UnchangedBox } from "@/components/assign/unchanged-box";
import { IconBoard } from "@/components/icons/icon-board";
import { Modal } from "@/components/modal";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { isAdvanceLive, readAdvanceDwell, readDwellKey } from "@/lib/advance-motion";
import type { AsisEditResult } from "@/lib/api-asis-edit";
import type { TobeEditResult } from "@/lib/api-tobe-edit";
import { getBundleTobeLines, listBundleJustifications, listJustificationPhrases, type MappingOrigin, type MappingWrite, type RecommendCandidate, type SourceRef, type TargetInput } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { countBreaks, findFirstBreakGroup, listPickableLines } from "@/lib/asis-edit-model";
import { findAssignKey, hasKeyboardFocus, isHeldWhileAiRanks, isTypingTarget, isWriteKey } from "@/lib/assign-keys";
import { readAssignLayout, setRightFolded } from "@/lib/assign-layout";
import { readBatchResult, type BatchResult } from "@/lib/batch-model";
import { revealTobeNode } from "@/lib/bottom-sheet-model";
import {
  buildClearCommand,
  buildEditExtraCommand,
  buildExactSendCommand,
  buildJustificationReplaceCommand,
  buildNodeIndex,
  buildOverrideCommand,
  buildRemoveTargetCommand,
  buildSendCommand,
  buildTobeRows,
  armLineGroup,
  clickGroup,
  clickLine,
  isGroupReclick,
  readLineClick,
  countChangedRows,
  countDocumentProgress,
  countGroupsByNode,
  countProgress,
  countStateFilters,
  extendPick,
  findNextUnassigned,
  findGroupLineHits,
  findNodeLineHits,
  readFindLineSeed,
  readFindRowSeed,
  readFoundPick,
  getSourceKey,
  keepVisiblePick,
  listGroupEntries,
  listNoJustificationGroups,
  listPendingGroupIds,
  listPendingPicks,
  listPickSources,
  moveCursor,
  isPickedForSubject,
  readPreviewPickedNodeId,
  pickAlsoTarget,
  pickEnterTarget,
  pickGroup,
  pickRecommendPage,
  getCandidateOrigin,
  readLineTargets,
  readOriginalPick,
  readStartView,
  type AssignCommand,
  type ClickMods,
  type PickState,
  type StateFilter,
} from "@/lib/assign-model";
import { useBundle } from "@/lib/bundle-store";
import { setHelpOpen, useHelpPrefs } from "@/lib/help-prefs";
import { useHiddenView } from "@/lib/use-hidden-view";
import { useI18n } from "@/lib/i18n";
import { countReplacedRows } from "@/lib/justification-model";
import { navigate } from "@/lib/nav-buffer";
import { applyAsisJump, applyTobeJump, formatJumpBasis, pickActiveJump, type JumpRequest, type PreviewJump } from "@/lib/preview-jump-model";
import { readTobePreviewTarget } from "@/lib/preview-model";
import { readTobePaint } from "@/lib/tobe-original-model";
import { getStageHref } from "@/lib/stages";
import { isReducedMotion, useAdvanceMotion } from "@/lib/use-advance-motion";
import { useAssignData, type AssignData, type AssignDataState } from "@/lib/use-assign-data";
import { useAssignPreview } from "@/lib/use-assign-preview";
import { useAssignQueue } from "@/lib/use-assign-queue";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { useKeyHandler } from "@/lib/use-key-handler";
import { useLatestCallback } from "@/lib/use-latest-callback";
import { useHoverLinks } from "@/lib/use-hover-links";
import { useTobeLinks } from "@/lib/use-link-lines";
import { forgetTobePlaces } from "@/lib/use-tobe-places";
import { useTreeFoldMotion } from "@/lib/use-tree-fold-motion";
import { isSearchEmpty, stepSearchScope } from "@/lib/tree-search";
import { useTreeSearch } from "@/lib/use-tree-search";
import { useLeaveGuard } from "@/lib/leave-guard";
import { buildTobeShown, listHoverEnds } from "@/lib/link-lines";
import { useLoaded } from "@/lib/use-loaded";
import { useRecommendations } from "@/lib/use-recommendations";
import { useScrollIntoView, type ScrollTarget } from "@/lib/use-scroll-into-view";
import {
  AI_RANK_WAIT_MS,
  filterSuggestPage,
  findPointedIndex,
  isAiRankWaiting,
  isSuggestAuto,
  isSuggestShown,
  pressSuggestion,
  readRevealDelay,
  readShownPointer,
  readSuggestAsked,
  stepSuggestion,
  type SuggestPointer,
} from "@/lib/suggest-model";
import { buildAsisTreeShape, listAsisSelectedAncestors, listSelectedAncestors, planAsisRows, revealInFolds, unfoldSubtree } from "@/lib/tree-model";
import { NO_LINES_OPEN, closeLinesByPerson, hasGroupLinesBelow, hasNodeLinesBelow, isLinesOpen, listOpenLines, openLinesByPerson, pickAutoOpen, settleClosing, type LinesOpen } from "@/lib/lines-open";

const NO_CANDIDATES: readonly RecommendCandidate[] = [];
const NO_IDS: ReadonlySet<number> = new Set();
// 화면의 To-be 나무가 낡아 거절된 보내기(합쳐 숨긴 섹션 · 묶음에 없는 섹션) - 최신 나무를 다시 읽는다(문구 "최신 To-be 나무를 불러왔습니다")
const STALE_TARGET_CODES: ReadonlySet<string> = new Set(["target_node_merged", "target_node_not_in_bundle"]);
// 접힌 곳 안이어도 남는 As-is 줄 - 커서 묶음(planAsisRows keep). 접는 움직임이 이 줄은 닫지 않는다
const ASIS_KEPT_ROW = ".tree-row[data-cursor]";

/** 글쇠로 옮긴 묶음 - 이미 보이면 그대로 둔다. smooth - 보낸 뒤 넘어가기(가까우면 부드럽게 굴린다) */
function scrollToGroup(groupId: number, smooth = false): ScrollTarget {
  return { selector: `[data-testid="assign-group-${groupId}"]`, block: "nearest", smooth };
}

/** 보낸 뒤 머무는 넘어가기(lib/use-advance-motion.ts) - 보낼 때의 고름이 그대로일 때만 from 다음 미배정으로 간다 */
interface AdvancePlan {
  pick: PickState;
  /** 확정 표시를 다는 묶음(보낸 묶음들) */
  groupIds: readonly number[];
  /** 보낸 섹션 - Send 탭의 그 카드에 확정 표시 */
  nodeId: number;
  from: number | null;
  justSent: readonly SourceRef[];
  /** 머무는 시간(ms) - 줄 아래 띠가 이 시간 동안 차오른다 */
  dwellMs: number;
  /** 보낼 때 읽은 매핑 revision - 머무는 동안 추천은 이 값으로 둔다(머무는 사이 온 응답으로 보낸 묶음의 덩이를 한 번 더 묻지 않게 - 넘어간 뒤 한 번만) */
  revision: number;
}

/** 이미 있으면 같은 집합을 돌려준다 - 다시 그리지 않게 */
function addId(set: ReadonlySet<number>, id: number): ReadonlySet<number> {
  return set.has(id) ? set : new Set([...set, id]);
}

/** 지울 것이 없으면 같은 집합을 돌려준다 - 다시 그리지 않게 */
function removeIds(set: ReadonlySet<number>, ids: readonly number[]): ReadonlySet<number> {
  return ids.some((id) => set.has(id)) ? new Set([...set].filter((id) => !ids.includes(id))) : set;
}

/** 주소로 여는 자리 - 페이지가 주소에서 읽어 넘긴다(lib/assign-model.ts `readStartView`) */
export interface AssignStart {
  /** `?group=<id>` - 내보내기 화면 남은 일의 Go */
  group: string | null;
  /** `?doc=<id>` - Documents 행의 Open in Assign */
  doc: string | null;
}

const NO_START: AssignStart = { group: null, doc: null };

/** 두 번 누르기의 첫 누르기인가 - 몇 번째인지 모르는 누르기(글쇠로 누른 click은 0)도 첫 누르기다 */
function isFirstPress(count: number | undefined): boolean {
  return (count ?? 1) <= 1;
}

/** As-is 고름의 열쇠 - 추천 가리킴 · To-be 고름 풀기가 고름이 바뀌었는지 이것으로 본다 */
function readSubjectKey(sources: readonly SourceRef[]): string | null {
  return sources.length === 0 ? null : sources.map(getSourceKey).join(",");
}

export function AssignBoard({ bundleId, start = NO_START }: { bundleId: number; start?: AssignStart }) {
  const { t } = useI18n();
  const data = useAssignData(bundleId);
  if (data.data === null) {
    if (data.error !== null) return <LoadError error={data.error} onRetry={() => void data.reload()} testId="assign-load-error" />;
    return (
      <div className="px-[var(--pad)] py-6" data-testid="assign-loading">
        <span className="sk h-24" aria-hidden />
      </div>
    );
  }
  if (data.data.asis.length === 0 && data.data.tobe.length === 0) {
    return <EmptyState icon={Files} testId="assign-empty" title={t("stage.assign.emptyTitle")} body={t("stage.assign.emptyBody")} />;
  }
  return <AssignDesk bundleId={bundleId} data={data.data} reload={data.reload} applyWrite={data.applyWrite} readRevision={data.readRevision} asisEdit={data} start={start} />;
}

interface AssignDeskProps {
  bundleId: number;
  data: AssignData;
  reload: () => Promise<void>;
  applyWrite: (write: MappingWrite) => void;
  readRevision: () => number | null;
  /** As-is 손질이 쓰는 자료 길 - 숨은 줄 보기, 손질 응답 넣기, 문서의 마지막 손질 id */
  asisEdit: Pick<AssignDataState, "withHidden" | "setWithHidden" | "setPeekHidden" | "readWithHidden" | "hiddenBusy" | "applyAsisEdit" | "readEditId" | "applyTobeEdit" | "readTobeEditId">;
  /** 주소로 여는 자리(`?group=` · `?doc=`) */
  start: AssignStart;
}

function AssignDesk({ bundleId, data, reload, applyWrite, readRevision, asisEdit, start }: AssignDeskProps) {
  const { t } = useI18n();
  const { bundle } = useBundle(bundleId);
  const canWrite = bundle?.my_role != null;
  const { asis, tobe, view } = data;

  // 처음 그릴 때 한 번 - 그 뒤 주소가 바뀌어도(같은 화면 안 이동) 사람이 고른 것을 덮지 않는다
  const [startView] = useState(() => readStartView(start, asis, tobe));
  const [rawPick, setPick] = useState<PickState>(startView.pick);
  // 줄 내용(As-is 묶음의 줄 · To-be 섹션의 글)을 연 상태 - 사람이 연 것과 고르며 저절로 연 하나(P3, lib/lines-open.ts)
  const [asisLines, setAsisLines] = useState<LinesOpen>(NO_LINES_OPEN);
  const openGroups = useMemo(() => listOpenLines(asisLines), [asisLines]);
  const [filter, setFilter] = useState<StateFilter>("all");
  const [tobeFilter, setTobeFilter] = useState<string[]>([]);
  const [closedDocuments, setClosedDocuments] = useState<ReadonlySet<number>>(NO_IDS);
  const [tobeLines, setTobeLines] = useState<LinesOpen>(NO_LINES_OPEN);
  const openNodes = useMemo(() => listOpenLines(tobeLines), [tobeLines]);
  // 아래 마디를 접은 묶음 · 문서 · To-be 마디(Tree 줄의 쉐브론) - 처음에는 모두 펼친다
  const [foldedGroups, setFoldedGroups] = useState<ReadonlySet<number>>(NO_IDS);
  const [foldedAsisDocuments, setFoldedAsisDocuments] = useState<ReadonlySet<number>>(NO_IDS);
  const [foldedNodes, setFoldedNodes] = useState<ReadonlySet<number>>(NO_IDS);
  // 나무에서 고른 섹션 - 화면 · 보내기는 찾기로 숨긴 고름을 뺀 pickedNodeId(아래 readFoundPick)를 읽는다
  const [rawPickedNodeId, setPickedNodeId] = useState<number | null>(null);
  // 섹션을 고른 때의 거름 보기(use-tree-search viewKey) - 그 보기에서 누른 위 마디 · 펼친 틈의 섹션은 찾기가 숨긴 고름이 아니다
  const [pickedView, setPickedView] = useState<string | null>(null);
  // 나무에서 섹션을 고른 때의 커서 묶음 - 그 묶음에서는 Enter가 첫 추천이 아니라 고른 섹션으로 보낸다
  const [pickedFor, setPickedFor] = useState<number | null>(null);
  // To-be 마디를 누른 때의 As-is 고름 - 고름이 그대로인 동안 → · ←는 그 마디의 글을 여닫는다(아래 마디가 있는 Chapter도). 묶음을 고르거나 옮기면 다시 커서 묶음의 줄
  const [nodeKeysPick, setNodeKeysPick] = useState<PickState | null>(null);
  // 겨눈 줄(사용자 요청 2026-12-07) - 첫 누르기로 묶음을 고른 채 겨눈 묶음 안 줄, 한 번 더 누르면 그 줄만 고른다. 고름이 그 묶음 하나에서 벗어나면 푼다(아래 그리는 중 맞추기)
  const [armed, setArmed] = useState<{ groupId: number; lineId: number } | null>(null);
  // 마지막으로 본 As-is 고름(subjectKey) - 바뀌면 나무에서 고른 To-be 섹션을 푼다(아래 그리는 중 맞추기)
  const [seenSubject, setSeenSubject] = useState<string | null>(null);
  // 사람이 가리킨 추천 카드(D20 - 첫 누르기 가리킴, 같은 것 두 번째 보내기). 그때 고른 대상에 매인다 - 고름이 바뀌거나, 보내거나, 나무에서 섹션을 누르면 풀린다
  const [pointer, setPointer] = useState<SuggestPointer | null>(null);
  // Get suggestions를 누른 묶음(보낸 묶음은 눌러야 추천을 받는다 - suggest-model.readSuggestAsked)
  const [suggestAsked, setSuggestAsked] = useState<number | null>(null);
  const [extraDraft, setExtraDraft] = useState("");
  const [phrasesVersion, setPhrasesVersion] = useState(0);
  // 이 묶음의 사유 고유값(다시 쓰기 제안 · Batch 사유 갈래)을 다시 받는 차례 - revision이 그대로인 거절된 바꾸기(404) 뒤에 올린다. 쓰기 · 되돌리기 · 충돌 재읽기는 revision이 열쇠에 든다
  const [justVersion, setJustVersion] = useState(0);
  const justKey = `${view.revision}:${justVersion}`;
  const [scrollTo, setScrollTo] = useState<ScrollTarget | null>(startView.scrollTo);
  // Batch 탭 줄을 누른 후보의 To-be 섹션(사용자 요청 2026-12-06) - 고르지 않고 To-be Tree가 그 줄까지 그려 굴러 가 보이게만. As-is 커서와 함께 굴리니 굴림을 따로 둔다
  const [tobeFocus, setTobeFocus] = useState<number | null>(null);
  const [tobeScrollTo, setTobeScrollTo] = useState<ScrollTarget | null>(null);
  const [leaveHref, setLeaveHref] = useState<string | null>(null);
  // 아이콘 판 창 - null이면 닫힘, 열린 동안 이름을 저장했으면 true(닫을 때 줄 칩을 다시 읽는다)
  const [iconsChanged, setIconsChanged] = useState<boolean | null>(null);
  // 오른쪽 칸의 탭과 Preview(보기 · 자리) - 처음 보일 때 붙이고(숨긴 칸에서는 쪽 나누기가 잴 것이 없다) 그 뒤로는 그린 원본을 둔다
  const preview = useAssignPreview();
  // 그림 · 표 줄을 눌러 짚은 원본 자리(사용자 요청 2026-12-06) - 고름이 바뀌면 끝난다(lib/preview-jump-model pickActiveJump)
  const [jump, setJump] = useState<PreviewJump | null>(null);
  // Batch 탭 - 처음 열 때 붙이고(그 전에는 목록을 받지 않는다) 마지막으로 받아들여진 보내기의 결과 수를 둔다
  const [isBatchMounted, setBatchMounted] = useState(false);
  if (preview.tab === "batch" && !isBatchMounted) setBatchMounted(true);
  const [batchResult, setBatchResult] = useState<BatchResult | null>(null);
  // Batch 사유 갈래의 마지막으로 받아들여진 바꾸기에서 사유가 바뀐 행 수와 그 응답의 revision - revision이 움직이면(Ctrl+Z · 다른 쓰기) 결과 줄은 낡아 그리지 않는다
  const [justResult, setJustResult] = useState<{ rows: number; revision: number } | null>(null);
  // 글쇠를 꾹 눌러 옮기는 중인가 - 원본이 움직임 없이 바로 따라간다
  const [repeating, setRepeating] = useState(false);
  const help = useHelpPrefs("assign");
  // 숨은 줄 보기 하나(사용자 요청 2026-12-08) - 띠의 눈 단추 · H 누르고 있기가 두 Tree를 함께. As-is는 숨은 줄을 실은 As-is를 받고, To-be는 펼친 글이 두 언어 줄을 받는다
  const hiddenView = useHiddenView(asisEdit);
  // 호버 연결이 듣는 판(.asg-board)
  const [board, setBoard] = useState<HTMLDivElement | null>(null);
  // 펼치기 · 접기의 아코디언 움직임(P3) - 접힘 · 줄 펼침을 바꾸는 곳은 모두 이것을 지난다
  const foldMotion = useTreeFoldMotion(board);
  const phrases = useLoaded((signal) => listJustificationPhrases(signal), String(phrasesVersion));
  const ownJustifications = useLoaded((signal) => listBundleJustifications(bundleId, signal), `${bundleId}:${justKey}`);

  const queue = useAssignQueue(bundleId, {
    readRevision,
    readEditId: asisEdit.readEditId,
    readWithHidden: asisEdit.readWithHidden,
    onAsis: (result, command) => handleAsisResult(result, command),
    readTobeEditId: asisEdit.readTobeEditId,
    onTobe: (result, command) => handleTobeResult(result, command),
    onWrite(write, command) {
      applyWrite(write);
      if (command.type === "exact_send") setBatchResult(readBatchResult(write));
      if (command.type === "justification_replace") setJustResult({ rows: countReplacedRows(write), revision: write.revision });
      // 사유를 실어 보냈으면 목록이 바뀌었다 - 다른 묶음의 사유 칸에 바로 보이게 다시 읽는다(바꾸기도 새 글을 목록에 적는다)
      if (command.type === "justification_replace" || (command.type === "save" && command.ops.some((op) => op.op !== "clear" && op.justification_extra))) setPhrasesVersion((version) => version + 1);
    },
    async onConflict() {
      await reload();
      showToast(t("assign.reloaded"), "info");
    },
    async onRefused(error, command) {
      // 새 섹션 번호를 받지 않았으면 알림 대신 번호 창을 까닭과 함께 다시 연다(줄의 다른 명령은 그대로 이어 간다)
      if (tobeEdit.handleRefused(error, command)) return;
      showToast(humanizeApiError(error, t), "error");
      // 그 글을 가진 행이 그새 없어졌다(404 justification_not_found) - revision이 그대로일 수 있어 사유 목록은 따로 다시 받는다
      if (command.type === "justification_replace") setJustVersion((version) => version + 1);
      // 되돌리기 거절 · 지워진 대상처럼 화면이 낡았을 수 있는 거절(409 · 404, 낡은 To-be 섹션으로 보낸 422)은 다시 읽어 맞춘다. 줄이 이 읽기를 기다린다 -
      // 기다리지 않으면 뒤 명령의 응답을 넣은 다음에 이 읽기(그 저장 앞의 값)가 도착해 방금 보낸 칩을 미배정으로 덮는다
      if (error instanceof ApiError && (error.status === 409 || error.status === 404 || (error.status === 422 && STALE_TARGET_CODES.has(error.rule?.code ?? "")))) await reload();
    },
  });

  const entries = useMemo(() => listGroupEntries(asis), [asis]);
  const entryById = useMemo(() => new Map(entries.map((entry) => [entry.group.id, entry])), [entries]);
  const asisShape = useMemo(() => buildAsisTreeShape(asis), [asis]);
  const nodeIndex = useMemo(() => buildNodeIndex(tobe), [tobe]);
  // 고른 섹션이 받은 나무에 없으면(합쳐 숨김 · 새 섹션 되돌리기 · 남의 고침) 비운다 - Enter가 없는 섹션으로 보내 422를 되풀이하지 않게
  if (rawPickedNodeId !== null && !nodeIndex.has(rawPickedNodeId)) setPickedNodeId(null);
  const tobeDocumentIds = useMemo(() => (tobeFilter.length === 0 ? null : new Set(tobeFilter.map(Number))), [tobeFilter]);
  // 찾기 줄 하나(D14)와 거름 보기(D15) - 띠의 상태 거름 · 찾는 글이 두 Tree의 줄 계획에 걸린다(lib/use-tree-search.ts)
  // To-be 찾기는 섹션의 줄 글까지(사용자 요청 2026-12-06) - 줄은 To-be에 찾기가 걸릴 때 한 번 받고, 문서 · 구조 고침이 바뀌면 다시 받는다
  const tobeLinesKey = `${bundleId}|${tobe.map((document) => `${document.id}:${document.last_edit?.id ?? 0}`).join(",")}`;
  const search = useTreeSearch({ entries, states: view.groups, rows: view.rows, filter, tobe, nodeIndex, tobeDocumentIds, loadTobeLines: (signal) => getBundleTobeLines(bundleId, signal), tobeLinesKey });
  const { asisMatches, asisHits, openedAsisGaps } = search;
  // 찾기로 숨긴 고름은 없는 것(사용자 요청 2026-12-06, assign-model.readFoundPick - 선 띠의 찾기 거름과 같은 집합 tobeHitIds). 고름 칠 · Send 탭의 Selected section ·
  // Enter · Also · 단추 켜짐 · 선이 모두 이 값을 읽는다. 고름 값은 남아 찾기를 지우면 돌아온다
  const pickedNodeId = readFoundPick(rawPickedNodeId, search.tobeHitIds, pickedView === search.viewKey);
  // 찾기 결과 없음(tree-search.isSearchEmpty) - 그 Tree 칸에 찾는 글과 빈 상태(한쪽만 없으면 그쪽만)
  const asisNoResult = isSearchEmpty(search.asisQuery, asisMatches?.size) ? search.text : null;
  const tobeNoResult = isSearchEmpty(search.tobeQuery, search.tobeCount?.matches, search.isTobeLinesPending) ? search.text : null;
  // 접힌 곳 안이어도 커서 묶음은 남긴다 - 글쇠 이동의 차례도 이 계획을 따른다(접힌 묶음은 건너뛴다). 거를 때는 거름 보기의 보이는 묶음 차례
  const asisPlan = useMemo(
    () => planAsisRows(entries, asisShape, { groups: foldedGroups, documents: foldedAsisDocuments }, rawPick.cursor, asisMatches === null ? undefined : { matches: asisMatches, openedGaps: openedAsisGaps, hits: asisHits }),
    [entries, asisShape, foldedGroups, foldedAsisDocuments, rawPick.cursor, asisMatches, openedAsisGaps, asisHits],
  );
  const order = asisPlan.order;
  const filteredOrder = search.asisMatchOrder;
  const noJustificationGroups = useMemo(() => listNoJustificationGroups(view.groups.values(), view.rows), [view.groups, view.rows]);
  const unsettled = queue.unsettled;
  const queueState = queue.state;
  const pending = useMemo(() => listPendingPicks([queueState.running, queueState.halted?.command ?? null, ...queueState.waiting].flatMap((command) => (command ? [command.payload] : []))), [queueState]);
  const progress = useMemo(() => countProgress(view.groups.values()), [view.groups]);
  const changes = useMemo(() => countChangedRows(view.rows.values()), [view.rows]);
  const filterCounts = useMemo(() => countStateFilters(entries, view.groups, view.rows), [entries, view.groups, view.rows]);
  const documentProgress = useMemo(() => countDocumentProgress(view.groups.values()), [view.groups]);
  const nodeCounts = useMemo(() => countGroupsByNode(view.groups.values()), [view.groups]);
  const { tobeQueryText, openedTobeGaps, tobeLines: tobeSearchLines } = search;
  // 찾는 동안 남은 고름(readFoundPick을 지난 것 - 지금 보기에서 누른 위 마디 · 펼친 틈의 섹션)은 맞지 않아도 남는다 - 찾지 않을 때는 섹션을 골라도 줄을 다시 짓지 않는다
  const tobeKeep = tobeQueryText === "" ? null : pickedNodeId;
  const tobeRows = useMemo(
    () => buildTobeRows(tobe, nodeIndex, { documentIds: tobeDocumentIds, query: tobeQueryText, closedDocuments, foldedNodes, keep: tobeKeep, openedGaps: openedTobeGaps, lines: tobeSearchLines }),
    [tobe, nodeIndex, tobeDocumentIds, tobeQueryText, closedDocuments, foldedNodes, tobeKeep, openedTobeGaps, tobeSearchLines],
  );

  // 거름이 가린 묶음은 고름에서 빠진다 - 상태를 고쳐 쓰지 않고 그릴 때 거른다
  const pick = keepVisiblePick(rawPick, order);
  const sources = listPickSources(pick);
  // 보낸 뒤 넘어가기(사용자 요청 2026-12-06) - 확정 표시를 잠깐 보인 뒤 다음 미배정으로. 그 사이 고름이 바뀌었으면(누르기 · 찾기 · J/K) 넘어가지 않는다
  const advanceMotion = useAdvanceMotion<AdvancePlan, PickState>((plan) => (isAdvanceLive(plan, rawPick) ? goNextUnassigned(plan.from, plan.justSent, true) : null));
  const advancePlan = advanceMotion.pending;
  const isDwelling = isAdvanceLive(advancePlan, rawPick);
  const confirmedGroups = useMemo(() => (advancePlan === null ? NO_IDS : new Set(advancePlan.groupIds)), [advancePlan]);
  // Send 탭의 머리는 고른 것 가운데 첫 묶음이다(여럿을 골랐으면 그 수를 함께 보인다)
  const headEntry = pick.cursor === null ? undefined : entryById.get(pick.groups[0] ?? pick.cursor);
  // 추천은 고른 것 가운데 첫 묶음의 것 - 그 묶음이 든 100개 덩이를 한 번에 묻는다(덩이 안에서 움직이면 다시 묻지 않는다)
  // 사람이 이미 보낸 묶음(배정됐거나 보내는 중) - AI 순위가 도착해도 그 후보는 바꿔 그리지 않는다(N12-R11). 렌더 중에 불린다
  const isSent = (groupId: number) => (view.groups.get(groupId)?.state ?? "unassigned") !== "unassigned" || listPendingGroupIds(unsettled).has(groupId);
  // 저장된 대상이 있는 묶음은 추천을 저절로 받지 않는다 - Get suggestions를 누르면 그 묶음만 덩이에 넣어 받는다(사용자 요청 2026-12-06, 판정 suggest-model.isSuggestAuto).
  // 누른 묶음은 머리 묶음이 바뀌면 그리는 중에 맞춘다(readSuggestAsked - 머무는 동안 남고, 다른 묶음에 가면 풀린다)
  const headGroupId = headEntry?.group.id ?? null;
  const isAutoSuggest = (groupId: number) => isSuggestAuto(view.groups.get(groupId)?.state);
  const isHeadAuto = headGroupId !== null && isAutoSuggest(headGroupId);
  const nextAsked = readSuggestAsked(suggestAsked, headGroupId, isHeadAuto);
  if (nextAsked !== suggestAsked) setSuggestAsked(nextAsked);
  const isSuggestOn = isSuggestShown(nextAsked, headGroupId, isHeadAuto);
  const suggestRevision = isDwelling && advancePlan !== null ? advancePlan.revision : view.revision;
  const recommendations = useRecommendations(bundleId, filterSuggestPage(pickRecommendPage(order, headGroupId), isAutoSuggest, nextAsked), tobeFilter, suggestRevision, {
    focusGroupId: headGroupId,
    isSent,
  });
  // 추천을 보이지 않는 묶음(눌러야 받는 보낸 묶음)에서는 덩이를 다시 받는 중이어도 기다리지 않는다 - 나무에서 고른 섹션은 그대로 보낸다
  const suggestLoading = isSuggestOn && recommendations.isLoading;
  // 고른 묶음의 AI 순위를 기다리는 동안(P4)은 글 추천을 보이지 않는다 - 목록 · 가리킴 · 선 · 숫자 글쇠 모두 후보가 없는 것처럼 두고, 보내기(Enter · Ctrl+Enter ·
  // Assign · Also)는 아래 assign()과 단추가 막는다. 기다림이 AI_RANK_WAIT_MS를 넘으면(이 묶음에서) 글 추천으로 떨어진다
  const aiWaitInput = {
    aiState: recommendations.aiState,
    isGroupPending: headGroupId !== null && recommendations.aiPendingGroups.has(headGroupId),
    isSent: headGroupId !== null && isSent(headGroupId),
    failed: recommendations.failed,
  };
  const isAiWaitTimedOut = useDelayedFlag(isAiRankWaiting({ ...aiWaitInput, isTimedOut: false }), AI_RANK_WAIT_MS, String(headGroupId));
  const isAiWaiting = isAiRankWaiting({ ...aiWaitInput, isTimedOut: isAiWaitTimedOut });
  const candidates = (headGroupId === null || isAiWaiting || !isSuggestOn ? undefined : recommendations.byGroup.get(headGroupId)) ?? NO_CANDIDATES;
  // 나무에서 고른 섹션이 지금 고름의 것인가 - Shift로 넓혀 커서가 옮겨 가도 고를 때의 묶음이 고름 안에 있으면 그렇다
  const pickedForSubject = isPickedForSubject(pick, pickedFor);
  // 추천 가리킴(lib/suggest-model.ts) - 고른 대상(묶음 · 줄들)이 바뀌면 지난 가리킴을 버린다(그리는 중에 맞춘다 - K로 돌아와도 남지 않는다)
  const subjectKey = readSubjectKey(sources);
  if (armed !== null && (pick.cursor !== armed.groupId || pick.groups.length !== 1 || pick.lines.length > 0)) setArmed(null);
  if (pointer !== null && pointer.subject !== subjectKey) setPointer(null);
  // As-is를 다른 묶음으로 고르면 나무에서 고른 To-be 섹션을 푼다(사용자 요청 2026-12-07). 고른 때의 묶음이 고름 안에 남으면(Shift+J로 넓힘 · 그 묶음의 줄) 그대로 - Enter가 그 섹션으로 보낸다.
  // Preview가 To-be만 보는 중이면 남긴다(To-be 원본을 보며 As-is를 고르는 중이다). 고름이 바뀐 그림에서만 본다 - 보기를 바꾼다고 풀리지 않게
  if (subjectKey !== seenSubject) {
    setSeenSubject(subjectKey);
    if (rawPickedNodeId !== null && !pickedForSubject && !(preview.isShown && preview.mode === "tobe")) setPickedNodeId(null);
  }
  const armedIndex = findPointedIndex(pointer, subjectKey, candidates);
  const pointedCandidate = armedIndex === null ? undefined : candidates[armedIndex];
  const shownPointer = readShownPointer(pointer, subjectKey, candidates, pickedForSubject);
  // To-be Tree가 따로 칠하는 가리킨 섹션(처음엔 Enter가 갈 1) - 나무에서 사람이 고른 섹션(pickedNodeId)과 섞지 않는다. U3의 선 · 흐림도 이 값을 읽는다
  const pointedNodeId = shownPointer === null ? null : (candidates[shownPointer]?.node_id ?? null);
  // Enter가 지금 보낼 섹션 - 보내기(assign)와 두 Tree 사이의 흐르는 Enter 선이 같은 판정 하나를 읽는다(사용자 요청 2026-12-06)
  const enterTarget = pickEnterTarget({ pointed: pointedCandidate, isAiWaiting, candidates, isLoading: suggestLoading, pickedNodeId, pickedForSubject });
  // 두 Tree 사이의 선과 To-be 흐림(D11 · D13) - 커서 묶음의 서버 풀이와 그 묶음의 추천으로 무엇을 잇고 밝힐지 정한다(lib/link-lines.ts)
  const isTobeSearching = search.tobeQuery !== null;
  const tobeShown = useMemo(() => buildTobeShown(tobeRows, isTobeSearching), [tobeRows, isTobeSearching]);
  const cursorGroup = pick.cursor === null ? undefined : entryById.get(pick.cursor)?.group;
  const cursorGroupId = cursorGroup?.id ?? null;
  const cursorKey = cursorGroup?.key ?? "";
  const cursorState = cursorGroupId === null ? undefined : view.groups.get(cursorGroupId);
  // 추천은 Send 탭 머리 묶음의 것 - 커서 묶음이 그 묶음일 때만 잇는다
  const cursorCandidates = cursorGroupId !== null && headEntry?.group.id === cursorGroupId ? candidates : NO_CANDIDATES;
  const isSearching = search.query !== null;
  // 내용을 펼친 묶음에서는 자기 대상을 가진 줄에서 선이 나간다(P8 link-lines.listSentOrigins)
  const links = useTobeLinks({ cursorGroupId, cursorKey, state: cursorState, candidates: cursorCandidates, pickedNodeId, enterNodeId: enterTarget?.nodeId ?? null, enterLines: pick.lines, index: nodeIndex, shown: tobeShown, isSearching, openGroups });
  // 고른 줄이 하위 항목이면 그 조상 줄에 한 단계 낮은 선택 톤(P5) - As-is는 커서 묶음(그 안 줄을 골랐으면 커서 묶음 자신도 - P8), To-be는 나무에서 고른 마디.
  // 판정은 tree-model.listSelectedAncestors · listAsisSelectedAncestors 하나(깊이만큼 위로 걷는 값싼 계산 - 행은 참거짓만 받아 바뀐 줄만 다시 그린다)
  const asisAncestors = listAsisSelectedAncestors(cursorGroupId, pick.lines, (id) => asisShape.parentOf.get(id));
  const tobeAncestors = listSelectedAncestors(pickedNodeId, (id) => nodeIndex.get(id)?.node.parent_id);
  const readHoverEnds = (groupId: number | null) => listHoverEnds(groupId, links, groupId === null ? undefined : view.groups.get(groupId), nodeIndex, tobeShown, openGroups);
  const jumpBasis = formatJumpBasis(pick, pickedNodeId, pointedNodeId);
  const originalSubject = preview.isMounted ? applyAsisJump(readOriginalPick(pick, entryById), pickActiveJump(jump, "asis", jumpBasis), asis) : null;

  /** 글쇠로 연 탭 · 도움말은 접힌 칸에서 보이지 않는다 - 칸을 편다 */
  function unfoldRight() {
    if (readAssignLayout().rightFolded) setRightFolded(false);
  }

  /** 보낼 섹션이 없다 - 알린다(두 Tree는 어느 폭에서도 가려지지 않는다) */
  function askForNode() {
    showToast(t("assign.needNode"), "info");
  }

  useScrollIntoView(scrollTo);
  useScrollIntoView(tobeScrollTo);
  // 보내지 못해 멈춘 쓰기가 있으면 떠나기 전에 묻는다 - 떠나면 그 쓰기는 사라진다
  useLeaveGuard(queueState.halted !== null, setLeaveHref);

  const readGroupParent = (groupId: number) => asisShape.parentOf.get(groupId);
  const readNodeParent = (nodeId: number) => nodeIndex.get(nodeId)?.node.parent_id ?? undefined;

  /** 고른 묶음 아래 접힌 묶음을 끝까지 편다(P3) - 바뀌는 것이 있을 때만, 글쇠를 꾹 누르는 동안은 움직임 없이. 사람이 접은 묶음도 다시 고르면 편다 */
  function unfoldUnderGroup(groupId: number, animate: boolean) {
    if (unfoldSubtree(foldedGroups, groupId, readGroupParent) === foldedGroups) return;
    const change = () => setFoldedGroups((prev) => unfoldSubtree(prev, groupId, readGroupParent));
    if (animate) foldMotion.open(change);
    else change();
  }

  /** 고른 마디 아래 접힌 마디를 끝까지 편다(P3) - 찾는 동안은 접힘을 듣지 않아 화면은 그대로이고, 찾기를 지우면 펼쳐져 있다 */
  function unfoldUnderNode(nodeId: number) {
    if (unfoldSubtree(foldedNodes, nodeId, readNodeParent) === foldedNodes) return;
    foldMotion.open(() => setFoldedNodes((prev) => unfoldSubtree(prev, nodeId, readNodeParent)));
  }

  /** 접기 · 펴기(Tree 줄 · 문서 머리의 쉐브론) - 접을 때는 아래 줄이 닫힌 뒤에 상태가 바뀐다. keep - 접힌 곳 안이어도 남는 줄(As-is 커서 묶음, planAsisRows keep) */
  function setFolded(folded: ReadonlySet<number>, update: Dispatch<SetStateAction<ReadonlySet<number>>>, id: number, isFolding: boolean, rowSelector: string, keep?: string) {
    if (folded.has(id) === isFolding) return;
    if (isFolding) foldMotion.close(rowSelector, "subtree", () => update((prev) => addId(prev, id)), keep);
    else foldMotion.open(() => update((prev) => removeIds(prev, [id])));
  }

  /** 줄 펼침(As-is 묶음의 줄 · To-be 섹션의 글) - 점 · → · ← */
  function setLinesOpen(kind: "group" | "node", id: number, isOpening: boolean) {
    const state = kind === "group" ? asisLines : tobeLines;
    const update = kind === "group" ? setAsisLines : setTobeLines;
    if (isOpening) {
      if (state.manual.has(id)) return;
      // 저절로 연 줄이면 이미 보인다 - 사람의 것으로만 바꾼다(남고, 앞 줄만 보이던 글이 모두 보인다)
      if (isLinesOpen(state, id)) update((prev) => openLinesByPerson(prev, id));
      else foldMotion.open(() => update((prev) => openLinesByPerson(prev, id)));
      return;
    }
    if (!isLinesOpen(state, id)) return;
    foldMotion.close(`[data-testid="assign-${kind}-${id}"]`, "block", () => update((prev) => closeLinesByPerson(prev, id)));
  }

  /** 그 줄에 펼칠 내용이 있는가 - 모르는 줄(손질 중 사라짐)은 있다고 본다 */
  function readHasLinesBelow(kind: "group" | "node", id: number): boolean {
    if (kind === "group") {
      const entry = entryById.get(id);
      return entry === undefined || hasGroupLinesBelow(entry.group, entry.document.tables);
    }
    const node = nodeIndex.get(id)?.node;
    return node === undefined || hasNodeLinesBelow(node);
  }

  /** 고른 줄의 내용을 저절로 연다(P3 드릴인) - Tree마다 하나, 앞서 저절로 연 줄은 닫힌다. 사람이 연 줄은 건드리지 않는다 */
  function autoOpenLines(kind: "group" | "node", id: number, animate: boolean) {
    const state = kind === "group" ? asisLines : tobeLines;
    const update = kind === "group" ? setAsisLines : setTobeLines;
    // 펼칠 내용이 없는 줄은 열지 않는다 - 고른 줄은 그림자로 떠 보인다(data-leaf, 사용자 요청 2026-12-07)
    const hasBelow = readHasLinesBelow(kind, id);
    const next = pickAutoOpen(state, id, hasBelow);
    if (next === state) return;
    const open = () => update((prev) => pickAutoOpen(prev, id, hasBelow));
    if (animate && next.auto !== null) foldMotion.open(open);
    else open();
    // 앞서 저절로 연 줄은 닫히는 움직임 동안 남았다가 빠진다 - 연 것을 먼저 줄 세워야 움직임이 없을 때 남은 것이 바로 빠진다
    const closing = next.closing;
    if (closing === null || closing === state.closing) return;
    const settle = () => update((prev) => settleClosing(prev, closing));
    if (animate) foldMotion.close(`[data-testid="assign-${kind}-${closing}"]`, "block", settle);
    else settle();
  }

  /** 그 묶음으로 간다 - 접힌 윗묶음 · 문서 안이면 펼쳐 보이게 하고(커서 묶음은 접힌 곳 안이어도 남지만 어디인지 보이게), 그 아래도 끝까지 편다(P3). 새 고름을 돌려준다 */
  function moveTo(groupId: number, smooth = false): PickState {
    const entry = entryById.get(groupId);
    if (entry !== undefined) {
      const folds = revealInFolds({ groups: foldedGroups, documents: foldedAsisDocuments }, asisShape, groupId, entry.document.id);
      const groups = unfoldSubtree(folds.groups, groupId, readGroupParent);
      if (groups !== foldedGroups || folds.documents !== foldedAsisDocuments) {
        foldMotion.open(() => {
          setFoldedGroups(groups);
          setFoldedAsisDocuments(folds.documents);
        });
      }
    }
    autoOpenLines("group", groupId, true);
    const next = pickGroup(groupId);
    setPick(next);
    setScrollTo(scrollToGroup(groupId, smooth));
    return next;
  }

  // 호버 연결(D24) - 짚은 것과 이어진 곳. 원본 종이의 문단을 누르면 커서가 그 묶음으로(hv6)
  const hover = useHoverLinks({ root: board, groups: view.groups, entries, nodeIndex, tobeShown, onPaperPick: moveTo });

  // 행(memo)에 내려가는 처리기는 늘 같은 함수다 - 커서를 옮길 때 바뀐 행만 다시 그린다
  // 줄 누르기의 기억(사용자 요청 2026-12-07) - 그리지 않는 값이라 ref다. 두 번 누르기의 첫 누르기 때 그 줄이 이미 골라져 있었는가,
  // 고른 묶음 · 섹션을 다시 눌러 여닫은 것(두 번 누르기로 Preview를 열면 첫 누르기의 여닫기를 되돌린다)
  const lineWasPicked = useRef(false);
  const reclickFold = useRef<{ kind: "group" | "node"; id: number; wasOpen: boolean } | null>(null);

  /** 고른 줄을 다시 눌렀다 - 펼칠 내용이 있으면 여닫고, 두 번 누르기의 둘째 누르기는 건너뛴다(첫 누르기가 이미 했다) */
  function toggleOnReclick(kind: "group" | "node", id: number, count: number | undefined) {
    if (!isFirstPress(count) || !readHasLinesBelow(kind, id)) return;
    const wasOpen = (kind === "group" ? openGroups : openNodes).has(id);
    reclickFold.current = { kind, id, wasOpen };
    setLinesOpen(kind, id, !wasOpen);
  }

  /**
   * 줄을 겨눴다 - 누른 줄이 한 번 부드럽게 반짝이고 이어 잡힌 묶음 줄이 반짝인다(사용자 요청 2026-12-07 - 아래를 눌렀는데 위가 잡혀 누르기가 틀린 것처럼 보였다).
   * CSS 애니메이션(data-flash, styles/assign.css)을 누르기 처리 안에서 다시 걸고 끝나면 뗀다 - 이펙트 · 타이머가 없다
   */
  function flashArmedLine(groupId: number, lineId: number) {
    for (const selector of [`[data-testid="assign-line-${lineId}"]`, `[data-testid="assign-group-${groupId}"]`]) {
      const element = document.querySelector<HTMLElement>(selector);
      if (element === null) continue;
      element.removeAttribute("data-flash");
      void element.offsetWidth; // 다시 걸기 - 지운 뒤 한 번 재야 같은 애니메이션이 처음부터 돈다
      element.setAttribute("data-flash", "");
      // 안쪽 글("한 번 더" 안내)의 animationend도 거품으로 올라온다 - 이 줄 자신의 반짝임이 끝날 때만 뗀다
      const handleEnd = (event: AnimationEvent) => {
        if (event.target !== element) return;
        element.removeAttribute("data-flash");
        element.removeEventListener("animationend", handleEnd);
      };
      element.addEventListener("animationend", handleEnd);
    }
  }

  const handleGroupClick = useLatestCallback((groupId: number, mods: ClickMods) => {
    advanceMotion.cancel();
    setRepeating(false);
    setArmed(null);
    // 고른 묶음 하나를 그냥 다시 누르면 줄 펼침을 여닫는다(사용자 요청 2026-12-07)
    if (isGroupReclick(pick, groupId, mods)) {
      // → · ←도 다시 이 묶음의 것 - 마지막으로 누른 Tree가 As-is다
      setNodeKeysPick(null);
      toggleOnReclick("group", groupId, mods.count);
      return;
    }
    reclickFold.current = null;
    // 그냥 누르기만 아래를 편다 - Shift · Ctrl은 고름을 넓히는 중이라 줄 차례를 바꾸지 않는다
    if (!mods.shift && !mods.ctrl) {
      unfoldUnderGroup(groupId, true);
      autoOpenLines("group", groupId, true);
    }
    setPick((prev) => clickGroup(prev, order, groupId, mods));
  });
  // 묶음 안 줄 - 두 번 눌러야 그 줄만 따로 고른다(lib/assign-model readLineClick): 첫 누르기는 묶음을 고르고 그 줄을 겨눈다(반짝임 · 겨눈 줄 표시).
  // 그 묶음에서 줄을 골라 둔 동안은 같은 묶음의 다른 줄이 한 번에 고른다
  const handleLineClick = useLatestCallback((groupId: number, lineId: number, mods: ClickMods, how: LineClickHow) => {
    const entry = entryById.get(groupId);
    const lineOrder = entry === undefined ? [] : listPickableLines(entry.group);
    advanceMotion.cancel();
    setRepeating(false);
    reclickFold.current = null;
    const isPicked = pick.lines.includes(lineId);
    if (isFirstPress(mods.count)) lineWasPicked.current = isPicked;
    // 하위 문단 모드 - 이 묶음에서 줄을 골라 둔 동안은 같은 묶음의 다른 줄로 한 번에 옮긴다(사용자 요청 2026-12-08, 다른 묶음의 줄은 두 번)
    const inLineMode = pick.cursor === groupId && pick.lines.length > 0;
    if (how.isDirect || readLineClick(armed?.lineId ?? null, lineId, isPicked, mods, inLineMode) === "pick") {
      setArmed(null);
      setPick((prev) => clickLine(prev, groupId, lineOrder, lineId, mods));
      return;
    }
    setArmed({ groupId, lineId });
    if (pick.cursor !== groupId) {
      unfoldUnderGroup(groupId, true);
      autoOpenLines("group", groupId, true);
    }
    setPick((prev) => armLineGroup(prev, groupId));
    flashArmedLine(groupId, lineId);
  });
  const handleToggleGroup = useLatestCallback((groupId: number) => setLinesOpen("group", groupId, !openGroups.has(groupId)));
  const handleToggleNode = useLatestCallback((nodeId: number) => setLinesOpen("node", nodeId, !openNodes.has(nodeId)));
  // 저절로 연 줄의 "+ n more" - 사람이 연 것으로 바꿔 모두 보인다
  const handleShowAllGroupLines = useLatestCallback((groupId: number) => setLinesOpen("group", groupId, true));
  const handleShowAllNodeLines = useLatestCallback((nodeId: number) => setLinesOpen("node", nodeId, true));
  const handleToggleDocument = useLatestCallback((documentId: number) =>
    setFolded(closedDocuments, setClosedDocuments, documentId, !closedDocuments.has(documentId), `[data-testid="assign-tobe-doc-${documentId}"]`),
  );
  const handleFoldGroup = useLatestCallback((groupId: number) => setFolded(foldedGroups, setFoldedGroups, groupId, !foldedGroups.has(groupId), `[data-testid="assign-group-${groupId}"]`, ASIS_KEPT_ROW));
  const handleFoldAsisDocument = useLatestCallback((documentId: number) =>
    setFolded(foldedAsisDocuments, setFoldedAsisDocuments, documentId, !foldedAsisDocuments.has(documentId), `[data-testid="assign-doc-${documentId}"]`, ASIS_KEPT_ROW),
  );
  const handleFoldNode = useLatestCallback((nodeId: number) => setFolded(foldedNodes, setFoldedNodes, nodeId, !foldedNodes.has(nodeId), `[data-testid="assign-node-${nodeId}"]`));

  /** 보낸다 - 화면은 응답을 기다리지 않는다(칩은 줄 선 명령에서, 커서는 여기서 바로) */
  function send(to: readonly SourceRef[], targets: readonly TargetInput[], mode: "set" | "add", origin: MappingOrigin = "human"): boolean {
    if (!canWrite) return false;
    if (to.length === 0) {
      showToast(t("assign.needSource"), "info");
      return false;
    }
    queue.enqueue(buildSendCommand({ sources: to, targets, mode, justificationExtra: extraDraft, origin }));
    if (extraDraft !== "") setExtraDraft("");
    return true;
  }

  function enqueue(command: AssignCommand) {
    if (canWrite) queue.enqueue(command);
  }

  const edit = useAsisEdit({ bundleId, outputLang: bundle?.output_lang === "ko" ? "ko" : "en", pick, nodeIndex, isBusy: unsettled.length > 0, enqueue, readRevision, reload });
  const handleBreak = useLatestCallback(edit.openBreak);
  const tobeEdit = useTobeEdit({ nodeIndex, lang: bundle?.output_lang === "ko" ? "ko" : "en", enqueue });

  /** To-be 구조 고침 · 되돌리기의 응답 - 그 문서의 나무를 갈아 끼우고 매핑을 다시 읽은 뒤(줄이 기다린다, 추천은 새 revision으로 다시 묻는다) 확인 창 · 알림을 띄운다 */
  async function handleTobeResult(result: TobeEditResult, command: AssignCommand) {
    if (result.applied && result.changed && result.document !== null) {
      forgetTobePlaces(result.document.id);
      await asisEdit.applyTobeEdit(result);
    }
    tobeEdit.handleResult(result, command);
  }

  /** As-is 손질 · 손질 되돌리기의 응답 - 그 문서를 갈아 끼우고 매핑을 다시 읽은 뒤(줄이 기다린다) 확인 창 · 알림을 띄운다 */
  async function handleAsisResult(result: AsisEditResult, command: AssignCommand) {
    if (result.applied && result.changed) {
      await asisEdit.applyAsisEdit(result);
      // 줄이 나뉘고 붙으면 고른 줄이 사라질 수 있다 - 줄 고름을 비운다(묶음 고름은 그릴 때 거른다)
      setPick((prev) => (prev.lines.length === 0 ? prev : { ...prev, lines: [], lineAnchor: null }));
    }
    edit.handleResult(result, command);
  }

  /** 띠의 번호 튐 알림 - 번호 튐 거름을 켜고(칩을 누른 것과 같다) 커서를 첫 번호 튐 묶음으로(P6). 찾는 글은 지운다 - 번호 튐이 모두 보이게. 견주기 창은 줄의 ⚠가 연다 */
  function openFirstBreak() {
    const group = findFirstBreakGroup(asis);
    if (group === undefined || !entryById.has(group.id)) return;
    setFilter("breaks");
    search.setText("");
    moveTo(group.id);
  }

  /** 다음 미배정 묶음으로 - 마지막으로 받은 상태로 고르고, 방금 보낸 것(응답 전)은 건너뛴다. 옮겼으면 새 고름, 없으면 null */
  function goNextUnassigned(from: number | null, justSent: readonly SourceRef[] = [], smooth = false): PickState | null {
    const skip = listPendingGroupIds(unsettled);
    for (const source of justSent) if (source.kind === "group") skip.add(source.id);
    // 거름만 지난 차례에서 찾는다 - 접힌 묶음 · 문서 안의 미배정도 건너뛰지 않는다(moveTo가 펼친다)
    const next = findNextUnassigned(filteredOrder, view.groups, from, skip);
    if (next !== null) return moveTo(next, smooth);
    showToast(t("assign.noUnassigned"), "info");
    return null;
  }

  /**
   * 보낸다 - chosen(가리킨 추천 카드 - 기본은 사람이 가리킨 카드)이 있으면 그 추천으로(Also도). 없으면 지금 고름에서 나무로 고른 섹션, 그다음 첫 추천, 그다음 전에 고른 섹션
   * (pickEnterTarget - Enter 선과 같은 판정). 추천을 다시 받는 중이면 추천으로는 보내지 않는다(보이는 후보가 낡았을 수 있다). 또 보내기는 늘 고른 섹션이다.
   * advance면 확정 표시로 잠깐 머문 뒤 다음 미배정으로 간다(글쇠로 보냈을 때 - lib/advance-motion.ts)
   */
  function assign(mode: "set" | "add", advance: boolean, chosen: RecommendCandidate | undefined = pointedCandidate) {
    if (chosen !== undefined && suggestLoading) return;
    const target =
      mode === "set"
        ? pickEnterTarget({ pointed: chosen, isAiWaiting, candidates, isLoading: suggestLoading, pickedNodeId, pickedForSubject })
        : chosen !== undefined
          ? { nodeId: chosen.node_id, origin: getCandidateOrigin(chosen) }
          : pickAlsoTarget(pickedNodeId, pickedForSubject);
    if (target === null) {
      // 추천을 받는 중이면 말없이 둔다 - 곧 후보가 오거나 나무에서 고를 수 있다. AI 순위를 기다리는 동안도 같다(고른 섹션이 없는 Enter는 막힌다 - P4)
      if (!suggestLoading && !isAiWaiting) askForNode();
      return;
    }
    if (!send(sources, [{ kind: "node", node_id: target.nodeId }], mode, target.origin)) return;
    // 보냈으면 가리킴을 푼다 - 같은 고름에 머물러도 다음 첫 누르기는 다시 가리킨다(남은 가리킴에 한 번 눌러 보내지거나, Also 뒤 숫자가 바로 바꾸어 보내지 않게)
    setPointer(null);
    // 줄을 보냈으면 그 묶음에 머문다 - 남은 줄을 이어 본다(readAdvanceDwell이 null)
    const dwellMs = readAdvanceDwell({ advance, nLines: pick.lines.length, isReduced: isReducedMotion() });
    if (dwellMs === null) return;
    const groupIds = sources.flatMap((source) => (source.kind === "group" ? [source.id] : []));
    advanceMotion.start({ pick: rawPick, groupIds, nodeId: target.nodeId, from: pick.groups.at(-1) ?? pick.cursor, justSent: sources, dwellMs, revision: view.revision }, dwellMs);
  }

  /** 추천 카드를 가리킨다 - 사람이 가리켰을 때만 To-be Tree가 그 섹션을 보이게 한다(revealInTobe - 윗마디 · 닫힌 문서 · 섹션 내용 줄 · 굴림 · 포커스). 사람이 고른 섹션(pickedNodeId)은 건드리지 않는다.
   * 찾기로 걸러진 동안 그 섹션이 숨어 있으면 펼치지 않는다(P20/P21 - 걸러진 Tree는 접힘을 듣지 않고 숨은 섹션을 끌어오지 않는다) */
  function pointAt(next: SuggestPointer) {
    setPointer(next);
    if (search.tobeHitIds !== null && !search.tobeHitIds.has(next.nodeId)) return;
    revealInTobe(next.nodeId);
  }

  /** To-be Tree에서 그 섹션이 보이게 - 닫힌 문서 · 접힌 윗마디 펼침, 내용 줄 펼침, 굴림, To-be 포커스를 그 섹션으로(Batch 줄 · 추천 카드가 같이 쓴다).
   * 굴림은 머리를 판 가운데 조금 위에 두어 펼친 내용이 보이게(사용자 요청 2026-12-06 - 판 끝에 겨우 걸리면 아래 아코디언이 보이지 않았다, lib/link-lines.ts planRevealScroll) */
  function revealInTobe(nodeId: number) {
    const shown = revealTobeNode(nodeId, nodeIndex, closedDocuments, foldedNodes);
    setClosedDocuments(shown.closedDocuments);
    setFoldedNodes(shown.foldedNodes);
    // 묶음(G1)은 품은 섹션의 글 안에 있다 - 그 섹션을 열고 그리로 굴린다
    const rowId = readTextOwner(nodeId);
    autoOpenLines("node", rowId, true);
    setTobeFocus(nodeId);
    setTobeScrollTo({
      selector: `[data-testid="assign-node-${rowId}"]`,
      block: "reveal",
      content: `[data-testid="assign-node-${rowId}-lines"], [data-testid="assign-node-${rowId}-lines-loading"]`,
      pending: `[data-testid="assign-node-${rowId}-lines-loading"]`,
    });
  }

  /** 글을 열 나무 줄 - 묶음(G1)이면 품은 섹션(묶음 줄은 그 섹션 글 안에 낀다), 아니면 그 마디 */
  function readTextOwner(nodeId: number): number {
    return nodeIndex.get(nodeId)?.holder ?? nodeId;
  }

  /** 숫자 글쇠 - 첫 누르기는 가리키고, 가리킨 그 카드를 한 번 더 누르면 보내고 다음 미배정으로(D20). Preview 탭 · 접은 칸에서도 같다(보이지 않는 추천이 바로 가지 않게) */
  function pressCandidate(index: number) {
    const press = pressSuggestion(pointer, subjectKey, candidates, index, suggestLoading);
    if (press.action === "point") pointAt(press.pointer);
    else if (press.action === "send") assign("set", true, press.candidate);
  }

  const handleMenuAction = useLatestCallback((source: SourceRef, action: SourceAction) => {
    if (action === "clear") enqueue(buildClearCommand([source]));
    else if (action === "deleted" || action === "na") send([source], [{ kind: action }], "set");
    else if (pickedNodeId === null) askForNode();
    else send([source], [{ kind: "node", node_id: pickedNodeId }], action === "also" ? "add" : "set");
  });

  // To-be Tree의 섹션을 눌렀다 - 고른 섹션을 그냥 다시 누르면 글을 여닫는다(사용자 요청 2026-12-07), 아니면 고른다
  const handleNodeClick = useLatestCallback((nodeId: number, count: number) => {
    if (nodeId === rawPickedNodeId && !isDwelling) {
      // → · ←도 다시 이 섹션의 글 - 마지막으로 누른 Tree가 To-be다
      setNodeKeysPick(rawPick);
      toggleOnReclick("node", nodeId, count);
      return;
    }
    reclickFold.current = null;
    handlePickNode(nodeId);
  });

  const handlePickNode = useLatestCallback((nodeId: number) => {
    // 넘어가기를 기다리는 동안 고른 섹션은 다음 묶음의 것 - 바로 넘어간 뒤 그 묶음에 매인다(보낸 묶음에 매이면 다음 묶음의 Enter가 고른 섹션이 아니라 첫 추천으로 간다)
    const moved = isDwelling ? advanceMotion.finish() : null;
    setPointer(null);
    setPickedNodeId(nodeId);
    setPickedView(search.viewKey);
    setPickedFor(moved === null ? pick.cursor : moved.cursor);
    setNodeKeysPick(moved ?? rawPick);
    unfoldUnderNode(nodeId);
    // 묶음을 고르면 품은 섹션의 글을 연 채 둔다 - 묶음 줄 자체는 접힌 채(다시 누르기 · 점으로 편다)
    autoOpenLines("node", readTextOwner(nodeId), true);
  });

  // 바닥 시트 Match의 섹션을 눌렀다 - To-be Tree에서 그 마디가 보이게 펼치고 골라 그리로 굴린다
  const handleShowNode = useLatestCallback((nodeId: number) => {
    const shown = revealTobeNode(nodeId, nodeIndex, closedDocuments, foldedNodes);
    setClosedDocuments(shown.closedDocuments);
    setFoldedNodes(shown.foldedNodes);
    handlePickNode(nodeId);
    setScrollTo({ selector: `[data-testid="assign-node-${readTextOwner(nodeId)}"]`, block: "start" });
  });

  // Batch 탭 줄을 눌렀다(사용자 요청 2026-12-06) - As-is는 그 묶음으로 커서(내용이 저절로 열린다), To-be는 그 후보가 갈 섹션을 펼쳐(닫힌 문서 · 접힌 윗마디) 글을 열고 굴러 간다.
  // 고르지는 않는다 - 보내기는 Batch 단추로만, Enter가 그 섹션으로 가지 않는다(가정 - 고르려면 나무에서 누른다)
  const handleBatchPick = useLatestCallback((groupId: number, nodeId: number | null) => {
    moveTo(groupId);
    if (nodeId === null) return;
    revealInTobe(nodeId);
  });

  // 찾기 줄의 Enter · Shift+Enter · ↑↓ - 다음 · 앞 결과로 간다(As-is 묶음은 커서, To-be 섹션은 고른 섹션)
  function stepSearch(direction: 1 | -1) {
    const hit = search.step(direction);
    if (hit === null) return;
    if (hit.tree === "tobe") {
      handleShowNode(hit.id);
      // 줄 글로 걸린 섹션이면 첫 걸린 줄로 굴린다(사용자 요청 2026-12-06) - 걸린 줄은 섹션 줄 바로 아래에 펼쳐져 있다(lines-open planShownLines)
      const firstLine = search.tobeQuery === null ? undefined : findNodeLineHits(search.tobeLines?.get(hit.id), search.tobeQuery).revealed[0];
      if (firstLine !== undefined) setScrollTo({ selector: `[data-testid="assign-tobe-line-${firstLine}"]`, block: "nearest" });
      return;
    }
    moveTo(hit.id);
    // 줄 글로 걸린 묶음이면 첫 걸린 줄이 보이게 굴린다(사용자 요청 2026-12-06) - 걸린 줄은 묶음 줄 바로 아래에 펼쳐져 있다(lines-open planShownLines)
    const group = entryById.get(hit.id)?.group;
    const lineId = group === undefined || search.asisQuery === null ? undefined : findGroupLineHits(group, search.asisQuery).revealed[0];
    if (lineId !== undefined) setScrollTo({ selector: `[data-testid="assign-line-${lineId}"]`, block: "nearest" });
  }

  const handleOpenAsisGap = useLatestCallback((firstId: number) => search.openGap("asis", firstId));
  const handleClearSearch = useLatestCallback(() => search.setText(""));
  const handleOpenTobeGap = useLatestCallback((firstId: number) => search.openGap("tobe", firstId));

  // Tree의 줄을 두 번 눌렀다 - 첫 누르기가 고른 것을 Preview에서 그 문서만 크게 본다(D30: 두 번 눌러 보내기는 없다, As-is 줄이면 As-is만 · To-be 마디면 To-be만)
  // 묶음 안 줄은 골라 둔 줄을 두 번 누를 때만(사용자 답 2026-12-07 - 고르지 않은 줄의 두 번 누르기는 그 줄을 고르기만 한다). 다시 누르기로 여닫았으면 되돌린다
  const handleOpenAsisPreview = useLatestCallback((row: "group" | "line") => {
    if (row === "line" && !lineWasPicked.current) return;
    undoReclickFold("group");
    preview.showOnly("asis");
  });
  const handleOpenTobePreview = useLatestCallback(() => {
    undoReclickFold("node");
    preview.showOnly("tobe");
  });

  /** 두 번 누르기의 첫 누르기가 고른 줄을 여닫았으면 되돌린다 - 두 번 누르기는 Preview를 여는 손짓이다 */
  function undoReclickFold(kind: "group" | "node") {
    const fold = reclickFold.current;
    reclickFold.current = null;
    if (fold === null || fold.kind !== kind) return;
    setLinesOpen(kind, fold.id, fold.wasOpen);
  }
  // 그림 · 표 줄을 눌렀다 - 열린 Preview가 그 자리로 간다(닫혀 있으면 열지 않는다). 줄의 표지(reveal)는 Preview를 열고 그 판을 보인 뒤 간다
  const handleJump = useLatestCallback((request: JumpRequest, reveal: boolean) => {
    setJump({ ...request, seq: (jump?.seq ?? 0) + 1, basis: jumpBasis });
    if (reveal) preview.reveal(request.side);
  });

  useKeyHandler((event) => {
    if (event.defaultPrevented || isTypingTarget(event.target)) return;
    // 창이나 메뉴가 떠 있으면 글쇠는 그 층의 것이다
    if (document.querySelector('[aria-modal="true"], .menu') !== null) return;
    const hit = findAssignKey(event);
    // Space · M · A는 바닥 시트의 것이다 - 누르고 있기 · 탁을 keyup까지 보고 시트가 정한다(lib/use-bottom-sheet.ts)
    if (hit === null || hit.id === "sheet_result" || hit.id === "sheet_match" || hit.id === "sheet_paragraphs") return;
    // H는 keyup까지 보는 lib/use-hidden-view.ts의 것이다
    if (hit.id === "peek_hidden") return;
    // ↑ · ↓는 가리킬 추천이 있을 때만 이 화면의 것이다 - 없으면 브라우저가 칸을 굴린다
    if ((hit.id === "point_next" || hit.id === "point_prev") && candidates.length === 0) return;
    // Esc는 찾는 글이 있을 때만 이 화면의 것이다 - 찾기 칸 밖에 초점이 있어도 비운다(사용자 요청 2026-12-07, 찾기 칸 안의 Esc는 칸이 받는다)
    if (hit.id === "clear_find" && search.text === "") return;
    if (hit.id === "assign") {
      // Enter - 키보드로 간 단추(포커스 테두리가 보인다)에서는 그 단추의 것이다. 마우스로 누른 뒤 포커스만 남은 단추에서는 화면의 것이고,
      // 그 단추가 다시 눌리지 않게 포커스를 뗀다
      const control = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("button, a, [role=combobox]") : null;
      if (control !== null && hasKeyboardFocus(control)) return;
      control?.blur();
    }
    event.preventDefault();
    // 쓰는 글쇠는 누르고 있어도 한 번만
    if (event.repeat && isWriteKey(hit.id)) return;
    // 보낸 뒤 머무는 동안 - 보내는 글쇠는 바로 넘어가기만 하고 버린다(두 번 보내기 방지), 커서를 옮기는 글쇠 · 되돌리기는 넘어가기를 버리고 그대로 듣는다
    if (isDwelling) {
      const dwellKey = readDwellKey(hit.id);
      if (dwellKey === "finish") {
        advanceMotion.finish();
        return;
      }
      if (dwellKey === "cancel") advanceMotion.cancel();
    }
    // 고른 묶음의 AI 순위를 기다리는 동안(점 넷) 1 · 2 · 3은 아무것도 하지 않는다 - 끝나면 바로 듣는다(P4). Enter · Ctrl+Enter는 나무에서 고른 섹션이 있을 때만 보낸다(assign)
    if (isAiWaiting && isHeldWhileAiRanks(hit.id)) return;
    setRepeating(event.repeat);
    switch (hit.id) {
      case "move_next":
      case "move_prev": {
        const next = moveCursor(pick, order, hit.id === "move_next" ? 1 : -1);
        setPick(next);
        if (next.cursor !== null) {
          unfoldUnderGroup(next.cursor, !event.repeat);
          autoOpenLines("group", next.cursor, !event.repeat);
          setScrollTo(scrollToGroup(next.cursor));
        }
        break;
      }
      case "extend_next":
      case "extend_prev": {
        const next = extendPick(pick, order, hit.id === "extend_next" ? 1 : -1);
        setPick(next);
        if (next.cursor !== null) setScrollTo(scrollToGroup(next.cursor));
        break;
      }
      case "open_lines":
      case "close_lines": {
        // → 펼치기 · ← 접기 - 방금 누른 To-be 마디의 글, 아니면 커서 묶음의 줄. 이미 그 상태면 그대로
        const isOpening = hit.id === "open_lines";
        const nodeId = nodeKeysPick === rawPick ? pickedNodeId : null;
        if (nodeId !== null) {
          setLinesOpen("node", nodeId, isOpening);
          break;
        }
        if (pick.cursor !== null) setLinesOpen("group", pick.cursor, isOpening);
        break;
      }
      case "assign":
        assign("set", true);
        break;
      case "pick_1":
      case "pick_2":
      case "pick_3":
        pressCandidate(Number(hit.key) - 1);
        break;
      case "point_next":
      case "point_prev": {
        const next = stepSuggestion(pointer, subjectKey, candidates, hit.id === "point_next" ? 1 : -1, pickedForSubject, suggestLoading);
        if (next !== null) pointAt(next);
        break;
      }
      case "also":
        assign("add", false);
        break;
      case "deleted":
        send(sources, [{ kind: "deleted" }], "set");
        break;
      case "na":
        send(sources, [{ kind: "na" }], "set");
        break;
      case "undo":
        enqueue({ type: "undo" });
        break;
      case "next_unassigned":
        goNextUnassigned(pick.cursor);
        break;
      case "find_row": {
        // F - 마지막으로 고른 Tree의 줄 글을 찾기 칸에 넣고 찾는다. 고른 줄이 없으면 / 처럼 칸으로만 간다. → · ←와 같은 규칙으로 마지막 Tree를 가른다.
        // 찾을 곳(Both · As-is · To-be)은 마지막에 고른 그대로 둔다(사용자 요청 2026-12-08 - 전에는 매번 Both로 돌아갔다)
        const nodeId = nodeKeysPick === rawPick ? pickedNodeId : null;
        const cursorEntry = pick.cursor === null ? undefined : entryById.get(pick.cursor);
        // As-is가 마지막이고 묶음 안 줄을 골랐으면 묶음 제목이 아니라 그 줄의 글 - 초점이 있는 줄(assign-line-<id>)을 먼저 본다
        const focusedLine = /^assign-line-(\d+)$/.exec(document.activeElement?.closest<HTMLElement>('[data-testid^="assign-line-"]')?.dataset.testid ?? "");
        const lineSeed = nodeId === null ? readFindLineSeed(cursorEntry, pick.lines, focusedLine === null ? null : Number(focusedLine[1])) : null;
        const seed = lineSeed ?? readFindRowSeed(nodeId === null ? undefined : nodeIndex.get(nodeId)?.node, cursorEntry);
        if (seed !== null) search.setText(seed);
        const input = document.querySelector<HTMLInputElement>('[data-testid="assign-tree-search"]');
        input?.focus();
        break;
      }
      case "find": {
        const input = document.querySelector<HTMLInputElement>('[data-testid="assign-tree-search"]');
        input?.focus();
        input?.select();
        break;
      }
      case "tab_send":
        preview.openTab("send");
        unfoldRight();
        break;
      case "tab_batch":
        preview.openTab("batch");
        unfoldRight();
        break;
      case "clear_find":
        search.setText("");
        break;
      // O · Shift+O는 누르고 있어도 한 번만(되풀이로 탭 · 보기가 빙빙 돌지 않게)
      case "tab_preview":
        // O - Preview 탭을 열고, 보는 중이면 앞 탭으로(사용자 요청 2026-12-07)
        if (!event.repeat) preview.pressPreviewKey();
        break;
      case "preview_mode":
        // Shift+O - 보기 바꾸기(위아래 → As-is만 → To-be만), 닫혀 있으면 연다
        if (!event.repeat) preview.pressPreviewModeKey();
        break;
      case "fold_right":
        if (!event.repeat) setRightFolded(!readAssignLayout().rightFolded);
        break;
      case "help":
        // 찾는 글이 있으면 Shift+/ 는 찾을 곳을 돌린다(사용자 요청 2026-12-08), 없으면 도움말. 찾기 칸 안의 Shift+/ 는 칸이 받는다(tree-search-bar)
        if (search.text !== "") {
          search.setScope(stepSearchScope(search.scope));
          break;
        }
        if (!help.isOpen) unfoldRight();
        setHelpOpen("assign", !help.isOpen);
        break;
    }
  });

  let subject: PanelSubject | null = null;
  if (headEntry !== undefined) {
    const source = sources.length === 1 ? sources[0] : null;
    const state = view.groups.get(headEntry.group.id);
    subject = {
      entry: headEntry,
      state,
      nGroups: pick.groups.length,
      nLines: pick.lines.length,
      rows: source === null ? [] : (view.rowsBySource.get(getSourceKey(source)) ?? []),
      // 대상 자신의 행이 없을 때 보일 물려받은 대상 - 서버가 푼 값에서 자기 수준이 아닌 것만
      inherited: source === null ? [] : (source.kind === "line" ? readLineTargets(state, source.id) : (state?.targets ?? [])).filter((target) => target.via !== source.kind),
      lineTargets: source?.kind === "line" ? readLineTargets(state, source.id) : null,
    };
  }
  const singleSource = sources.length === 1 ? sources[0] : null;
  // Preview(D21) - 한 번 보인 뒤로 붙여 두고, 서는 자리(오른쪽 칸 탭 · 떠 있는 창 · 옆 칸) 한 곳에만 그린다. 보기 고르기 · 도구도 그 자리 하나에만 선다.
  // 좁은 단계(1280px 아래)의 오른쪽 칸 탭 줄에는 보기 고르기를 세우지 않는다 - 탭 줄이 칸(약 330px)을 넘어 접기 단추가 밀려난다. 판 머리 ⤢ · O가 같은 일을 한다
  const previewModes = <PreviewModeSwitch mode={preview.mode} onMode={preview.setMode} />;
  const previewTools = <PreviewTools dock={preview.dock} canSide={preview.canSide} onFloat={preview.toggleFloat} onSide={preview.toggleSide} />;
  // 사람이 가리킨 추천(armedIndex)은 보낸 곳보다 먼저 짚는다 - 처음 가리킴(1번)은 보낸 곳 뒤
  // As-is 고름이 없으면(To-be만 올린 묶음) 나무에서 고른 섹션을 Preview가 짚는다 - 보내기는 pickedForSubject 그대로라 막힌다
  const previewPickedNodeId = readPreviewPickedNodeId(pick, pickedFor, pickedNodeId);
  const tobePreviewTarget = readTobePreviewTarget(cursorState, pointedNodeId, nodeIndex, previewPickedNodeId, armedIndex !== null);
  // 그림 · 표 줄을 눌러 짚었으면 그 자리로(다른 문서면 그 문서를 연다) - lib/preview-jump-model applyTobeJump
  const tobePreview = applyTobeJump(
    tobePreviewTarget,
    readTobePaint(tobePreviewTarget, cursorState, pointedNodeId, previewPickedNodeId, nodeIndex),
    pickActiveJump(jump, "tobe", jumpBasis),
    nodeIndex,
  );
  const previewBody = preview.isMounted ? (
    <PreviewSplit
      mode={preview.mode}
      split={preview.split}
      asis={<OriginalPane subject={originalSubject} point={cursorKey} repeating={repeating} isSingle={preview.mode === "asis"} onToggle={() => preview.setMode(preview.mode === "asis" ? "split" : "asis")} linked={hover.links.paper} />}
      tobe={
        <TobePreviewPane
          target={tobePreview.target}
          paint={tobePreview.paint}
          fromKey={cursorKey}
          repeating={repeating}
          isSingle={preview.mode === "tobe"}
          onToggle={() => preview.setMode(preview.mode === "tobe" ? "split" : "tobe")}
        />
      }
    />
  ) : null;

  return (
    <div
      ref={setBoard}
      className="asg-board"
      data-testid="assign-board"
      // 보낸 뒤 넘어가기(styles/assign.css) - dwell: 확정 표시가 머무는 시간(--asg-dwell) 동안, arrive: 막 넘어와 커서 줄 · 오른쪽 칸이 바뀌는 동안
      data-advance={isDwelling ? "dwell" : advanceMotion.arrive !== null ? "arrive" : undefined}
      // 숨은 줄이 흐려지며 빠지는 동안(lib/use-hidden-view.ts)
      data-hidden-leaving={hiddenView.isLeaving ? "" : undefined}
      style={advancePlan === null ? undefined : ({ "--asg-dwell": `${advancePlan.dwellMs}ms` } as CSSProperties)}
      onClick={(event) => {
        // 마우스로 누른 단추에 포커스를 남기지 않는다 - 남으면 그 뒤의 Enter · Space가 그 단추(Mark Deleted · Unassign …)를 다시 누른다. 키보드로 누른 것(detail 0)은 그대로 둔다
        if (event.detail > 0 && event.target instanceof Element) event.target.closest<HTMLElement>("button")?.blur();
      }}
    >
      <ProgressStrip
        progress={progress}
        changes={changes}
        filter={filter}
        filterCounts={filterCounts}
        onFilter={setFilter}
        canWrite={canWrite}
        nSending={unsettled.length}
        isHalted={queueState.halted !== null}
        onNextUnassigned={() => goNextUnassigned(pick.cursor)}
        onUndo={() => enqueue({ type: "undo" })}
        hidden={hiddenView}
        onExport={() => navigate(getStageHref(bundleId, "export"))}
        onRetry={queue.retry}
        onDrop={queue.drop}
        notices={
          <>
            <AxisNotice count={data.axisUndecidedAsis} onOpen={() => navigate(getStageHref(bundleId, "documents"))} />
            <IconsNotice count={data.unnamedIcons} onOpen={() => setIconsChanged(false)} />
            <AsisNotice nBreaks={countBreaks(asis)} onOpenBreak={openFirstBreak} />
          </>
        }
      />
      <AssignColumns
        side={
          preview.dock === "side" && previewBody !== null ? (
            <PreviewSide modes={previewModes} tools={previewTools}>
              {previewBody}
            </PreviewSide>
          ) : undefined
        }
        trees={
          <div className="asg-trees">
            <TreeSearchBar
              text={search.text}
              onText={search.setText}
              scope={search.scope}
              onScope={search.setScope}
              counts={search.counts}
              filterName={filter === "all" ? null : t(`assign.filter.${filter}`)}
              onClearFilter={() => setFilter("all")}
              onStep={stepSearch}
            />
            <AsisTree
              plan={asisPlan}
              total={entries.length}
              nDocuments={asis.length}
              noJustification={noJustificationGroups}
              groups={view.groups}
              documentTargets={view.documents}
              documentProgress={documentProgress}
              nodeIndex={nodeIndex}
              pending={pending}
              pick={pick}
              openGroups={openGroups}
              fullGroups={asisLines.manual}
              onShowAllLines={handleShowAllGroupLines}
              filter={filter}
              query={search.viewKey}
              search={search.asisQuery}
              nMatches={asisMatches === null ? null : asisMatches.size}
              onOpenGap={handleOpenAsisGap}
              noResultText={asisNoResult}
              onClearSearch={handleClearSearch}
              canWrite={canWrite}
              hasNode={pickedNodeId !== null}
              onGroupClick={handleGroupClick}
              armedLineId={armed?.lineId ?? null}
              onLineClick={handleLineClick}
              onOpenPreview={handleOpenAsisPreview}
              onJump={handleJump}
              onToggleGroup={handleToggleGroup}
              onFoldGroup={handleFoldGroup}
              onFoldDocument={handleFoldAsisDocument}
              onMenuAction={handleMenuAction}
              headTools={<ParagraphExcelTool canWrite={canWrite} onDownload={() => edit.downloadExcel(null)} onImport={edit.openExcelImport} />}
              renderEditItems={canWrite ? edit.renderMenuItems : undefined}
              onBreak={handleBreak}
              linked={hover.links.asis}
              cursorAncestors={asisAncestors}
              confirmed={confirmedGroups}
            />
            <LinkGutter view={links} readHoverEnds={readHoverEnds} hoverGroupId={hover.links.hoverGroupId} humanPointedId={pointedCandidate?.node_id ?? null} found={search.tobeHitIds} />
            <TobeTree
              rows={tobeRows}
              hasDocuments={tobe.length > 0}
              resetKey={`${tobeFilter.join(",")}|${search.viewKey}`}
              counts={nodeCounts}
              pickedNodeId={pickedNodeId}
              pickedAncestors={tobeAncestors}
              pointedNodeId={pointedNodeId}
              focusDocumentId={startView.tobeDocumentId}
              focusNodeId={tobeFocus}
              openNodes={openNodes}
              fullNodes={tobeLines.manual}
              onShowAllLines={handleShowAllNodeLines}
              foldedNodes={foldedNodes}
              nDocuments={tobe.length}
              nSections={nodeIndex.size}
              search={search.tobeQuery}
              searchLines={tobeSearchLines}
              filtered={search.tobeCount}
              onOpenGap={handleOpenTobeGap}
              noResultText={tobeNoResult}
              onClearSearch={handleClearSearch}
              links={links}
              linked={hover.anchors}
              fromKeys={hover.fromKeys}
              onPickNode={handleNodeClick}
              onOpenPreview={handleOpenTobePreview}
              onJump={handleJump}
              onToggleNode={handleToggleNode}
              onFoldNode={handleFoldNode}
              onToggleDocument={handleToggleDocument}
              renderEditItems={canWrite ? tobeEdit.renderMenuItems : undefined}
              showHidden={hiddenView.isShown}
            />
          </div>
        }
        right={
          <RightColumn
            tab={preview.tab}
            onTab={preview.openTab}
            canWrite={canWrite}
            canAssign={isAiWaiting ? enterTarget !== null : candidates.length > 0 || pickedNodeId !== null}
            canAlso={pointedCandidate !== undefined || pickAlsoTarget(pickedNodeId, pickedForSubject) !== null}
            onAssign={() => assign("set", false)}
            onAlso={() => assign("add", false)}
            onDeleted={() => send(sources, [{ kind: "deleted" }], "set")}
            onNa={() => send(sources, [{ kind: "na" }], "set")}
            onClear={() => {
              if (sources.length === 0) showToast(t("assign.needSource"), "info");
              else enqueue(buildClearCommand(sources));
            }}
            help={<AssignHelp />}
            preview={preview.dock === "tab" ? previewBody : null}
            batch={
              isBatchMounted ? (
                <BatchTab
                  renderExact={(switcher) => (
                    <BatchPanel
                      bundleId={bundleId}
                      revision={view.revision}
                      asis={asis}
                      nodeIndex={nodeIndex}
                      cursorGroupId={cursorGroupId}
                      canWrite={canWrite}
                      isSending={unsettled.some((command) => command.type === "exact_send")}
                      result={batchResult}
                      onSend={(items) => {
                        setBatchResult(null);
                        enqueue(buildExactSendCommand(items));
                      }}
                      onPick={handleBatchPick}
                      switcher={switcher}
                    />
                  )}
                  renderJustification={(switcher) => (
                    <BatchJustificationPanel
                      bundleId={bundleId}
                      loadKey={justKey}
                      canWrite={canWrite}
                      isSending={unsettled.some((command) => command.type === "justification_replace")}
                      result={justResult !== null && justResult.revision === view.revision ? justResult.rows : null}
                      onReplace={(from, to) => {
                        setJustResult(null);
                        enqueue(buildJustificationReplaceCommand(from, to));
                      }}
                      switcher={switcher}
                    />
                  )}
                />
              ) : null
            }
            previewDock={preview.dock}
            previewModes={preview.isNarrow ? null : previewModes}
            previewTools={preview.dock === "side" ? null : previewTools}
            send={
              <PickPanel
                subject={subject}
                nodeIndex={nodeIndex}
                confirmedNodeId={advancePlan !== null && headGroupId !== null && confirmedGroups.has(headGroupId) ? advancePlan.nodeId : null}
                arrive={advanceMotion.arrive}
                tobeDocuments={tobe}
                tobeFilter={tobeFilter}
                pickedNodeId={pickedNodeId}
                candidates={candidates}
                recommendFailed={recommendations.failed}
                recommendLoading={suggestLoading}
                askNeeded={headGroupId !== null && !isSuggestOn}
                onAsk={() => setSuggestAsked(headGroupId)}
                pointed={shownPointer}
                armed={armedIndex}
                // 눌러서 받은 목록은 짧게 - 긴 늦춤은 보낸 곳을 먼저 읽게 하려는 것인데 사람이 이미 추천을 청했다
                revealMs={readRevealDelay(headGroupId !== null && isSent(headGroupId) && isHeadAuto)}
                deletedHint={isSuggestOn && headGroupId !== null && recommendations.deletedHints.has(headGroupId)}
                aiPending={recommendations.aiState === "pending"}
                aiWaiting={isAiWaiting}
                onDeletedHint={() => send(sources, [{ kind: "deleted" }], "set", "ai")}
                ownJustifications={ownJustifications.data?.items ?? []}
                extraDraft={extraDraft}
                phrases={phrases.data?.phrases ?? []}
                canWrite={canWrite}
                onTobeFilter={setTobeFilter}
                onExtraDraft={setExtraDraft}
                onPointCandidate={pressCandidate}
                onSendCandidate={(candidate) => assign("set", true, candidate)}
                onRemoveTarget={(mappingId) => {
                  if (singleSource !== null) enqueue(buildRemoveTargetCommand(singleSource, view.rowsBySource.get(getSourceKey(singleSource)) ?? [], mappingId));
                }}
                onEditExtra={(mappingId, text) => enqueue(buildEditExtraCommand(mappingId, text))}
                renderTargetExtra={(row) => (
                  <UnchangedBox
                    bundleId={bundleId}
                    row={row}
                    revision={view.revision}
                    canWrite={canWrite}
                    onOverride={(mappingId, override) => enqueue(buildOverrideCommand(mappingId, override))}
                  />
                )}
              />
            }
          />
        }
      />
      {preview.dock === "float" && previewBody !== null && (
        <PreviewFloat rect={preview.float} modes={previewModes} onDock={preview.toggleFloat} onClose={preview.closeFloat}>
          {previewBody}
        </PreviewFloat>
      )}
      <BottomSheet
        bundleId={bundleId}
        revision={view.revision}
        asis={asis}
        entries={entries}
        entryById={entryById}
        pick={pick}
        groups={view.groups}
        noJustification={noJustificationGroups}
        nodeIndex={nodeIndex}
        onMoveTo={moveTo}
        onShowNode={handleShowNode}
        linked={hover.links.sheet}
      />
      {edit.dialogs}
      {tobeEdit.dialogs}
      {iconsChanged !== null && bundle && (
        <Modal
          title={t("icons.title")}
          size="xl"
          testId="assign-icons-modal"
          onClose={() => {
            if (iconsChanged) void reload();
            setIconsChanged(null);
          }}
        >
          <IconBoard bundleId={bundleId} lang={bundle.output_lang} canWrite={canWrite} onChanged={() => setIconsChanged(true)} />
        </Modal>
      )}
      {leaveHref !== null && (
        <ConfirmModal
          title={t("assign.leave.title")}
          summary={t("assign.leave.summary", { n: unsettled.length })}
          confirmLabel={t("assign.leave.confirm")}
          danger
          testId="assign-leave-confirm"
          onConfirm={() => {
            queue.drop();
            navigate(leaveHref, { immediate: true });
          }}
          onClose={() => setLeaveHref(null)}
        />
      )}
    </div>
  );
}
