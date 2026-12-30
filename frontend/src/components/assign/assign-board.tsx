// Assign 단계의 본문 - 배치 B(사용자 결정 2026-12-05 D12, 진행 띠는 2026-12-11 Q1에 걷어 진행 · 거름은 As-is Tree 머리, 숨은 줄 · 되돌리기는 찾기 줄 끝 - components/assign/assign-top-tools.tsx): [찾기 줄 + As-is Tree │ 선 띠 │ To-be Tree] [경계] [오른쪽 칸](components/assign/assign-columns.tsx).
// 두 Tree는 같은 문단 나무 하나(components/assign/paragraph-tree.tsx)와 같은 문단 메뉴(paragraph-menu.tsx)다(한 문단 모델 §6, 사용자 결정 2026-12-10) - 쪽마다 다른 것은
// 고름의 뜻(As-is 커서 · 범위 / To-be 보낼 곳)과 As-is의 보내기 메뉴 칸뿐이다. 첫 그림은 세 읽기(/paragraphs?side=asis · tobe · /mappings)를 나란히 받고, 추천은 고른
// 문단이 든 100개 덩이를 따로 묻는다(lib/use-recommendations.ts). 칩 · Split · 진행 수는 서버가 푼 값을 그리고(G15), 사람이 고른 것만 응답 전에 먼저 보인다: 보낸 대상의
// 칩과 커서 이동(K2). 쓰기는 한 줄로 서서 나가고(lib/use-assign-queue.ts), 다른 사람이 먼저 고쳤으면 다시 읽은 뒤 이어 보낸다(K1). 문단 조작도 같은 줄에 서고, 서버가
// 매핑을 지울 조작이라 답하면(applied: false) 확인 창 하나("매핑 n개가 지워집니다")를 띄워 confirm을 실어 다시 보낸다. Ctrl+Z는 이 화면에서 마지막으로 한 쓰기(매핑 저장이든
// 문단 조작이든)를 되돌린다. 글쇠는 표 하나(lib/assign-keys.ts)가 정한다.
// 오른쪽 칸(components/assign/right-column.tsx)은 탭 Send(S) · Preview(O) · Batch(B)와 아래에 붙은 판단 단추다. Preview는 위 As-is 원본 / 아래 To-be 판이고
// (components/assign/preview-split.tsx), 탭 · 떠 있는 창 · 2240px부터 옆 칸 가운데 한 자리에만 붙는다 - 탭 · 보기 · 자리 상태는 lib/use-assign-preview.ts.
// 호버 연결(D24, hv1~hv8)은 판 전체에 듣는 곳 하나(lib/use-hover-links.ts) - 판마다 짚힌 id 집합만 내려보낸다.
"use client";

import { Files } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";

import { AssignColumns } from "@/components/assign/assign-columns";
import { AssignHelp } from "@/components/assign/assign-help";
import { PickPanel, type PanelSubject } from "@/components/assign/pick-panel";
import { BatchJustificationPanel } from "@/components/assign/batch-justification-panel";
import { BatchPanel } from "@/components/assign/batch-panel";
import { BatchTab } from "@/components/assign/batch-tab";
import { BottomSheet } from "@/components/assign/bottom-sheet";
import { LinkGutter } from "@/components/assign/link-gutter";
import { NewFind } from "@/components/assign/new-find";
import { NewTab } from "@/components/assign/new-tab";
import { ObjectGateDialog } from "@/components/assign/object-gate-dialog";
import { PairSendDialog, type PairSendEntry } from "@/components/assign/pair-send-dialog";
import type { PairSendResult } from "@/lib/pair-send-model";
import { ObjectNameDialog } from "@/components/assign/object-name-dialog";
import { OriginalPane } from "@/components/assign/original-pane";
import { ParagraphTree, type AsisDecor, type LineClickHow, type TobeDecor } from "@/components/assign/paragraph-tree";
import { PreviewFloat } from "@/components/assign/preview-float";
import { PreviewModeSwitch } from "@/components/assign/preview-mode-switch";
import { PreviewSide } from "@/components/assign/preview-side";
import { PreviewSplit } from "@/components/assign/preview-split";
import { PreviewTools } from "@/components/assign/preview-tools";
import { ProgressMeter, SearchRowTools, StateFilterPicker, TobeUnassignedPicker } from "@/components/assign/assign-top-tools";
import { RightColumn } from "@/components/assign/right-column";
import type { SourceAction } from "@/components/assign/source-menu";
import { TobePreviewPane } from "@/components/assign/tobe-preview-pane";
import { TreeSearchBar, type TreeEmpty } from "@/components/assign/tree-search-bar";
import { isCardKey, useCardPanels, type CardPath } from "@/components/assign/use-card-panels";
import type { SaveLevels } from "@/components/export/use-step-levels";
import type { SaveTexts } from "@/components/export/use-text-edit";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { ADVANCE_DWELL_MS, ADVANCE_DWELL_REDUCED_MS, isAdvanceLive, readAdvanceDwell, readDwellKey } from "@/lib/advance-motion";
import { listBundleJustifications, type MappingOrigin, type MappingWrite, type RecommendCandidate, type ResolvedTarget, type RowCard, type SourceRef, type TargetInput, type ToBeOnlyMark } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { getObjectPreview, postObjectGate, type ObjectGate, type ObjectPreview, type ObjectSendResult, type ParagraphEditInput, type ParagraphEditOp, type ParagraphEditResult, type Side } from "@/lib/api-paragraphs";
import { findAssignKey, formatAssignKey, hasKeyboardFocus, isHeldWhileAiRanks, isKeyTaken, isSendKeyOnListTab, isUndoKey, isWriteKey } from "@/lib/assign-keys";
import { readAssignLayout, setRightFolded, useAssignLayout } from "@/lib/assign-layout";
import { readBatchResult, type BatchFocus, type BatchResult } from "@/lib/batch-model";
import {
  buildClearCommand,
  buildRestoreCommand,
  canClearSource,
  buildExactSendCommand,
  buildJustificationReplaceCommand,
  buildSendCommand,
  buildPairSendCommand,
  describeTargets,
  buildObjectSendCommand,
  isSamePickedLines,
  buildSendTargets,
  armLineParagraph,
  isParagraphReclick,
  matchesParagraphFilter,
  readLineClick,
  countChangedCards,
  countDocumentProgress,
  countSourcesByTarget,
  countProgress,
  countStateFilters,
  extendLines,
  dropPickedLines,
  extendPick,
  groupPickedLines,
  isWholeObjectPick,
  listPickRows,
  pickLines,
  pressRow,
  pressTableHead,
  type PickChange,
  EMPTY_PICK,
  findNextUnassigned,
  findParagraphLineHits,
  readFindLineSeed,
  readFindRowSeed,
  readFoundPick,
  getSourceKey,
  keepVisiblePick,
  readShownTargets,
  listParagraphTodos,
  listPendingParagraphIds,
  listPendingPicks,
  listPendingTargetIds,
  listPickSources,
  moveCursor,
  isPickedForSubject,
  readPreviewPickedTargetId,
  pickAlsoTarget,
  pickEnterTarget,
  pickParagraph,
  pickRecommendPage,
  getCandidateOrigin,
  readLineTargets,
  readOriginalPick,
  readStartView,
  type AssignCommand,
  type SendInput,
  type ClickMods,
  type PickState,
  type StateFilter,
} from "@/lib/assign-model";
import { useBundle } from "@/lib/bundle-store";
import { setHelpOpen, useHelpPrefs } from "@/lib/help-prefs";
import { useHiddenView } from "@/lib/use-hidden-view";
import { useOnIconNamesSaved } from "@/lib/use-icon-names";
import { buildExportNoticeBadge, usePutStageBadge } from "@/lib/use-stage-badge";
import { useI18n } from "@/lib/i18n";
import { countReplacedRows } from "@/lib/justification-model";
import { navigate } from "@/lib/nav-buffer";
import { addHiddenLinesOpen, findLineOwner, buildEditInput, buildKeySubject, canNameInPlace, isObjectParagraph, buildParagraphIndex, hasLinesBelow, listLinesById, pickKeyEdit, planObjectGate, shouldAskObjectGate, listParagraphInfos, listParagraphsToRevealAfterHide, listPickableLines, planCursorAfterEdit, readConfirmCount, readHiddenRemoved, readHideScope, type MenuSubject, type ParagraphIndex, type ParagraphInfo } from "@/lib/paragraph-model";
import { applyAsisJump, applyTobeJump, formatJumpBasis, pickActiveJump, type JumpRequest, type PreviewJump } from "@/lib/preview-jump-model";
import { readTobePreviewTarget } from "@/lib/preview-model";
import { readTobePaint } from "@/lib/tobe-original-model";
import { isReducedMotion, useAdvanceMotion } from "@/lib/use-advance-motion";
import { useAssignData, type AssignData, type AssignDataState } from "@/lib/use-assign-data";
import { useAssignPreview } from "@/lib/use-assign-preview";
import { useAssignQueue, type ObjectsCommand, type ParagraphCommand } from "@/lib/use-assign-queue";
import { planFollow, type WriteVia } from "@/lib/redo-model";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { flashSeam } from "@/lib/seam-flash";
import { useKeyHandler } from "@/lib/use-key-handler";
import { useLatestCallback } from "@/lib/use-latest-callback";
import { useNewTab } from "@/lib/use-new-tab";
import { useTobeLeft } from "@/lib/use-tobe-left";
import { useHoverLinks } from "@/lib/use-hover-links";
import { useSpreadLinks, useTobeLinks } from "@/lib/use-link-lines";
import { readPlaceLabel } from "@/lib/place-label";
import { buildRowEditCommands, hasAsisLines, listPickedCards } from "@/lib/row-card-model";
import { listHidingElements, useTreeFoldMotion } from "@/lib/use-tree-fold-motion";
import { buildMarkCommands } from "@/lib/tobe-only-model";
import { readTreeEmptyCause, stepSearchScope } from "@/lib/tree-search";
import { useTreeSearch } from "@/lib/use-tree-search";
import { useLeaveGuard } from "@/lib/leave-guard";
import { buildTobeShown, findTobeAnchor, getAnchorKey, listHoverEnds, listSentTargetIds, selectTreeRow } from "@/lib/link-lines";
import { getOriginRowKey } from "@/lib/link-spread";
import { planReceived } from "@/lib/received-model";
import { useLoaded } from "@/lib/use-loaded";
import { hasNoModel } from "@/lib/ai-model-choice";
import { useAiModelChoice } from "@/lib/use-ai-model-choice";
import { useLineRecommendations, type LinePick } from "@/lib/use-line-recommendations";
import { useRecommendations } from "@/lib/use-recommendations";
import { keepRowPlace, useScrollIntoView, type ScrollTarget } from "@/lib/use-scroll-into-view";
import {
  AI_RANK_WAIT_MS,
  filterSuggestPage,
  findPointedIndex,
  isAiRankWaiting,
  isSuggestAuto,
  isSuggestShown,
  pressSuggestion,
  readPointedLines,
  readReasonLine,
  type SuggestPart,
  RECHECK_POINT,
  readRevealDelay,
  readReasonReach,
  readShownPointer,
  readSuggestAsked,
  stepSuggestion,
  type SuggestPointer,
} from "@/lib/suggest-model";
import { findHiddenSeam, listPickAncestors, planParagraphRows, revealInFolds, unfoldSubtree, type TreeFolds } from "@/lib/tree-model";
import { readShownLineIds } from "@/lib/shown-lines";
import { NO_LINES_OPEN, closeLinesByPerson, isClosedByPerson, isLinesOpen, listOpenLines, openLinesByPerson, openLinesToReach, pickAutoOpen, settleClosing, type LinesOpen } from "@/lib/lines-open";
import { buildAssignSituation, narrowToSubject } from "@/lib/manual-situation";
import { openManualChat, readCurrentAsk } from "@/lib/use-manual-chat";
import { usePutManualSituation } from "@/lib/use-manual-situation";
import { buildMultiPick, listPickGroups, readMultiPickShape, readSendBlock, SEND_LIMITS } from "@/lib/multi-pick-model";
import { formatSendBlock } from "@/components/assign/multi-pick-head";

const NO_CANDIDATES: readonly RecommendCandidate[] = [];
const NO_IDS: ReadonlySet<number> = new Set();
const NO_LINE_IDS: readonly number[] = [];
const NO_PARAGRAPHS: readonly number[] = [];
const NO_KEYS: readonly string[] = [];
const NO_CARDS: readonly RowCard[] = [];
const NO_FOLDS: TreeFolds = { paragraphs: NO_IDS, documents: NO_IDS };
// 화면의 To-be 문단이 낡아 거절된 보내기(문단 조작으로 사라진 문단) - 최신 문단을 다시 읽는다
const STALE_TARGET_CODES: ReadonlySet<string> = new Set(["target_paragraph_not_in_bundle", "recheck_gone", "row_not_editable", "change_summary_same", "mark_not_tobe", "mark_nothing"]); // row_not_editable · change_summary_same은 카드가 그새 문서째 매핑이 되거나 바뀌지 않음으로 바뀐 것, mark_*는 싣거나 뺄 것이 그새 없어진 것
// 접힌 곳 안이어도 남는 As-is 줄 - 커서 문단(planParagraphRows keep). 접는 움직임이 이 줄은 닫지 않는다

const ASIS_KEPT_ROW = '.asg-para[data-side="asis"][data-cursor]';

/** 그 문단 줄로 굴린다 - 이미 보이면 그대로 둔다. smooth - 보낸 뒤 넘어가기(가까우면 부드럽게 굴린다) */
function scrollToParagraph(paragraphId: number, smooth = false): ScrollTarget {
  return { selector: `[data-testid="assign-para-${paragraphId}"]`, block: "nearest", smooth };
}

/** 숨기기 · 보이기 글쇠가 닿는 것을 얹는다 - 메뉴와 같은 셈(paragraph-tree widenMenuSubject) */
function withHides(subject: MenuSubject, { titles, lines }: PickState, infos: readonly ParagraphInfo[]): MenuSubject {
  return { ...subject, hides: readHideScope(subject, new Set(titles), new Set(lines), infos) };
}

const NO_REASON_LINES: readonly number[] = [];
const NO_NEW_LINES: ReadonlyMap<number, ReadonlySet<number>> = new Map();
const NO_PARAGRAPH_IDS: ReadonlySet<number> = new Set();

/** To-be 문단의 머리를 판 가운데 조금 위에 두어 펼친 줄이 보이게 굴린다 - focusLineIds(가리킨 추천의 근거 줄)가 있으면 그 줄들을 판 가운데에 */
function revealParagraph(paragraphId: number, focusLineIds: readonly number[] = NO_REASON_LINES): ScrollTarget {
  const [first] = focusLineIds;
  const last = focusLineIds.at(-1);
  return {
    selector: `[data-testid="assign-para-${paragraphId}"]`, block: "reveal", content: `[data-testid="assign-para-${paragraphId}-lines"]`,
    ...(first === undefined ? {} : { focus: `[data-testid="assign-line-${first}"]`, focusEnd: `[data-testid="assign-line-${last}"]` }),
  };
}

/** 보낸 뒤 머무는 넘어가기(lib/use-advance-motion.ts) - 보낼 때의 고름이 그대로일 때만 from 다음 미배정으로 간다 */
interface AdvancePlan {
  pick: PickState;
  /** 확정 표시를 다는 문단(보낸 문단들) */
  paragraphIds: readonly number[];
  /** 보낸 To-be 문단 - Send 탭의 그 카드에 확정 표시 */
  targetId: number;
  from: number | null;
  justSent: readonly SourceRef[];
  /** 여럿을 보냈다 - 확정 표시만 하고 고름을 둔 채 머문다(사용자 요청 2026-12-29) */
  isStaying: boolean;
  /** 머무는 시간(ms) - 줄 아래 띠가 이 시간 동안 차오른다 */
  dwellMs: number;
  /** 보낼 때 읽은 매핑 revision - 머무는 동안 추천은 이 값으로 둔다(머무는 사이 온 응답으로 보낸 문단의 덩이를 한 번 더 묻지 않게 - 넘어간 뒤 한 번만) */
  revision: number;
}

/** 확인을 기다리는 문단 조작 - 서버가 지울 매핑 수를 알렸다 */
/** 열린 오브젝트 이름 창 - 만들기는 서버 미리보기와 그 이름, 바꾸기는 지금 이름(미리보기 없음) */
interface PendingObject {
  side: Side;
  subject: MenuSubject;
  mode: "create" | "rename";
  kind: "table" | "figure";
  preview: ObjectPreview | null;
  initialName: string;
}

/** 열린 표 · 그림 게이트 창 - 서버 게이트(쪽마다), 고른 줄, 창이 Send면 함께 갈 보내기 명령(save), 줄로 갈 쪽의 거절 사유 */
interface PendingGate {
  asis: ObjectGate | null;
  tobe: ObjectGate | null;
  refusals: string[];
  picked: { asis: number[]; tobe: number[] };
  save: AssignCommand;
  /** 이 보내기에 실은 사유 칸 글 - 물을 때 칸을 비웠다, 창을 닫으면(보내지 않음) 칸이 그새 비어 있을 때만 되돌린다 */
  extra: string;
}

/** 열린 짝 보내기 창 - 누른 때의 출발 · 대상 · 단추(mode), 창이 그릴 칸 글, 보낸 뒤 설 As-is 문단 */
interface PairAsk {
  sources: readonly SourceRef[];
  targets: readonly TargetInput[];
  mode: "set" | "add";
  origin: MappingOrigin;
  asis: PairSendEntry[];
  tobe: PairSendEntry[];
}

interface PendingConfirm {
  side: Side;
  input: ParagraphEditInput;
  count: number;
  /** 줄을 따라 남는 매핑 수(서버 mappings_following) - 0이 아니면 창에 한 줄 */
  following: number;
  /** 다시 하기(Ctrl+Y)가 물은 확인 - 확인해 보내도 다시 하기 차례가 남는다 */
  asRedo: boolean;
}

/** 이미 있으면 같은 집합을 돌려준다 - 다시 그리지 않게 */
function addId(set: ReadonlySet<number>, id: number): ReadonlySet<number> {
  return set.has(id) ? set : new Set([...set, id]);
}

/** 지울 것이 없으면 같은 집합을 돌려준다 - 다시 그리지 않게 */
function removeIds(set: ReadonlySet<number>, ids: readonly number[]): ReadonlySet<number> {
  return ids.some((id) => set.has(id)) ? new Set([...set].filter((id) => !ids.includes(id))) : set;
}

/** 접힘 한 갈래(문단 · 문서)를 바꾼 접힘 - 그대로면 같은 객체 */
function setFoldSet(folds: TreeFolds, kind: keyof TreeFolds, next: ReadonlySet<number>): TreeFolds {
  if (folds[kind] === next) return folds;
  return kind === "paragraphs" ? { ...folds, paragraphs: next } : { ...folds, documents: next };
}

/** 주소로 여는 자리 - 페이지가 주소에서 읽어 넘긴다(lib/assign-model.ts `readStartView`) */
export interface AssignStart {
  /** `?paragraph=<id>` - 내보내기 화면 남은 일의 Go */
  paragraph: string | null;
  /** `?doc=<id>` - Documents 행의 Open in Assign */
  doc: string | null;
  /** `?tobe=<id>` - As-is가 "-"인 Excel 행(Export 미리보기)의 To-be 문단 */
  tobe: string | null;
  /** `?tab=new` - 내보내기 화면 남은 일의 Go("To-be에만 있는 내용"), `?tab=decided` - 그 정한 것(실은 행의 빈 글) */
  tab: string | null;
}

const NO_START: AssignStart = { paragraph: null, doc: null, tobe: null, tab: null };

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
  return <AssignDesk bundleId={bundleId} data={data.data} store={data} start={start} />;
}

/** 바닥 시트의 표에서 보낸 쓰기 - 받아들여지면 그 revision, 거절되면 null을 돌려받는다 */
interface SheetWrite {
  settle: (revision: number | null) => void;
  /** 받아들여졌을 때 알릴 글 */
  savedKey: "export.edit.saved" | "export.step.saved";
}

interface AssignDeskProps {
  bundleId: number;
  data: AssignData;
  /** 자료 길 - 다시 읽기, 쓰기 응답 넣기, 문단 조작 뒤 그 쪽 다시 읽기 */
  store: Pick<AssignDataState, "reload" | "applyWrite" | "readRevision" | "applyParagraphEdit">;
  /** 주소로 여는 자리(`?paragraph=` · `?doc=`) */
  start: AssignStart;
}

function AssignDesk({ bundleId, data, store, start }: AssignDeskProps) {
  const { t } = useI18n();
  const { bundle } = useBundle(bundleId);
  const canWrite = bundle?.my_role != null;
  const { asis, tobe, view } = data;
  const { reload, applyWrite, readRevision } = store;

  // 처음 그릴 때 한 번 - 그 뒤 주소가 바뀌어도(같은 화면 안 이동) 사람이 고른 것을 덮지 않는다
  const [startView] = useState(() => readStartView(start, asis, tobe));
  const [rawPick, setPick] = useState<PickState>(startView.pick);
  // 줄을 연 상태(두 Tree 각각) - 사람이 연 것과 고르며 저절로 연 하나(P3, lib/lines-open.ts)
  const [asisLines, setAsisLines] = useState<LinesOpen>(NO_LINES_OPEN);
  const openAsis = useMemo(() => listOpenLines(asisLines), [asisLines]);
  const [tobeLines, setTobeLines] = useState<LinesOpen>(NO_LINES_OPEN);
  const openTobe = useMemo(() => listOpenLines(tobeLines), [tobeLines]);
  const [filter, setFilter] = useState<StateFilter>("all");
  const [isLeftOn, setLeftOn] = useState(false); // To-be의 Unassigned 거름
  const [lastSent, setLastSent] = useState<readonly number[]>(NO_PARAGRAPHS); // 마지막으로 보낸 To-be 문단 - 거름이 켜져 있어도 바로 사라지지 않게
  const [tobeFilter, setTobeFilter] = useState<string[]>([]);
  // 아래 문단을 접은 문단 · 문단을 접은 문서(Tree 줄 · 문서 머리의 쉐브론, 두 Tree 같은 꼴) - 처음에는 모두 펼친다
  const [asisFolds, setAsisFolds] = useState<TreeFolds>(NO_FOLDS);
  const [tobeFolds, setTobeFolds] = useState<TreeFolds>(NO_FOLDS);
  // To-be Tree에서 고른 문단(보낼 곳) - 화면 · 보내기는 찾기로 숨긴 고름을 뺀 pickedTargetId(아래 readFoundPick)를 읽는다
  // 여럿(Shift · Ctrl)도, 문단과 줄을 섞어도 As-is와 같은 꼴 · 같은 규칙이다(PickState · pressRow, 사용자 결정 2026-12-29)
  const [rawTobePick, setTobePick] = useState<PickState>(startView.tobeParagraphId === null ? EMPTY_PICK : pickParagraph(startView.tobeParagraphId));
  const rawPickedTargetId = rawTobePick.cursor;
  // To-be 문단을 고른 때의 거름 보기(use-tree-search viewKey) - 그 보기에서 누른 위 문단 · 펼친 틈의 문단은 찾기가 숨긴 고름이 아니다
  const [pickedView, setPickedView] = useState<string | null>(null);
  // To-be 문단을 고른 때의 As-is 커서 문단 - 그 문단에서는 Enter가 첫 추천이 아니라 고른 To-be 문단으로 보낸다
  const [pickedFor, setPickedFor] = useState<number | null>(null);
  // To-be 문단을 누른 때의 As-is 고름 - 고름이 그대로인 동안 → · ←는 그 문단의 줄을 여닫는다. As-is를 고르거나 옮기면 다시 커서 문단의 줄
  const [targetKeysPick, setTargetKeysPick] = useState<PickState | null>(null);
  // To-be 줄을 누른 때의 As-is 고름 - 그대로인 동안 Shift+J/K는 To-be 줄 범위를 넓힌다(→ · ←의 targetKeysPick과 같은 규칙)
  const [tobeLineKeysPick, setTobeLineKeysPick] = useState<PickState | null>(null);
  // 겨눈 줄(사용자 요청 2026-12-07) - 첫 누르기로 문단을 고른 채 겨눈 문단 안 줄, 한 번 더 누르면 그 줄만 고른다. 고름이 그 문단 하나에서 벗어나면 푼다(아래 그리는 중 맞추기)
  const [armed, setArmed] = useState<{ paragraphId: number; lineId: number } | null>(null);
  // To-be 겨눈 줄 - As-is와 같은 두 번 누르기(줄 단위 매핑 설계 L-click): 첫 누르기는 그 문단이 보낼 곳, 두 번째에 그 줄이 보낼 곳(줄 대상)
  const [tobeArmed, setTobeArmed] = useState<{ paragraphId: number; lineId: number } | null>(null);
  // 마지막으로 본 As-is 고름(subjectKey) - 바뀌면 To-be Tree에서 고른 문단을 푼다(아래 그리는 중 맞추기)
  const [seenSubject, setSeenSubject] = useState<string | null>(null);
  // 마지막으로 본 거름(As-is 찾기 · 상태 거름 · To-be 찾기) - 풀리면 고른 자리로 굴린다(아래 그리는 중 맞추기)
  const [seenNarrowing, setSeenNarrowing] = useState({ find: false, filter: false, tobe: false });
  // 사람이 가리킨 추천 카드(D20 - 첫 누르기 가리킴, 같은 것 두 번째 보내기). 그때 고른 대상에 매인다 - 고름이 바뀌거나, 보내거나, 나무에서 To-be 문단을 누르면 풀린다
  const [pointer, setPointer] = useState<SuggestPointer | null>(null);
  // 추천 카드의 근거 줄에 올린 카드(사용자 결정 2026-12-15 줄 추천 시안 2) - 그 As-is 고름에 매인다(고름이 바뀌면 낡는다)
  const [reasonHover, setReasonHover] = useState<{ subject: string; index: number } | null>(null);
  // Batch 탭에서 누른 행(사용자 보고 2026-12-15 - 펼쳐 보인 갈 곳에 선이 없고 Send 탭 추천으로 선이 갔다). 그 문단이 커서이고 Batch 탭이 보이는 동안만 쓴다
  const [batchFocus, setBatchFocus] = useState<BatchFocus | null>(null);
  // Get suggestions를 누른 문단(보낸 문단은 눌러야 추천을 받는다 - suggest-model.readSuggestAsked)
  const [suggestAsked, setSuggestAsked] = useState<number | null>(null);
  // 그 가운데 이미 보낸 문단이라 단추를 눌러 청한 문단 - 서버가 AI에도 묻고 화면은 그 답을 기다린다(사용자 요청 2026-12-16). 다른 문단에 가면 풀린다
  const [aiAsked, setAiAsked] = useState<number | null>(null);
  // "글자 추천 먼저 보기"를 누른 기다림(문단 · 고른 줄) - 다른 것을 고르면 풀린다
  const [skippedWait, setSkippedWait] = useState<string | null>(null);
  const [extraDraft, setExtraDraft] = useState("");
  // 다음 사유 글 → 그 글이 나온 이 묶음의 글. 게이트가 칸을 비웠다 되돌려도 글로 다시 찾는다
  const extraBases = useRef(new Map<string, string>());
  // 이 묶음의 사유 고유값(다시 쓰기 제안 · Batch 사유 갈래)을 다시 받는 차례 - revision이 그대로인 거절된 바꾸기(404) 뒤에 올린다. 쓰기 · 되돌리기 · 충돌 재읽기는 revision이 열쇠에 든다
  const [justVersion, setJustVersion] = useState(0);
  const justKey = `${view.revision}:${justVersion}`;
  const [scrollTo, setScrollTo] = useState<ScrollTarget | null>(startView.scrollTo);
  // Batch 탭 줄을 누른 후보의 To-be 문단(사용자 요청 2026-12-06) - 고르지 않고 To-be Tree가 그 줄까지 그려 굴러 가 보이게만. As-is 커서와 함께 굴리니 굴림을 따로 둔다
  const [tobeFocus, setTobeFocus] = useState<number | null>(startView.tobeParagraphId);
  const [tobeScrollTo, setTobeScrollTo] = useState<ScrollTarget | null>(() => (startView.tobeParagraphId === null ? null : revealParagraph(startView.tobeParagraphId)));
  // 선 띠의 ↑ · ↓가 간 To-be 줄(열쇠 link-lines getAnchorKey) - 아직 붙이지 않은 구간이면 To-be Tree가 그 줄까지 그린다. 고르거나 펼치지 않는다(굴림은 칩이 한다)
  const [tobeRevealKey, setTobeRevealKey] = useState<string | null>(null);
  // 같은 것의 As-is 쪽 - To-be만 고른 때의 꼬리를 눌렀다
  const [asisRevealKey, setAsisRevealKey] = useState<string | null>(null);
  // 원본 종이에서 누른 숨은 줄(사용자 요청 2026-12-11) - 누른 때의 고름에 매인다: 고름이 바뀌거나 숨은 줄 보기를 켜면 상자가 걷힌다(shownSpot)
  const [hiddenSpot, setHiddenSpot] = useState<{ side: Side; paragraphId: number; lineId: number; pick: PickState; targetId: number | null } | null>(null);
  const [leaveHref, setLeaveHref] = useState<string | null>(null);
  // 매핑을 지울 문단 조작의 확인 창 - 서버가 applied: false와 지울 수를 알렸다
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  // 표 · 그림 오브젝트 이름 창(만들기 · 바꾸기) - 두 Tree 메뉴와 Shift+N이 같은 창을 연다
  const [objectDialog, setObjectDialog] = useState<PendingObject | null>(null);
  // 표 · 그림 게이트 창(설계 2026-12-10 table-figure-gate) - 고른 표 · 그림을 보낼 때 서버 게이트가 object면 연다
  const [gate, setGate] = useState<PendingGate | null>(null);
  // 차례대로 짝지어 보내기 창 - 두 쪽 다 둘 이상 골라 보냈을 때(설계 2026-12-15 pair-send, P1)
  const [pairAsk, setPairAsk] = useState<PairAsk | null>(null);
  // 번호 자리에서 이름을 넣는 문단(줄 단위 매핑 설계 L-name) - 번호 자리 누르기 · F2가 연다, 한 번에 하나
  const [naming, setNaming] = useState<{ side: Side; paragraphId: number } | null>(null);
  const handleNaming = useLatestCallback((side: Side, paragraphId: number | null) => setNaming(paragraphId === null ? null : { side, paragraphId }));
  // 오른쪽 칸의 탭과 Preview(보기 · 자리) - 처음 보일 때 붙이고(숨긴 칸에서는 줄 높이를 잴 수 없다) 그 뒤로는 그린 원본을 둔다
  const preview = useAssignPreview(start.tab === "new" || start.tab === "decided" ? "new" : "send");
  // 그림 · 표 줄을 눌러 짚은 원본 자리(사용자 요청 2026-12-06) - 고름이 바뀌면 끝난다(lib/preview-jump-model pickActiveJump)
  const [jump, setJump] = useState<PreviewJump | null>(null);
  // Batch 탭 - 처음 열 때 붙이고(그 전에는 목록을 받지 않는다) 마지막으로 받아들여진 보내기의 결과 수를 둔다
  const [isBatchMounted, setBatchMounted] = useState(false);
  if (preview.tab === "batch" && !isBatchMounted) setBatchMounted(true);
  // Batch 판이 놓는 보내기 - Enter가 부른다(보낼 것이 없거나 Justification 갈래면 null)
  const batchSendRef = useRef<(() => void) | null>(null);
  // New 탭 - 접은 칸에서는 보이지 않는다(글쇠도 Send의 뜻 그대로)
  const isRightFolded = useAssignLayout().rightFolded;
  const isNewShown = preview.tab === "new" && !isRightFolded;
  const isBatchTab = preview.tab === "batch" && !isRightFolded;
  const [isNewMounted, setNewMounted] = useState(false);
  if (isNewShown && !isNewMounted) setNewMounted(true);
  const [batchResult, setBatchResult] = useState<BatchResult | null>(null);
  // Batch 사유 갈래의 마지막으로 받아들여진 바꾸기에서 사유가 바뀐 행 수와 그 응답의 revision - revision이 움직이면(Ctrl+Z · 다른 쓰기) 결과 줄은 낡아 그리지 않는다
  const [justResult, setJustResult] = useState<{ rows: number; revision: number } | null>(null);
  // 글쇠를 꾹 눌러 옮기는 중인가 - 원본이 움직임 없이 바로 따라간다
  const [repeating, setRepeating] = useState(false);
  const help = useHelpPrefs("assign");
  // 숨은 줄 보기 하나(사용자 요청 2026-12-08) - 띠의 눈 단추 · H 누르고 있기가 두 Tree를 함께. 숨은 줄 · 문단은 이미 받아 두었다(서버가 모두 보낸다)
  const [withHidden, setWithHidden] = useState(false);
  // 호버 연결 · 숨은 줄 보기의 눈높이 고정이 듣는 판(.asg-board)
  const [board, setBoard] = useState<HTMLDivElement | null>(null);
  // 켜고 끌 때 두 Tree의 고른 줄은 제자리(lib/tree-pin.ts) - 끈 뒤 고른 줄로 굴리던 것(2026-12-10)을 대신한다
  const hiddenView = useHiddenView({ withHidden, setWithHidden, root: board });
  // 알림(공장 미지정 · 이름 없는 아이콘)은 단계 띠 Export의 배지 - Export 남은 일에 같은 항목이 Go와 함께 선다(사용자 결정 2026-12-11 Q1, 수는 서버 값)
  usePutStageBadge(buildExportNoticeBadge(bundleId, data.axisUndecidedAsis, data.unnamedIcons, t));
  // 아이콘 이름 창(단계 띠 Export 메뉴)에서 이름을 저장하면 줄 칩 이름이 바뀌니 다시 읽는다
  useOnIconNamesSaved(bundleId, () => void reload());
  const showHidden = hiddenView.isShown;
  // 펼치기 · 접기의 아코디언 움직임(P3) - 접힘 · 줄 펼침을 바꾸는 곳은 모두 이것을 지난다
  const foldMotion = useTreeFoldMotion(board);
  const ownJustifications = useLoaded((signal) => listBundleJustifications(bundleId, signal), `${bundleId}:${justKey}`);

  const queue = useAssignQueue(bundleId, {
    readRevision,
    onParagraph: (result, command, via) => handleParagraphResult(result, command, via),
    onObjects: (result, command) => handleObjectsResult(result, command),
    onWrite(write, command, via) {
      applyWrite(write);
      if (via !== "do") followUndoRedo(write, via);
      if (command.type === "exact_send") setBatchResult(readBatchResult(write));
      if (command.type === "justification_replace") setJustResult({ rows: countReplacedRows(write), revision: write.revision });
      noteMarkWritten(command);
      tellMarksRemoved(write.marks_removed);
      const sheetWrite = settleSheetWrite(command, write.revision);
      if (sheetWrite !== null) {
        const saved = queue.peekUndoEntry();
        // 바뀐 것이 없는 저장(채우려던 곳에 그새 글이 있다)에는 Undo가 없다 - 맨 위 칸은 그 앞의 쓰기다
        showToast(t(sheetWrite.savedKey), "ok", write.changed ? { action: { label: t("assign.undo"), run: () => enqueue({ type: "undo", expect: saved }) } } : undefined);
      }
    },
    async onConflict() {
      await reload();
      showToast(t("assign.reloaded"), "info");
    },
    onStaleUndo() {
      showToast(t("assign.hide.undoStale"), "info");
    },
    onNothingToRedo() {
      showToast(t("assign.redo.none"), "info");
    },
    async onRefused(error, command) {
      sentMulti.current = null;
      showRefusal(error);
      noteMarkRefused(command);
      // 그 글을 가진 행이 그새 없어졌다(404 justification_not_found) - revision이 그대로일 수 있어 사유 목록은 따로 다시 받는다
      if (command.type === "justification_replace") setJustVersion((version) => version + 1);
      // 되돌리기 거절 · 지워진 대상 · 문단 조작의 revision 어긋남처럼 화면이 낡았을 수 있는 거절(409 · 404, 낡은 To-be 문단으로 보낸 422)은 다시 읽어 맞춘다. 줄이 이 읽기를 기다린다 -
      // 기다리지 않으면 뒤 명령의 응답을 넣은 다음에 이 읽기(그 저장 앞의 값)가 도착해 방금 보낸 칩을 미배정으로 덮는다
      if (error instanceof ApiError && (error.status === 409 || error.status === 404 || (error.status === 422 && STALE_TARGET_CODES.has(error.rule?.code ?? "")))) await reload();
      restoreRefusedTexts(command);
      settleSheetWrite(command, null);
    },
  });
  // 바닥 시트의 표에서 쓴 것(두 글 칸 · Step No. 단계) - 쓰기 줄이 받아들였는지(그 뒤의 revision) 거절했는지(null)를 그 표에 돌려준다
  const sheetWrites = useRef(new Map<AssignCommand, SheetWrite>());

  function settleSheetWrite(command: AssignCommand, revision: number | null): SheetWrite | null {
    const found = sheetWrites.current.get(command) ?? null;
    sheetWrites.current.delete(command);
    found?.settle(revision);
    return found;
  }

  function sendSheetWrite(write: AssignCommand, savedKey: SheetWrite["savedKey"]): Promise<number | null> {
    const command: AssignCommand = write.type === "save" ? { ...write, isSheet: true } : write;
    return new Promise((settle) => {
      sheetWrites.current.set(command, { settle, savedKey });
      enqueue(command);
    });
  }

  const saveSheetText: SaveTexts = async (_target, edits) => {
    if (!canWrite || gateAsking.current) return null;
    const revisions = await Promise.all(buildRowEditCommands(edits).map((command) => sendSheetWrite(command, "export.edit.saved")));
    return revisions.includes(null) ? null : (revisions.at(-1) ?? null);
  };

  const saveSheetLevels: SaveLevels = async (ops) => {
    if (!canWrite || gateAsking.current) return null;
    return sendSheetWrite({ type: "save", ops, sources: [], pick: null }, "export.step.saved");
  };

  /** 바닥 시트의 빈 칸에서 누른 Ctrl+Z - 마지막 쓰기가 위 Tree의 보내기 · 문단 조작이면 보이지 않는 그것을 되돌리지 않는다 */
  function undoSheetWrite(): boolean {
    if (!queue.willUndoSheet()) return false;
    enqueue({ type: "undo", onlySheet: true });
    return true;
  }

  /** 멈춘 줄을 버린다 - 버린 글은 그 칸에 다시 선다 */
  function dropQueue() {
    queue.drop();
    for (const command of [...sheetWrites.current.keys()]) settleSheetWrite(command, null);
  }

  const asisIndex = useMemo(() => buildParagraphIndex(asis), [asis]);
  const tobeIndex = useMemo(() => buildParagraphIndex(tobe), [tobe]);
  const asisInfos = useMemo(() => listParagraphInfos(asis, asisIndex), [asis, asisIndex]);
  const tobeInfos = useMemo(() => listParagraphInfos(tobe, tobeIndex), [tobe, tobeIndex]);
  // 고른 To-be 문단이 받은 문단에 없으면(문단 조작으로 사라짐 · 남의 고침) 비운다 - Enter가 없는 문단으로 보내 422를 되풀이하지 않게
  if (rawPickedTargetId !== null && !tobeIndex.has(rawPickedTargetId)) setTobePick(EMPTY_PICK);
  const readAsisOwner = useCallback((lineId: number) => findLineOwner(asisIndex, lineId)?.info.paragraph.id, [asisIndex]);
  const readTobeOwner = useCallback((lineId: number) => findLineOwner(tobeIndex, lineId)?.info.paragraph.id, [tobeIndex]);
  const tobeDocumentIds = useMemo(() => (tobeFilter.length === 0 ? null : new Set(tobeFilter.map(Number))), [tobeFilter]);
  const unsettled = queue.unsettled;
  const progress = useMemo(() => countProgress(view.paragraphs.values()), [view.paragraphs]);
  // 정하지 않은 As-is - 0이면 To-be에만 있는 내용을 훑을 차례다
  const nUndecided = progress.unassigned + progress.partial;
  const newTab = useNewTab({ startView: start.tab === "decided" ? "decided" : "remaining", bundleId, revision: view.revision, isShown: isNewShown, undecided: nUndecided, unsettled });
  const isNewDecided = isNewShown && newTab.view === "decided";
  // 찾기 줄 하나(D14)와 거름 보기(D15) - 띠의 상태 거름 · 찾는 글이 두 Tree의 줄 계획에 걸린다(lib/use-tree-search.ts). 찾기는 받은 줄 안에서(두 쪽 같다)
  // To-be의 Unassigned 거름(사용자 결정 2026-12-30) - 목록을 받기 전에는 거르지 않은 채 둔다
  const tobeLeft = useTobeLeft({ bundleId, revision: view.revision, canRead: canWrite, isOn: isLeftOn, isBusy: unsettled.length > 0, known: newTab.scan.data });
  const search = useTreeSearch({ bundleId, asis: asisInfos, states: view.paragraphs, filter, tobe: tobeInfos, tobeDocumentIds, tobeLeft: isLeftOn ? tobeLeft.ids : null, showHidden });
  const { asisMatches, asisHits, openedAsisGaps, openedTobeGaps } = search;
  // 찾기로 숨긴 고름은 없는 것(사용자 요청 2026-12-06, assign-model.readFoundPick - 선 띠의 찾기 거름과 같은 집합 tobeHitIds). 고름 칠 · Send 탭의 Selected section ·
  // Enter · Also · 단추 켜짐 · 선이 모두 이 값을 읽는다. 고름 값은 남아 찾기를 지우면 돌아온다
  const pickedTargetId = readFoundPick(rawPickedTargetId, search.tobeHitIds, pickedView === search.viewKey);
  // 빈 Tree(tree-search readTreeEmptyCause) - 그 Tree 칸에 까닭과 빈 상태(한쪽만 비면 그쪽만)
  const filterName = filter === "all" ? "" : t(`assign.filter.${filter}`);
  const asisEmptyCause = readTreeEmptyCause(search.asisQuery, asisMatches?.size, filter !== "all", search.asisFoundUnfiltered, search.meaning.isPending);
  // 두 Tree는 memo다 - 까닭이 같으면 같은 객체를 넘긴다
  const asisEmptyKind = asisEmptyCause?.kind ?? null;
  const nFoundOutside = asisEmptyCause?.kind === "outside" ? asisEmptyCause.nFound : 0;
  const asisEmpty = useMemo(
    (): TreeEmpty | null => (asisEmptyKind === null ? null : { cause: asisEmptyKind === "outside" ? { kind: "outside", nFound: nFoundOutside } : { kind: asisEmptyKind }, text: search.text, filterName }),
    [asisEmptyKind, nFoundOutside, search.text, filterName],
  );
  const tobeEmptyCause = readTreeEmptyCause(search.tobeQuery, search.tobeMatches?.size, isLeftOn, search.tobeFoundUnfiltered, search.meaning.isPending);
  const tobeEmptyKind = tobeEmptyCause?.kind ?? null;
  const nTobeOutside = tobeEmptyCause?.kind === "outside" ? tobeEmptyCause.nFound : 0;
  const leftName = t("assign.filter.unassigned");
  const tobeEmpty = useMemo(
    (): TreeEmpty | null => (tobeEmptyKind === null ? null : { cause: tobeEmptyKind === "outside" ? { kind: "outside", nFound: nTobeOutside } : { kind: tobeEmptyKind }, text: search.text, filterName: leftName }),
    [tobeEmptyKind, nTobeOutside, search.text, leftName],
  );
  // 접힌 곳 안이어도 커서 문단은 남긴다 - 글쇠 이동의 차례도 이 계획을 따른다(접힌 문단은 건너뛴다). 거를 때는 거름 보기의 보이는 문단 차례
  const asisPlan = useMemo(
    () => planParagraphRows(asis, asisIndex, { folds: asisFolds, keep: rawPick.cursor, showHidden, filter: asisMatches === null ? undefined : { matches: asisMatches, openedGaps: openedAsisGaps, hits: asisHits } }),
    [asis, asisIndex, asisFolds, rawPick.cursor, showHidden, asisMatches, openedAsisGaps, asisHits],
  );
  const order = asisPlan.order;
  const filteredOrder = search.asisMatchOrder;
  const paragraphTodos = useMemo(() => listParagraphTodos(view.paragraphs.values()), [view.paragraphs]);
  const queueState = queue.state;
  const pending = useMemo(() => listPendingPicks([queueState.running, queueState.halted?.command ?? null, ...queueState.waiting].flatMap((command) => (command ? [command.payload] : []))), [queueState]);
  const changes = useMemo(() => countChangedCards(view.paragraphs.values()), [view.paragraphs]);
  const filterCounts = useMemo(() => countStateFilters(asisInfos, view.paragraphs), [asisInfos, view.paragraphs]);
  // As-is Tree 머리의 진행 막대 · 거름 - 그릴 때마다 새 요소를 주면 memo된 As-is Tree가 상관없는 그리기(사유 타자 등)에도 통째로 다시 그려진다
  const asisHeadExtra = useMemo(
    () => (
      <>
        <ProgressMeter progress={progress} changes={changes} />
        <StateFilterPicker filter={filter} counts={filterCounts} onFilter={setFilter} />
      </>
    ),
    [progress, changes, filter, filterCounts],
  );
  // To-be Tree 머리의 거름 - As-is와 같은 모양(사용자 결정 2026-12-30). 이 목록은 구성원만 읽는다
  const nLeft = tobeLeft.ids?.size ?? null;
  const isLeftStale = tobeLeft.isStale;
  const toggleLeft = useLatestCallback(() => {
    if (!isLeftOn && tobeLeft.hasFailed) tobeLeft.retry();
    setLeftOn(!isLeftOn);
  });
  const tobeHeadExtra = useMemo(() => (canWrite ? <TobeUnassignedPicker isOn={isLeftOn} count={nLeft} isStale={isLeftStale} onToggle={toggleLeft} /> : undefined), [canWrite, isLeftOn, nLeft, isLeftStale, toggleLeft]);
  const documentProgress = useMemo(() => countDocumentProgress(view.paragraphs.values()), [view.paragraphs]);
  const targetCounts = useMemo(() => countSourcesByTarget(view.paragraphs.values()), [view.paragraphs]);
  const isTobeNarrowed = search.tobeMatches !== null;
  // 거르는 동안 남은 고름(readFoundPick을 지난 것 - 지금 보기에서 누른 위 문단 · 펼친 틈의 문단)은 맞지 않아도 남는다 - 찾지 않을 때는 문단을 골라도 줄을 다시 짓지 않는다
  const tobeKeep = isTobeNarrowed ? pickedTargetId : null;

  // 거름이 가린 문단은 고름에서 빠진다 - 상태를 고쳐 쓰지 않고 그릴 때 거른다
  const pick = useMemo(() => keepVisiblePick(rawPick, order, readAsisOwner), [rawPick, order, readAsisOwner]);
  // 보낼 줄 - 고른 줄 가운데 내용 줄(그림 · 캡션 줄은 골라도 보내지 않는다, L-objline). 보내기 · 판 머리 수 · Enter 선이 같은 줄을 쓴다
  const sentLineIds = useMemo(() => pick.lines.filter((lineId) => findLineOwner(asisIndex, lineId)?.line.is_content !== false), [pick.lines, asisIndex]);
  const sources = useMemo(() => listPickSources(pick, readAsisOwner, (lineId) => findLineOwner(asisIndex, lineId)?.line.is_content !== false), [pick, readAsisOwner, asisIndex]);
  const selectedAsis = useMemo(() => new Set(pick.titles), [pick.titles]);
  const asisPickedLines = useMemo(() => groupPickedLines(pick.lines, readAsisOwner), [pick.lines, readAsisOwner]);
  // 한 문단의 줄만 골랐다 - 추천 · Enter 선 · 카드가 그 줄들의 것이다. 문단째 고른 것이나 다른 문단의 줄이 섞이면 아니다
  const isLinesOfOne = pick.titles.length === 0 && pick.paragraphs.length === 1;
  // 보낸 뒤 넘어가기(사용자 요청 2026-12-06) - 확정 표시를 잠깐 보인 뒤 다음 미배정으로. 그 사이 고름이 바뀌었으면(누르기 · 찾기 · J/K) 넘어가지 않는다
  const advanceMotion = useAdvanceMotion<AdvancePlan, PickState>((plan) => (!plan.isStaying && isAdvanceLive(plan, rawPick) ? goNextUnassigned(plan.from, plan.justSent, true) : null));
  const advancePlan = advanceMotion.pending;
  const isDwelling = isAdvanceLive(advancePlan, rawPick);
  const confirmedParagraphs = useMemo(() => (advancePlan === null ? NO_IDS : new Set(advancePlan.paragraphIds)), [advancePlan]);
  // 여럿을 보낸 고름 그대로(객체가 같은지로 본다) - 고름이 남으니 Enter를 한 번 더 눌러도 같은 보내기가 또 나가지 않게. 되돌리기 · 풀기 같은 다른 쓰기나 거절이 있으면 잊는다
  const sentMulti = useRef<{ pick: PickState; tobe: PickState } | null>(null);
  // Send 탭의 머리는 고른 것 가운데 첫 문단이다(여럿을 골랐으면 그 수를 함께 보인다)
  const headInfo = pick.cursor === null ? undefined : asisIndex.get(pick.paragraphs[0] ?? pick.cursor);
  // 추천은 고른 것 가운데 첫 문단의 것 - 그 문단이 든 100개 덩이를 한 번에 묻는다(덩이 안에서 움직이면 다시 묻지 않는다)
  // 사람이 이미 보낸 문단(배정됐거나 보내는 중) - AI 순위가 도착해도 그 후보는 바꿔 그리지 않는다(N12-R11). 렌더 중에 불린다
  const isSent = (paragraphId: number) => (view.paragraphs.get(paragraphId)?.state ?? "unassigned") !== "unassigned" || listPendingParagraphIds(unsettled).has(paragraphId);
  // 저장된 대상이 있는 문단은 추천을 저절로 받지 않는다 - Get suggestions를 누르면 그 문단만 덩이에 넣어 받는다(사용자 요청 2026-12-06, 판정 suggest-model.isSuggestAuto).
  // 누른 문단은 머리 문단이 바뀌면 그리는 중에 맞춘다(readSuggestAsked - 머무는 동안 남고, 다른 문단에 가면 풀린다)
  const headParagraphId = headInfo?.paragraph.id ?? null;
  const isAutoSuggest = (paragraphId: number) => isSuggestAuto(view.paragraphs.get(paragraphId)?.state);
  const isHeadAuto = headParagraphId !== null && isAutoSuggest(headParagraphId);
  const nextAsked = readSuggestAsked(suggestAsked, headParagraphId, isHeadAuto);
  if (nextAsked !== suggestAsked) setSuggestAsked(nextAsked);
  const askedParagraphId = aiAsked !== null && aiAsked === headParagraphId ? aiAsked : null;
  if (askedParagraphId !== aiAsked) setAiAsked(askedParagraphId);
  // 추천 목록을 AI 순위로 바꿔 그려도 되나 - 보낸 문단은 그대로 두되, 사람이 추천을 청한 문단은 AI 순위를 기다려 보인다
  const isListKept = (paragraphId: number) => paragraphId !== askedParagraphId && isSent(paragraphId);
  // 읽기만 하는 사람(구성원이 아닌 bundle.view)은 추천을 묻지 않는다 - 묻는 것이 AI 작업을 쌓고 서버도 구성원에게만 연다(사용자 결정 2026-12-14)
  const isSuggestOn = canWrite && isSuggestShown(nextAsked, headParagraphId, isHeadAuto);
  const suggestRevision = isDwelling && advancePlan !== null ? advancePlan.revision : view.revision;
  const rankModel = useAiModelChoice("section_rank");
  // 모델 목록이 오기 전에는 묻지 않는다 - 먼저 물으면 첫 덩이의 AI 작업이 탭에 기억한 모델을 싣지 못한다
  const suggestPage = canWrite && rankModel.isReady ? filterSuggestPage(pickRecommendPage(order, headParagraphId), isAutoSuggest, nextAsked) : [];
  // 문단 안 줄을 골랐으면 추천은 그 줄로(사용자 결정 2026-12-14) - 글 후보 · AI 순위 · Deleted? · 기다림 모두 고른 내용 줄(보낼 줄)의 항목을 본다.
  // 그림 · 캡션 줄만 골랐으면 보낼 줄이 없어 문단 추천 그대로다
  const linePick: LinePick | null = isSuggestOn && rankModel.isReady && headParagraphId !== null && isLinesOfOne && sentLineIds.length > 0 ? { paragraphId: headParagraphId, lineIds: sentLineIds } : null;
  const recommendations = useRecommendations(bundleId, suggestPage, tobeFilter, suggestRevision, {
    focusParagraphId: headParagraphId,
    isSent: isListKept,
    askedParagraphId,
    model: rankModel.requestModel,
    isLinePicked: linePick !== null,
  });
  const lineRecommendations = useLineRecommendations(bundleId, linePick, tobeFilter, suggestRevision, rankModel.requestModel, askedParagraphId);
  // 고른 모델을 실어 받은 답이 다른 모델의 순위를 말하면 모델 목록을 한 번 다시 받는다 - 관리자가 그 모델을 껐으면 칩이 관리자 모델로 따라간다
  if (!recommendations.isLoading) rankModel.checkAnswer(recommendations.aiModels.values());
  if (linePick !== null && !lineRecommendations.isLoading && lineRecommendations.aiModel !== "") rankModel.checkAnswer([lineRecommendations.aiModel]);
  // 답은 AI 없음인데 목록에는 모델이 있다(또는 그 반대) - 모델이 모두 꺼졌거나 다시 켜진 것이니 목록을 한 번 다시 받는다
  if (suggestPage.length > 0 && !recommendations.isLoading && !recommendations.failed) rankModel.checkAvailability(recommendations.aiState === "off");
  // 지금 보이는 추천 - 고른 줄이 있으면 그 줄의 것, 아니면 머리 문단의 것
  const headSuggest =
    linePick !== null
      ? lineRecommendations
      : {
          candidates: headParagraphId === null ? undefined : recommendations.byParagraph.get(headParagraphId),
          deletedHint: headParagraphId !== null && recommendations.deletedHints.has(headParagraphId),
          aiPending: headParagraphId !== null && recommendations.aiPendingParagraphs.has(headParagraphId),
          aiModel: headParagraphId === null ? "" : (recommendations.aiModels.get(headParagraphId) ?? ""),
          aiSwitchedFrom: headParagraphId === null ? "" : (recommendations.aiSwitched.get(headParagraphId) ?? ""),
          aiState: recommendations.aiState,
          failed: recommendations.failed,
          isLoading: recommendations.isLoading,
          isRefreshing: recommendations.isRefreshing,
        };
  // 추천을 보이지 않는 문단(눌러야 받는 보낸 문단)에서는 덩이를 다시 받는 중이어도 기다리지 않는다 - 나무에서 고른 To-be 문단은 그대로 보낸다
  // 탭에 기억한 모델이 목록을 기다리는 동안도 받는 중이다 - 빈 목록 · "고르세요" 알림이 먼저 뜨지 않게
  const suggestLoading = isSuggestOn && (headSuggest.isLoading || !rankModel.isReady);
  // 고른 문단의 AI 순위를 기다리는 동안(P4)은 글 추천을 보이지 않는다 - 목록 · 가리킴 · 선 · 숫자 글쇠 모두 후보가 없는 것처럼 두고, 보내기(Enter · Ctrl+Enter ·
  // Assign · Also)는 아래 assign()과 단추가 막는다. 기다림이 AI_RANK_WAIT_MS를 넘으면 글자 추천을 먼저 볼 단추가 뜨고, 누르지 않으면 계속 기다린다
  const aiWaitInput = {
    aiState: headSuggest.aiState,
    isParagraphPending: headSuggest.aiPending,
    isRefreshing: headSuggest.isRefreshing && !(headParagraphId !== null && isListKept(headParagraphId)),
    // 고른 줄은 문단이 일부 보내졌어도 기다린다 - 이미 보낸 줄은 서버가 AI에 묻지 않아 ai_pending이 거짓이다
    isSent: linePick === null && headParagraphId !== null && isListKept(headParagraphId),
    failed: headSuggest.failed,
  };
  const waitKey = linePick === null ? String(headParagraphId) : `${headParagraphId}:${linePick.lineIds.join(",")}`;
  if (skippedWait !== null && skippedWait !== waitKey) setSkippedWait(null);
  const isRankWaiting = isSuggestOn && isAiRankWaiting({ ...aiWaitInput, isSkipped: skippedWait === waitKey });
  const isAiWaitLong = useDelayedFlag(isRankWaiting, AI_RANK_WAIT_MS, waitKey);
  // To-be Unassigned 거름을 켠 채 As-is를 고르면(사용자 결정 2026-12-30) - 거름은 그대로 두고, 그 As-is가 간 곳 · 이전에 보낸 곳 · 추천 · 누른 Batch 행이 갈 곳과 방금 보낸 곳을
  // 맞지 않아도 흐리게 함께 보인다. 찾기까지 걸렸으면 찾기에 걸린 것만(결과가 먼저)
  const justSent = useMemo(() => listPendingTargetIds(pending, readTobeOwner), [pending, readTobeOwner]);
  if (justSent.length > 0 && justSent !== lastSent) setLastSent(justSent);
  const tobeHitIds = search.tobeHitIds;
  const isLeftFiltering = isLeftOn && isTobeNarrowed;
  const shownCandidates = isLeftFiltering && isSuggestOn && !isRankWaiting ? headSuggest.candidates : undefined;
  const tobeContext = useMemo(() => {
    if (!isLeftFiltering) return NO_IDS;
    const states = pick.paragraphs.flatMap((id) => view.paragraphs.get(id) ?? []);
    const ids = [
      ...states.flatMap((state) => [...listSentTargetIds(state), ...(state.recheck?.targets ?? []).flatMap((target) => target.paragraph_id ?? [])]),
      ...(shownCandidates ?? []).map((candidate) => candidate.paragraph_id),
      ...(batchFocus !== null && batchFocus.paragraphId === pick.cursor ? batchFocus.targets.map((target) => target.paragraphId) : []),
      ...lastSent,
    ];
    return new Set(tobeHitIds === null ? ids : ids.filter((id) => tobeHitIds.has(id)));
  }, [isLeftFiltering, pick, view.paragraphs, shownCandidates, batchFocus, lastSent, tobeHitIds]);
  const tobeKept = useMemo(() => (isLeftFiltering && tobeHitIds === null ? new Set(rawTobePick.paragraphs) : NO_IDS), [isLeftFiltering, tobeHitIds, rawTobePick.paragraphs]);
  const { tobeMatches, tobeHits } = search;
  const tobePlan = useMemo(
    () =>
      planParagraphRows(tobe, tobeIndex, {
        folds: tobeFolds,
        keep: tobeKeep,
        showHidden,
        documentIds: tobeDocumentIds,
        filter: tobeMatches === null ? undefined : { matches: tobeMatches, openedGaps: openedTobeGaps, hits: tobeHits, context: tobeContext, kept: tobeKept },
      }),
    [tobe, tobeIndex, tobeFolds, tobeKeep, showHidden, tobeDocumentIds, tobeMatches, openedTobeGaps, tobeHits, tobeContext, tobeKept],
  );
  const tobePick = useMemo(() => readShownTargets(rawTobePick, pickedTargetId, tobePlan.order, readTobeOwner), [rawTobePick, pickedTargetId, tobePlan.order, readTobeOwner]);
  // 고름이 닿은 To-be 문단(문단째 · 그 안의 줄) - 받은 곳 · 선이 읽는다. 보낼 대상은 tobeTargets
  const pickedTargetIds = tobePick.paragraphs;
  const tobeTargets = useMemo(() => listPickSources(tobePick, readTobeOwner), [tobePick, readTobeOwner]);
  const tobePickedLines = useMemo(() => groupPickedLines(tobePick.lines, readTobeOwner), [tobePick.lines, readTobeOwner]);
  const whole = useMemo(() => ({ asis: isWholeObjectPick(pick, asisIndex), tobe: isWholeObjectPick(tobePick, tobeIndex) }), [pick, asisIndex, tobePick, tobeIndex]);
  // 여럿 고름(한쪽이라도 둘 이상, 제품 명세 §2.3 "여럿:여럿 짝 보내기") - 추천은 문단 하나 기준이라 쉰다(사용자 결정 2026-12-15):
  // 목록 · 가리킴 · 숫자 글쇠 · AI 순위 기다림 모두 후보가 없는 것처럼. 보낼 To-be 수는 listSendTargets와 같다
  const multiShape = readMultiPickShape(sources.length, tobeTargets.length, whole);
  // 서버 상한을 넘은 고름 - 띠가 알리고 판단 단추를 끈다(보내기 · 풀기의 글쇠는 send · clearSources가 같은 값으로 막는다)
  const sendBlock = readSendBlock(sources.length, tobeTargets.length);
  const isAiWaiting = multiShape === null && isRankWaiting;
  const candidates = (headParagraphId === null || isAiWaiting || !isSuggestOn || multiShape !== null ? undefined : headSuggest.candidates) ?? NO_CANDIDATES;
  // 나무에서 고른 To-be 문단이 지금 고름의 것인가 - Shift로 넓혀 커서가 옮겨 가도 고를 때의 문단이 고름 안에 있으면 그렇다
  const pickedForSubject = isPickedForSubject(pick, pickedFor);
  // 추천 가리킴(lib/suggest-model.ts) - 고른 대상(문단 · 줄들)이 바뀌면 지난 가리킴을 버린다(그리는 중에 맞춘다 - K로 돌아와도 남지 않는다)
  const subjectKey = readSubjectKey(sources);
  if (armed !== null && (pick.cursor !== armed.paragraphId || pick.paragraphs.length !== 1 || pick.lines.length > 0)) setArmed(null);
  if (tobeArmed !== null && (rawPickedTargetId !== tobeArmed.paragraphId || rawTobePick.paragraphs.length !== 1 || rawTobePick.lines.length > 0)) setTobeArmed(null);
  if (pointer !== null && pointer.subject !== subjectKey) setPointer(null);
  // As-is를 다른 문단으로 고르면 나무에서 고른 To-be 문단을 푼다(사용자 요청 2026-12-07). 고른 때의 문단이 고름 안에 남으면(Shift+J로 넓힘 · 그 문단의 줄) 그대로 - Enter가 그 문단으로 보낸다.
  // Preview가 To-be만 보는 중이면 남긴다(To-be 원본을 보며 As-is를 고르는 중이다). 고름이 바뀐 그림에서만 본다 - 보기를 바꾼다고 풀리지 않게
  if (subjectKey !== seenSubject) {
    setSeenSubject(subjectKey);
    if (rawPickedTargetId !== null && !pickedForSubject && !(preview.isShown && preview.mode === "tobe")) {
      setTobePick(EMPTY_PICK);
    }
  }
  // 찾기 · 상태 거름을 풀었다(사용자 요청 2026-12-16) - 고름은 그대로 두고 두 Tree가 고른 문단(줄을 골랐으면 그 줄)에 바로 선다(굴러가지 않는다, 2026-12-30). 거름 보기는 접힘을 듣지 않으니
  // 접힌 윗문단을 펴고, 걸린 줄로만 보이던 고른 줄이 사라지지 않게 줄도 편다. 찾기 글은 미룬 글이라 글쇠가 아니라 두 Tree가 거르지 않게 된 그림에서 본다
  const narrowing = { find: search.asisQuery !== null, filter: filter !== "all", tobe: isTobeNarrowed };
  if (narrowing.find !== seenNarrowing.find || narrowing.filter !== seenNarrowing.filter || narrowing.tobe !== seenNarrowing.tobe) {
    setSeenNarrowing(narrowing);
    const { cursor } = pick;
    if (cursor !== null && ((seenNarrowing.find && !narrowing.find) || (seenNarrowing.filter && !narrowing.filter))) {
      setAsisFolds((prev) => revealInFolds(prev, asisIndex, cursor));
      const lines = asisPickedLines.get(cursor) ?? NO_LINE_IDS;
      setAsisLines((prev) => openLinesToReach(prev, cursor, readReasonReach(asisIndex.get(cursor), lines)));
      setScrollTo({ ...revealParagraph(cursor, lines), isInstant: true });
    }
    if (pickedTargetId !== null && seenNarrowing.tobe && !narrowing.tobe) {
      const lines = tobePickedLines.get(pickedTargetId) ?? NO_LINE_IDS;
      setTobeFolds((prev) => revealInFolds(prev, tobeIndex, pickedTargetId));
      setTobeLines((prev) => openLinesToReach(prev, pickedTargetId, readReasonReach(tobeIndex.get(pickedTargetId), lines)));
      setTobeScrollTo({ ...revealParagraph(pickedTargetId, lines), isInstant: true });
    }
  }
  const armedIndex = findPointedIndex(pointer, subjectKey, candidates);
  const pointedCandidate = armedIndex === null ? undefined : candidates[armedIndex];
  // 사람이 가리킨 줄 칸의 근거 줄(사용자 결정 2026-12-15 줄 추천 Q4 A) - 있으면 Enter · 숫자 글쇠 · Also가 그 줄로 보내고, Enter 선도 그 줄로 간다
  const pointedLines = readPointedLines(pointer, subjectKey, candidates);
  // 다시 확인할 문단(고친 파일로 바꿈, 사용자 결정 2026-12-29) - 문단째 고른 동안만. Enter는 추천 카드나 나무에서 따로 고르지 않았으면 이전에 보낸 곳이다(추천 · AI 순위를 기다리지 않는다)
  const recheck = headParagraphId !== null && multiShape === null && pick.lines.length === 0 && !pending.has(`paragraph:${headParagraphId}`) ? (view.paragraphs.get(headParagraphId)?.recheck ?? null) : null;
  const isRecheckArmed = recheck !== null && pointer !== null && pointer.subject === subjectKey && pointer.targetId === RECHECK_POINT;
  const isRecheckPointed = recheck !== null && armedIndex === null && (isRecheckArmed || !pickedForSubject);
  const recheckTarget = isRecheckPointed ? recheck.targets.find((target) => target.paragraph_id !== null) : undefined;
  const recheckTargetId = recheckTarget?.paragraph_id ?? null;
  const shownPointer = isRecheckPointed ? null : readShownPointer(pointer, subjectKey, candidates, pickedForSubject);
  // To-be Tree가 따로 칠하는 가리킨 문단(처음엔 Enter가 갈 1) - 나무에서 사람이 고른 문단(pickedTargetId)과 섞지 않는다. U3의 선 · 흐림도 이 값을 읽는다
  const pointedTargetId = isRecheckPointed ? recheckTargetId : shownPointer === null ? null : (candidates[shownPointer]?.paragraph_id ?? null);
  // 가리킨 추천의 근거 줄(사용자 결정 2026-12-15 줄 추천 Q2) - To-be Tree와 Preview가 그 줄을 옅게 짚는다. 응답의 배열 그대로라 같은 답이면 같은 값이다
  const pointedReasonIds = (shownPointer === null ? undefined : candidates[shownPointer]?.reason_line_ids) ?? NO_REASON_LINES;
  // 가리킨 카드의 근거 줄에 올렸거나 그 줄 보내기를 가리켰다(시안 2) - To-be Tree의 근거 줄에 꼬리표 · 테두리, Enter 선 끝이 섹션 머리 대신 그 줄로
  const isReasonHot = shownPointer !== null && pointedReasonIds.length > 0 && (pointedLines !== null || (reasonHover !== null && reasonHover.subject === subjectKey && reasonHover.index === shownPointer));
  const hotReason = isReasonHot && pointedTargetId !== null ? readReasonLine(tobeIndex.get(pointedTargetId), pointedReasonIds) : null;
  const reasonTag = hotReason === null ? null : t("assign.recommend.reasonTag", { label: hotReason.from === hotReason.to ? t("assign.recommend.reasonLine", { n: hotReason.from }) : t("assign.recommend.reasonLines", { lines: hotReason.span }) });
  // Enter가 지금 보낼 To-be 문단 - 보내기(assign)와 두 Tree 사이의 흐르는 Enter 선이 같은 판정 하나를 읽는다(사용자 요청 2026-12-06)
  // 누른 Batch 행 - 그동안 선 · 밝힘은 그 행의 갈 곳을 따른다(Batch 행은 고르지 않는다, 사용자 요청 2026-12-06). Batch 탭에서 Enter는 체크한 후보를 한 번에
  // 보내므로(사용자 결정 2026-12-23) 문단 하나의 Enter 대상은 없다 - Enter 선도 긋지 않는다
  const shownBatch =
    batchFocus !== null && batchFocus.targets.length > 0 && isBatchTab && multiShape === null && pick.cursor !== null && asisIndex.get(pick.cursor)?.paragraph.id === batchFocus.paragraphId
      ? batchFocus
      : null;
  const isBatchShown = shownBatch !== null;
  const batchLineIds = useMemo(() => (batchFocus === null ? NO_REASON_LINES : batchFocus.targets.flatMap((target) => target.lineIds)), [batchFocus]);
  const batchParagraphIds = useMemo(() => new Set(batchFocus === null ? [] : batchFocus.targets.map((target) => target.paragraphId)), [batchFocus]);
  const enterTarget = isBatchTab ? null : isRecheckPointed ? (recheckTargetId === null ? null : { paragraphId: recheckTargetId, origin: "human" as const }) : pickEnterTarget({ pointed: pointedCandidate, isAiWaiting, candidates, isLoading: suggestLoading, pickedTargetId, pickedForSubject });
  // 두 Tree 사이의 선과 To-be 흐림(D11 · D13) - 커서 문단의 서버 풀이와 그 문단의 추천으로 무엇을 잇고 밝힐지 정한다(lib/link-lines.ts)
  const tobeShown = useMemo(() => buildTobeShown(tobePlan.items, isTobeNarrowed), [tobePlan.items, isTobeNarrowed]);
  const cursorInfo = pick.cursor === null ? undefined : asisIndex.get(pick.cursor);
  const cursorParagraphId = cursorInfo?.paragraph.id ?? null;
  const cursorKey = cursorInfo?.paragraph.label ?? "";
  const cursorState = cursorParagraphId === null ? undefined : view.paragraphs.get(cursorParagraphId);
  // 추천은 Send 탭 머리 문단의 것 - 커서 문단이 그 문단일 때만 잇는다
  const cursorCandidates = cursorParagraphId !== null && headParagraphId === cursorParagraphId ? candidates : NO_CANDIDATES;
  const isSearching = search.query !== null;
  // 줄을 펼친 문단에서는 자기 대상을 가진 줄에서 선이 나간다(P8 link-lines.listSentOrigins)
  const cursorLinks = useTobeLinks({
    cursorParagraphId,
    cursorKey,
    state: cursorState,
    candidates: cursorCandidates,
    pickedTargetId,
    enterTargetId: enterTarget?.paragraphId ?? null,
    enterLines: isLinesOfOne ? sentLineIds : NO_LINE_IDS,
    index: tobeIndex,
    shown: tobeShown,
    isSearching,
    isMultiPick: multiShape !== null,
    openParagraphs: openAsis,
    batchTargets: shownBatch?.targets,
    enterTobeLines:
      enterTarget === null ? NO_LINE_IDS
      : recheckTarget !== undefined ? (recheckTarget.line_id === null ? NO_LINE_IDS : [recheckTarget.line_id])
      : pointedLines !== null && enterTarget.paragraphId === pointedCandidate?.paragraph_id ? pointedLines
      // 근거 줄에 올린 동안은 선이 그 줄을 미리 보인다 - Enter는 그대로 섹션째(줄로 보내기는 단추를 누른 뒤)
      : isReasonHot && enterTarget.paragraphId === pointedTargetId ? pointedReasonIds
      : tobePick.titles.includes(enterTarget.paragraphId) ? NO_LINE_IDS : (tobePickedLines.get(enterTarget.paragraphId) ?? NO_LINE_IDS),
  });
  // As-is를 여럿 골랐거나 To-be만 골랐으면 저장된 짝마다 선(사용자 결정 2026-12-29, lib/link-spread.ts) - 짝 창이 정하는 여럿:여럿은 Enter 선이 없다
  const asisShown = useMemo(() => buildTobeShown(asisPlan.items, isSearching), [asisPlan.items, isSearching]);
  const links = useSpreadLinks(cursorLinks, {
    paragraphIds: pick.paragraphs.length > 1 ? pick.paragraphs : NO_PARAGRAPHS,
    targetIds: pick.paragraphs.length === 0 ? pickedTargetIds : NO_PARAGRAPHS,
    states: view.paragraphs,
    asisIndex,
    asisShown,
    index: tobeIndex,
    shown: tobeShown,
    openParagraphs: openAsis,
    nextTargetId: pickedTargetIds.length === 1 ? (enterTarget?.paragraphId ?? null) : null,
  });
  const originKeys = useMemo(() => (links.isSpread ? [...new Set(links.ends.map(getOriginRowKey))] : NO_KEYS), [links]);
  // To-be만 골랐을 때 오른쪽 칸의 받은 곳
  const received = useMemo(() => {
    if (pick.paragraphs.length > 0 || pickedTargetIds.length === 0) return null;
    const targets = pickedTargetIds.flatMap((id) => tobeIndex.get(id) ?? []);
    const plan = targets.length === 0 ? null : planReceived(pickedTargetIds, view.paragraphs, asis, tobe);
    return plan === null ? null : { targets, plan };
  }, [pick.paragraphs, pickedTargetIds, view.paragraphs, asis, tobe, tobeIndex]);
  // 고른 줄이 하위 문단이면 그 조상 줄에, 그리고 줄만 고른 문단 자신에 한 단계 낮은 선택 톤(P5 · P8, 두 Tree 같게).
  // 판정은 tree-model.listPickAncestors 하나(깊이만큼 위로 걷는 값싼 계산 - 행은 참거짓만 받아 바뀐 줄만 다시 그린다).
  // 고름이 그대로면 같은 집합 - 그릴 때마다 새 집합이면 사유 타자 · 호버 같은 상관없는 그리기에도 memo된 두 Tree가 통째로 다시 그려진다
  const asisAncestors = useMemo(() => listPickAncestors(pick, (id) => asisIndex.get(id)?.parentId), [pick, asisIndex]);
  const tobeAncestors = useMemo(() => listPickAncestors(tobePick, (id) => tobeIndex.get(id)?.parentId), [tobePick, tobeIndex]);
  // 숨은 줄 보기 동안 고른 문단에 숨은 줄이 있으면 펼쳐 보인다(사용자 요청 2026-12-10) - 상태가 아니라 보이는 동안만 더한다(끄면 원래대로).
  // 사람이 닫은 문단은 더하지 않는다 - 더하면 다시 눌러 접을 때 접혔다 바로 펴져 튄다(사용자 보고 2026-12-10)
  const hiddenOpenAsis = showHidden && !isClosedByPerson(asisLines, pick.cursor) ? pick.cursor : null;
  const hiddenOpenTobe = showHidden && !isClosedByPerson(tobeLines, pickedTargetId) ? pickedTargetId : null;
  const shownOpenAsis = useMemo(() => addHiddenLinesOpen(openAsis, hiddenOpenAsis, asisIndex), [openAsis, hiddenOpenAsis, asisIndex]);
  const shownOpenTobe = useMemo(() => addHiddenLinesOpen(openTobe, hiddenOpenTobe, tobeIndex), [openTobe, hiddenOpenTobe, tobeIndex]);
  const pickedTargets = useMemo(() => (pickedTargetIds.length === 0 ? NO_IDS : new Set(tobePick.titles)), [pickedTargetIds, tobePick.titles]);
  const readHoverEnds = (paragraphId: number | null) => listHoverEnds(paragraphId, links, paragraphId === null ? undefined : view.paragraphs.get(paragraphId), tobeIndex, tobeShown, openAsis);
  const jumpBasis = formatJumpBasis(pick, pickedTargetId, pointedTargetId);
  // As-is 쪽 상자는 As-is 고름에, To-be 쪽은 보낼 곳까지 매인다(As-is를 옮기면 보낼 곳은 어차피 풀린다)
  const shownSpot = hiddenSpot !== null && !showHidden && hiddenSpot.pick === rawPick && (hiddenSpot.side === "asis" || hiddenSpot.targetId === rawPickedTargetId) ? hiddenSpot : null;
  const paperSpot = (side: Side) => (shownSpot?.side === side ? { lineId: shownSpot.lineId, onShow: handleShowHiddenSpot } : null);
  const originalSubject = preview.isMounted ? applyAsisJump(readOriginalPick(pick, asisIndex), pickActiveJump(jump, "asis", jumpBasis), asis) : null;

  /** 글쇠로 연 탭 · 도움말은 접힌 칸에서 보이지 않는다 - 칸을 편다 */
  function unfoldRight() {
    if (readAssignLayout().rightFolded) setRightFolded(false);
  }

  // 설명서에 묻기를 문단 · 알림에서 열 때의 고름 - 하나라도 바뀌면 그 문단 · 알림은 지금 상황이 아니다(use-manual-chat readCurrentAsk)
  const askBasis = [bundleId, rawPick, rawTobePick];
  const handleAskNotice = useLatestCallback((notice: string) => openManualChat({ notice, basis: askBasis }));
  const handleAskParagraph = useLatestCallback((side: Side, subject: MenuSubject, row: Element) => {
    const { x, y, width, height } = row.getBoundingClientRect();
    openManualChat({ subject: { side, paragraphId: subject.info.paragraph.id, nLines: subject.kind === "line" ? subject.lines.length : 0 }, avoid: { x, y, w: width, h: height }, basis: askBasis });
  });

  /** 막힌 사람에게 뜨는 알림 - 하려던 일이 안 된 까닭이라 설명서에 바로 묻는 단추를 단다(사용자 결정 2026-12-16 S2) */
  function showStuckToast(text: string, tone: "info" | "error" = "info") {
    showToast(text, tone, { action: { label: t("manualChat.askNotice"), run: () => handleAskNotice(text) } });
  }

  /** 거절 알림 - 업무 규칙 거절이면 묻는 단추를 달고, 망 · 서버 오류는 설명서에 답이 없어 알림만 */
  function showRefusal(error: unknown) {
    const text = humanizeApiError(error, t);
    if (error instanceof ApiError && error.rule !== null) showStuckToast(text, "error");
    else showToast(text, "error");
  }

  /** 보낼 To-be 문단이 없다 - 알린다(두 Tree는 어느 폭에서도 가려지지 않는다) */
  function askForTarget() {
    showStuckToast(t("assign.needNode"));
  }

  useScrollIntoView(scrollTo);
  useScrollIntoView(tobeScrollTo);
  // 보내지 못해 멈춘 쓰기가 있으면 떠나기 전에 묻는다 - 떠나면 그 쓰기는 사라진다
  useLeaveGuard(queueState.halted !== null, setLeaveHref);

  const readIndex = (side: Side): ParagraphIndex => (side === "asis" ? asisIndex : tobeIndex);
  const readParent = (side: Side) => (id: number) => readIndex(side).get(id)?.parentId ?? undefined;

  /** 고른 문단 아래 접힌 문단을 끝까지 편다(P3) - 바뀌는 것이 있을 때만, 글쇠를 꾹 누르는 동안은 움직임 없이. 사람이 접은 문단도 다시 고르면 편다.
   * 찾는 동안은 접힘을 듣지 않아 화면은 그대로이고, 찾기를 지우면 펼쳐져 있다 */
  function unfoldUnder(side: Side, paragraphId: number, animate: boolean) {
    const folds = side === "asis" ? asisFolds : tobeFolds;
    const update = side === "asis" ? setAsisFolds : setTobeFolds;
    if (unfoldSubtree(folds.paragraphs, paragraphId, readParent(side)) === folds.paragraphs) return;
    const change = () => update((prev) => setFoldSet(prev, "paragraphs", unfoldSubtree(prev.paragraphs, paragraphId, readParent(side))));
    if (animate) foldMotion.open(change);
    else change();
  }

  /** 접기 · 펴기(Tree 줄 · 문서 머리의 쉐브론) - 접을 때는 아래 줄이 닫힌 뒤에 상태가 바뀐다. As-is는 커서 문단이 접힌 곳 안이어도 남는다(planParagraphRows keep) */
  function toggleFold(side: Side, kind: keyof TreeFolds, id: number, rowSelector: string) {
    const folds = side === "asis" ? asisFolds : tobeFolds;
    const update = side === "asis" ? setAsisFolds : setTobeFolds;
    if (!folds[kind].has(id)) foldMotion.close(rowSelector, "subtree", () => update((prev) => setFoldSet(prev, kind, addId(prev[kind], id))), side === "asis" ? ASIS_KEPT_ROW : undefined);
    else foldMotion.open(() => update((prev) => setFoldSet(prev, kind, removeIds(prev[kind], [id]))));
  }

  /** 줄 펼침(두 Tree 같은 꼴) - 점 · → · ← */
  function setLinesOpen(side: Side, id: number, isOpening: boolean) {
    const state = side === "asis" ? asisLines : tobeLines;
    const update = side === "asis" ? setAsisLines : setTobeLines;
    if (isOpening) {
      if (state.manual.has(id)) return;
      // 저절로 연 줄이면 이미 보인다 - 사람의 것으로만 바꾼다(남고, 앞 줄만 보이던 글이 모두 보인다)
      if (isLinesOpen(state, id)) update((prev) => openLinesByPerson(prev, id));
      else foldMotion.open(() => update((prev) => openLinesByPerson(prev, id)));
      return;
    }
    // 숨은 줄 보기로만 펼친 문단도 닫는다 - closeLinesByPerson이 닫은 것으로 남겨 다시 펴지 않는다
    if (!isLinesOpen(state, id) && !(side === "asis" ? shownOpenAsis : shownOpenTobe).has(id)) return;
    foldMotion.close(`[data-testid="assign-para-${id}"]`, "block", () => update((prev) => closeLinesByPerson(prev, id)));
  }

  /** 그 문단에 펼칠 줄이 있는가 - 모르는 문단(조작 중 사라짐)은 있다고 본다 */
  function readHasLinesBelow(side: Side, id: number): boolean {
    const info = readIndex(side).get(id);
    return info === undefined || hasLinesBelow(info, showHidden);
  }

  /** 앞서 저절로 연 줄을 접는다 - 기다리는 사이 그 줄을 다시 골랐거나 사람이 열고 닫았으면(더는 closing이 아니다) 그대로 둔다 */
  const closeWaitingLines = useLatestCallback((side: Side, id: number) => {
    if ((side === "asis" ? asisLines : tobeLines).closing !== id) return;
    const update = side === "asis" ? setAsisLines : setTobeLines;
    foldMotion.close(`[data-testid="assign-para-${id}"]`, "block", () => update((prev) => settleClosing(prev, id)));
  });

  /** 고른 문단의 줄을 저절로 연다(P3 드릴인) - Tree마다 하나, 앞서 저절로 연 줄은 닫힌다. 사람이 연 줄은 건드리지 않는다.
   * isCalm - 마우스로 눌렀다: 새것이 펼쳐진 뒤에 앞 것을 접는다. 글쇠로 잇달아 옮기거나 굴려 보일 때는 함께 여닫는다(앞 것이 쌓였다 튀지 않게) */
  function autoOpenLines(side: Side, id: number, animate: boolean, isCalm = false) {
    const state = side === "asis" ? asisLines : tobeLines;
    const update = side === "asis" ? setAsisLines : setTobeLines;
    // 펼칠 줄이 없는 문단은 열지 않는다 - 고른 줄은 그림자로 떠 보인다(data-leaf, 사용자 요청 2026-12-07)
    const hasBelow = readHasLinesBelow(side, id);
    const next = pickAutoOpen(state, id, hasBelow);
    if (next === state) return;
    const open = () => update((prev) => pickAutoOpen(prev, id, hasBelow));
    if (animate && next.auto !== null) foldMotion.open(open);
    else open();
    // 앞서 저절로 연 줄은 닫히는 움직임 동안 남았다가 빠진다 - 연 것을 먼저 줄 세워야 움직임이 없을 때 남은 것이 바로 빠진다
    const closing = next.closing;
    if (closing === null || closing === state.closing) return;
    const settle = () => update((prev) => settleClosing(prev, closing));
    if (!animate) settle();
    else if (isCalm && next.auto !== null) foldMotion.closeAfterOpen(`[data-testid="assign-para-${id}"]`, () => closeWaitingLines(side, closing));
    else foldMotion.close(`[data-testid="assign-para-${closing}"]`, "block", settle);
  }

  /** 그 As-is 문단으로 간다 - 접힌 윗문단 · 문서 안이면 펼쳐 보이게 하고(커서 문단은 접힌 곳 안이어도 남지만 어디인지 보이게), 그 아래도 끝까지 편다(P3). 새 고름을 돌려준다 */
  function moveTo(paragraphId: number, smooth = false): PickState {
    if (asisIndex.has(paragraphId)) {
      const folds = revealInFolds(asisFolds, asisIndex, paragraphId);
      const next = setFoldSet(folds, "paragraphs", unfoldSubtree(folds.paragraphs, paragraphId, readParent("asis")));
      if (next !== asisFolds) foldMotion.open(() => setAsisFolds(next));
    }
    autoOpenLines("asis", paragraphId, true);
    const next = pickParagraph(paragraphId);
    setPick(next);
    setScrollTo(scrollToParagraph(paragraphId, smooth));
    return next;
  }

  // 호버 연결(D24) - 짚은 것과 이어진 곳. 원본 종이의 문단을 누르면 커서가 그 문단으로(hv6)
  // To-be 원본 종이의 문단을 누르면 To-be Tree가 그 문단을 골라 보이게 한다(As-is 종이와 같은 길) - 선언 차례가 뒤인 처리기는 부를 때 읽는다
  const handleAsisPaperPick = useLatestCallback((paragraphId: number, lineId: number) => pickOnPaper("asis", paragraphId, lineId));
  const handleTobePaperPick = useLatestCallback((paragraphId: number, lineId: number) => pickOnPaper("tobe", paragraphId, lineId));
  const hover = useHoverLinks({ root: board, states: view.paragraphs, asisInfos, asisIndex, tobeIndex, tobeShown, onPaperPick: handleAsisPaperPick, onTobePaperPick: handleTobePaperPick });

  // 행(memo)에 내려가는 처리기는 늘 같은 함수다 - 커서를 옮길 때 바뀐 행만 다시 그린다
  // 줄 누르기의 기억(사용자 요청 2026-12-07) - 그리지 않는 값이라 ref다. 두 번 누르기의 첫 누르기 때 그 줄이 이미 골라져 있었는가,
  // 고른 문단을 다시 눌러 여닫은 것(두 번 누르기로 Preview를 열면 첫 누르기의 여닫기를 되돌린다)
  const lineWasPicked = useRef(false);
  const reclickFold = useRef<{ side: Side; id: number; wasOpen: boolean } | null>(null);

  /** 고른 문단을 다시 눌렀다 - 펼칠 줄이 있으면 여닫고, 두 번 누르기의 둘째 누르기는 건너뛴다(첫 누르기가 이미 했다) */
  function toggleOnReclick(side: Side, id: number, count: number | undefined) {
    if (!isFirstPress(count) || !readHasLinesBelow(side, id)) return;
    const wasOpen = (side === "asis" ? shownOpenAsis : shownOpenTobe).has(id);
    reclickFold.current = { side, id, wasOpen };
    setLinesOpen(side, id, !wasOpen);
  }

  /**
   * 줄을 겨눴다 - 누른 줄이 한 번 부드럽게 반짝이고 이어 잡힌 문단 줄이 반짝인다(사용자 요청 2026-12-07 - 아래를 눌렀는데 위가 잡혀 누르기가 틀린 것처럼 보였다).
   * CSS 애니메이션(data-flash, styles/assign.css)을 누르기 처리 안에서 다시 걸고 끝나면 뗀다 - 이펙트 · 타이머가 없다
   */
  function flashArmedLine(paragraphId: number, lineId: number) {
    for (const selector of [`[data-testid="assign-line-${lineId}"]`, `[data-testid="assign-para-${paragraphId}"]`]) flashRow(document.querySelector<HTMLElement>(selector));
  }

  /** 줄 하나를 한 번 반짝인다(data-flash - 고르지 못한 자리는 data-refused) - 없는 줄(접힌 곳)이면 아무것도 */
  function flashRow(element: HTMLElement | null, mark: "data-flash" | "data-refused" = "data-flash") {
    if (element === null) return;
    element.removeAttribute(mark);
    void element.offsetWidth; // 다시 걸기 - 지운 뒤 한 번 재야 같은 애니메이션이 처음부터 돈다
    element.setAttribute(mark, "");
    // 안쪽 글("한 번 더" 안내)의 animationend도 거품으로 올라온다 - 이 줄 자신의 반짝임이 끝날 때만 뗀다
    const handleEnd = (event: AnimationEvent) => {
      // 숨은 줄은 나타나는 움직임(asg-hidden-in)이 먼저 끝난다 - 반짝임의 끝만
      if (event.target !== element || !event.animationName.startsWith(mark === "data-flash" ? "asg-flash" : "asg-refused")) return;
      element.removeAttribute(mark);
      element.removeEventListener("animationend", handleEnd);
    };
    element.addEventListener("animationend", handleEnd);
  }

  // As-is를 눌렀다 - 글쇠(→ · ← · Shift+J/K · N · Shift+H · F2)의 대상은 마지막으로 누른 Tree다. As-is 고름이 그대로여도(같은 문단 다시 누르기 · 그 문단 줄의
  // 첫 누르기) To-be 쪽 글쇠 표시를 푼다 - 남기면 글쇠가 전에 고른 To-be 줄에 썼다(검토 F3). 보낼 곳(To-be 줄 고름)은 그대로 둔다
  function takeKeysToAsis() {
    setTargetKeysPick(null);
    setTobeLineKeysPick(null);
  }

  // To-be를 먼저 여럿(문단 · 줄) 골라 두고 As-is를 누르면 그 고름을 새 커서에 옮겨 매어 둔다(사용자 결정 2026-12-29) - 하나만 고른 To-be는 지금처럼 풀린다.
  // 누르기에서만 한다: 보낸 뒤 다음 문단으로 넘어갈 때는 풀려야 다음 Enter가 앞 고름으로 가지 않는다
  function keepTobePicks(paragraphId: number) {
    if (tobeTargets.length > 1) setPickedFor(paragraphId);
  }

  /** 그 Tree가 문단마다 지금 그린 줄 - Shift 범위가 보이는 줄만 담게(shown-lines) */
  function readShownLines(side: Side) {
    return side === "asis"
      ? readShownLineIds(asisPlan.items, { openLines: shownOpenAsis, fullLines: asisLines.manual, showHidden, search: search.asisQuery })
      : readShownLineIds(tobePlan.items, { openLines: shownOpenTobe, fullLines: tobeLines.manual, showHidden, search: search.tobeQuery, tobe: tobeDecor });
  }

  /** 누른 뒤의 고름(assign-model pressRow, 두 Tree 같은 규칙) - 그냥 누르기는 줄 차례를 짓지 않는다(긴 Tree). 못 고르거나 뺀 것 · 표가 행으로 바뀐 것은 알린다 */
  function pressTree(side: Side, base: PickState, paragraphId: number, lineId: number | null, mods: ClickMods): PickState {
    const isExtending = (mods.shift || mods.ctrl) && base.cursor !== null;
    const rows = !isExtending ? [] : listPickRows((side === "asis" ? asisPlan : tobePlan).order, readIndex(side), readShownLines(side));
    return tellPick(pressRow(base, rows, paragraphId, lineId, mods));
  }

  /** 고름과 함께 까닭을 알리고, 고르지 못한 자리를 짚는다 - 알림만으로는 어느 줄이 빠졌는지 모른다(사용자 요청 2026-12-30) */
  function tellPick(change: PickChange, pressed: HTMLElement | null = null): PickState {
    if (change.note === "rows") showToast(t("assign.pick.rows"), "info");
    else if (change.note !== null) showStuckToast(t(`assign.pick.${change.note}`));
    if (change.refused !== undefined) for (const element of [pressed, ...change.refused.map((id) => document.querySelector<HTMLElement>(`[data-testid="assign-line-${id}"]`))]) flashRow(element, "data-refused");
    return change.pick;
  }

  /** 줄에서 Shift · Ctrl의 출발 - 첫 누르기로 겨눈 줄이 있으면 그 줄부터다(문단이 잡혀 있지만 사람이 누른 것은 줄이다). 겨눈 줄 자신이면 그 줄만 고른다 */
  function readLineBase(base: PickState, aimed: { paragraphId: number; lineId: number } | null, lineId: number, mods: ClickMods): PickState {
    if (aimed === null || (!mods.shift && !mods.ctrl)) return base;
    return aimed.lineId === lineId ? EMPTY_PICK : pickLines(aimed.paragraphId, [aimed.lineId]);
  }

  const handleParagraphClick = useLatestCallback((paragraphId: number, mods: ClickMods) => {
    advanceMotion.cancel();
    setRepeating(false);
    setArmed(null);
    takeKeysToAsis();
    // 고른 문단 하나를 그냥 다시 누르면 줄 펼침을 여닫는다(사용자 요청 2026-12-07)
    if (isParagraphReclick(pick, paragraphId, mods)) {
      toggleOnReclick("asis", paragraphId, mods.count);
      return;
    }
    reclickFold.current = null;
    // 그냥 누르기만 아래를 편다 - Shift · Ctrl은 고름을 넓히는 중이라 줄 차례를 바꾸지 않는다
    if (!mods.shift && !mods.ctrl) {
      keepRowPlace(`[data-testid="assign-para-${paragraphId}"]`);
      unfoldUnder("asis", paragraphId, true);
      autoOpenLines("asis", paragraphId, true, true);
    }
    const next = pressTree("asis", pick, paragraphId, null, mods);
    keepTobePicks(next.cursor ?? paragraphId);
    setPick(next);
  });
  // 문단 안 줄 - 두 번 눌러야 그 줄만 따로 고른다(lib/assign-model readLineClick): 첫 누르기는 문단을 고르고 그 줄을 겨눈다(반짝임 · 겨눈 줄 표시).
  // 그 문단에서 줄을 골라 둔 동안은 같은 문단의 다른 줄이 한 번에 고른다
  const handleLineClick = useLatestCallback((paragraphId: number, lineId: number, mods: ClickMods, how: LineClickHow) => {
    advanceMotion.cancel();
    setRepeating(false);
    reclickFold.current = null;
    takeKeysToAsis();
    const isPicked = pick.lines.includes(lineId);
    if (isFirstPress(mods.count)) lineWasPicked.current = isPicked;
    // 하위 문단 모드 - 이 문단에서 줄을 골라 둔 동안은 같은 문단의 다른 줄로 한 번에 옮긴다(사용자 요청 2026-12-08, 다른 문단의 줄은 두 번)
    const inLineMode = pick.cursor === paragraphId && pick.lines.length > 0;
    if (how.isDirect || readLineClick(armed?.lineId ?? null, lineId, isPicked, mods, inLineMode) === "pick") {
      const next = pressTree("asis", readLineBase(pick, armed, lineId, mods), paragraphId, lineId, mods);
      setArmed(null);
      keepTobePicks(next.cursor ?? paragraphId);
      setPick(next);
      return;
    }
    keepTobePicks(paragraphId);
    setArmed({ paragraphId, lineId });
    if (pick.cursor !== paragraphId) {
      keepRowPlace(`[data-testid="assign-line-${lineId}"]`);
      unfoldUnder("asis", paragraphId, true);
      autoOpenLines("asis", paragraphId, true, true);
    }
    setPick((prev) => armLineParagraph(prev, paragraphId));
    flashArmedLine(paragraphId, lineId);
  });
  // To-be 문단 안 줄 - As-is와 같은 두 번 누르기(readLineClick, 줄 단위 매핑 설계 L-click): 첫 누르기는 그 문단을 보낼 곳으로 고르고 줄을 겨누며, 두 번째에 그 줄을 고른다.
  // 줄을 골라 둔 동안 같은 문단의 다른 줄은 한 번에, Shift · Ctrl · 메뉴 열기는 바로 줄. 고른 줄은 보낼 곳(Enter · Also to…)이자 문단 메뉴의 대상이다
  const handleTobeLineClick = useLatestCallback((paragraphId: number, lineId: number, mods: ClickMods, how?: LineClickHow) => {
    const isPicked = tobePick.lines.includes(lineId);
    reclickFold.current = null; // 남기면 이 줄의 두 번 누르기가 앞서 여닫은 문단을 되돌려 줄이 접힌다
    if (isFirstPress(mods.count)) lineWasPicked.current = isPicked;
    const inLineMode = tobePick.cursor === paragraphId && tobePick.lines.length > 0;
    if (how?.isDirect === true || readLineClick(tobeArmed?.lineId ?? null, lineId, isPicked, mods, inLineMode) === "pick") {
      const next = pressTree("tobe", readLineBase(tobePick, tobeArmed, lineId, mods), paragraphId, lineId, mods);
      setTobeArmed(null);
      pickTargets(next);
      if (next.lines.length > 0) setTobeLineKeysPick(rawPick);
      return;
    }
    if (tobePick.cursor !== paragraphId || tobePick.paragraphs.length !== 1 || tobePick.lines.length > 0) pickTargets(pickParagraph(paragraphId));
    setTobeArmed({ paragraphId, lineId });
    flashArmedLine(paragraphId, lineId);
  });
  // 표 상자 머리 누르기 - 그 표의 고를 줄 전부를 고른다(사용자 요청 2026-12-10). 표 전체는 다른 것과 섞지 않는다(행은 섞인다). As-is는 보낼 줄, To-be는 보낼 곳 줄
  const handlePickAsisLines = useLatestCallback((paragraphId: number, lineIds: readonly number[], mods: ClickMods, head: HTMLElement) => {
    if (lineIds.length === 0) return;
    const change = pressTableHead(pick, paragraphId, lineIds, mods);
    if (change.note !== null) {
      tellPick(change, head);
      return;
    }
    advanceMotion.cancel();
    setRepeating(false);
    reclickFold.current = null;
    setArmed(null);
    takeKeysToAsis();
    keepTobePicks(paragraphId);
    setPick(change.pick);
  });
  const handlePickTobeLines = useLatestCallback((paragraphId: number, lineIds: readonly number[], mods: ClickMods, head: HTMLElement) => {
    if (lineIds.length === 0) return;
    const change = pressTableHead(tobePick, paragraphId, lineIds, mods);
    if (change.note !== null) {
      tellPick(change, head);
      return;
    }
    setTobeArmed(null);
    pickTargets(change.pick);
    setTobeLineKeysPick(rawPick);
  });
  // 화살표는 보이는 펼침(숨은 줄 보기가 더한 것 포함)을 뒤집는다 - Tree가 그리는 isOpen과 같은 집합
  const handleToggleAsisLines = useLatestCallback((paragraphId: number) => setLinesOpen("asis", paragraphId, !shownOpenAsis.has(paragraphId)));
  const handleToggleTobeLines = useLatestCallback((paragraphId: number) => setLinesOpen("tobe", paragraphId, !shownOpenTobe.has(paragraphId)));
  // 저절로 연 줄의 "+ n more" - 사람이 연 것으로 바꿔 모두 보인다
  const handleShowAllAsisLines = useLatestCallback((paragraphId: number) => setLinesOpen("asis", paragraphId, true));
  const handleShowAllTobeLines = useLatestCallback((paragraphId: number) => setLinesOpen("tobe", paragraphId, true));
  const handleFoldAsis = useLatestCallback((paragraphId: number) => toggleFold("asis", "paragraphs", paragraphId, `[data-testid="assign-para-${paragraphId}"]`));
  const handleFoldTobe = useLatestCallback((paragraphId: number) => toggleFold("tobe", "paragraphs", paragraphId, `[data-testid="assign-para-${paragraphId}"]`));
  const handleFoldAsisDocument = useLatestCallback((documentId: number) => toggleFold("asis", "documents", documentId, `[data-testid="assign-doc-${documentId}"]`));
  const handleFoldTobeDocument = useLatestCallback((documentId: number) => toggleFold("tobe", "documents", documentId, `[data-testid="assign-doc-${documentId}"]`));

  /** 보낼 To-be 대상 - 나무에서 고른 To-be(커서 문단)로 보내면 고른 문단 · 줄 전부, 아니면 그 문단 하나(추천 카드 등) */
  function listSendTargets(paragraphId: number): TargetInput[] {
    return paragraphId === pickedTargetId ? tobeTargets : [{ kind: "paragraph", id: paragraphId }];
  }

  // 게이트를 서버에 묻는 중(보통 수십 ms) - 그동안의 보내기 · 쓰기는 받지 않는다. 물은 뒤 줄에 서는 보내기가 그 사이 누른 쓰기보다 뒤에 서지 않게(검토 G3)
  const gateAsking = useRef(false);

  /** 거절된 카드 글 저장이면 쓴 글 그대로 창을 다시 연다 - 다시 읽은 뒤의 화면에서 */
  const restoreRefusedTexts = useLatestCallback((command: AssignCommand) => cardPanels.restoreRefused(command));

  /** 보낸다 - 화면은 응답을 기다리지 않는다(칩은 줄 선 명령에서, 커서는 여기서 바로). 게이트를 물으면 false를 돌려주고, 묻고 나서 게이트가 아니라
   * 줄로 보냈으면 onSent를 부른다(보낸 뒤 할 일 - 넘어가기 · 가리킴 풀기를 지금 보내기와 같게). 이름 창이 열리면 창의 Send를 기다린다(넘어가지 않는다) */
  function send(to: readonly SourceRef[], targets: readonly TargetInput[], mode: "set" | "add", origin: MappingOrigin = "human", onSent?: () => void): boolean {
    if (!canWrite || gateAsking.current) return false;
    // 서버가 거절할 수 — 보내기 전에 무엇이 몇 개까지인지 알린다(사용자 결정 2026-12-15)
    const block = readSendBlock(to.length, targets.length);
    if (block !== null) {
      showStuckToast(formatSendBlock(block, t));
      return false;
    }
    // 두 쪽 다 둘 이상이면 창에서 어떻게 보낼지 고른다(기본 차례대로 1:1, P1). 1:N · N:1은 바로(P10), 표 · 그림 하나는 오브젝트 하나로 세어 이름 창으로
    if (readMultiPickShape(to.length, targets.length, whole) === "many_many") {
      openPairDialog(to, targets, mode, origin);
      return false;
    }
    return sendNow(to, targets, mode, origin, onSent);
  }

  /** 게이트를 물을 줄 - 쪽마다 고른 줄 그대로. As-is는 고른 줄 전부(보내는 출발은 내용 줄만이라 표 자리 줄 · 그림 줄이 빠진다) */
  function readGatePicked(to: readonly SourceRef[], targets: readonly TargetInput[]): { asis: number[]; tobe: number[] } {
    const picked = new Set(pick.lines);
    const fromPick = to.every((source) => source.kind === "line" && picked.has(source.id));
    return {
      asis: fromPick && pick.titles.length === 0 ? [...pick.lines] : to.flatMap((source) => (source.kind === "line" ? [source.id] : [])),
      tobe: targets.flatMap((target) => (target.kind === "line" && target.id !== undefined ? [target.id] : [])),
    };
  }

  /** 이미 보낸 곳 한 줄 - 그 대상 자신의 행만(물려받은 것은 바꾸지 않는다). 없으면 null, Deleted면 "" */
  function formatOwnTargets(targets: readonly ResolvedTarget[], kind: "paragraph" | "line"): string | null {
    const own = targets.filter((target) => target.via === kind);
    if (own.length === 0) return null;
    const text = describeTargets(own, tobeIndex);
    return text.tone === "deleted" ? "" : text.more > 0 ? `${text.label} +${text.more}` : text.label;
  }

  /** 줄이 든 문단 이름 - 고름이 여러 문단에 걸쳤을 때만(짝 창에서 어느 문단의 줄인지 보이게) */
  function readWithin(from: PickState, info: ParagraphInfo | undefined): string {
    return from.paragraphs.length < 2 || info === undefined ? "" : info.paragraph.label || info.paragraph.title;
  }

  function describeSourceEntry(source: SourceRef): PairSendEntry {
    if (source.kind === "line") {
      const owner = findLineOwner(asisIndex, source.id);
      const line = owner?.line;
      const state = owner === undefined ? undefined : view.paragraphs.get(owner.info.paragraph.id);
      return { key: `l${source.id}`, label: line?.marker || (line?.number ?? ""), title: line?.text ?? `#${source.id}`, within: readWithin(pick, owner?.info), now: formatOwnTargets(readLineTargets(state, source.id), "line") };
    }
    const info = asisIndex.get(source.id);
    return { key: `p${source.id}`, label: info?.paragraph.label ?? "", title: info?.paragraph.title ?? `#${source.id}`, within: "", now: formatOwnTargets(view.paragraphs.get(source.id)?.targets ?? [], "paragraph") };
  }

  function describeTargetEntry(target: TargetInput): PairSendEntry {
    if (target.kind === "line" && target.id !== undefined) {
      const owner = findLineOwner(tobeIndex, target.id);
      return { key: `l${target.id}`, label: owner?.line.marker || (owner?.line.number ?? ""), title: owner?.line.text ?? `#${target.id}`, within: readWithin(tobePick, owner?.info), now: null };
    }
    const id = target.kind === "paragraph" ? target.id : -1;
    const info = tobeIndex.get(id);
    return { key: `p${id}`, label: info?.paragraph.label ?? "", title: info?.paragraph.title ?? `#${id}`, within: "", now: null };
  }

  function openPairDialog(to: readonly SourceRef[], targets: readonly TargetInput[], mode: "set" | "add", origin: MappingOrigin) {
    setPairAsk({
      sources: to,
      targets,
      mode,
      origin,
      asis: to.map(describeSourceEntry),
      tobe: targets.map(describeTargetEntry),
    });
  }

  /** 여럿을 보냈다 - 고름은 두고 보낸 문단에 확정 표시만(그동안의 보내는 글쇠는 버려진다, lib/advance-motion.ts) */
  function stayAfterSend(sent: readonly SourceRef[], targetId: number, isAllSent = true) {
    setPointer(null);
    setAiAsked(null);
    if (isAllSent) sentMulti.current = { pick: rawPick, tobe: rawTobePick };
    const dwellMs = isReducedMotion() ? ADVANCE_DWELL_REDUCED_MS : ADVANCE_DWELL_MS;
    const paragraphIds = sent.flatMap((source) => (source.kind === "paragraph" ? [source.id] : []));
    advanceMotion.start({ pick: rawPick, paragraphIds, targetId, from: null, justSent: sent, isStaying: true, dwellMs, revision: view.revision }, dwellMs);
  }

  /** 방금 보낸 여럿 고름 그대로인가 - 다음 사유를 새로 썼으면 다시 보낼 까닭이 있다 */
  function isSentAlready(): boolean {
    const sent = sentMulti.current;
    return sent !== null && extraDraft === "" && sent.pick === rawPick && sent.tobe === rawTobePick;
  }

  /** 창의 Send - 짝이면 op pairs 하나(저장 한 번 · Ctrl+Z 한 번), 모두에게면 지금 보내기 그대로(게이트도). 고름은 그대로 둔다 */
  function sendPairAsk(ask: PairAsk, result: PairSendResult) {
    setPairAsk(null);
    // 짝 없이 남기거나 건너뛴 것이 있으면 그 고름으로 창을 다시 열 수 있게 둔다(보낸 것에만 확정 표시)
    const sent = result.way === "every" ? result.sources : result.items.flatMap((item) => item.sources);
    const finish = () => stayAfterSend(sent, pickedTargetId ?? RECHECK_POINT, sent.length === ask.sources.length);
    if (result.way === "every") {
      if (sendNow(result.sources, ask.targets, result.mode, ask.origin, finish, true)) finish();
      return;
    }
    sentMulti.current = null;
    queue.enqueue(buildPairSendCommand({ items: result.items, mode: result.mode, justificationExtra: extraDraft, justificationBase: extraBases.current.get(extraDraft), origin: ask.origin }));
    if (extraDraft !== "") setExtraDraft("");
    finish();
  }

  function sendNow(to: readonly SourceRef[], targets: readonly TargetInput[], mode: "set" | "add", origin: MappingOrigin, onSent?: () => void, isWayPicked = false): boolean {
    // 고른 줄에 표 줄이나 서버가 오브젝트 시작 표시를 실은 줄이 있으면 게이트를 묻는다. "출발 없음"은 물은 뒤에 본다 - 그림 줄만 고르면 보내는 출발(내용 줄)이 비지만 게이트는 연다(검토 G2).
    // As-is는 고른 줄 그대로 묻는다 - 보내는 출발은 내용 줄만이라 표 자리 줄 · 그림 줄이 빠진다(표 전체 · 그림 판정은 고른 줄로)
    const picked = readGatePicked(to, targets);
    const draft = { targets, mode, justificationExtra: extraDraft, justificationBase: extraBases.current.get(extraDraft), origin };
    if (shouldAskObjectGate([...listLinesById(asisIndex, picked.asis), ...listLinesById(tobeIndex, picked.tobe)])) {
      // 사유는 이 보내기에 실렸다 - 묻는 동안 칸을 비워 다른 보내기에 같은 사유가 실리지 않게
      if (extraDraft !== "") setExtraDraft("");
      void openGate(to, draft, picked, onSent, isWayPicked);
      return false;
    }
    if (to.length === 0) {
      showStuckToast(t("assign.needSource"));
      return false;
    }
    sentMulti.current = null;
    queue.enqueue(buildSendCommand({ sources: to, ...draft }));
    if (extraDraft !== "") setExtraDraft("");
    return true;
  }

  /** 게이트를 서버에 묻고 - object면 이름 창, 올릴 수 없는 표면 줄로 보내고 알림 한 줄, 아니면 지금 보내기. 묻지 못하면 알리고 보내지 않는다(사람이 다시 누른다).
   * As-is가 오브젝트면 보내는 출발은 고른 줄 전부다 - 서버가 그 줄들을 오브젝트 문단 하나로 바꾼다 */
  async function openGate(to: readonly SourceRef[], draft: Omit<SendInput, "sources">, picked: { asis: number[]; tobe: number[] }, onSent?: () => void, isWayPicked = false) {
    let gates;
    gateAsking.current = true;
    try {
      gates = await postObjectGate(bundleId, { asis_line_ids: picked.asis, tobe_line_ids: picked.tobe });
    } catch (error) {
      showRefusal(error);
      restoreExtraDraft(draft.justificationExtra);
      return;
    } finally {
      gateAsking.current = false;
    }
    const plan = planObjectGate(gates);
    const sources: readonly SourceRef[] = plan.kind === "dialog" && plan.asis !== null ? picked.asis.map((id) => ({ kind: "line", id })) : to;
    if (sources.length === 0) {
      showStuckToast(t("assign.needSource"));
      restoreExtraDraft(draft.justificationExtra);
      return;
    }
    // 표 하나로 보고 짝 창을 건너뛰었는데 서버가 오브젝트가 아니라고 답했다 - 줄 여럿을 여럿에 말없이 모두 보내지 않게 짝 창에서 고른다
    if (plan.kind !== "dialog" && !isWayPicked && sources.length >= 2 && draft.targets.length >= 2) {
      restoreExtraDraft(draft.justificationExtra);
      if (plan.kind === "refused") showRefusedGate(plan.refusals);
      openPairDialog(sources, draft.targets, draft.mode, draft.origin);
      return;
    }
    const command = buildSendCommand({ sources, ...draft });
    if (plan.kind === "dialog") {
      setGate({ asis: plan.asis, tobe: plan.tobe, refusals: plan.refusals, picked, save: command, extra: draft.justificationExtra });
      return;
    }
    sentMulti.current = null;
    queue.enqueue(command);
    if (plan.kind === "refused") showRefusedGate(plan.refusals);
    onSent?.();
  }

  /** 다음 사유를 쓴다 - 이 묶음의 글을 골라 고친 것이면(앞서 고른 글을 다시 고친 것도) 고른 글을 함께 기억한다 */
  function writeNextText(text: string, picked: string | null) {
    const base = picked ?? extraBases.current.get(extraDraft);
    if (text !== "" && base !== undefined) extraBases.current.set(text, base);
    setExtraDraft(text);
  }

  /** 보내지 않은 보내기의 사유를 칸에 되돌린다 - 그새 새로 쓴 글이 있으면 그것을 둔다 */
  function restoreExtraDraft(text: string) {
    if (text !== "") setExtraDraft((prev) => (prev === "" ? text : prev));
  }

  function showRefusedGate(refusals: readonly string[]) {
    if (refusals.length > 0) showStuckToast(t("assign.gate.refused", { reason: t(`rule.object_not_allowed.${refusals[0]}`) }));
  }

  /** 게이트 보내기 · 그 되돌리기의 응답 뒤 고름 옮기기 - 다시 읽은 뒤의 고름을 읽게 지금 그림의 처리기다. 보낸 뒤 그새 다른 줄을 골랐으면 그 쪽 고름은 둔다(검토 G3) */
  const movePickToObjects = useLatestCallback((result: ObjectSendResult, command: ObjectsCommand) => {
    const made = (side: Side) => result.objects.find((item) => item.side === side)?.paragraph_id ?? null;
    const sent = command.type === "object_send" ? command.picked : null;
    const asisMade = sent !== null ? made("asis") : null;
    setPick((prev) => {
      if (sent !== null && !isSamePickedLines(prev.lines, sent.asis)) return prev;
      return asisMade !== null ? pickParagraph(asisMade) : dropPickedLines(prev);
    });
    if (sent !== null && !isSamePickedLines(rawTobePick.lines, sent.tobe)) return;
    const tobeMade = sent !== null ? made("tobe") : null;
    setTobePick(tobeMade !== null ? pickParagraph(tobeMade) : dropPickedLines);
  });

  /** 게이트 보내기 · 그 되돌리기의 응답 - 그 쪽(들)의 문단과 매핑을 다시 읽고, 보냈으면 고름을 새 오브젝트로 옮긴다(줄 고름은 사라진 줄일 수 있어 비운다) */
  async function handleObjectsResult(result: ObjectSendResult, command: ObjectsCommand) {
    const sides = [...new Set(result.objects.map((item) => item.side))];
    // 오브젝트마다 만들기(되돌리기) 하나 + 매핑 저장(되돌리기) 하나가 revision을 올린다 - 그만큼은 내 쓰기다(검토 G4 - 늘 셋을 다시 읽던 것)
    if (sides.length === 1) await store.applyParagraphEdit(sides[0], result.revision, result.objects.length + 1);
    else await reload();
    movePickToObjects(result, command);
    tellMarksRemoved(result.marks_removed);
  }

  /** 보내기가 "새로 더함" 행을 풀었다 - 그 행에 쓴 글도 함께 사라지니 되돌릴 길을 알린다 */
  function tellMarksRemoved(n: number) {
    if (n > 0) showToast(t("assign.new.marksRemoved", { n, key: formatAssignKey("undo") }), "info");
  }

  function enqueue(command: AssignCommand, options?: { asRedo?: boolean }) {
    if (!canWrite || gateAsking.current) return;
    sentMulti.current = null;
    queue.enqueue(command, options);
  }

  /** Ctrl+Y · Redo - Ctrl+Z로 되돌린 것을 그 차례로 다시 보낸다(사용자 결정 2026-12-14). 다시 할 것이 없으면 알림만 */
  function redo() {
    if (!canWrite || gateAsking.current) return;
    sentMulti.current = null;
    if (!queue.redo()) showToast(t("assign.redo.none"), "info");
  }

  /**
   * 되돌리기 · 다시 하기가 받아들여졌다 - 닿은 As-is 문단이 하나면 커서를 그리로 옮겨 보이게 굴리고 한 번 반짝인다(보내면 커서가 다음 문단으로 넘어가 있어
   * 되돌린 곳이 화면 밖이면 아무 일도 없던 것처럼 보였다 - 사용자 결정 2026-12-14). 여럿이면(Batch · 일괄 바꾸기 · 문서째) 커서는 두고 수만 알린다. 판정은 redo-model.planFollow
   */
  function followUndoRedo(write: MappingWrite, via: "undo" | "redo") {
    const plan = planFollow(write.paragraphs.map((state) => state.id));
    if (plan === null) return;
    if (plan.kind === "count") {
      showToast(t(via === "undo" ? "assign.undo.many" : "assign.redo.many", { n: plan.n }), "info");
      return;
    }
    if (!asisIndex.has(plan.paragraphId)) return;
    moveTo(plan.paragraphId);
    flashRow(document.querySelector<HTMLElement>(`[data-testid="assign-para-${plan.paragraphId}"]`));
  }

  // 두 Tree의 고름을 모두 푼다 - Esc(찾는 글이 없을 때) · Tree 빈 곳 · 두 Tree 사이 선 띠의 빈 곳(사용자 요청 2026-12-10)
  const clearPicks = useLatestCallback(() => {
    advanceMotion.cancel();
    setArmed(null);
    setPointer(null);
    setPick(EMPTY_PICK);
    setTobePick(EMPTY_PICK);
    setTobeArmed(null);
  });

  /** 배정 풀기가 지울 것이 있는가(assign-model canClearSource) - 줄 대상은 그 줄이 든 문단의 상태를 읽는다 */
  function canClearAny(list: readonly SourceRef[]): boolean {
    return list.some((source) =>
      canClearSource(source, view.paragraphs.get(source.kind === "line" ? (readAsisOwner(source.id) ?? -1) : source.id), source.kind === "document" ? view.documents.get(source.id) : undefined, pending.get(`${source.kind}:${source.id}`)),
    );
  }

  /** Unassign(판단 단추 · U) - 고른 것이 없으면 알리고, 풀 것이 없으면 아무것도 하지 않는다(단추는 꺼져 있다) */
  function clearSources() {
    if (sources.length === 0) showStuckToast(t("assign.needSource"));
    else if (sources.length > SEND_LIMITS.sources) showStuckToast(formatSendBlock({ kind: "asis_over", limit: SEND_LIMITS.sources }, t));
    else if (canClearAny(sources)) enqueue(buildClearCommand(sources));
  }

  /**
   * 글쇠의 문단 조작 대상(숨기기 · 보이기는 그 Tree에서 고른 것 전부 - hides) - 마지막으로 누른 Tree의 고른 줄, 없으면 고른 문단(→ · ←와 같은 가름). As-is는 겨눈 줄(첫 누르기)도 고른 줄로 본다
   */
  function readKeySubject(): { side: Side; subject: MenuSubject } | null {
    if (tobeLineKeysPick === rawPick && tobePick.lines.length > 0 && tobePick.cursor !== null) {
      const subject = buildKeySubject(tobeIndex.get(tobePick.cursor), tobePick.lines, pickedTargets, tobeInfos);
      return subject === null ? null : { side: "tobe", subject: withHides(subject, tobePick, tobeInfos) };
    }
    if (targetKeysPick === rawPick && pickedTargetId !== null) {
      // 제목이 잡혀 있지 않으면 고른 줄만이다 - 다른 문단을 더했다 빼면 줄만 남는다
      const subject = buildKeySubject(tobeIndex.get(pickedTargetId), tobePick.titles.includes(pickedTargetId) ? [] : tobePick.lines, pickedTargets, tobeInfos);
      return subject === null ? null : { side: "tobe", subject: withHides(subject, tobePick, tobeInfos) };
    }
    if (pick.cursor === null) return null;
    const lineIds = pick.lines.length > 0 ? pick.lines : armed !== null && armed.paragraphId === pick.cursor ? [armed.lineId] : [];
    const subject = buildKeySubject(asisIndex.get(pick.cursor), lineIds, selectedAsis, asisInfos);
    // 겨눈 줄만 있으면 그 줄 하나다 - 잡혀 있는 문단으로 넓히지 않는다
    return subject === null ? null : { side: "asis", subject: pick.lines.length === 0 && lineIds.length > 0 ? subject : withHides(subject, pick, asisInfos) };
  }

  /** F2 - 고른 문단의 이름(줄 단위 매핑 설계 L-name): 번호 없는 문단은 번호 자리 입력, 오브젝트는 Rename… 창. 이름을 못 넣는 문단이면 알린다 */
  function runKeyName() {
    if (!canWrite) return;
    const found = readKeySubject();
    const paragraph = found?.subject.info.paragraph;
    if (found == null || paragraph === undefined) return showStuckToast(t("assign.key.nameOff"));
    if (isObjectParagraph(paragraph) && paragraph.can_rename === true) return handleOpenObject(found.side, { kind: "paragraph", info: found.subject.info }, "rename");
    if (!canNameInPlace(paragraph)) return showStuckToast(t("assign.key.nameOff"));
    setNaming({ side: found.side, paragraphId: paragraph.id });
  }

  /** N · Shift+H - 메뉴에서 켜진 조작만(판정은 메뉴와 같은 menuItemsFor), 꺼졌으면 알린다 */
  function runKeyEdit(ops: readonly ParagraphEditOp[]) {
    if (!canWrite) return;
    const found = readKeySubject();
    const op = found === null ? null : pickKeyEdit(found.subject, ops);
    if (found === null || op === null) {
      // 두 문서에 걸친 숨기기 - 숨기지 않고 고름도 그대로 둔다
      showStuckToast(t(ops.includes("hide") && found?.subject.hides?.isOneDocument === false ? "assign.key.hideOff" : "assign.key.editOff"));
      return;
    }
    // 상자 머리(표 자리 줄) · 상자 밖 그림 · 캡션의 New paragraph here는 오브젝트 만들기 - 이름 창을 거친다(메뉴와 같은 길)
    if (op === "make_object") return handleOpenObject(found.side, found.subject, "create");
    handleEdit(found.side, buildEditInput(op, found.subject));
  }

  // 두 Tree의 문단 메뉴 - 같은 쓰기 줄에 선다(확인은 서버 답을 보고 아래 handleParagraphResult가 묻는다).
  // 숨기기는 묻지 않고 confirm을 실어 보낸다 - 지운 매핑 수는 알림으로(사용자 결정 2026-12-10, 줄 단위 매핑 설계 L-hide)
  const handleEdit = useLatestCallback((side: Side, input: ParagraphEditInput) => enqueue({ type: "paragraph_edit", side, input: input.op === "hide" ? { ...input, confirm: true } : input }));

  /** 오브젝트 이름 창 - 만들기는 서버 미리보기(범위 · 미리 채운 이름 · 물려받기를 잃는 줄)를 받고 연다(못 만들면 서버 사유 알림), 바꾸기는 지금 이름으로 */
  const handleOpenObject = useLatestCallback((side: Side, subject: MenuSubject, mode: "create" | "rename") => {
    if (mode === "rename") {
      const paragraph = subject.info.paragraph;
      setObjectDialog({ side, subject, mode, kind: paragraph.label_kind === "figure" ? "figure" : "table", preview: null, initialName: paragraph.name ?? "" });
      return;
    }
    if (subject.kind !== "line") return;
    const line = subject.lines[0] ?? subject.line;
    void getObjectPreview(bundleId, line.id).then(
      (preview) => setObjectDialog({ side, subject, mode, kind: preview.kind, preview, initialName: preview.name }),
      (error: unknown) => showRefusal(error),
    );
  });

  /** 문단 조작 · 되돌리기의 응답 - 받아들여졌으면 그 쪽의 문단과 매핑을 다시 읽고(줄이 기다린다, 추천은 새 revision으로 다시 묻는다), 지울 매핑이 있어 멈췄으면 확인 창 */
  async function handleParagraphResult(result: ParagraphEditResult, command: ParagraphCommand, via: WriteVia) {
    if (result.applied) {
      // 조작이 지운 문단에 있던 커서 · 고른 곳은 그 줄을 받은 문단으로(맨 위로 튀지 않게) - 받은 문단은 조작 전후 모두 있어 다시 읽기 전에 옮긴다.
      // 판정은 조작 전 차례로(paragraph-model planCursorAfterEdit)
      const moved = command.type === "paragraph_edit" ? planCursorAfterEdit(command.input, command.side === "asis" ? asisIndex : tobeIndex) : null;
      if (moved !== null && command.side === "asis") setPick((prev) => (prev.cursor === moved.removedId || prev.paragraphs.includes(moved.removedId) ? pickParagraph(moved.receiverId) : prev));
      if (moved !== null && command.side === "tobe") setTobePick((prev) => (prev.paragraphs.includes(moved.removedId) ? pickParagraph(moved.receiverId) : prev));
      // 숨기기는 빠질 줄이 접힌 뒤 다시 읽고, 조작이 새로 만든 문단 줄은 열리며 반짝인다(사용자 요청 2026-12-10 - 시선 유도). 숨은 줄 보기면 빠지지 않는다
      const isHiding = command.type === "paragraph_edit" && command.input.op === "hide" && !showHidden;
      const index = command.side === "asis" ? asisIndex : tobeIndex;
      const leaving = isHiding ? listHidingElements(board, command.input.line_ids, [...index.values()].map((info) => [info.paragraph.id, info.lines.map((line) => line.id)] as const), command.side === "asis" ? rawPick.cursor : tobeKeep) : [];
      // 숨은 줄 보기에서 제목 줄을 숨기면 제목이 바뀌고(숨은 영어 짝 줄 등) 숨긴 줄은 그 문단 안으로 들어간다 - 다시 읽은 커밋에서 그 문단을 펼친다(사용자 요청 2026-12-10)
      const reveal = command.type === "paragraph_edit" && command.input.op === "hide" && showHidden ? listParagraphsToRevealAfterHide(command.input.line_ids, index) : [];
      const updateLines = command.side === "asis" ? setAsisLines : setTobeLines;
      const reload = async () => {
        await store.applyParagraphEdit(command.side, result.revision, command.type === "paragraph_edit" ? Math.max(1, result.edits) : 1);
        if (reveal.length > 0) updateLines((prev) => reveal.reduce(openLinesByPerson, prev));
      };
      // 바뀐 제목은 조작이면 아래에서 올라오고(제목 대체 - 아래 줄이 제목이 됨), 되돌리기면 위에서 내려온다(돌아온 제목이 그 줄을 밀어냄)
      await foldMotion.playEdit(leaving, reload, command.type === "paragraph_undo" ? "down" : "up");
      // 줄이 나뉘고 붙으면 고른 줄이 사라질 수 있다 - 줄 고름을 비운다(문단 고름은 그릴 때 거른다)
      if (command.side === "asis") setPick(dropPickedLines);
      else setTobePick(dropPickedLines);
      const hidden = readHiddenRemoved(command.type === "paragraph_edit" ? command.input : null, result);
      // 알림의 Undo는 이 숨기기만 - 그 뒤 다른 쓰기가 받아들여졌으면 되돌리지 않고 알린다(검토 F2 - 마지막 쓰기를 되돌리던 것)
      const hide = queue.peekUndoEntry();
      if (hidden !== null) showToast(t("assign.hide.removed", { n: hidden }), "info", { action: { label: t("assign.hide.undo"), run: () => enqueue({ type: "undo", expect: hide }) } });
      return;
    }
    const count = readConfirmCount(result);
    if (command.type === "paragraph_edit" && count !== null) setConfirm({ side: command.side, input: command.input, count, following: result.mappings_following ?? 0, asRedo: via === "redo" });
  }

  /** 다음 미배정 문단으로 - 마지막으로 받은 상태로 고르고, 방금 보낸 것(응답 전)은 건너뛴다. 옮겼으면 새 고름, 없으면 null */
  function goNextUnassigned(from: number | null, justSent: readonly SourceRef[] = [], smooth = false): PickState | null {
    const skip = listPendingParagraphIds(unsettled);
    for (const source of justSent) if (source.kind === "paragraph") skip.add(source.id);
    // 거름만 지난 차례에서 찾는다 - 접힌 문단 · 문서 안의 미배정도 건너뛰지 않는다(moveTo가 펼친다). 방금 보내 거름을 벗어난 from은 전체 차례로 자리를 잡는다
    const next = findNextUnassigned(filteredOrder, view.paragraphs, from, skip, asisInfos.map((info) => info.paragraph.id));
    if (next !== null) return moveTo(next, smooth);
    showStuckToast(t("assign.noUnassigned"));
    return null;
  }

  /**
   * 보낸다 - chosen(가리킨 추천 카드 - 기본은 사람이 가리킨 카드)이 있으면 그 추천으로(Also도). 없으면 지금 고름에서 나무로 고른 To-be 문단, 그다음 첫 추천, 그다음 전에 고른 문단
   * (pickEnterTarget - Enter 선과 같은 판정). 추천을 다시 받는 중이면 추천으로는 보내지 않는다(보이는 후보가 낡았을 수 있다). 또 보내기는 늘 고른 문단이다.
   * advance면 확정 표시로 잠깐 머문 뒤 다음 미배정으로 간다(글쇠로 보냈을 때 - lib/advance-motion.ts)
   */
  function assign(mode: "set" | "add", advance: boolean, chosen: RecommendCandidate | undefined = pointedCandidate, chosenLines: readonly number[] | null = pointedLines) {
    if (chosen !== undefined && suggestLoading) return;
    // 다시 확인할 문단은 이전에 보낸 곳 그대로가 먼저다(글까지) - 카드나 나무에서 따로 골랐으면 그 대상으로
    const restored = mode === "set" && chosen === undefined && isRecheckPointed ? recheck : null;
    if (restored !== null && (!canWrite || gateAsking.current)) return;
    const target =
      restored !== null
        ? { paragraphId: recheckTargetId ?? RECHECK_POINT, origin: "human" as const }
      : mode === "set"
        ? pickEnterTarget({ pointed: chosen, isAiWaiting, candidates, isLoading: suggestLoading, pickedTargetId, pickedForSubject })
        : chosen !== undefined
          ? { paragraphId: chosen.paragraph_id, origin: getCandidateOrigin(chosen) }
          : pickAlsoTarget(pickedTargetId, pickedForSubject);
    if (target === null) {
      // 추천을 받는 중이면 말없이 둔다 - 곧 후보가 오거나 나무에서 고를 수 있다. AI 순위를 기다리는 동안도 같다(고른 문단이 없는 Enter는 막힌다 - P4)
      if (!suggestLoading && !isAiWaiting) askForTarget();
      return;
    }
    if (multiShape !== null && chosen === undefined && isSentAlready()) {
      showStuckToast(t("assign.sentAlready"));
      return;
    }
    // 보낸 뒤 할 일은 누른 때의 값으로 - 게이트를 물은 뒤 줄로 보냈을 때도 같다(그새 고름이 바뀌었으면 isAdvanceLive가 넘어가지 않는다)
    const sentPick = rawPick;
    const nLines = pick.lines.length;
    const from = pick.paragraphs.at(-1) ?? pick.cursor;
    const revision = view.revision;
    const sent = sources;
    const afterSent = () => {
      if (multiShape !== null) return stayAfterSend(sent, target.paragraphId);
      // 보냈으면 가리킴을 푼다 - 같은 고름에 머물러도 다음 첫 누르기는 다시 가리킨다(남은 가리킴에 한 번 눌러 보내지거나, Also 뒤 숫자가 바로 바꾸어 보내지 않게)
      setPointer(null);
      setAiAsked(null); // 청한 문단도 보낸 뒤에는 보던 목록을 그대로 둔다(다시 받는 동안 점으로 돌아가지 않게)
      // 줄을 보냈으면 그 문단에 머문다 - 남은 줄을 이어 본다(readAdvanceDwell이 null)
      const dwellMs = readAdvanceDwell({ advance, nLines, isReduced: isReducedMotion() });
      if (dwellMs === null) return;
      const paragraphIds = sent.flatMap((source) => (source.kind === "paragraph" ? [source.id] : []));
      advanceMotion.start({ pick: sentPick, paragraphIds, targetId: target.paragraphId, from, justSent: sent, isStaying: false, dwellMs, revision }, dwellMs);
    };
    if (restored !== null && headParagraphId !== null) {
      enqueue(buildRestoreCommand(headParagraphId, restored));
      afterSent();
      return;
    }
    // 줄 칸으로 보내면 근거 줄이 줄 대상이다(저장은 To-be 줄 고름과 같은 줄 대상 매핑)
    const targets = chosenLines !== null && chosen !== undefined && target.paragraphId === chosen.paragraph_id ? buildSendTargets(target.paragraphId, chosenLines) : listSendTargets(target.paragraphId);
    if (send(sources, targets, mode, target.origin, afterSent)) afterSent();
  }

  /** 추천 카드를 가리킨다 - 사람이 가리켰을 때만 To-be Tree가 그 문단을 보이게 한다(revealInTobe - 윗문단 · 접힌 문서 · 줄 · 굴림 · 포커스). 사람이 고른 문단(pickedTargetId)은 건드리지 않는다.
   * 찾기로 걸러진 동안 그 문단이 숨어 있으면 펼치지 않는다(P20/P21 - 걸러진 Tree는 접힘을 듣지 않고 숨은 문단을 끌어오지 않는다) */
  function pointAt(next: SuggestPointer) {
    setPointer(next);
    if (search.tobeHitIds !== null && !search.tobeHitIds.has(next.targetId)) return;
    revealInTobe(next.targetId, true, candidates.find((candidate) => candidate.paragraph_id === next.targetId)?.reason_line_ids ?? NO_REASON_LINES);
  }

  /** To-be Tree에서 그 문단이 보이게 - 접힌 문서 · 윗문단 펼침, 줄 펼침, 굴림, To-be 포커스를 그 문단으로(Batch 줄 · 추천 카드가 같이 쓴다).
   * 굴림은 머리를 판 가운데 조금 위에 두어 펼친 줄이 보이게(사용자 요청 2026-12-06 - 판 끝에 겨우 걸리면 아래 아코디언이 보이지 않았다, lib/link-lines.ts planRevealScroll) */
  function revealInTobe(paragraphId: number, animate = true, focusLineIds: readonly number[] = NO_REASON_LINES) {
    setTobeFolds((prev) => revealInFolds(prev, tobeIndex, paragraphId));
    autoOpenLines("tobe", paragraphId, animate);
    setTobeFocus(paragraphId);
    setTobeScrollTo(revealParagraph(paragraphId, focusLineIds));
  }

  /** New 탭에서 간 문단 - 추천 가리키기와 같이 찾기로 걸러진 Tree는 건드리지 않는다 */
  function revealFromNew(paragraphId: number, animate = true) {
    if (search.tobeHitIds !== null && !search.tobeHitIds.has(paragraphId)) return;
    revealInTobe(paragraphId, animate);
  }

  /** 싣기 · 빼기 - 체크한 것(없으면 커서 칸). 저장 하나가 되돌리기 한 번이다 */
  function markNew(mark: ToBeOnlyMark) {
    if (!canWrite || newTab.targets.length === 0) return;
    const { ids, cursor } = newTab.take();
    for (const command of buildMarkCommands(mark, ids)) enqueue(command);
    if (cursor !== null) revealFromNew(cursor);
  }

  // 쓰기 줄의 처리기가 부른다(New 탭의 상태는 줄 뒤에 만들어진다)
  function noteMarkWritten(command: AssignCommand) {
    newTab.noteWritten(command);
  }
  function noteMarkRefused(command: AssignCommand) {
    newTab.noteRefused(command);
  }

  function openNewTab() {
    preview.openTab("new");
    unfoldRight();
  }

  /** New 탭의 막힘에서 As-is로 - Send 탭을 열고 다음 미배정 문단으로 */
  function leaveNewForUnassigned() {
    preview.openTab("send");
    goNextUnassigned(pick.cursor);
  }

  /** 맞는 As-is를 골랐다 - Send 탭에서 두 쪽을 고른 채로 둔다. 보내는 것은 사람이다(이미 보낸 As-is면 Enter는 바꾸기, Ctrl+Enter는 또 보내기) */
  function pickMatchingAsis(asisId: number, tobeId: number) {
    newTab.setFindFor(null);
    preview.openTab("send");
    // 거름이나 찾기가 감춘 문단이면 그것만 푼다 - 감춘 To-be 고름은 없는 것으로 읽혀(readFoundPick) Enter가 첫 추천으로 간다
    const asisInfo = asisIndex.get(asisId);
    const tobeInfo = tobeIndex.get(tobeId);
    if (asisInfo !== undefined && !matchesParagraphFilter(asisInfo.paragraph, view.paragraphs.get(asisId), filter)) setFilter("all");
    if ((search.asisQuery !== null && !asisHits.has(asisId)) || (search.tobeHitIds !== null && !search.tobeHitIds.has(tobeId))) search.setText("");
    if (tobeInfo !== undefined && tobeDocumentIds !== null && !tobeDocumentIds.has(tobeInfo.document.id)) setTobeFilter([]);
    moveTo(asisId);
    setPointer(null);
    setArmed(null);
    setTobeArmed(null);
    setTobePick(pickParagraph(tobeId));
    setPickedView(search.viewKey);
    setPickedFor(asisId);
    revealInTobe(tobeId);
  }

  /** 숫자 글쇠 · 카드 · 줄 칸 - 첫 누르기는 가리키고, 같은 글쇠 한 번 더 · 카드 두 번 누르기(isDouble)면 보내고 다음 미배정으로(D20, 사용자 결정 2026-12-16). Preview 탭 · 접은 칸에서도 같다(보이지 않는 추천이 바로 가지 않게).
   *  줄 칸(사용자 결정 2026-12-15 줄 추천 Q4 A)으로 보내면 근거 줄로 */
  function pressCandidate(index: number, part: SuggestPart = "key", isDouble = false) {
    const press = pressSuggestion(pointer, subjectKey, candidates, index, suggestLoading, part, isDouble);
    if (press.action === "point") pointAt(press.pointer);
    else if (press.action === "send") assign("set", true, press.candidate, press.lineIds);
  }

  /** 이전에 보낸 곳 카드 · 0 - 첫 누르기는 가리키고, 두 번 누르기 · 한 번 더면 그대로 보내고 다음 미배정으로(추천 카드와 같은 손) */
  function pressRecheck(isSend: boolean) {
    if (recheck === null || subjectKey === null) return;
    if (isRecheckArmed && isSend) {
      assign("set", true);
      return;
    }
    setPointer({ subject: subjectKey, targetId: RECHECK_POINT });
    const targetId = recheck.targets.find((target) => target.paragraph_id !== null)?.paragraph_id ?? null;
    if (targetId !== null) revealFromNew(targetId);
  }

  const handleMenuAction = useLatestCallback((source: SourceRef, action: SourceAction) => {
    if (action === "clear") enqueue(buildClearCommand([source]));
    else if (action === "deleted") send([source], [{ kind: "deleted" }], "set");
    else if (pickedTargetId === null) askForTarget();
    else send([source], listSendTargets(pickedTargetId), action === "also" ? "add" : "set");
  });

  // To-be Tree의 문단을 눌렀다 - 고른 문단을 그냥 다시 누르면 줄을 여닫는다(사용자 요청 2026-12-07), 아니면 보낼 곳으로 고른다
  // 두 Tree의 장식 - 그릴 때마다 새 객체를 주면 memo된 Tree가 매번 다시 그려진다
  const asisDecor = useMemo<AsisDecor>(
    () => ({
      states: view.paragraphs,
      pending,
      todos: paragraphTodos,
      documentTargets: view.documents,
      documentProgress,
      tobeIndex,
      hasTarget: pickedTargetId !== null,
      onMenuAction: handleMenuAction,
      confirmed: confirmedParagraphs,
    }),
    [view.paragraphs, pending, paragraphTodos, view.documents, documentProgress, tobeIndex, pickedTargetId, handleMenuAction, confirmedParagraphs],
  );
  // New 탭의 남은 것을 보는 동안은 그 커서를 짚는다(가리킨 추천과 같은 칠 - 고른 문단과 다르다)
  const treePointedId = newTab.isListShown ? newTab.cursor : pointedTargetId;
  // New 탭에서는 As-is 커서가 보낸 곳만 남기고 흐리지 않는다 - 지금 살피는 것은 보내지 않은 문단이다
  const leftNewLines = tobeLeft.newLines;
  const tobeDecor = useMemo<TobeDecor>(
    () => ({
      counts: targetCounts, fromKeys: hover.fromKeys, links: isNewShown && links.bright !== null ? { ...links, bright: null } : links, pointedId: treePointedId,
      pointedLines: newTab.isListShown ? NO_REASON_LINES : isBatchShown ? batchLineIds : pointedReasonIds, reasonTag: newTab.isListShown || isBatchShown ? null : reasonTag,
      reasonParagraphs: isBatchShown && !newTab.isListShown ? batchParagraphIds : NO_PARAGRAPH_IDS, coverage: view.coverage, newLines: isLeftFiltering ? leftNewLines : NO_NEW_LINES,
    }),
    [isLeftFiltering, leftNewLines, targetCounts, hover.fromKeys, links, isNewShown, treePointedId, newTab.isListShown, isBatchShown, batchLineIds, batchParagraphIds, pointedReasonIds, reasonTag, view.coverage],
  );

  const handleTargetClick = useLatestCallback((paragraphId: number, mods: ClickMods) => {
    // Shift · Ctrl - 고른 것에서 넓힌다(As-is와 같은 규칙, 펼치지 않는다)
    if ((mods.shift || mods.ctrl) && tobePick.cursor !== null) {
      reclickFold.current = null;
      setTobeArmed(null);
      pickTargets(pressTree("tobe", tobePick, paragraphId, null, mods));
      return;
    }
    if (isParagraphReclick(tobePick, paragraphId, mods) && (!isDwelling || advancePlan?.isStaying === true)) {
      // → · ←도 다시 이 문단의 줄 - 마지막으로 누른 Tree가 To-be다
      setTobeArmed(null);
      setTargetKeysPick(rawPick);
      setTobeLineKeysPick(null);
      toggleOnReclick("tobe", paragraphId, mods.count);
      return;
    }
    reclickFold.current = null;
    keepRowPlace(`[data-testid="assign-para-${paragraphId}"]`);
    handlePickTarget(paragraphId);
  });

  /** 보낼 곳을 고른다 - 문단 여럿 · 줄 · 섞은 것 모두. 빈 고름이면 푼다 */
  function pickTargets(next: PickState) {
    if (next.cursor === null) {
      setTobePick(EMPTY_PICK);
      return;
    }
    // 넘어가기를 기다리는 동안 고른 To-be 문단은 다음 문단의 것 - 바로 넘어간 뒤 그 문단에 매인다(보낸 문단에 매이면 다음 문단의 Enter가 고른 곳이 아니라 첫 추천으로 간다)
    const moved = isDwelling ? advanceMotion.finish() : null;
    setPointer(null);
    setTobePick(next);
    setPickedView(search.viewKey);
    setPickedFor(moved === null ? pick.cursor : moved.cursor);
    setTargetKeysPick(moved ?? rawPick);
    setTobeLineKeysPick(null);
  }

  const handlePickTarget = useLatestCallback((paragraphId: number) => {
    pickTargets(pickParagraph(paragraphId));
    unfoldUnder("tobe", paragraphId, true);
    autoOpenLines("tobe", paragraphId, true, true);
  });

  /** To-be 문단을 고르고 Tree에서 보이게 한다 - To-be 원본 종이의 문단 누르기(As-is 종이의 moveTo와 짝). 고른 To-be 줄은 푼다(나무에서 문단을 누를 때와 같다) */
  function showTobeParagraph(paragraphId: number) {
    handlePickTarget(paragraphId);
    revealInTobe(paragraphId);
  }

  /**
   * 원본 종이의 문단을 눌렀다 - 그 문단으로 간다. 누른 줄이 숨은 줄이면 종이의 그 자리에 "Hidden · Show"를 세우고, 문단째 숨어 Tree에 없으면
   * 커서 · 보낼 곳으로 잡지 않는다(보이지 않는 문단으로 Enter가 보내지 않게) - 대신 Tree에서 그 문단이 있었을 틈을 빛낸다
   */
  function pickOnPaper(side: Side, paragraphId: number, lineId: number) {
    const info = (side === "asis" ? asisIndex : tobeIndex).get(paragraphId);
    if (info === undefined) return;
    const plan = side === "asis" ? asisPlan : tobePlan;
    const isLineHidden = !showHidden && info.lines.some((line) => line.id === lineId && line.hidden);
    if (!showHidden && info.paragraph.hidden && !plan.order.includes(paragraphId)) {
      const seam = findHiddenSeam(plan, info.document, paragraphId);
      if (seam !== null) {
        // To-be 틈의 이웃 줄이 아직 붙이지 않은 구간이면 Tree가 그 줄까지 그린 뒤 빛낸다(그 자리에서 그려야 같은 누르기에서 찾는다).
        // 전에는 추천이 올 때 첫 추천까지 미리 그려 둔 덕에 그 위의 틈만 닿았다
        if (side === "tobe") flushSync(() => setTobeRevealKey(getAnchorKey({ kind: seam.type, id: seam.id })));
        flashSeam(seam);
      }
      setHiddenSpot({ side, paragraphId, lineId, pick: rawPick, targetId: rawPickedTargetId });
      return;
    }
    let next = rawPick;
    if (side === "asis") next = moveTo(paragraphId);
    else showTobeParagraph(paragraphId);
    setHiddenSpot(isLineHidden ? { side, paragraphId, lineId, pick: next, targetId: paragraphId } : null);
  }

  /** 종이 꼬리표의 Show - 숨은 줄 보기를 켜고 그 줄로 가 반짝인다 */
  const handleShowHiddenSpot = useLatestCallback(() => {
    if (shownSpot === null) return;
    const { side, paragraphId, lineId } = shownSpot;
    hiddenView.show(() => flashArmedLine(paragraphId, lineId));
    if (side === "asis") moveTo(paragraphId);
    else showTobeParagraph(paragraphId);
    if (isClosedByPerson(side === "asis" ? asisLines : tobeLines, paragraphId)) setLinesOpen(side, paragraphId, true);
    // 대표 줄은 줄 목록에 없다 - 문단 행이 그 글이다
    const isHead = (side === "asis" ? asisIndex : tobeIndex).get(paragraphId)?.paragraph.head_line_id === lineId;
    const target: ScrollTarget = { selector: `[data-testid="assign-${isHead ? `para-${paragraphId}` : `line-${lineId}`}"]`, block: "reveal" };
    if (side === "asis") setScrollTo(target);
    else setTobeScrollTo(target);
  });

  // 바닥 시트 Match의 To-be 문단을 눌렀다 - To-be Tree에서 그 문단이 보이게 펼치고 골라 그리로 굴린다
  const handleShowTarget = useLatestCallback((paragraphId: number) => {
    setTobeFolds((prev) => revealInFolds(prev, tobeIndex, paragraphId));
    handlePickTarget(paragraphId);
    setTobeArmed(null);
    setScrollTo({ selector: `[data-testid="assign-para-${paragraphId}"]`, block: "start" });
  });

  // 받은 곳 용지의 문단이나 보낸 곳 카드의 섹션 번호(2026-12-30)를 눌렀다 - 고름은 그대로 두고 그 Tree만 그 자리로 가서 그 줄이 한 번 반짝인다(사용자 요청 2026-12-29). 걸러져 안 보이면 그 틈으로, 접혔으면 펼친다
  const handleShowReceived = useLatestCallback((side: Side, paragraphId: number) => {
    const isAsis = side === "asis";
    const at = findTobeAnchor(paragraphId, readIndex(side), isAsis ? asisShown : tobeShown);
    const row = at?.kind === "document" ? (isAsis ? asisPlan : tobePlan).items.find((item) => item.type === "document" && item.document.id === at.id) : undefined;
    const isFiltered = row?.type === "document" && row.nMatches !== undefined;
    // 찾기 · 필터로 그 문서째 빠졌으면 갈 줄이 없다 - 대신 풀지 않고 알린다
    if (at === null || (isFiltered && row.isEmpty === true)) {
      showStuckToast(t("assign.showHidden"));
      return;
    }
    // 찾는 동안 접어 둔 문서는 펴고 그 머리로 간다 - 그 문단이 줄로 나올지 숨김 줄에 들지는 펴야 안다
    const anchor = at.kind === "gap" || isFiltered ? at : { kind: "paragraph" as const, id: paragraphId };
    if (anchor.kind !== "gap") (isAsis ? setAsisFolds : setTobeFolds)((prev) => revealInFolds(prev, readIndex(side), paragraphId));
    (isAsis ? setAsisRevealKey : setTobeRevealKey)(getAnchorKey(anchor));
    (isAsis ? setScrollTo : setTobeScrollTo)({ selector: selectTreeRow(side, anchor), block: "reveal", onShown: flashRow });
  });

  // Batch 탭 줄을 눌렀다(사용자 요청 2026-12-06) - As-is는 그 문단으로 커서(줄이 저절로 열린다), To-be는 그 후보가 갈 문단을 펼쳐(접힌 문서 · 윗문단) 줄을 열고 굴러 간다.
  // 고르지는 않는다 - 보내기는 Batch 단추로만, Enter가 그 문단으로 가지 않는다(가정 - 고르려면 나무에서 누른다)
  const handleBatchPick = useLatestCallback((focus: BatchFocus) => {
    setBatchFocus(focus);
    moveTo(focus.paragraphId);
    const [first] = focus.targets;
    if (first === undefined) return;
    // 짚을 줄(좁혀 보낼 줄 · 근거 줄)이 있으면 그 줄을 판 가운데로 - 추천 카드 가리키기와 같다
    revealInTobe(first.paragraphId, true, first.lineIds);
  });

  // 찾기 줄의 Enter · Shift+Enter · ↑↓ - 다음 · 앞 결과로 간다(As-is 문단은 커서, To-be 문단은 고른 곳)
  function stepSearch(direction: 1 | -1) {
    const hit = search.step(direction);
    if (hit === null) return;
    const query = hit.tree === "tobe" ? search.tobeQuery : search.asisQuery;
    const info = readIndex(hit.tree).get(hit.id);
    if (hit.tree === "tobe") handleShowTarget(hit.id);
    else moveTo(hit.id);
    // 줄 글로 걸린 문단이면 첫 걸린 줄이 보이게 굴린다(사용자 요청 2026-12-06) - 걸린 줄은 문단 줄 바로 아래에 펼쳐져 있다(lines-open planShownLines)
    const lineId = info === undefined || query === null ? undefined : findParagraphLineHits(info, query).revealed[0];
    if (lineId !== undefined) setScrollTo({ selector: `[data-testid="assign-line-${lineId}"]`, block: "nearest" });
  }

  const handleOpenAsisGap = useLatestCallback((ids: readonly number[]) => search.openGap("asis", ids));
  const handleCloseAsisGap = useLatestCallback((group: number) => search.closeGap("asis", group));
  const handleClearSearch = useLatestCallback(() => search.setText(""));
  const handleClearFilter = useLatestCallback(() => setFilter("all"));
  const handleClearLeft = useLatestCallback(() => setLeftOn(false));
  const handleOpenTobeGap = useLatestCallback((ids: readonly number[]) => search.openGap("tobe", ids));
  const handleCloseTobeGap = useLatestCallback((group: number) => search.closeGap("tobe", group));

  // Tree의 줄을 두 번 눌렀다 - 첫 누르기가 고른 것을 Preview에서 그 문서만 크게 본다(D30: 두 번 눌러 보내기는 없다, As-is 줄이면 As-is만 · To-be 문단이면 To-be만)
  // Preview 탭을 보는 중의 두 번 누르기는 Send로 돌아간다(사용자 요청 2026-12-16 - 한 번 누르기는 그대로 그 문단으로 간다, use-assign-preview pressRowTwice).
  // 문단 안 줄은 두 쪽 모두 골라 둔 줄을 두 번 누를 때만(사용자 답 2026-12-07 - 고르지 않은 줄의 두 번 누르기는 그 줄을 고르기만 한다). 다시 누르기로 여닫았으면 되돌린다
  const handleOpenAsisPreview = useLatestCallback((row: "paragraph" | "line") => {
    if (row === "line" && !lineWasPicked.current) return;
    undoReclickFold("asis");
    preview.pressRowTwice("asis");
  });
  const handleOpenTobePreview = useLatestCallback((row: "paragraph" | "line") => {
    if (row === "line" && !lineWasPicked.current) return;
    undoReclickFold("tobe");
    preview.pressRowTwice("tobe");
  });

  /** 두 번 누르기의 첫 누르기가 고른 문단을 여닫았으면 되돌린다 - 두 번 누르기는 Preview를 여는 손짓이다 */
  function undoReclickFold(side: Side) {
    const fold = reclickFold.current;
    reclickFold.current = null;
    if (fold === null || fold.side !== side) return;
    setLinesOpen(side, fold.id, fold.wasOpen);
  }
  // 그림 · 표 줄을 눌렀다 - 열린 Preview가 그 자리로 간다(닫혀 있으면 열지 않는다). 줄의 표지(reveal)는 Preview를 열고 그 판을 보인 뒤 간다
  const handleJump = useLatestCallback((request: JumpRequest, reveal: boolean) => {
    setJump({ ...request, seq: (jump?.seq ?? 0) + 1, basis: jumpBasis });
    if (reveal) preview.reveal(request.side);
  });

  const singleSource = sources.length === 1 ? sources[0] : null;
  // 문단 하나 안에서 골랐으면(줄 하나 · 여럿 · 문단) 그 줄이 든 카드를 모두 보인다 - 어느 줄이 한 카드인지는 서버가 정한다
  const headState = headInfo === undefined ? undefined : view.paragraphs.get(headInfo.paragraph.id);
  const pickedCards = pick.paragraphs.length === 1 ? listPickedCards(headState, isLinesOfOne ? sentLineIds : NO_LINE_IDS) : NO_CARDS;
  const subject: PanelSubject | null =
    headInfo === undefined
      ? null
      : {
          info: headInfo,
          state: headState,
          nParagraphs: pick.paragraphs.length,
          nLines: sentLineIds.length,
          lineIds: sentLineIds,
          cards: pickedCards,
          // 대상 자신의 행이 없을 때 보일 물려받은 대상 - 서버가 푼 값에서 자기 수준이 아닌 것만
          inherited: singleSource === null ? [] : (singleSource.kind === "line" ? readLineTargets(headState, singleSource.id) : (headState?.targets ?? [])).filter((target) => target.via !== singleSource.kind),
          lineTargets: singleSource?.kind === "line" ? readLineTargets(headState, singleSource.id) : null,
        };
  // 여럿 고름 띠의 내용 - 보냈는지는 서버가 푼 값(isSent · line_targets)
  const multiPick =
    multiShape === null
      ? null
      : buildMultiPick(
          listPickGroups(sources, asisIndex, (source) => (source.kind === "line" ? readLineTargets(view.paragraphs.get(readAsisOwner(source.id) ?? -1), source.id).length > 0 : isSent(source.id))),
          listPickGroups(tobeTargets, tobeIndex, () => false),
          whole,
        );
  const cardPanels = useCardPanels({
    bundleId,
    revision: view.revision,
    outputLang: bundle?.output_lang ?? "en",
    // New 탭의 정한 것을 보는 동안은 그 카드들이 글쇠 · 플라이아웃의 것이다
    cards: isNewDecided ? newTab.added.map((item) => item.card) : pickedCards,
    together: isNewDecided ? newTab.pickedCards : undefined,
    states: view.paragraphs,
    justifications: ownJustifications.data?.items ?? [],
    canWrite,
    nextText: extraDraft,
    onNextText: writeNextText,
    describePath: describeCardPath,
    onCommand: enqueue,
    onShow: handleShowReceived,
    onRepick: (paragraphId) => {
      preview.openTab("send");
      moveTo(paragraphId);
    },
    onOpen: () => advanceMotion.cancel(),
    onStuck: showStuckToast,
  });

  /** 창 머리 - As-is 문단 → 보낸 곳들. 다음에 실을 사유는 갈 곳이 아직 없고, 새로 더한 카드는 As-is가 없다 */
  function describeCardPath(cards: readonly RowCard[]): CardPath {
    const isAdded = cards.length > 0 && !cards.some(hasAsisLines);
    return {
      from: isAdded || headInfo === undefined ? "" : `${headInfo.paragraph.label} ${headInfo.paragraph.title}`.trim(),
      places: cards.map((card) => readPlaceLabel(card, tobeIndex, t("assign.deleted"))),
    };
  }

  useKeyHandler((event) => {
    if (event.defaultPrevented || isKeyTaken(event)) return;
    // 창이나 메뉴가 떠 있으면 글쇠는 그 층의 것이다
    if (document.querySelector('[aria-modal="true"], .menu, .stw') !== null) return;
    const hit = findAssignKey(event);
    // New 탭의 남은 것에서 Space는 커서 칸의 체크다(시트의 Space보다 먼저 - bottom-sheet isSpaceTaken). 키보드로 간 단추 위라면 그 단추의 것
    if (hit?.id === "sheet_result" && newTab.isListShown) {
      const control = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("button, a, [role=combobox]") : null;
      if (control !== null && hasKeyboardFocus(control)) return;
      event.preventDefault();
      if (!event.repeat && canWrite && newTab.cursor !== null) newTab.toggle(newTab.cursor, false);
      return;
    }
    // Space · M · A는 바닥 시트의 것이다 - 누르고 있기 · 탁을 keyup까지 보고 시트가 정한다(lib/use-bottom-sheet.ts)
    if (hit === null || hit.id === "sheet_result" || hit.id === "sheet_match" || hit.id === "sheet_paragraphs") return;
    // H는 keyup까지 보는 lib/use-hidden-view.ts의 것이다
    if (hit.id === "peek_hidden") return;
    // New 탭이 보이는 동안 - ↑ · ↓는 남은 것의 커서, As-is를 보내는 글쇠는 듣지 않는다. X는 그 목록에서만
    if ((hit.id === "new_drop" || hit.id === "new_find") && !newTab.isListShown) return;
    // "맞는 As-is"가 열린 동안 - 싣기 · 빼기는 쉰다(고르다 다른 일이 되지 않게)
    if (newTab.findFor !== null && isWriteKey(hit.id) && !isUndoKey(hit.id)) return;
    if ((isNewShown || isBatchTab) && isSendKeyOnListTab(hit.id)) return;
    if (isNewShown && (hit.id === "point_next" || hit.id === "point_prev")) {
      if (!newTab.isListShown) return;
      event.preventDefault();
      const next = newTab.step(hit.id === "point_next" ? 1 : -1);
      if (next !== null) revealFromNew(next, !event.repeat); // 꾹 누르면 줄이 여닫히는 움직임 없이
      return;
    }
    // ↑ · ↓는 가리킬 추천이 있을 때만 이 화면의 것이다 - 없으면 브라우저가 칸을 굴린다
    if ((hit.id === "point_next" || hit.id === "point_prev") && candidates.length === 0) return;
    // Esc는 찾는 글이 있을 때만 이 화면의 것이다 - 찾기 칸 밖에 초점이 있어도 비운다(사용자 요청 2026-12-07, 찾기 칸 안의 Esc는 칸이 받는다)
    // Esc - 찾는 글이 없으면 두 Tree의 고름을 푼다(사용자 요청 2026-12-10 - 고름이 남으면 To-be가 흐린 채라 숨김과 헷갈렸다)
    if (hit.id === "clear_find" && search.text === "") {
      if (pick.cursor === null && rawPickedTargetId === null) return;
      event.preventDefault();
      clearPicks();
      return;
    }
    if (hit.id === "assign") {
      // Enter - 키보드로 간 단추(포커스 테두리가 보인다)에서는 그 단추의 것이다. 마우스로 누른 뒤 포커스만 남은 단추에서는 화면의 것이고,
      // 그 단추가 다시 눌리지 않게 포커스를 뗀다. 체크 단추의 글쇠는 Space뿐이라 Enter는 늘 화면의 것이다
      const control = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("button, a, [role=combobox]") : null;
      if (control !== null && control.getAttribute("role") !== "checkbox" && hasKeyboardFocus(control)) return;
      control?.blur();
    }
    event.preventDefault();
    if (isCardKey(hit.id)) {
      if (event.repeat) return;
      // 카드는 Send 탭(과 New 탭의 정한 것)에 있다 - 다른 탭이거나 칸이 접혔으면 먼저 연다(플라이아웃이 붙을 단추가 그려지게)
      if (!isNewDecided) {
        preview.openTab("send");
        unfoldRight();
      }
      cardPanels.runKey(hit.id);
      return;
    }
    // 플라이아웃이 열린 동안 보내는 글쇠는 쉰다 - 글을 고르다 다른 곳으로 보내지 않게(되돌리기는 듣는다)
    // (바닥 시트의 칸이 연 Pick list도 같다)
    if ((cardPanels.isPanelOpen || document.querySelector(".fly") !== null) && isWriteKey(hit.id) && !isUndoKey(hit.id)) return;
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
    // 고른 문단의 AI 순위를 기다리는 동안(점 넷) 1 · 2 · 3은 아무것도 하지 않는다 - 끝나면 바로 듣는다(P4). Enter · Ctrl+Enter는 나무에서 고른 섹션이 있을 때만 보낸다(assign)
    if (isAiWaiting && isHeldWhileAiRanks(hit.id)) return;
    setRepeating(event.repeat);
    switch (hit.id) {
      case "move_next":
      case "move_prev": {
        const next = moveCursor(pick, order, hit.id === "move_next" ? 1 : -1);
        setPick(next);
        if (next.cursor !== null) {
          unfoldUnder("asis", next.cursor, !event.repeat);
          autoOpenLines("asis", next.cursor, !event.repeat);
          setScrollTo(scrollToParagraph(next.cursor));
        }
        break;
      }
      case "extend_next":
      case "extend_prev": {
        const delta = hit.id === "extend_next" ? 1 : -1;
        // 마지막으로 누른 것이 To-be 줄이면 그 문단 안 줄 범위를 넓힌다(문단 메뉴의 대상 - 보낼 곳은 그대로)
        if (tobeLineKeysPick === rawPick && tobePick.lines.length > 0) {
          const lineInfo = tobePick.anchor === null ? undefined : tobeIndex.get(tobePick.anchor);
          // 보이는 줄만 따라간다 - 닻 줄은 그새 접혔어도 남긴다(빠지면 글쇠가 듣지 않는다)
          const shownLines = lineInfo === undefined ? NO_IDS : readShownLines("tobe")(lineInfo);
          setTobePick(extendLines(tobePick, lineInfo === undefined ? [] : listPickableLines(lineInfo).filter((id) => shownLines.has(id) || id === tobePick.lineAnchor), delta));
          break;
        }
        const next = extendPick(pick, order, delta);
        setPick(next);
        if (next.cursor !== null) setScrollTo(scrollToParagraph(next.cursor));
        break;
      }
      case "open_lines":
      case "close_lines": {
        // → 펼치기 · ← 접기 - 방금 누른 To-be 문단의 줄, 아니면 커서 문단의 줄. 이미 그 상태면 그대로
        const isOpening = hit.id === "open_lines";
        const targetId = targetKeysPick === rawPick ? pickedTargetId : null;
        if (targetId !== null) {
          setLinesOpen("tobe", targetId, isOpening);
          break;
        }
        if (pick.cursor !== null) setLinesOpen("asis", pick.cursor, isOpening);
        break;
      }
      case "assign":
        // New 탭에서 Enter는 싣기다 - 목록이 없는 때(막힘 · 훑는 중 · 정한 것)에도 보이지 않는 As-is를 보내지 않는다
        if (isNewShown) {
          if (newTab.isListShown) markNew("added");
          break;
        }
        // Batch 탭에서 Enter는 체크한 후보를 한 번에 보내기다 - 커서 문단 하나가 뜻하지 않게 나가지 않는다
        if (isBatchTab) {
          batchSendRef.current?.();
          break;
        }
        assign("set", true);
        break;
      case "new_drop":
        markNew("no_row");
        break;
      case "new_find":
        if (!event.repeat && canWrite) newTab.setFindFor(newTab.findFor === null ? newTab.cursor : null);
        break;
      case "pick_0":
        pressRecheck(true);
        break;
      case "pick_1":
      case "pick_2":
      case "pick_3":
        pressCandidate(Number(hit.key) - 1);
        break;
      case "point_next":
      case "point_prev": {
        // 이전에 보낸 곳 카드는 추천 위의 한 칸이다
        if (hit.id === "point_prev" && recheck !== null && (isRecheckPointed || shownPointer === 0)) {
          if (!isRecheckPointed) pressRecheck(false);
          break;
        }
        const next = stepSuggestion(pointer, subjectKey, candidates, hit.id === "point_next" ? 1 : -1, pickedForSubject || isRecheckPointed, suggestLoading);
        if (next !== null) pointAt(next);
        break;
      }
      case "also":
        assign("add", false);
        break;
      case "deleted":
        send(sources, [{ kind: "deleted" }], "set");
        break;
      case "undo":
        enqueue({ type: "undo" });
        break;
      case "redo":
        redo();
        break;
      case "new_paragraph":
        runKeyEdit(["new_paragraph", "make_object"]);
        break;
      case "hide_toggle":
        runKeyEdit(["hide", "show"]);
        break;
      case "name":
        runKeyName();
        break;
      case "clear":
        clearSources();
        break;
      case "next_unassigned":
        if (isNewShown && newTab.scan.phase === "blocked") leaveNewForUnassigned();
        else goNextUnassigned(pick.cursor);
        break;
      case "find_row": {
        // F - 마지막으로 고른 Tree의 줄 글을 찾기 칸에 넣고 찾는다. 고른 줄이 없으면 / 처럼 칸으로만 간다. → · ←와 같은 규칙으로 마지막 Tree를 가른다.
        // 찾을 곳(Both · As-is · To-be)은 마지막에 고른 그대로 둔다(사용자 요청 2026-12-08 - 전에는 매번 Both로 돌아갔다)
        // To-be 줄만 다시 고른 때(그 문단은 이미 보낼 곳)는 tobeLineKeysPick이 마지막 Tree를 안다
        const targetId = targetKeysPick === rawPick || tobeLineKeysPick === rawPick ? pickedTargetId : null;
        const target = targetId === null ? undefined : tobeIndex.get(targetId);
        // 문단 안 줄을 골랐으면 문단 제목이 아니라 그 줄의 글(두 Tree 같게 - 사용자 요청 2026-12-16) - 초점이 있는 줄(assign-line-<id>)을 먼저 본다
        const focusedLine = /^assign-line-(\d+)$/.exec(document.activeElement?.closest<HTMLElement>('[data-testid^="assign-line-"]')?.dataset.testid ?? "");
        const pickedLines = targetId === null ? pick.lines : tobePick.lines;
        const lineSeed = readFindLineSeed(target ?? cursorInfo, pickedLines, focusedLine === null ? null : Number(focusedLine[1]));
        const seed = lineSeed ?? readFindRowSeed(target, cursorInfo);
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
      case "tab_new":
        openNewTab();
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

  // Preview(D21) - 한 번 보인 뒤로 붙여 두고, 서는 자리(오른쪽 칸 탭 · 떠 있는 창 · 옆 칸) 한 곳에만 그린다. 보기 고르기 · 도구도 그 자리 하나에만 선다.
  // 좁은 단계(1280px 아래)의 오른쪽 칸 탭 줄에는 보기 고르기를 세우지 않는다 - 탭 줄이 칸(약 330px)을 넘어 접기 단추가 밀려난다. 판 머리 ⤢ · O가 같은 일을 한다
  // 설명서에 묻기가 함께 보낼 지금 상황 - 창이 열려 있을 때만 짓는다
  const nPickedLines = sources.filter((source) => source.kind === "line").length;
  usePutManualSituation(() => {
    if (bundle === null) return null;
    const asked = readCurrentAsk(askBasis);
    const input = {
      tab: isRightFolded ? null : preview.tab,
      canWrite,
      filterName,
      findText: search.text,
      nAsis: pick.paragraphs.length,
      nTobe: pickedTargetIds.length,
      nAsisLines: nPickedLines,
      nTobeLines: tobePick.lines.length,
      asis: headInfo,
      tobe: pickedTargetId === null ? undefined : tobeIndex.get(pickedTargetId),
      states: view.paragraphs,
      asisIndex,
      tobeIndex,
      candidates,
      notice: asked?.notice,
    };
    const situation = buildAssignSituation(asked?.subject === undefined ? input : narrowToSubject(input, asked.subject), t);
    return asked === null ? situation : { ...situation, askedId: asked.id };
  }, askBasis);
  const previewModes = <PreviewModeSwitch mode={preview.mode} onMode={preview.setMode} />;
  const previewTools = <PreviewTools dock={preview.dock} canSide={preview.canSide} onFloat={preview.toggleFloat} onSide={preview.toggleSide} />;
  // 사람이 가리킨 추천(armedIndex)은 보낸 곳보다 먼저 짚는다 - 처음 가리킴(1번)은 보낸 곳 뒤
  // As-is 고름이 없으면(To-be만 올린 묶음) 나무에서 고른 To-be 문단을 Preview가 짚는다 - 보내기는 pickedForSubject 그대로라 막힌다
  const previewPickedTargetId = readPreviewPickedTargetId(pick, pickedFor, pickedTargetId);
  const tobePreviewTarget = readTobePreviewTarget(cursorState, pointedTargetId, tobeIndex, previewPickedTargetId, armedIndex !== null);
  // 그림 · 표 줄을 눌러 짚었으면 그 자리로(다른 문서면 그 문서를 연다) - lib/preview-jump-model applyTobeJump
  const tobePreview = applyTobeJump(
    tobePreviewTarget,
    readTobePaint(tobePreviewTarget, cursorState, pointedTargetId, previewPickedTargetId, tobeIndex, pointedReasonIds),
    pickActiveJump(jump, "tobe", jumpBasis),
    tobeIndex,
  );
  const previewBody = preview.isMounted ? (
    <PreviewSplit
      mode={preview.mode}
      split={preview.split}
      asis={<OriginalPane subject={originalSubject} point={cursorKey} repeating={repeating} isSingle={preview.mode === "asis"} onToggle={() => preview.setMode(preview.mode === "asis" ? "split" : "asis")} linked={hover.links.paper} hiddenSpot={paperSpot("asis")} />}
      tobe={
        <TobePreviewPane
          target={tobePreview.target}
          paint={tobePreview.paint}
          fromKey={cursorKey}
          repeating={repeating}
          isSingle={preview.mode === "tobe"}
          onToggle={() => preview.setMode(preview.mode === "tobe" ? "split" : "tobe")}
          linked={hover.links.tobePaper}
          hiddenSpot={paperSpot("tobe")}
        />
      }
    />
  ) : null;
  const asisTotal = asisInfos.length;

  return (
    <div
      ref={setBoard}
      className="asg-board"
      data-testid="assign-board"
      // 보낸 뒤 넘어가기(styles/assign.css) - dwell: 확정 표시가 머무는 시간(--asg-dwell) 동안, arrive: 막 넘어와 커서 줄 · 오른쪽 칸이 바뀌는 동안
      data-advance={isDwelling ? "dwell" : advanceMotion.arrive !== null ? "arrive" : undefined}
      style={advancePlan === null ? undefined : ({ "--asg-dwell": `${advancePlan.dwellMs}ms` } as CSSProperties)}
      onClick={(event) => {
        // 마우스로 누른 단추에 포커스를 남기지 않는다 - 남으면 그 뒤의 Enter · Space가 그 단추(Mark Deleted · Unassign …)를 다시 누른다. 키보드로 누른 것(detail 0)은 그대로 둔다
        if (event.detail > 0 && event.target instanceof Element) event.target.closest<HTMLElement>("button")?.blur();
      }}
    >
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
              similarLevel={search.similarLevel}
              onSimilarLevel={search.setSimilarLevel}
              countSimilarLevels={search.countSimilarLevels}
              meaning={search.meaning}
              onStep={stepSearch}
              tools={
                <SearchRowTools
                  canWrite={canWrite}
                  nSending={unsettled.length}
                  isHalted={queueState.halted !== null}
                  onUndo={() => enqueue({ type: "undo" })}
                  canRedo={queue.canRedo}
                  isRedoWaiting={queue.isRedoWaiting}
                  onRedo={redo}
                  hidden={hiddenView}
                  onRetry={queue.retry}
                  onDrop={dropQueue}
                />
              }
            />
            <ParagraphTree
              side="asis"
              documents={asis}
              bundleId={bundleId}
              plan={asisPlan}
              nDocuments={asis.length}
              total={asisTotal}
              nMatches={asisMatches === null ? null : asisMatches.size}
              headExtra={asisHeadExtra}
              resetKey={`${filter}|${search.viewKey}`}
              search={search.asisQuery}
              empty={asisEmpty}
              onClearSearch={handleClearSearch}
              onClearFilter={handleClearFilter}
              onOpenGap={handleOpenAsisGap}
              onCloseGap={handleCloseAsisGap}
              showHidden={showHidden}
              canWrite={canWrite}
              openLines={shownOpenAsis}
              fullLines={asisLines.manual}
              onShowAllLines={handleShowAllAsisLines}
              onToggleLines={handleToggleAsisLines}
              onFold={handleFoldAsis}
              onFoldDocument={handleFoldAsisDocument}
              cursorId={pick.cursor}
              selected={selectedAsis}
              ancestors={asisAncestors}
              pickedLines={asisPickedLines}
              nPicked={pick.titles.length + pick.lines.length}
              armedLineId={armed?.lineId ?? null}
              linkedIds={hover.links.asis}
              revealKey={asisRevealKey}
              originKeys={originKeys}
              asis={asisDecor}
              onParagraphClick={handleParagraphClick}
              onBlankClick={clearPicks}
              onLineClick={handleLineClick}
              onPickLines={handlePickAsisLines}
              onOpenPreview={handleOpenAsisPreview}
              onJump={handleJump}
              onEdit={handleEdit}
              onOpenObject={handleOpenObject}
              onAsk={handleAskParagraph}
              namingId={naming?.side === "asis" ? naming.paragraphId : null}
              onNaming={handleNaming}
            />
            <LinkGutter view={links} readHoverEnds={readHoverEnds} hoverParagraphId={hover.links.hoverParagraphId} found={search.tobeHitIds} onBlankClick={clearPicks} onRevealRow={setTobeRevealKey} onRevealAsisRow={setAsisRevealKey} />
            <ParagraphTree
              side="tobe"
              documents={tobe}
              bundleId={bundleId}
              plan={tobePlan}
              nDocuments={tobe.length}
              total={search.tobeCount?.total ?? tobeInfos.length}
              nMatches={search.tobeCount?.matches ?? null}
              headExtra={tobeHeadExtra}
              resetKey={`${tobeFilter.join(",")}|${search.tobeViewKey}`}
              search={search.tobeQuery}
              empty={tobeEmpty}
              onClearSearch={handleClearSearch}
              onClearFilter={handleClearLeft}
              onOpenGap={handleOpenTobeGap}
              onCloseGap={handleCloseTobeGap}
              showHidden={showHidden}
              canWrite={canWrite}
              openLines={shownOpenTobe}
              fullLines={tobeLines.manual}
              onShowAllLines={handleShowAllTobeLines}
              onToggleLines={handleToggleTobeLines}
              onFold={handleFoldTobe}
              onFoldDocument={handleFoldTobeDocument}
              cursorId={pickedTargetId}
              selected={pickedTargets}
              ancestors={tobeAncestors}
              pickedLines={tobePickedLines}
              nPicked={tobePick.titles.length + tobePick.lines.length}
              armedLineId={tobeArmed?.lineId ?? null}
              focusDocumentId={startView.tobeDocumentId}
              focusParagraphId={tobeFocus}
              revealKey={tobeRevealKey}
              linkedAnchors={hover.anchors}
              tobe={tobeDecor}
              isScanning={newTab.scan.isSweeping}
              onParagraphClick={handleTargetClick}
              onBlankClick={clearPicks}
              onLineClick={handleTobeLineClick}
              onPickLines={handlePickTobeLines}
              onOpenPreview={handleOpenTobePreview}
              onJump={handleJump}
              onEdit={handleEdit}
              onOpenObject={handleOpenObject}
              onAsk={handleAskParagraph}
              namingId={naming?.side === "tobe" ? naming.paragraphId : null}
              onNaming={handleNaming}
            />
          </div>
        }
        right={
          <RightColumn
            tab={preview.tab}
            onTab={preview.openTab}
            canWrite={canWrite}
            canAssign={sendBlock === null && (isRecheckPointed || (isAiWaiting ? enterTarget !== null : candidates.length > 0 || pickedTargetId !== null))}
            canAlso={sendBlock === null && (pointedCandidate !== undefined || pickAlsoTarget(pickedTargetId, pickedForSubject) !== null)}
            canDelete={sendBlock?.kind !== "asis_over"}
            onAssign={() => assign("set", false)}
            onAlso={() => assign("add", false)}
            onDeleted={() => send(sources, [{ kind: "deleted" }], "set")}
            canClear={sendBlock?.kind !== "asis_over" && canClearAny(sources)}
            onClear={clearSources}
            help={<AssignHelp bundleId={bundleId} />}
            preview={preview.dock === "tab" ? previewBody : null}
            batch={
              isBatchMounted ? (
                <BatchTab
                  renderExact={(switcher) => (
                    <BatchPanel
                      bundleId={bundleId}
                      revision={view.revision}
                      asis={asis}
                      tobeIndex={tobeIndex}
                      cursorParagraphId={cursorParagraphId}
                      canWrite={canWrite}
                      isSending={unsettled.some((command) => command.type === "exact_send")}
                      result={batchResult}
                      onSend={(items, params) => {
                        setBatchResult(null);
                        enqueue(buildExactSendCommand(items, params));
                      }}
                      onPick={handleBatchPick}
                      sendRef={batchSendRef}
                      switcher={switcher}
                      onRefresh={reload}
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
            newTab={
              isNewMounted ? (
                <NewTab
                  state={newTab}
                  undecided={nUndecided}
                  coverage={view.coverage}
                  tobe={tobe}
                  tobeIndex={tobeIndex}
                  canWrite={canWrite}
                  cardActions={cardPanels.actions}
                  onReveal={revealFromNew}
                  onNextUnassigned={leaveNewForUnassigned}
                />
              ) : null
            }
            newActions={newTab.view === "decided" ? null : { count: newTab.isListShown ? newTab.targets.length : 0, onMark: markNew }}
            previewDock={preview.dock}
            previewModes={preview.isNarrow ? null : previewModes}
            previewTools={preview.dock === "side" ? null : previewTools}
            send={
              <PickPanel
                subject={subject}
                received={received}
                onShowReceived={handleShowReceived}
                multi={multiPick}
                tobeIndex={tobeIndex}
                confirmedTargetId={advancePlan !== null && headParagraphId !== null && confirmedParagraphs.has(headParagraphId) ? advancePlan.targetId : null}
                arrive={advanceMotion.arrive}
                tobeDocuments={tobe}
                tobeFilter={tobeFilter}
                pickedTargetId={pickedTargetId}
                recheck={recheck}
                recheckPointed={isRecheckPointed}
                recheckArmed={isRecheckArmed}
                onPressRecheck={pressRecheck}
                candidates={candidates}
                recommendFailed={headSuggest.failed}
                recommendLoading={suggestLoading}
                suggestByLines={linePick !== null}
                askNeeded={canWrite && headParagraphId !== null && !isSuggestOn}
                onAsk={() => {
                  setSuggestAsked(headParagraphId);
                  setAiAsked(headParagraphId);
                }}
                pointed={shownPointer}
                armed={armedIndex}
                // 눌러서 받은 목록은 짧게 - 긴 늦춤은 보낸 곳을 먼저 읽게 하려는 것인데 사람이 이미 추천을 청했다
                revealMs={readRevealDelay(headParagraphId !== null && isSent(headParagraphId) && isHeadAuto)}
                deletedHint={isSuggestOn && headSuggest.deletedHint}
                aiPending={isSuggestOn && headSuggest.aiPending}
                aiWaiting={isAiWaiting}
                onSkipAiWait={isAiWaitLong ? () => setSkippedWait(waitKey) : null}
                // AI 순위가 꺼졌으면 칩이 없다 - 켜진 모델이 하나도 없어 꺼진 것이면 "AI 없음" 칩으로 알린다
                aiModelChoice={headSuggest.aiState === "off" && !hasNoModel(rankModel.models) ? null : rankModel}
                aiModel={headSuggest.aiModel}
                aiSwitchedFrom={headSuggest.aiSwitchedFrom}
                onDeletedHint={() => send(sources, [{ kind: "deleted" }], "set", "ai")}
                extraDraft={extraDraft}
                rows={view.rows}
                cardActions={cardPanels.actions}
                canWrite={canWrite}
                onNextUnassigned={nUndecided > 0 ? () => goNextUnassigned(null) : null}
                onScanNext={canWrite && nUndecided === 0 && progress.paragraphs > 0 ? openNewTab : null}
                onTobeFilter={setTobeFilter}
                onPressCandidate={pressCandidate}
                armedLines={pointedLines !== null}
                onReasonHover={(index) => setReasonHover(index === null || subjectKey === null ? null : { subject: subjectKey, index })}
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
        isSpaceTaken={newTab.isListShown}
        bundleId={bundleId}
        revision={view.revision}
        paragraphRevision={view.revision}
        asisInfos={asisInfos}
        asisIndex={asisIndex}
        pick={pick}
        states={view.paragraphs}
        tobeIndex={tobeIndex}
        tobeInfos={tobeInfos}
        pickedTargetId={pickedTargetId}
        onMoveTo={moveTo}
        onShowTarget={handleShowTarget}
        outputLang={bundle?.output_lang ?? "en"}
        canWrite={canWrite}
        onSaveTexts={saveSheetText}
        onSaveLevels={saveSheetLevels}
        onUndo={undoSheetWrite}
        waitWrites={queue.waitSettled}
        linked={hover.links.sheet}
      />
      {cardPanels.nodes}
      {newTab.findFor !== null && (
        <NewFind
          key={newTab.findFor}
          bundleId={bundleId}
          revision={view.revision}
          paragraphId={newTab.findFor}
          asisIndex={asisIndex}
          tobeIndex={tobeIndex}
          states={view.paragraphs}
          onPick={(asisId) => pickMatchingAsis(asisId, newTab.findFor as number)}
          onClose={() => newTab.setFindFor(null)}
        />
      )}
      {pairAsk !== null && (
        <PairSendDialog
          asis={pairAsk.asis}
          tobe={pairAsk.tobe}
          sources={pairAsk.sources}
          targets={pairAsk.targets}
          buttonMode={pairAsk.mode}
          onSend={(result) => sendPairAsk(pairAsk, result)}
          onClose={() => setPairAsk(null)}
        />
      )}
      {gate !== null && (
        <ObjectGateDialog
          asis={gate.asis}
          tobe={gate.tobe}
          picked={gate.picked}
          onSubmit={(objects) => {
            enqueue(buildObjectSendCommand(objects, gate.save, gate.picked));
            showRefusedGate(gate.refusals);
            setGate(null);
          }}
          onClose={() => {
            restoreExtraDraft(gate.extra);
            setGate(null);
          }}
        />
      )}
      {objectDialog !== null && (
        <ObjectNameDialog
          kind={objectDialog.kind}
          mode={objectDialog.mode}
          preview={objectDialog.preview}
          initialName={objectDialog.initialName}
          onSubmit={(name) => {
            handleEdit(objectDialog.side, buildEditInput(objectDialog.mode === "create" ? "make_object" : "rename", objectDialog.subject, { name }));
            setObjectDialog(null);
          }}
          onClose={() => setObjectDialog(null)}
        />
      )}
      {confirm !== null && (
        <ConfirmModal
          title={t("assign.para.confirmTitle")}
          summary={confirm.following > 0 ? `${t("assign.para.confirmBody", { n: confirm.count })} · ${t("assign.para.confirmFollowing", { n: confirm.following })}` : t("assign.para.confirmBody", { n: confirm.count })}
          confirmLabel={t("assign.para.confirmOk")}
          danger
          testId="assign-para-confirm"
          onConfirm={() => {
            enqueue({ type: "paragraph_edit", side: confirm.side, input: { ...confirm.input, confirm: true } }, { asRedo: confirm.asRedo });
            setConfirm(null);
          }}
          onClose={() => {
            // 다시 하기가 연 확인 창을 취소하면 그 다시 하기를 차례로 돌려 둔다 - 꺼낸 채 버리면 다시 할 수 없다(검토 L8)
            if (confirm.asRedo) queue.restoreRedo({ type: "paragraph_edit", side: confirm.side, input: confirm.input });
            setConfirm(null);
          }}
        />
      )}
      {leaveHref !== null && (
        <ConfirmModal
          title={t("assign.leave.title")}
          summary={t("assign.leave.summary", { n: unsettled.length })}
          confirmLabel={t("assign.leave.confirm")}
          danger
          testId="assign-leave-confirm"
          onConfirm={() => {
            dropQueue();
            navigate(leaveHref, { immediate: true });
          }}
          onClose={() => setLeaveHref(null)}
        />
      )}
    </div>
  );
}
