// 배정 화면의 문단 나무 하나 - As-is(왼쪽)와 To-be(오른쪽) 두 기둥이 같은 부품을 쓴다(한 문단 모델 §6, 사용자 결정 2026-12-10 "두 쪽 완전히 같게").
// 문서 머리 → 문단 행(라벨 · 제목 · 칩) → 펼치면 대표 줄을 뺀 그 문단의 줄. 제목은 서버가 보낸 title(대표 줄에서 번호를 뺀 글)이고, 깊이 · 접기는
// lib/tree-model.ts planParagraphRows가 정한 줄 차례를 그린다. 숨은 문단 · 줄은 숨은 줄 보기(H · 눈 단추)일 때만 흐리게 보인다.
// 메뉴는 두 쪽 같은 문단 메뉴(components/assign/paragraph-menu.tsx) - As-is만 앞에 보내기 항목(Assign · Also · Mark Deleted · Unassign)이 붙는다.
// 두 쪽이 다른 것은 고름의 뜻뿐이다: As-is는 커서 · 범위 고름(보낼 것)이고 줄을 따로 고를 수 있다, To-be는 보낼 곳 하나(고른 문단)와 가리킨 추천.
// 칩은 서버가 푼 상태를 그대로 보이고(보낸 것만 응답 전에 먼저, 미배정은 칩 없음 - D7, 여럿이면 하나 + n - D8), To-be 행 끝에는 받은 수 · 따라온 번호 · 추천 차례.
// 번호 튐 ⚠ · 아래 문단 때문에 남은 제목(kept_by_below)은 서버 값을 툴팁으로만 보인다(창 · 끄기 없음). 찾기 · 거름 보기(D14 · D15)와 호버 연결(D24)은 두 쪽 같은 길이다.
"use client";

import { Check, ChevronDown, Image as ImageIcon, Languages, MessageCircleQuestion, MoreHorizontal, PencilLine, Search, Table2, TriangleAlert } from "lucide-react";
import { memo, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { HoverEdge } from "@/components/assign/hover-edge";
import { IconText } from "@/components/assign/icon-chip";
import { JumpMark } from "@/components/assign/jump-mark";
import { NewMark } from "@/components/assign/new-mark";
import { ParagraphMenuItems, ReadTableDialog, SplitLineDialog, type ParagraphMenuPick } from "@/components/assign/paragraph-menu";
import { SourceMenu, type SourceAction } from "@/components/assign/source-menu";
import { StatusChip, StatusChips, type NodeHover } from "@/components/assign/status-chip";
import { TreeEmptyState, type TreeEmpty } from "@/components/assign/tree-search-bar";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMoreBlock } from "@/components/ui/load-more";
import { Menu } from "@/components/ui/menu";
import { Collapse } from "@/components/ui/motion";
import { LONG_TEXT_CHARS, ShowMore } from "@/components/ui/show-more";
import { TreeDocHead, TreeDot, TreeGap, TreeInText, TreeLinesMore, TreeLinesSwitch, TreeMarks, TreePanelHead, TreeRow, TreeMeaning, TreeSimilar, TreeSkip, useTwicePress, TreeSpace, TreeToggle } from "@/components/ui/tree-row";
import type { ParagraphState, ResolvedTarget, SourceRef, ToBeOnlyMark } from "@/lib/api-assign";
import type { TFunc } from "@/lib/api-errors";
import { getSentenceCuts, type LineTable, type Paragraph, type ParagraphEditInput, type ParagraphLine, type Side, type SideDocument } from "@/lib/api-paragraphs";
import { isRowDoubleClick } from "@/lib/assign-keys";
import { buildDocumentChip, buildLineChip, buildParagraphChips, canClearSource, readLineTargets, type ClickMods, type CoverageView, type PendingPick, type TodoTone } from "@/lib/assign-model";
import { preventModifierSelect } from "@/lib/box-drag";
import { formatTargetPaths } from "@/lib/hover-links";
import { useI18n } from "@/lib/i18n";
import { isReasonParagraph, planParagraphLines, readTreeLineLimit } from "@/lib/shown-lines";
import { buildRowIndex, getAnchorKey, listSentTargetIds, listSpaceMarks, type LinkEnd, type SpaceMark, type TobeLinkView } from "@/lib/link-lines";
import { buildEditInput, buildNameInput, canNameInPlace, isPickableLine, formatGridColumns, formatObjectRow, hasLinesBelow, isObjectParagraph, planLineChunks, readHideScope, readJumpTable, readMenuLines, readMenuSelection, type LineChunk, type MenuSubject, type ParagraphIndex, type ParagraphInfo, type TableBox } from "@/lib/paragraph-model";
import type { JumpRequest } from "@/lib/preview-jump-model";
import { foldEmptyDocuments, listGapRows, type FilterTone, type GapEdge, type TreeDrawItem, type TreePlan } from "@/lib/tree-model";
import { isMarked, markSearchFields, type MatchKind, type SearchQuery } from "@/lib/tree-search";
import { useRowWindow } from "@/lib/use-row-window";
import { useStartMarks } from "@/lib/use-start-marks";
import { formatCount } from "@/lib/admin-format";

/** 빈 칸 없는 문단의 todos - 행마다 새 배열을 만들지 않게(memo 행이 다시 그리지 않는다) */
const NO_TODOS: readonly TodoTone[] = [];

const NO_LINES: readonly number[] = [];
const NO_LINE_SET: ReadonlySet<number> = new Set();
const NO_IDS: ReadonlySet<number> = new Set();
const NO_ITEMS: readonly TreeDrawItem[] = [];
const NO_PENDING: ReadonlyMap<string, PendingPick> = new Map();
const NO_ENDS: readonly LinkEnd[] = [];
const NO_MARKS: readonly SpaceMark[] = [];
const ROW_HEIGHT = 29; // 더 붙이는 자리 · 그리지 않은 구간(빈 칸)의 줄 하나 높이(px) - 문단 행 하나(--row 28 + 테두리). 실제 줄이 더 높아도(2L · 펼친 줄) 붙을 때 보던 자리를 되돌린다

/** As-is 기둥만의 것 - 칩 · 진행 수 · 보내기 메뉴 */
export interface AsisDecor {
  states: ReadonlyMap<number, ParagraphState>;
  /** 응답 전 보낸 것(낙관 칩) - `paragraph:12` · `line:3` · `document:1` */
  pending: ReadonlyMap<string, PendingPick>;
  /** 문단마다 보낸 행의 빈 칸 - 상태 칩 안 주황 점(listParagraphTodos) */
  todos: ReadonlyMap<number, readonly TodoTone[]>;
  documentTargets: ReadonlyMap<number, readonly ResolvedTarget[]>;
  documentProgress: ReadonlyMap<number, { assigned: number; paragraphs: number }>;
  /** 칩 글과 경로를 읽을 To-be 문단 색인 */
  tobeIndex: ParagraphIndex;
  /** 오른쪽에서 고른 To-be 문단이 있다 - 없으면 보내기 항목이 꺼진다 */
  hasTarget: boolean;
  onMenuAction: (source: SourceRef, action: SourceAction) => void;
  /** 방금 글쇠로 보내 넘어가기를 기다리는 문단(lib/use-advance-motion.ts) - 행 끝 ✓와 차오르는 띠 */
  confirmed: ReadonlySet<number>;
}

/** To-be 기둥만의 것 - 받은 수 · 따라온 번호 · 추천 차례 · 흐림(커서 문단에 맞춘 links) */
export interface TobeDecor {
  counts: ReadonlyMap<number, number>;
  /** 문단 → 거기로 간 As-is 라벨(받은 수 배지 툴팁, hv2) */
  fromKeys: ReadonlyMap<number, string>;
  links: TobeLinkView;
  /** 가리킨 추천(D20) - 고른 문단과 다른 칠 */
  pointedId: number | null;
  /** 가리킨 추천의 근거 줄(사용자 결정 2026-12-15 줄 추천 Q2) - 그 줄을 가리킨 문단과 같은 옅은 칠로, 펼친 줄 수가 모자라면 그 줄까지 그린다 */
  pointedLines: readonly number[];
  /** pointedLines를 칠할 문단 - 가리킨 추천 카드 문단(pointedId) 말고 더(누른 Batch 행이 갈 곳 모두, 사용자 보고 2026-12-15) */
  reasonParagraphs: ReadonlySet<number>;
  /** 가리킨 카드의 근거 줄에 올렸거나 줄 보내기를 가리켰을 때의 꼬리표 글(`Suggested · Line 3`, 시안 2) - 근거 줄에 테두리와 첫 줄 끝 꼬리표. 아니면 null */
  reasonTag: string | null;
  /** 문서마다 받은 문단 / 셀 문단(머리의 수)과 To-be에만 있는 문단의 꼬리표(서버 coverage) */
  coverage: CoverageView;
  /** To-be Unassigned 거름을 켠 동안 받은 문단의 새 줄 - 문단 줄에 수, 펼치면 그 줄에 띠. 꺼졌으면 비었다 */
  newLines: ReadonlyMap<number, ReadonlySet<number>>;
}

/** 줄 누르기의 덧붙인 사정 - 바로 줄을 고를 누르기인가(오른쪽 클릭 메뉴는 겨누지 않고 바로 고른다) */
export interface LineClickHow {
  isDirect: boolean;
}

export type LineClickHandler = (paragraphId: number, lineId: number, mods: ClickMods, how: LineClickHow) => void;

export interface ParagraphTreeProps {
  side: Side;
  /** 받은 문서들 - 바뀌면(조작 · 다시 읽기) 열린 메뉴 · 창을 닫는다(낡은 can_* · id로 보내지 않게) */
  documents: readonly SideDocument[];
  plan: TreePlan;
  /** 판 머리의 수 - 문서 · 문단(거름 전) */
  nDocuments: number;
  total: number;
  /** 거름 보기일 때 맞는 문단 수(판 머리 "n matched · m hidden") - 거르지 않으면 null */
  nMatches: number | null;
  /** 머리 제목 뒤의 도구(As-is Tree의 진행 막대 · 거름, To-be Tree의 Unassigned - components/assign/assign-top-tools.tsx). As-is는 있으면 수 글을 그리지 않는다(거름 칩 · 문서 머리 · 찾기 줄이 같은 수를 보인다) */
  headExtra?: ReactNode;
  /** New 탭이 훑는 중 - 밝은 띠가 목록과 함께 위에서 아래로 지나간다 */
  isScanning?: boolean;
  /** 찾기 · 거름 보기가 바뀌면 바뀌는 열쇠 - 긴 목록이 처음 한 묶음으로 */
  resetKey: string;
  /** 이 쪽에 걸린 찾기 - 맞는 문단의 라벨 · 제목을 칠한다 */
  search: SearchQuery | null;
  /** 비었으면 그 까닭(찾기 없음 · 거름 없음 · 거름 밖) - 문서 머리 대신 빈 상태가 선다. 아니면 null */
  empty: TreeEmpty | null;
  onClearSearch: () => void;
  /** 빈 상태의 Clear filter · Show all */
  onClearFilter?: () => void;
  /** "⋯ n hidden"을 두 번 눌렀다 - 그 문단들을 펼친다 */
  onOpenGap: (ids: readonly number[]) => void;
  /** "⋯ n unhidden"을 두 번 눌렀다 - 다시 숨긴다 */
  onCloseGap: (group: number) => void;
  showHidden: boolean;
  canWrite: boolean;
  /** 줄을 펼친 문단 · 사람이 연 문단(→ · 점 - 저절로 연 것은 앞 줄만, lib/lines-open.ts) */
  openLines: ReadonlySet<number>;
  fullLines: ReadonlySet<number>;
  onShowAllLines: (paragraphId: number) => void;
  onToggleLines: (paragraphId: number) => void;
  onFold: (paragraphId: number) => void;
  onFoldDocument: (documentId: number) => void;
  /** 고름 - As-is는 커서 · 고른 문단들, To-be는 고른 문단 하나(cursor = selected) */
  cursorId: number | null;
  selected: ReadonlySet<number>;
  /** 커서(고른) 문단의 조상 - 한 단계 낮은 선택 톤(P5) */
  ancestors: ReadonlySet<number>;
  /** 고른 줄(문단마다) - 줄은 여러 문단에 걸칠 수 있다(assign-model groupPickedLines). 겨눈 줄은 커서 문단 안의 것 */
  pickedLines: ReadonlyMap<number, readonly number[]>;
  /** 이 쪽에서 고른 것 전부(문단째 + 줄)의 수 - 표 하나만 고른 것과 그 행들이 다른 것과 섞인 것을 가른다 */
  nPicked: number;
  armedLineId: number | null;
  /** 그 줄 둘레를 그려 둘 것(굴러 갈 자리) */
  focusDocumentId?: number | null;
  focusParagraphId?: number | null;
  /** 이 열쇠(link-lines getAnchorKey)의 줄 둘레를 그려 둔다 - 선 띠의 ↓ n · 꼬리가 아직 그리지 않은 줄(문단 · 틈 · 문서 머리)로 갈 때 */
  revealKey?: string | null;
  /** 선이 나가는 줄의 열쇠(As-is만, 펼친 보기 - lib/link-spread.ts) - 그리지 않은 구간에 있으면 자리 표지를 둔다 */
  originKeys?: readonly string[];
  /** 다른 판에서 짚은 것과 이어진 것(호버 연결) - As-is는 문단 id, To-be는 그려진 자리의 열쇠(link-lines getAnchorKey) */
  linkedIds?: ReadonlySet<number>;
  linkedAnchors?: ReadonlySet<string>;
  asis?: AsisDecor;
  tobe?: TobeDecor;
  onParagraphClick: (paragraphId: number, mods: ClickMods) => void;
  /** 줄이 없는 빈 곳을 눌렀다 - 고름을 푼다(사용자 요청 2026-12-10) */
  onBlankClick?: () => void;
  /** 줄 고르기(두 쪽 - 누르기 · Shift 범위 · Ctrl 하나씩). 없으면 줄은 읽기만 한다 */
  onLineClick?: LineClickHandler;
  /** 표 상자 머리를 눌렀다 - 그 표의 고를 줄(문서 차례로 이어진 것) 전부를 한 범위로 고른다. 없으면 머리는 접기만 한다 */
  onPickLines?: PickLinesHandler;
  /** 행을 두 번 눌렀다 - Preview를 연다(줄은 골라 둔 줄일 때만 크게 - 화면이 정한다) */
  onOpenPreview: (row: "paragraph" | "line") => void;
  /** 그림 · 표 줄을 눌렀다(reveal: 앞 표지를 눌러 Preview를 열고 간다) */
  onJump: (request: JumpRequest, reveal: boolean) => void;
  /** 문단 조작 하나 - 확인 · 보내기는 화면이 한다 */
  onEdit: (side: Side, input: ParagraphEditInput) => void;
  /** 오브젝트 이름 창(만들기 · 바꾸기) - 창 · 미리보기 · 보내기는 화면이 한다(Shift+N도 같은 창) */
  onOpenObject?: (side: Side, subject: MenuSubject, mode: "create" | "rename") => void;
  /** 설명서에 묻기를 이 문단의 상황으로 연다 - row는 창이 비켜 설 줄 */
  onAsk: (side: Side, subject: MenuSubject, row: Element) => void;
  /** 번호 자리에서 이름을 넣는 문단(줄 단위 매핑 설계 L-name - 번호 자리 누르기 · F2). 화면이 들고 있어 F2도 연다 */
  namingId?: number | null;
  /** 이름 넣기를 열고(문단 id) 닫는다(null) - 없으면 번호 자리는 이름을 보이기만 한다 */
  onNaming?: (side: Side, paragraphId: number | null) => void;
  bundleId: number;
}

/** 여럿 고름 묶음의 위 · 아래 끝(두 Tree 같게, 사용자 요청 2026-12-10) - 바로 앞 · 뒤에 그려진 줄이 고른 문단이 아니면 끝이다 */
interface SelEdge {
  isFirst: boolean;
  isLast: boolean;
  /** 덩어리의 줄 수 - 첫 줄만 센다(나머지는 0), 수 뱃지에 쓴다 */
  count: number;
}

type DrawnItem = { type: string; info?: { paragraph: { id: number } } };

function isPickedItem(item: DrawnItem | undefined, selected: ReadonlySet<number>): boolean {
  return item !== undefined && item.type === "paragraph" && item.info !== undefined && selected.has(item.info.paragraph.id);
}

/** 그 안의 줄도 따로 고른 문단 - 제목 행이 제 상자로 닫히고(고른 줄이 제 상자를 가진다) 이웃 문단과 잇지 않는다 */
function hasOwnLines(item: DrawnItem | undefined, pickedLines: ReadonlyMap<number, readonly number[]>): boolean {
  return item?.info !== undefined && pickedLines.has(item.info.paragraph.id);
}

function readSelEdge(items: readonly DrawnItem[], index: number, selected: ReadonlySet<number>, pickedLines: ReadonlyMap<number, readonly number[]>): SelEdge | null {
  if (selected.size + pickedLines.size < 2 || !isPickedItem(items[index], selected)) return null;
  const isClosed = (at: number) => !isPickedItem(items[at], selected) || hasOwnLines(items[at], pickedLines);
  const isFirst = isClosed(index - 1) || hasOwnLines(items[index], pickedLines);
  const isLast = isClosed(index + 1) || hasOwnLines(items[index], pickedLines);
  let count = isFirst ? 1 : 0;
  if (isFirst && !isLast) while (!isClosed(index + count)) count += 1;
  return { isFirst, isLast, count };
}

type OpenMenu = { anchor: HTMLElement; source: SourceRef | null; subject: MenuSubject | null; id: string };
type Dialog = { kind: "split"; subject: MenuSubject; text: string; cuts: readonly number[] | null } | { kind: "read_table"; subject: MenuSubject; table: LineTable };

/** 표 상자 머리를 눌렀다 - head는 누른 상자(고르지 못하면 화면이 그 자리를 짚는다) */
type PickLinesHandler = (paragraphId: number, lineIds: readonly number[], mods: ClickMods, head: HTMLElement) => void;

function readMods(event: MouseEvent): ClickMods {
  return { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey, count: event.detail };
}

/** 남은 제목 툴팁 - 서버가 보낸 아래 번호(앞에서 셋)를 잇고 더 있으면 "…", 번호가 없으면 까닭만. 남은 제목이 아니면 "" */
function formatKeptTip(kept: Paragraph["kept_by_below"], t: TFunc): string {
  if (kept === undefined || kept === null) return "";
  if (kept.labels.length === 0) return t("assign.para.keptTipPlain");
  return t("assign.para.keptTip", { labels: kept.labels.join(", ") + (kept.more ? " …" : "") });
}

/** 보낸 곳 칩의 짚기와 온 경로(hv3) - 보내는 중(응답 전)이면 서버 풀이가 아직 아니라 두지 않는다 */
function buildTargetHover(targetIds: readonly number[], pending: PendingPick | undefined, index: ParagraphIndex, t: TFunc): NodeHover | undefined {
  if (pending !== undefined || targetIds.length === 0) return undefined;
  const path = formatTargetPaths(targetIds, index);
  return path === "" ? undefined : { hv: `n:${targetIds.join(",")}`, tip: t("assign.chip.tip.sentTo", { path }) };
}

function listTargetIds(targets: readonly ResolvedTarget[] | undefined): number[] {
  return (targets ?? []).flatMap((target) => (target.kind !== "deleted" && target.paragraph_id !== null ? [target.paragraph_id] : []));
}

/** 줄의 원본 자리로 가는 요청 - 그림 · 표 줄만(서버가 보낸 xml_path) */
/** 짚을 자리 - 그림 · 표 자리 줄은 제 xml_path, 표의 첫 보이는 줄은 그 표의 자리(서버 tables[].xml_path). 판정은 하지 않고 서버 값만 고른다 */
function readJump(side: Side, info: ParagraphInfo, line: ParagraphLine): JumpRequest | null {
  const nodeId = side === "tobe" ? info.paragraph.id : null;
  const table = readJumpTable(info.document, line.id);
  if (table?.xml_path) return { side, documentId: info.document.id, path: table.xml_path, nodeId };
  if ((line.kind !== "figure" && line.kind !== "table") || line.xml_path === "") return null;
  return { side, documentId: info.document.id, path: line.xml_path, nodeId };
}

/** 행 줄을 칸으로 그릴 표인가 - 서버 grid(격자 상자 안에서만 열 틀이 있다) */
function readGridTable(info: ParagraphInfo, line: ParagraphLine): boolean {
  return info.document.tables?.find((table) => table.index === line.table_index)?.grid === true;
}

/** 고른 문단 · 줄 위에서 연 메뉴의 숨기기 · 보이기는 이 Tree에서 고른 것 전부에 닿는다(readHideScope) - 고르지 않은 것 위에서 열면 그것 하나다 */
function widenMenuSubject(subject: MenuSubject, infos: readonly ParagraphInfo[], selected: ReadonlySet<number>, pickedLines: ReadonlyMap<number, readonly number[]>): MenuSubject {
  const id = subject.info.paragraph.id;
  const isPicked = subject.kind === "paragraph" ? selected.has(id) : subject.tableBox !== true && pickedLines.get(id)?.includes(subject.line.id) === true;
  const own: MenuSubject = subject.kind === "paragraph" ? { ...subject, selection: readMenuSelection(subject.info, selected, infos) } : subject;
  return isPicked ? { ...own, hides: readHideScope(own, selected, new Set([...pickedLines.values()].flat()), infos) } : own;
}

export const ParagraphTree = memo(function ParagraphTree(props: ParagraphTreeProps) {
  const { t } = useI18n();
  const tip = useDelegatedTip();
  const { side, plan, canWrite } = props;
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // 접은 표 상자(문단 id:상자 표 순번) - 화면만의 보기 상태(저장하지 않는다). 바꾸는 함수는 setter만 써 행 memo를 깨지 않는다
  const [foldedBoxes, setFoldedBoxes] = useState<ReadonlySet<string>>(() => new Set());
  const [toggleBox] = useState(() => (key: string) => setFoldedBoxes((prev) => {
    const next = new Set(prev);
    if (!next.delete(key)) next.add(key);
    return next;
  }));
  // 받은 문서가 바뀌면(조작 · 다시 읽기 · 남의 고침) 열린 메뉴 · 창은 낡은 can_* · 줄 id를 품는다 - 그리는 중에 닫는다
  const [seenDocuments, setSeenDocuments] = useState(props.documents);
  if (seenDocuments !== props.documents) {
    setSeenDocuments(props.documents);
    setMenu(null);
    setDialog(null);
  }
  // 편 빈 문서들(id) - 화면만의 보기 상태, 찾기 · 거름이 바뀌면(resetKey) 다시 모두 접힌다
  // 열쇠가 같은지만 보면 거름을 바꿨다 돌아왔을 때 옛 펼침이 되살아난다 - 바뀌는 순간 그리는 중에 비운다
  const [openedEmptyIds, setOpenedEmptyIds] = useState<ReadonlySet<number>>(NO_IDS);
  const [seenResetKey, setSeenResetKey] = useState(props.resetKey);
  if (seenResetKey !== props.resetKey) {
    setSeenResetKey(props.resetKey);
    setOpenedEmptyIds(NO_IDS);
  }
  const toggleEmpties = (documents: readonly SideDocument[], isOpened: boolean) =>
    setOpenedEmptyIds((prev) => {
      const next = new Set(prev);
      for (const { id } of documents) {
        if (isOpened) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  const focusDocumentId = props.focusDocumentId ?? null;
  const items = useMemo(() => (props.empty === null ? foldEmptyDocuments(plan.items, openedEmptyIds, focusDocumentId) : NO_ITEMS), [props.empty, plan.items, openedEmptyIds, focusDocumentId]);
  // 줄 열쇠 → 줄 차례 - 꼭 그릴 줄과 빈 칸 속 자리 표지를 찾는다(줄마다 findIndex를 돌리지 않게)
  const rowIndex = useMemo(() => buildRowIndex(items), [items]);
  const findRow = (id: number | null | undefined) => (id == null ? -1 : (rowIndex.get(getAnchorKey({ kind: "paragraph", id })) ?? -1));
  const findKeyRow = (key: string | null | undefined) => (key == null ? -1 : (rowIndex.get(key) ?? -1));
  const isPointedRow = (paragraphId: number) => props.tobe !== undefined && props.tobe.pointedId === paragraphId;
  const isReasonRow = (paragraphId: number) => isReasonParagraph(props.tobe, paragraphId);
  const testIdBase = `assign-${side}`;
  // 메뉴가 열린 문단 - 그 행만 ⋯의 aria-expanded를 받는다(다른 행은 같은 값이라 다시 그리지 않는다)
  const menuParagraphId = menu?.subject?.info.paragraph.id ?? null;
  // 꼭 그릴 줄 - 사람이 부른 곳(고름 · 가리킨 추천 · 찾기 = cursorId · focusParagraphId, ↓ 칩 = revealKey), 커서를 옮기면 굴러 갈 보낸 곳(follow 닻), 메뉴를 연 줄.
  // 긴 Tree는 이 줄들의 둘레와 화면 둘레만 그리고 나머지는 빈 칸으로 둔다(lib/use-row-window.ts) - 전에는 처음부터 그 줄까지 전부 그렸고 그린 줄은 줄지 않았다(검토 R5).
  // 가리킨 추천(pointedId)은 넣지 않는다 - 사람이 아무것도 가리키지 않아도 첫 추천이 저절로 가리켜진다. 사람이 가리키면 화면이 revealInTobe로 focusParagraphId를 준다
  const follow = props.tobe?.links.follow ?? null;
  const pins = [
    findRow(props.cursorId),
    findRow(props.focusParagraphId),
    findKeyRow(follow === null ? null : getAnchorKey(follow)),
    findKeyRow(props.revealKey),
    findKeyRow(focusDocumentId === null ? null : getAnchorKey({ kind: "document", id: focusDocumentId })),
    findRow(menuParagraphId),
    findRow(props.namingId),
  ];
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const rows = useRowWindow(items.length, props.resetKey, scroller, { rowHeight: ROW_HEIGHT, pins, selectRow: (row) => selectRow(items[row], testIdBase), readHoldKey, findRow: findKeyRow });
  const linkedIds = props.linkedIds ?? NO_IDS;
  const linkedAnchors = props.linkedAnchors;
  const isParagraphLinked = (id: number) => (linkedAnchors === undefined ? linkedIds.has(id) : linkedAnchors.has(getAnchorKey({ kind: "paragraph", id })));
  const isGapLinked = (ids: readonly number[]) => (linkedAnchors === undefined ? ids.some((id) => linkedIds.has(id)) : linkedAnchors.has(getAnchorKey({ kind: "gap", id: ids[0] })));
  const nLinked = linkedAnchors?.size ?? items.reduce((n, item) => n + ((item.type === "paragraph" && linkedIds.has(item.info.paragraph.id)) || (item.type === "gap" && item.ids.some((id) => linkedIds.has(id))) ? 1 : 0), 0);
  // 빈 칸 속 자리 표지 - 선의 끝과 호버로 짚힌 줄(As-is는 문단 id, To-be는 그려진 자리의 열쇠). 빈 칸이 없으면(짧은 Tree) 만들지 않는다
  const marks = rows.segments.some((segment) => segment.kind === "space")
    ? listSpaceMarks(rowIndex, props.tobe?.links.ends ?? NO_ENDS, linkedAnchors ?? listLinkedKeys(items, linkedIds), props.originKeys)
    : NO_MARKS;
  const menuSubject = menu?.subject == null ? null : widenMenuSubject(menu.subject, items.flatMap((item) => (item.type === "paragraph" ? [item.info] : [])), props.selected, props.pickedLines);

  const closeMenu = () => setMenu(null);
  const pickMenu = (subject: MenuSubject, pick: ParagraphMenuPick) => {
    setMenu(null);
    if (pick.kind === "edit") return props.onEdit(side, buildEditInput(pick.op, subject, pick.payload));
    if (pick.kind === "read_table") return setDialog({ kind: "read_table", subject, table: pick.table });
    if (pick.kind === "object") return props.onOpenObject?.(side, subject, pick.mode);
    const line = subject.kind === "line" ? subject.line : subject.info.head;
    if (line === undefined) return;
    setDialog({ kind: "split", subject, text: line.text, cuts: null });
    // 문장 자리는 창을 열 때 한 번 받는다 - 받는 동안은 한 자리 나누기만
    void getSentenceCuts(props.bundleId, line.id).then(
      ({ cuts }) => setDialog((prev) => (prev?.kind === "split" && prev.subject === subject ? { ...prev, cuts } : prev)),
      () => setDialog((prev) => (prev?.kind === "split" && prev.subject === subject ? { ...prev, cuts: [] } : prev)),
    );
  };
  const submitDialog = (payload: NonNullable<ParagraphEditInput["payload"]>) => {
    if (dialog === null) return;
    props.onEdit(side, buildEditInput(dialog.kind === "split" ? "split_line" : "read_table", dialog.subject, payload));
    setDialog(null);
  };

  const drawRow = (item: TreeDrawItem, index: number) =>
          item.type === "empties" ? (
            <TreeEmptyDocs key={`e${item.documents[0].id}`} isOpened={item.isOpened === true} count={item.documents.length} testId={`${testIdBase}-empties-${item.documents[0].id}`} onToggle={() => toggleEmpties(item.documents, item.isOpened === true)} />
          ) : item.type === "gap" ? (
            <TreeSkip key={`g${item.ids[0]}`} depth={item.depth} count={item.ids.length} isLinked={isGapLinked(item.ids)} tip={formatGapTip(item.document, item.ids, readGapEdge(items, index), t)} testId={`${testIdBase}-gap-${item.ids[0]}`} onToggle={() => props.onOpenGap(item.ids)} />
          ) : item.type === "opened" ? (
            // 열쇠가 펼치기 전 틈과 같다 - 같은 단추로 남아 글쇠 포커스를 잃지 않는다
            <TreeSkip key={`g${item.group}`} isOpened depth={item.depth} count={item.count} testId={`${testIdBase}-opened-${item.group}`} onToggle={() => props.onCloseGap(item.group)} />
          ) : item.type === "document" ? (
            <DocumentRow
              key={`d${item.document.id}`}
              side={side}
              document={item.document}
              hasGap={index > 0 && !isEmptyDocument(item) && !isEmptyDocument(items[index - 1])}
              isFolded={item.isFolded}
              nMatches={item.nMatches}
              isEmpty={isEmptyDocument(item)}
              isLinked={linkedAnchors?.has(getAnchorKey({ kind: "document", id: item.document.id })) ?? false}
              asis={props.asis}
              received={props.tobe?.coverage.documents.get(item.document.id)}
              canWrite={canWrite}
              t={t}
              onFold={props.onFoldDocument}
              onMenu={setMenu}
            />
          ) : (
            <ParagraphRow
              key={item.info.paragraph.id}
              side={side}
              info={item.info}
              depth={item.depth}
              hasChildren={item.hasChildren}
              isFolded={item.isFolded}
              tone={item.tone}
              isFindMiss={item.tone === "kept" && props.search !== null}
              search={item.kind === undefined ? null : props.search}
              matchKind={item.kind ?? null}
              showHidden={props.showHidden}
              isCursor={props.cursorId === item.info.paragraph.id}
              isSelected={props.selected.has(item.info.paragraph.id)}
              selEdge={readSelEdge(items, index, props.selected, props.pickedLines)}
              isAncestor={props.ancestors.has(item.info.paragraph.id)}
              isLinked={isParagraphLinked(item.info.paragraph.id)}
              isOpen={props.openLines.has(item.info.paragraph.id)}
              lineLimit={readTreeLineLimit(item.info, props)}
              pickedLines={props.pickedLines.get(item.info.paragraph.id) ?? NO_LINES}
              // 줄을 고른 문단만 받는다 - 나머지 행은 고름이 바뀌어도 다시 그리지 않는다
              nPicked={props.pickedLines.has(item.info.paragraph.id) ? props.nPicked : 0}
              armedLineId={props.cursorId === item.info.paragraph.id ? props.armedLineId : null}
              menuId={menu !== null && menuParagraphId === item.info.paragraph.id ? menu.id : null}
              asisState={props.asis?.states.get(item.info.paragraph.id)}
              asisPending={props.asis?.pending.get(`paragraph:${item.info.paragraph.id}`)}
              // 줄의 낙관 칩은 펼친 문단만 읽는다 - 접힌 행은 늘 같은 빈 표를 받아 보낼 때마다 다시 그려지지 않는다
              linePending={props.asis !== undefined && props.openLines.has(item.info.paragraph.id) ? props.asis.pending : NO_PENDING}
              todos={props.asis?.todos.get(item.info.paragraph.id) ?? NO_TODOS}
              isConfirmed={props.asis?.confirmed.has(item.info.paragraph.id) ?? false}
              tobeIndex={props.asis?.tobeIndex}
              count={props.tobe?.counts.get(item.info.paragraph.id) ?? 0}
              from={props.tobe?.fromKeys.get(item.info.paragraph.id) ?? ""}
              mark={props.tobe?.coverage.marks.get(item.info.paragraph.id) ?? null}
              newLines={props.tobe?.newLines.get(item.info.paragraph.id) ?? NO_LINE_SET}
              isPointed={isPointedRow(item.info.paragraph.id)}
              reasonLines={isReasonRow(item.info.paragraph.id) ? (props.tobe?.pointedLines ?? NO_LINES) : NO_LINES}
              reasonTag={isPointedRow(item.info.paragraph.id) ? (props.tobe?.reasonTag ?? null) : null}
              isOff={props.tobe !== undefined && props.tobe.links.bright !== null && !props.tobe.links.bright.has(item.info.paragraph.id)}
              followKey={props.tobe !== undefined && props.tobe.links.sent.has(item.info.paragraph.id) ? props.tobe.links.cursorKey : null}
              // 커서 문단이 줄로 보낸 To-be 줄 - 그 줄이 든 문단만 그 집합을 받는다(나머지 행은 늘 같은 빈 집합이라 다시 그려지지 않는다)
              sentLines={props.tobe !== undefined && props.tobe.links.sentLines.size > 0 && item.info.lines.some((line) => props.tobe?.links.sentLines.has(line.id)) ? props.tobe.links.sentLines : NO_LINE_SET}
              suggestRank={props.tobe?.links.suggestRank.get(item.info.paragraph.id) ?? null}
              canWrite={canWrite}
              t={t}
              onParagraphClick={props.onParagraphClick}
              onLineClick={props.onLineClick}
              onPickLines={props.onPickLines}
              onToggle={props.onToggleLines}
              onFold={props.onFold}
              onShowAllLines={props.onShowAllLines}
              foldedBoxes={foldedBoxes}
              onToggleBox={toggleBox}
              // 상태 setter를 그대로 - 렌더마다 새 함수를 주면 memo 행이 모두 다시 그려진다
              onMenu={setMenu}
              onJump={props.onJump}
              isNaming={props.namingId === item.info.paragraph.id}
              onNaming={props.onNaming}
              onEdit={props.onEdit}
            />
          );
  // 줄과 빈 칸을 한 줄로 평평하게 - 구간이 자라고 줄어도 줄의 key가 그대로라 다시 붙지 않는다
  const drawn: ReactNode[] = [];
  for (const segment of rows.segments) {
    if (segment.kind === "space") {
      drawn.push(<TreeSpace key={`s${segment.start}`} from={segment.start} to={segment.end} rowHeight={ROW_HEIGHT} marks={marks.filter((mark) => mark.row >= segment.start && mark.row < segment.end)} />);
      continue;
    }
    // 빈 칸 뒤에서 시작하는 구간은 그 줄들의 문서 머리가 위 빈 칸에 있다 - 머리를 한 번 더 그려 위에 붙어 다니게 한다(어느 문서인지 잃지 않게)
    const carried = segment.start > 0 ? findCarriedDocument(items, segment.start) : null;
    if (carried !== null) {
      drawn.push(
        <DocumentRow
          key={`c${carried.document.id}:${segment.start}`}
          side={side}
          document={carried.document}
          hasGap={false}
          isFolded={carried.isFolded}
          nMatches={carried.nMatches}
          isEmpty={false}
          isLinked={false}
          isCarried
          asis={props.asis}
          received={props.tobe?.coverage.documents.get(carried.document.id)}
          canWrite={canWrite}
          t={t}
          onFold={props.onFoldDocument}
          onMenu={setMenu}
        />,
      );
    }
    for (let index = segment.start; index < segment.end; index += 1) drawn.push(drawRow(items[index], index));
  }

  // To-be 머리의 수 글은 거름 칩과 함께 둔다 - 칩만 눌린 동안에는 같은 수를 두 번 말하지 않는다
  const isMetaShown = props.headExtra === undefined || (side === "tobe" && (props.search !== null || props.nMatches === null));
  return (
    <section className="asg-col" data-side={side} data-testid={testIdBase} data-scanning={props.isScanning ? "" : undefined} aria-label={t(`assign.${side}.title`)}>
      {props.isScanning && <i className="asg-scan-band" aria-hidden />}
      <header className="asg-col-head">
        <TreePanelHead
          title={t(`tree.${side}.title`)}
          meta={!isMetaShown ? "" : props.nMatches === null ? t("tree.meta.paragraphs", { docs: props.nDocuments, paragraphs: props.total }) : t("tree.meta.filtered", { matches: props.nMatches, hidden: props.total - props.nMatches })}
          shortMeta={props.nMatches === null ? undefined : t("tree.meta.filteredShort", { matches: props.nMatches, total: props.total })}
          tools={<TreeLinesSwitch testId={`${testIdBase}-lines`} />}
          extra={props.headExtra}
        />
      </header>
      <div
        className="asg-col-body"
        role="listbox"
        aria-multiselectable="true"
        onClick={(event) => {
          if (event.target === event.currentTarget) props.onBlankClick?.();
        }}
        aria-label={t(`assign.${side}.title`)}
        tabIndex={0}
        data-testid={`${testIdBase}-list`}
        data-hv-pane={side}
        data-fold-motion
        ref={setScroller}
        {...tip.handlers}
        onDoubleClick={(event) => {
          if (!isRowDoubleClick(event.target, ".asg-para, .asg-line")) return;
          props.onOpenPreview(event.target instanceof Element && event.target.closest(".asg-line") !== null ? "line" : "paragraph");
        }}
      >
        {props.empty !== null && <TreeEmptyState tree={side} empty={props.empty} onClearFind={props.onClearSearch} onClearFilter={props.onClearFilter} />}
        {items.length === 0 && props.empty === null && (
          <EmptyState
            icon={Search}
            compact
            testId={`${testIdBase}-empty`}
            title={t(props.total === 0 ? `assign.${side}.noneTitle` : `assign.${side}.noMatchTitle`)}
            body={t(props.total === 0 ? `assign.${side}.noneBody` : `assign.${side}.noMatchBody`)}
          />
        )}
        {drawn}
        {rows.tailFrom !== null && <LoadMoreBlock spaceFrom={rows.tailFrom} rowHeight={ROW_HEIGHT} testId={`${testIdBase}-more`} />}
        {tip.node}
      </div>
      <HoverEdge scroller={`[data-testid="${testIdBase}-list"]`} links={linkedAnchors ?? linkedIds} expected={nLinked} testId={`${testIdBase}-hover`} />
      {menu !== null && (
        <TreeMenu
          key={menu.id}
          menu={menu}
          subject={menuSubject}
          asis={props.asis}
          canWrite={canWrite}
          t={t}
          onClose={closeMenu}
          onPick={pickMenu}
          onAsk={(subject) => {
            closeMenu();
            props.onAsk(side, subject, menu.anchor.closest(".asg-para, .asg-line") ?? menu.anchor);
          }}
        />
      )}
      {dialog?.kind === "split" && <SplitLineDialog text={dialog.text} cuts={dialog.cuts} onSubmit={submitDialog} onClose={() => setDialog(null)} />}
      {dialog?.kind === "read_table" && <ReadTableDialog table={dialog.table} onSubmit={submitDialog} onClose={() => setDialog(null)} />}
    </section>
  );
});

/** 메뉴의 Unassign을 켤지 - 줄 대상은 그 줄이 든 문단의 상태를 읽는다(assign-model canClearSource) */
function readCanClear(source: SourceRef, subject: MenuSubject | null, asis: AsisDecor): boolean {
  const paragraphId = source.kind === "line" ? (subject?.info.paragraph.id ?? -1) : source.id;
  return canClearSource(source, asis.states.get(paragraphId), source.kind === "document" ? asis.documentTargets.get(source.id) : undefined, asis.pending.get(`${source.kind}:${source.id}`));
}

/** 열린 메뉴 - 보낼 대상이 있으면(As-is) 보내기 항목 뒤에 문단 항목, 아니면 문단 항목만. 맨 끝은 설명서에 묻기(읽기 전용에서는 그것만). 꺼진 항목의 까닭(data-tip)은 메뉴 안의 툴팁이 띄운다 */
function TreeMenu({ menu, subject, asis, canWrite, t, onClose, onPick, onAsk }: { menu: OpenMenu; subject: MenuSubject | null; asis: AsisDecor | undefined; canWrite: boolean; t: TFunc; onClose: () => void; onPick: (subject: MenuSubject, pick: ParagraphMenuPick) => void; onAsk: (subject: MenuSubject) => void }) {
  const [anchorRef] = useState(() => ({ current: menu.anchor }));
  const markStarts = useStartMarks(menu.anchor, t);
  const paragraphItems = subject === null ? null : (
    <>
      {canWrite && <ParagraphMenuItems subject={subject} testId={menu.id} t={t} onPick={(pick) => onPick(subject, pick)} onPreviewStarts={markStarts} />}
      {canWrite && <div className="menu-sep" role="separator" />}
      <button type="button" role="menuitem" className="menu-item" data-testid={`${menu.id}-ask`} onClick={() => onAsk(subject)}>
        <MessageCircleQuestion size={14} strokeWidth={1.5} aria-hidden />
        <span className="flex-1">{t("manualChat.askParagraph")}</span>
      </button>
    </>
  );
  if (canWrite && menu.source !== null && asis !== undefined) {
    return (
      <SourceMenu
        anchor={menu.anchor}
        source={menu.source}
        hasNode={asis.hasTarget}
        canClear={readCanClear(menu.source, subject, asis)}
        onAction={asis.onMenuAction}
        onClose={onClose}
        extra={
          paragraphItems !== null && (
            <>
              <div className="menu-sep" role="separator" />
              {paragraphItems}
            </>
          )
        }
      />
    );
  }
  return (
    <Menu anchorRef={anchorRef} onClose={onClose} testId={menu.id} align="end" label={t("assign.para.menu")}>
      {paragraphItems}
    </Menu>
  );
}

/** 줄 끝 ⋯ - 문단 줄은 올려 잠깐 머물거나 포커스일 때만 끝에 뜨고 칩이 비킨다(.tree-menu), 펼친 줄 · 머리는 제자리에 흐리게(.asg-more). 연 동안은 aria-expanded로 늘 */
function MoreButton({ className, label, testId, isExpanded, onOpen }: { className: string; label: string; testId: string; isExpanded: boolean; onOpen: (event: MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <button
      type="button"
      className={className}
      data-menu-anchor
      data-tip={label}
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={isExpanded}
      data-testid={testId}
      onClick={(event) => {
        event.stopPropagation();
        onOpen(event);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <MoreHorizontal size={14} strokeWidth={1.5} aria-hidden />
    </button>
  );
}

/** 줄의 ⋯ 단추 자리로 메뉴를 연다(오른쪽 클릭) - 단추가 없으면(쓸 수 없음) 브라우저 메뉴 그대로 */
function readRowAnchor(event: MouseEvent<HTMLElement>): HTMLElement | null {
  return event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
}

/** 찾기 · 거름에 맞는 것이 없는 문서의 머리(또는 그것들을 접은 한 줄)인가 - 이어진 것끼리 카드처럼 포개 자리를 덜 쓴다(styles/tree-row.css data-empty), 그래서 앞뒤에 문서 사이 띠가 없다 */
function isEmptyDocument(item: TreeDrawItem): boolean {
  return item.type === "empties" || (item.type === "document" && item.isEmpty === true);
}

/** 그 줄의 요소를 찾는 선택자(굴리는 칸 안) - 긴 Tree가 덩이의 화면 자리를 잴 때(lib/use-row-window.ts) */
function selectRow(item: TreeDrawItem | undefined, testIdBase: string): string | null {
  if (item === undefined) return null;
  if (item.type === "paragraph") return `[data-testid="assign-para-${item.info.paragraph.id}"]`;
  if (item.type === "document") return `[data-testid="assign-doc-${item.document.id}"]`;
  if (item.type === "opened") return `[data-testid="${testIdBase}-opened-${item.group}"]`;
  return item.type === "gap" ? `[data-testid="${testIdBase}-gap-${item.ids[0]}"]` : `[data-testid="${testIdBase}-empties-${item.documents[0].id}"]`;
}

/** 붙들 줄의 열쇠(lib/use-row-window.ts hold) - 보이는 문단 줄만. 숨은 줄은 숨은 줄 보기를 끄면 빠지니 붙들지 않는다 */
function readHoldKey(element: HTMLElement): string | null {
  const id = element.dataset.paraId;
  return id === undefined || element.dataset.hidden !== undefined ? null : getAnchorKey({ kind: "paragraph", id: Number(id) });
}

/** 호버로 짚힌 As-is 줄의 열쇠 - 문단 줄과, 짚힌 문단을 품은 "⋯ n hidden" 틈(nLinked와 같은 셈) */
function listLinkedKeys(items: readonly TreeDrawItem[], linkedIds: ReadonlySet<number>): string[] {
  if (linkedIds.size === 0) return [];
  const keys = [...linkedIds].map((id) => getAnchorKey({ kind: "paragraph", id }));
  for (const item of items) if (item.type === "gap" && item.ids.some((id) => linkedIds.has(id))) keys.push(getAnchorKey({ kind: "gap", id: item.ids[0] }));
  return keys;
}

/** 그 줄(start)이 든 문서의 머리 - 그 줄이 문서 머리 · 빈 문서 덩이면(제 머리가 있다) null */
function findCarriedDocument(items: readonly TreeDrawItem[], start: number): Extract<TreeDrawItem, { type: "document" }> | null {
  const first = items[start];
  if (first === undefined || first.type === "document" || first.type === "empties") return null;
  for (let at = start - 1; at >= 0; at -= 1) {
    const item = items[at];
    if (item.type === "document") return item;
    if (item.type === "empties") return null;
  }
  return null;
}

/** "⋯ n hidden"의 툴팁 - 보이는 줄에 붙은 끝의 숨은 문단(lib/tree-model listGapRows), 그 사이에 빠진 수는 가운데 한 줄 */
function formatGapTip(document: SideDocument, ids: readonly number[], edge: GapEdge, t: TFunc): string {
  const { head, tail, nMore } = listGapRows(document, ids, edge);
  return [...head, ...(nMore > 0 ? [t("tree.skip.more", { n: nMore })] : []), ...tail].join("\n");
}

/** 틈의 앞 · 뒤가 보이는 문단 줄인가 - 문서 머리 · 빈 문서 · 끝이면 그쪽은 맥락이 아니다 */
function readGapEdge(items: readonly TreeDrawItem[], index: number): GapEdge {
  const hasBefore = items[index - 1]?.type === "paragraph";
  const hasAfter = items[index + 1]?.type === "paragraph";
  return hasBefore && hasAfter ? "both" : hasBefore ? "after" : "before";
}

/** 이어진 빈 문서 머리를 접은 한 줄(lib/tree-model foldEmptyDocuments) - 빈 문서 카드를 포갠 모양, 두 번 누르면 그 아래에 문서 머리가 서고, 다시 두 번 누르면 접힌다(⋯ n hidden과 같은 누르기) */
function TreeEmptyDocs({ isOpened, count, testId, onToggle }: { isOpened: boolean; count: number; testId: string; onToggle: () => void }) {
  const { t } = useI18n();
  const { hint, pressProps } = useTwicePress(isOpened, onToggle);
  const label = t(isOpened ? "tree.empties.opened" : "tree.empties", { n: count });
  return (
    <button type="button" className="asg-empties" aria-label={`${label} · ${t(isOpened ? "tree.empties.close" : "tree.empties.open")}`} data-testid={testId} data-count={count} data-opened={isOpened ? "" : undefined} {...pressProps}>
      <span className="asg-empties-tx">{label}</span>
      {hint}
    </button>
  );
}

interface DocumentRowProps {
  side: Side;
  document: SideDocument;
  /** 앞에 문서 사이 띠를 둔다 */
  hasGap: boolean;
  isFolded: boolean;
  /** 거름 보기일 때 이 문서에서 맞은 문단 수 - 진행 수 대신 보이고, 0이면 머리를 흐린다 */
  nMatches: number | undefined;
  /** 맞는 것 없는 문서 - 이름 줄만(P7) */
  isEmpty: boolean;
  isLinked: boolean;
  /** 빈 칸 뒤 구간의 맨 위에 한 번 더 그린 머리 - 제자리의 머리와 testid가 겹치지 않게 표시만 달리한다(동작은 같다) */
  isCarried?: boolean;
  asis: AsisDecor | undefined;
  /** To-be 문서의 받은 문단 / 셀 문단 */
  received: { received: number; total: number } | undefined;
  canWrite: boolean;
  t: TFunc;
  onFold: (documentId: number) => void;
  onMenu: (menu: OpenMenu) => void;
}

function DocumentRow({ side, document, hasGap, isFolded, nMatches, isEmpty, isLinked, isCarried, asis, received, canWrite, t, onFold, onMenu }: DocumentRowProps) {
  const targets = asis?.documentTargets.get(document.id);
  const pendingPick = asis?.pending.get(`document:${document.id}`);
  const chip = asis === undefined ? null : buildDocumentChip(targets, pendingPick, asis.tobeIndex);
  const progress = asis?.documentProgress.get(document.id);
  const source: SourceRef = { kind: "document", id: document.id };
  const menuId = `assign-menu-document-${document.id}`;
  // 문서 메뉴는 As-is 보내기뿐이다(문단 조작은 문단 · 줄에서)
  const canMenu = canWrite && asis !== undefined;
  const number = document.doc_no || t("assign.asis.noNumber");
  const docTestId = isCarried ? `assign-doc-carried-${document.id}` : `assign-doc-${document.id}`;
  return (
    <>
      {hasGap && <TreeGap />}
      <TreeDocHead
        data-testid={docTestId}
        data-side={side}
        data-folded={isFolded ? "" : undefined}
        data-faded={nMatches === 0 ? "" : undefined}
        data-empty={isEmpty ? "" : undefined}
        data-linked={isLinked ? "" : undefined}
        onContextMenu={(event) => {
          const anchor = canMenu ? readRowAnchor(event) : null;
          if (anchor === null) return;
          event.preventDefault();
          onMenu({ anchor, source, subject: null, id: menuId });
        }}
        toggle={<TreeToggle kind="fold" isOpen={!isFolded} label={t(isFolded ? "assign.para.unfoldDocument" : "assign.para.foldDocument")} testId={`${docTestId}-fold`} onToggle={() => onFold(document.id)} />}
        number={
          // 긴 번호는 말줄임하고 잘렸을 때만 툴팁으로 전체(사용자 2026-12-13 F3, styles/tree-row.css .tree-no-text)
          <span className="tree-no-text" data-tip={number} data-tip-clip="">
            {number}
          </span>
        }
        title={document.title}
        right={
          <>
            {chip !== null && asis !== undefined && <StatusChip chip={chip} testId={`${docTestId}-chip`} t={t} nodeHover={buildTargetHover(listTargetIds(targets), pendingPick, asis.tobeIndex, t)} />}
            {nMatches !== undefined ? (
              <span className="tree-doc-count" data-testid={`${docTestId}-matches`}>
                {t("tree.doc.matches", { n: nMatches })}
              </span>
            ) : received !== undefined ? (
              <span className="tree-doc-count" data-tip={t("assign.new.receivedTip", { n: received.received, m: received.total })} data-testid={`${docTestId}-received`}>
                {t("assign.new.received", { n: received.received, m: received.total })}
              </span>
            ) : (
              // 남은 일은 여기와 띠의 수로 짚는다 - 줄에는 Unassigned 칩을 두지 않는다(D7)
              asis !== undefined && (
                <span className="tree-doc-count" data-testid={`${docTestId}-progress`}>
                  {progress ? `${progress.assigned} / ${progress.paragraphs}` : "0 / 0"}
                </span>
              )
            )}
          </>
        }
        more={canMenu && <MoreButton className="asg-more" label={t("assign.menu.document")} testId={`${docTestId}-menu`} isExpanded={false} onOpen={(event) => onMenu({ anchor: event.currentTarget, source, subject: null, id: menuId })} />}
      />
    </>
  );
}

interface ParagraphRowProps {
  side: Side;
  info: ParagraphInfo;
  depth: number;
  hasChildren: boolean;
  isFolded: boolean;
  /** 거름 보기의 톤 - ancestor는 톤 다운(구조만) */
  tone: FilterTone | undefined;
  /** 찾기에 맞지 않지만 고른 문단이라 남은 줄(사용자 요청 2026-12-16) - 맞은 줄로 읽히지 않게 줄과 펼친 글을 흐린다. 고름은 살아 있다(Enter가 보낸다) */
  isFindMiss: boolean;
  /** 칠할 찾기 - 찾기에 맞은 문단일 때만(조상 · 커서 · 펼친 틈은 칠하지 않는다) */
  search: SearchQuery | null;
  matchKind: MatchKind | null;
  showHidden: boolean;
  isCursor: boolean;
  isSelected: boolean;
  /** 여럿 고름(둘 이상)의 이어진 묶음에서 이 줄의 자리 - 바깥 테두리를 위 · 아래 끝에만 긋는다. 여럿 고름이 아니면 null */
  selEdge: SelEdge | null;
  isAncestor: boolean;
  isLinked: boolean;
  isOpen: boolean;
  lineLimit: number | null;
  pickedLines: readonly number[];
  /** ParagraphTreeProps.nPicked - 줄을 고르지 않은 문단은 0 */
  nPicked: number;
  armedLineId: number | null;
  /** 열린 메뉴의 열쇠 - 연 ⋯의 aria-expanded */
  menuId: string | null;
  asisState: ParagraphState | undefined;
  asisPending: PendingPick | undefined;
  linePending: ReadonlyMap<string, PendingPick>;
  /** 보낸 행의 빈 칸(Change summary · Justification) - 상태 칩 안 점 */
  todos: readonly TodoTone[];
  isConfirmed: boolean;
  tobeIndex: ParagraphIndex | undefined;
  count: number;
  from: string;
  /** To-be에만 있는 문단을 어떻게 정했나 - 꼬리표 "새로 더함" · "뺌" */
  mark: ToBeOnlyMark | null;
  /** 새 줄(TobeDecor.newLines) - 없는 문단은 늘 같은 빈 집합 */
  newLines: ReadonlySet<number>;
  isPointed: boolean;
  /** 가리킨 추천의 근거 줄 - 가리킨 문단만 받는다(나머지 행은 늘 같은 빈 목록) */
  reasonLines: readonly number[];
  /** 근거 줄에 올린 동안의 꼬리표(TobeDecor.reasonTag) - 가리킨 문단만 */
  reasonTag: string | null;
  isOff: boolean;
  followKey: string | null;
  /** 커서 문단이 줄 대상으로 보낸 To-be 줄 - 그 줄 행 끝에 `← 7.1`(줄 단위 매핑 설계 §5.7) */
  sentLines: ReadonlySet<number>;
  suggestRank: number | null;
  canWrite: boolean;
  t: TFunc;
  onParagraphClick: (paragraphId: number, mods: ClickMods) => void;
  onLineClick: LineClickHandler | undefined;
  onPickLines: PickLinesHandler | undefined;
  onToggle: (paragraphId: number) => void;
  onFold: (paragraphId: number) => void;
  onShowAllLines: (paragraphId: number) => void;
  /** 접은 표 상자(`문단 id:표 순번`) · 접고 펴기 */
  foldedBoxes: ReadonlySet<string>;
  onToggleBox: (key: string) => void;
  onMenu: (menu: OpenMenu) => void;
  onJump: (request: JumpRequest, reveal: boolean) => void;
  isNaming: boolean;
  onNaming: ((side: Side, paragraphId: number | null) => void) | undefined;
  onEdit: (side: Side, input: ParagraphEditInput) => void;
}

const stopRowEvent = (event: MouseEvent) => event.stopPropagation(); // 번호 자리 단추 · 입력의 누르기는 행 고르기 · 두 번 누르기(Preview)로 가지 않는다

/**
 * 번호 없는 문단의 번호 자리(줄 단위 매핑 설계 L-name) - 이름이 없으면 `·`, 있으면 ✎ + 이름. 누르면 그 자리에서 입력(Enter 저장 · Esc 취소 ·
 * 바깥 누르기 취소, 비우면 이름 지움). 쓸 수 없으면 이름만 보인다. 이름이 맞는지는 서버가 본다(rename - 80자까지)
 */
function NameSpot(props: { paragraphId: number; name: string; isNaming: boolean; canWrite: boolean; t: TFunc; onStart: () => void; onEnd: (name: string | null) => void }) {
  const { paragraphId, name, t } = props;
  const testId = `assign-para-${paragraphId}-name`;
  if (props.isNaming && props.canWrite) {
    return (
      <input
        className="asg-name-input"
        aria-label={t("assign.name.input")}
        data-testid={`${testId}-input`}
        defaultValue={name}
        maxLength={80}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onMouseDown={stopRowEvent}
        onClick={stopRowEvent}
        onDoubleClick={stopRowEvent}
        onKeyDown={(event) => {
          event.stopPropagation(); // 배정 글쇠(J · K · Enter …)로 가지 않는다
          if (event.nativeEvent.isComposing) return; // 한글 조합을 끝내는 Enter - 여기서 저장하면 입력이 닫혀 다음 Enter가 Assign으로 간다
          if (event.key === "Enter") {
            event.preventDefault();
            props.onEnd(event.currentTarget.value);
          } else if (event.key === "Escape") {
            event.preventDefault();
            props.onEnd(null);
          }
        }}
        onBlur={() => props.onEnd(null)}
      />
    );
  }
  const shown = name === "" ? "·" : (
    <>
      <PencilLine size={11} strokeWidth={1.5} aria-hidden />
      <span className="asg-name-tx">{name}</span>
    </>
  );
  if (!props.canWrite) return name === "" ? null : <span className="asg-name" data-testid={testId}>{shown}</span>;
  const tip = t(name === "" ? "assign.name.add" : "assign.name.edit");
  return (
    <button
      type="button"
      className="asg-name"
      data-empty={name === "" ? "" : undefined}
      aria-label={tip}
      data-tip={tip}
      data-testid={testId}
      onMouseDown={stopRowEvent}
      onDoubleClick={stopRowEvent}
      onClick={(event) => {
        event.stopPropagation();
        props.onStart();
      }}
    >
      {shown}
    </button>
  );
}

interface PickEdge {
  isFirst: boolean;
  isLast: boolean;
}

function readChunkLine(chunk: LineChunk | undefined): ParagraphLine | undefined {
  return chunk?.type === "line" ? chunk.line : undefined;
}

type LineSearch = { query: SearchQuery; hits: ReadonlyMap<number, MatchKind> } | null;

const ParagraphRow = memo(function ParagraphRow(props: ParagraphRowProps) {
  const { side, info, depth, hasChildren, isFolded, tone, search, matchKind, showHidden, isOpen, t } = props;
  const { paragraph } = info;
  const isAsis = side === "asis";
  const tobeIndex = props.tobeIndex;
  const chips = isAsis && tobeIndex !== undefined ? buildParagraphChips(props.asisState, props.asisPending, tobeIndex, props.todos) : [];
  const decided = chips.find((chip) => chip.tone === "deleted")?.tone;
  const source: SourceRef | null = isAsis && !paragraph.hidden ? { kind: "paragraph", id: paragraph.id } : null;
  const menuId = `assign-menu-paragraph-${paragraph.id}`;
  const label = paragraph.label;
  const isObject = isObjectParagraph(paragraph);
  const marks = search === null || matchKind === null ? null : markSearchFields([label, paragraph.title], search, matchKind);
  // 줄 글로 걸렸으면 찾는 동안 걸린 줄을 펼쳐 칠한다(사용자 요청 2026-12-06) - 판정은 assign-model findParagraphLineHits, 그릴 줄은 shown-lines planParagraphLines(Shift 범위도 같은 것을 읽는다)
  const { shown, lineHits } = planParagraphLines(info, { isOpen, lineLimit: props.lineLimit, showHidden, search: matchKind === null ? null : search });
  // Meaning은 칠할 글자가 없다 - 대표 줄이 걸렸으면 "본문에서"를 달지 않는다
  const isHeadMeant = matchKind === "meaning" && paragraph.head_line_id !== null && lineHits?.hits.has(paragraph.head_line_id) === true;
  // 번호 튐 툴팁은 서버가 견준 앞 번호와 이 번호(order_break_from → label)를 말한다
  const breakTip = paragraph.order_break ? t("assign.para.breakTip", { from: paragraph.order_break_from, to: label }) : "";
  const keptTip = formatKeptTip(paragraph.kept_by_below, t);
  const lineSearch: LineSearch = lineHits === null || lineHits.hits.size === 0 || search === null ? null : { query: search, hits: lineHits.hits };
  // 여럿 고른 줄의 수 뱃지 - 문단 안 줄 차례로 첫 고른 줄에 하나(사이가 떨어져도 모두 센 수)
  const firstPickedLineId = props.pickedLines.length < 2 ? null : (info.lines.find((line) => props.pickedLines.includes(line.id))?.id ?? null);
  // 문단째 고른 여럿 · 섞은 고름에서 펼친 줄의 테두리 - 줄을 따로 고르지 않았으면 제목과 한 상자(통째로 간다), 골랐으면 나머지 줄에 옅은 상자
  const hasLinesShown = isOpen || shown.isHitView;
  const isSelWrapping = props.selEdge !== null && props.pickedLines.length === 0 && hasLinesShown;
  const linesTone = props.selEdge === null || !hasLinesShown ? undefined : isSelWrapping ? "whole" : "rest";
  const pickedSet = new Set(props.pickedLines);
  // 고른 줄의 상자 - 위아래로 이어진 고른 줄이 상자 하나를 나눠 갖는다
  const readPickEdge = (line: ParagraphLine | undefined, prev: ParagraphLine | undefined, next: ParagraphLine | undefined): PickEdge | null =>
    line === undefined || !pickedSet.has(line.id) ? null : { isFirst: prev === undefined || !pickedSet.has(prev.id), isLast: next === undefined || !pickedSet.has(next.id) };
  const renderLine = (line: ParagraphLine, edge: PickEdge | null = null) => (
    <LineRow
      key={line.id}
      side={side}
      info={info}
      line={line}
      state={props.asisState}
      pending={props.linePending.get(`line:${line.id}`)}
      tobeIndex={tobeIndex}
      isSelected={pickedSet.has(line.id)}
      isBoxFirst={edge?.isFirst}
      isBoxLast={edge?.isLast}
      selBadge={line.id === firstPickedLineId ? t("assign.multi.badge.lines", { n: formatCount(props.pickedLines.length) }) : undefined}
      isArmed={props.armedLineId === line.id}
      isReason={props.reasonLines.includes(line.id)}
      isNew={props.newLines.has(line.id)}
      reasonTag={props.reasonTag !== null && props.reasonLines.includes(line.id) ? (line.id === props.reasonLines[0] ? props.reasonTag : "") : null}
      followKey={props.sentLines.has(line.id) ? props.followKey : null}
      pickedLines={props.pickedLines}
      search={lineSearch}
      menuId={props.menuId}
      canWrite={props.canWrite}
      t={t}
      onLineClick={props.onLineClick}
      onMenu={props.onMenu}
      onJump={props.onJump}
    />
  );
  // 표 상자 머리의 ⋯ - 표 자리 줄(숨은 줄이라 펼친 줄에 없다)의 줄 메뉴. 그 줄의 New paragraph here가 오브젝트 만들기다(설계 T-start "표 머리 줄")
  const readBoxPlaceholder = (tableIndex: number) => {
    const placeholder = info.lines.find((line) => line.kind === "table" && line.table_index === tableIndex);
    return !props.canWrite || isObject || placeholder?.object == null ? null : placeholder;
  };
  const openBoxMenu = (placeholder: ParagraphLine, anchor: HTMLElement) =>
    props.onMenu({ anchor, source: null, subject: { kind: "line", info, line: placeholder, lines: [placeholder], tableBox: true }, id: `assign-menu-line-${placeholder.id}` });
  const renderBoxMenu = (tableIndex: number) => {
    const placeholder = readBoxPlaceholder(tableIndex);
    if (placeholder === null) return null;
    return (
      <MoreButton
        className="asg-more"
        label={t("assign.para.lineMenu")}
        testId={`assign-table-box-${paragraph.id}-${tableIndex}-menu`}
        isExpanded={props.menuId === `assign-menu-line-${placeholder.id}`}
        onOpen={(event) => openBoxMenu(placeholder, event.currentTarget)}
      />
    );
  };
  // 상자 머리 · 테 · 빈 칸의 오른쪽 클릭도 ⋯과 같은 표 메뉴(사용자 보고 2026-12-10) - 상자 안 줄의 오른쪽 클릭은 그 줄의 메뉴다(LineRow가 먼저 막는다)
  const readBoxContextMenu = (tableIndex: number) => {
    const placeholder = readBoxPlaceholder(tableIndex);
    return placeholder === null ? undefined : (anchor: HTMLElement) => openBoxMenu(placeholder, anchor);
  };
  const openRowMenu = (anchor: HTMLElement) => {
    // 고른 것 위에서 열면 고름을 그대로 둔다(As-is) - 보내기가 고른 문단 전부에 닿는다
    if (isAsis && !props.isSelected) props.onParagraphClick(paragraph.id, { shift: false, ctrl: false });
    props.onMenu({ anchor, source, subject: { kind: "paragraph", info }, id: menuId });
  };
  return (
    <>
      <TreeRow
        className="asg-para"
        depth={depth}
        role="option"
        aria-selected={props.isSelected}
        data-testid={`assign-para-${paragraph.id}`}
        data-side={side}
        data-cursor={isAsis && props.isCursor ? "" : undefined}
        data-picked={!isAsis && props.isCursor ? "" : undefined}
        data-pointed={props.isPointed ? "" : undefined}
        data-off={props.isOff ? "" : undefined}
        data-follow={props.followKey === null ? undefined : ""}
        data-leaf={hasLinesBelow(info, showHidden) ? undefined : ""}
        data-ancestor-of-selected={props.isAncestor ? "" : undefined}
        data-confirmed={props.isConfirmed ? "" : undefined}
        data-selected={isAsis && props.isSelected ? "" : undefined}
        data-sel-block={props.selEdge === null ? undefined : ""}
        data-sel-first={props.selEdge?.isFirst ? "" : undefined}
        data-sel-last={props.selEdge?.isLast && !isSelWrapping ? "" : undefined}
        badge={props.selEdge !== null && props.selEdge.count >= 2 ? t(isAsis ? "assign.multi.badge.paragraphs" : "assign.multi.badge.sections", { n: formatCount(props.selEdge.count) }) : undefined}
        data-linked={props.isLinked ? "" : undefined}
        data-hidden={paragraph.hidden ? "" : undefined}
        data-dim={paragraph.hidden || decided !== undefined ? "" : undefined}
        data-struck={decided === "deleted" ? "" : undefined}
        data-hv={`${isAsis ? "g" : "n"}:${paragraph.id}`}
        data-para-id={paragraph.id}
        data-state={isAsis ? (props.asisState?.state ?? "unassigned") : undefined}
        data-tone={tone}
        data-find-miss={props.isFindMiss ? "" : undefined}
        data-search-hit={matchKind ?? undefined}
        onMouseDown={preventModifierSelect}
        onClick={(event) => props.onParagraphClick(paragraph.id, readMods(event))}
        onContextMenu={(event) => {
          const anchor = readRowAnchor(event);
          if (anchor === null) return;
          event.preventDefault();
          openRowMenu(anchor);
        }}
        // 거름 보기(tone이 있다)는 문단 접힘을 듣지 않는다 - 접기 단추를 두면 눌러도 화면은 그대로이고 접힘만 몰래 바뀐다
        toggle={
          hasChildren ? (
            tone !== undefined ? null : <TreeToggle kind="fold" isOpen={!isFolded} label={t(isFolded ? "assign.para.unfold" : "assign.para.fold")} testId={`assign-para-${paragraph.id}-fold`} onToggle={() => props.onFold(paragraph.id)} />
          ) : (
            hasLinesBelow(info, showHidden) ? (
              <TreeToggle kind="lines" isOpen={isOpen} label={t(isOpen ? "assign.para.hideLines" : "assign.para.showLines")} testId={`assign-para-${paragraph.id}-toggle`} onToggle={() => props.onToggle(paragraph.id)} />
            ) : (
              // 펼칠 줄이 없는 문단 - 점만(단추가 아니다, 눌러도 펼치지 않는다)
              <TreeDot />
            )
          )
        }
        number={
          isObject ? (
            // 오브젝트는 번호 자리에 종류 아이콘과 이름(설계 2026-12-10 §5.4) - 캡션이 제목이면 옆 글로, 없으면(제목이 이름) 이름 한 번
            <span className="asg-object" data-kind={paragraph.label_kind} data-testid={`assign-para-${paragraph.id}-object`}>
              {paragraph.label_kind === "table" ? <Table2 size={12} strokeWidth={1.5} aria-hidden /> : <ImageIcon size={12} strokeWidth={1.5} aria-hidden />}
              {paragraph.name}
            </span>
          ) : canNameInPlace(paragraph) ? (
            <NameSpot
              paragraphId={paragraph.id}
              name={paragraph.name ?? ""}
              isNaming={props.isNaming}
              canWrite={props.canWrite && props.onNaming !== undefined}
              t={t}
              onStart={() => props.onNaming?.(side, paragraph.id)}
              onEnd={(name) => {
                props.onNaming?.(side, null);
                if (name !== null && name.trim() !== (paragraph.name ?? "")) props.onEdit(side, buildNameInput(info, name));
              }}
            />
          ) : marks === null ? (
            label
          ) : (
            <TreeMarks pieces={marks[0]} />
          )
        }
        fullText={isObject ? formatObjectRow(paragraph) : paragraph.title}
        text={
          isObject && paragraph.title === paragraph.name ? (
            ""
          ) : marks === null ? (
            paragraph.title
          ) : (
            <>
              {matchKind === "similar" && <TreeSimilar testId={`assign-para-${paragraph.id}-similar`} />}
              {matchKind === "meaning" && <TreeMeaning testId={`assign-para-${paragraph.id}-meaning`} />}
              <TreeMarks pieces={marks[1]} />
              {isMarked(marks) || isHeadMeant ? null : <TreeInText label={t("tree.inText")} tip={t("tree.inText.tip")} testId={`assign-para-${paragraph.id}-intext`} />}
            </>
          )
        }
        right={
          <>
            {paragraph.order_break && (
              // 번호 튐은 툴팁만(창 · 끄기 없음, 한 문단 모델 §5.2) - 판정은 서버(find_order_breaks)
              <span className="asg-break" role="img" aria-label={breakTip} data-tip={breakTip} data-testid={`assign-para-${paragraph.id}-break`}>
                <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
              </span>
            )}
            {keptTip !== "" && (
              // 아래 문단 때문에 남은 다른 언어 제목 - 판정은 서버(find_kept_titles, 영어 묶음만), 화면은 까닭과 아래 번호를 툴팁으로만
              <span className="asg-kept" role="img" aria-label={keptTip} data-tip={keptTip} data-testid={`assign-para-${paragraph.id}-kept`}>
                <Languages size={13} strokeWidth={1.5} aria-hidden />
              </span>
            )}
            {isAsis && tobeIndex !== undefined && (
              <StatusChips chips={chips} testId={`assign-para-${paragraph.id}-chip`} t={t} nodeHover={buildTargetHover(listSentTargetIds(props.asisState), props.asisPending, tobeIndex, t)} />
            )}
            {props.isConfirmed && (
              <span className="asg-confirm" data-testid={`assign-para-${paragraph.id}-confirmed`} aria-hidden>
                <Check size={11} strokeWidth={3} />
              </span>
            )}
            {props.followKey !== null && (
              <span className="asg-follow" data-tip={t("assign.links.from", { key: props.followKey })} data-testid={`assign-para-${paragraph.id}-follow`}>
                ← {props.followKey}
              </span>
            )}
            {props.suggestRank !== null && (
              <span className="asg-sug" data-tip={t("assign.links.suggestion", { n: props.suggestRank })} data-testid={`assign-para-${paragraph.id}-suggest`}>
                {props.suggestRank}
              </span>
            )}
            {props.newLines.size > 0 && (
              <span className="asg-newlines" data-tip={t("assign.para.newLinesTip")} data-testid={`assign-para-${paragraph.id}-new-lines`}>
                {t("assign.para.newLines", { n: props.newLines.size })}
              </span>
            )}
            {props.mark !== null && <NewMark mark={props.mark} testId={`assign-para-${paragraph.id}-mark`} />}
            {!isAsis && props.count > 0 && (
              // 받은 문단에만 흐린 ←n, 어느 As-is에서 왔는지는 툴팁 - 0은 그리지 않는다(사용자 결정 2026-12-11 - 줄마다 0이 소음이었다)
              <span className="asg-got" data-tip={props.from === "" ? t("assign.tobe.count", { n: props.count }) : t("assign.tobe.countFrom", { n: props.count, keys: props.from })} data-testid={`assign-para-${paragraph.id}-count`} tabIndex={-1}>
                ←{props.count}
              </span>
            )}
          </>
        }
        more={<MoreButton className="tree-menu" label={t("assign.para.menu")} testId={`assign-para-${paragraph.id}-menu`} isExpanded={props.menuId === menuId} onOpen={(event) => openRowMenu(event.currentTarget)} />}
      />
      {hasLinesShown && (
        <div className="asg-lines" style={{ "--d": depth } as CSSProperties} data-tree-block data-find-miss={props.isFindMiss ? "" : undefined} data-search-lines={shown.isHitView ? "" : undefined} data-sel={linesTone} data-sel-last={isSelWrapping && props.selEdge?.isLast ? "" : undefined} data-testid={`assign-para-${paragraph.id}-lines`}>
          {planLineChunks(shown.rows, info.document.tables).map((chunk, at, chunks) => {
            if (chunk.type === "line") return renderLine(chunk.line, readPickEdge(chunk.line, readChunkLine(chunks[at - 1]), readChunkLine(chunks[at + 1])));
            const key = `${paragraph.id}:${chunk.box.tableIndex}`;
            // 머리 누르기 = 그 표의 고를 줄 전부(문단 행 누르기와 같은 손놀림, 사용자 요청 2026-12-10), 두 번 = Preview의 그 표로
            const pickIds = chunk.lines.filter((line) => !line.hidden && isPickableLine(line)).map((line) => line.id);
            const headLineId = info.document.tables?.find((table) => table.index === chunk.box.tableIndex)?.head_line_id ?? null;
            const headLine = headLineId === null ? undefined : info.lines.find((line) => line.id === headLineId);
            const jump = headLine === undefined ? null : readJump(side, info, headLine);
            return (
              <TableBoxView
                key={`b${chunk.lines[0].id}`}
                box={chunk.box}
                lines={chunk.lines}
                isBare={isObject}
                picked={readBoxPick(pickIds, pickedSet, props.nPicked)}
                onPick={props.onPickLines === undefined || pickIds.length === 0 ? undefined : (event) => props.onPickLines?.(paragraph.id, pickIds, readMods(event), event.currentTarget.closest<HTMLElement>(".asg-tbox") ?? event.currentTarget)}
                onReveal={jump === null ? undefined : () => props.onJump(jump, true)}
                menu={renderBoxMenu(chunk.box.tableIndex)}
                onContextMenu={readBoxContextMenu(chunk.box.tableIndex)}
                testId={`assign-table-box-${paragraph.id}-${chunk.box.tableIndex}`}
                isFolded={props.foldedBoxes.has(key)}
                t={t}
                onToggle={() => props.onToggleBox(key)}
                // 칸 격자의 칸 줄은 옆으로 이어져 상자를 잇지 않는다 - 행 줄 · 목록으로 그린 표만
                renderLine={(line) => {
                  if (!pickedSet.has(line.id) || (chunk.box.grid && line.cells == null)) return renderLine(line);
                  const row = chunk.lines.indexOf(line);
                  return renderLine(line, readPickEdge(line, chunk.lines[row - 1], chunk.lines[row + 1]));
                }}
              />
            );
          })}
          {shown.more > 0 && <TreeLinesMore count={shown.more} testId={`assign-para-${paragraph.id}-lines-more`} onOpen={() => props.onShowAllLines(paragraph.id)} />}
        </div>
      )}
    </>
  );
});

/** 표에서 고른 것 - whole은 표 하나만(하나로 보낸다), 아니면 고른 줄 수(보통 줄처럼 간다) */
interface BoxPick {
  isWhole: boolean;
  n: number;
}

function readBoxPick(pickIds: readonly number[], picked: ReadonlySet<number>, nPicked: number): BoxPick {
  const n = pickIds.filter((id) => picked.has(id)).length;
  return { isWhole: n > 0 && n === pickIds.length && nPicked === n, n };
}

interface TableBoxViewProps {
  box: TableBox;
  lines: readonly ParagraphLine[];
  /** 오브젝트 안의 표 - 행이 이미 이름을 그리니 머리 없이 칸만(사용자 요청 2026-12-10: 제목이 겹쳐 보였다) */
  isBare: boolean;
  /** 표 전체를 골랐으면 상자 테 하나와 머리를 고른 톤으로, 행만 골랐으면 머리에 그 수만 */
  picked: BoxPick;
  /** 머리 누르기 - 표의 줄 전부 고르기. 없으면(고를 줄이 없다) 머리 누르기는 접기 */
  onPick?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** 머리 두 번 누르기 - Preview를 열고 그 표로 */
  onReveal?: () => void;
  /** 머리 옆 ⋯(표 자리 줄의 메뉴) - 없으면 그리지 않는다 */
  menu?: ReactNode;
  /** 상자 위 오른쪽 클릭 - ⋯과 같은 메뉴를 그 단추 자리에 연다. 없으면 브라우저 메뉴 그대로 */
  onContextMenu?: (anchor: HTMLElement) => void;
  testId: string;
  isFolded: boolean;
  t: TFunc;
  onToggle: () => void;
  renderLine: (line: ParagraphLine) => ReactNode;
}

/**
 * 표 상자(설계 2026-12-10 T-range · 2026-12-11 뼈대 표) - 같은 상자 표(서버 box_index)의 이어진 줄을 얇은 중립 테로 감싸고 머리 "Table · n rows"(누르면 머리 한 줄로 접힌다).
 * 격자 표(서버 grid)는 칸 줄을 제 행 · 열 칸에, 행 줄은 서버 칸 글로 한 행을 그린다 - 칸 안의 줄은 여느 줄처럼 고르고 메뉴를 연다. 격자가 아니면 줄 목록
 */
function TableBoxView({ box, lines, isBare, picked, onPick, onReveal, menu, onContextMenu, testId, isFolded, t, onToggle, renderLine }: TableBoxViewProps) {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const draw = (id: number) => {
    const line = byId.get(id);
    return line === undefined ? null : renderLine(line);
  };
  const body = (
    <div className="asg-tbox-body">
      {box.grid ? (
        <>
          {box.loose.map(draw)}
          <div className="asg-tgrid" style={{ "--tbl-cols": formatGridColumns(box) } as CSSProperties} data-testid={`${testId}-grid`}>
            {box.gridRows.map((row) =>
              row.kind === "line" ? (
                <div key={`l${row.lineId}`} className="asg-trow">
                  {draw(row.lineId)}
                </div>
              ) : (
                row.cells.map((ids, col) => (
                  <div key={`c${row.row}-${col}`} className="asg-tcell" data-empty={ids.length === 0 ? "" : undefined}>
                    {ids.map(draw)}
                  </div>
                ))
              ),
            )}
          </div>
        </>
      ) : (
        lines.map((line) => renderLine(line))
      )}
    </div>
  );
  if (isBare) {
    return (
      <div className="asg-tbox" data-testid={testId} data-table-index={box.tableIndex} data-grid={box.grid ? "" : undefined} data-bare="">
        {body}
      </div>
    );
  }
  return (
    <div
      className="asg-tbox"
      data-testid={testId}
      data-table-index={box.tableIndex}
      data-folded={isFolded ? "" : undefined}
      data-grid={box.grid ? "" : undefined}
      data-picked={picked.isWhole ? "" : undefined}
      onContextMenu={
        onContextMenu === undefined
          ? undefined
          : (event) => {
              if (event.defaultPrevented) return;
              event.preventDefault();
              onContextMenu(event.currentTarget.querySelector<HTMLElement>(".asg-tbox-top [data-menu-anchor]") ?? event.currentTarget);
            }
      }
    >
      <div className="asg-tbox-top">
        {/* 머리 글 = 고르기(두 번 = Preview의 그 표), 접기 · 펴기는 쉐브론만(문단 행과 같은 손놀림, 사용자 요청 2026-12-10) */}
        <button
          type="button"
          className="asg-tbox-head"
          data-tip={onPick === undefined ? undefined : t("assign.table.headTip")}
          data-testid={`${testId}-head`}
          onMouseDown={preventModifierSelect}
          onClick={onPick ?? onToggle}
          onDoubleClick={(event) => {
            event.stopPropagation();
            onReveal?.();
          }}
        >
          <Table2 size={12} strokeWidth={1.5} aria-hidden />
          <span>{t("assign.table.box", { n: box.rows })}</span>
          {picked.n > 0 && (
            <span key={picked.isWhole ? "whole" : "part"} className="asg-tbox-pick" data-whole={picked.isWhole ? "" : undefined} data-testid={`${testId}-pick`}>
              {picked.isWhole ? t("assign.table.whole") : t(`assign.table.${lines.some((line) => line.cells != null) ? "row" : "line"}${picked.n === 1 ? "One" : "Many"}`, { n: picked.n })}
            </span>
          )}
        </button>
        <button
          type="button"
          className="asg-tbox-fold"
          aria-expanded={!isFolded}
          aria-label={t(isFolded ? "assign.table.unfold" : "assign.table.fold")}
          data-tip={t(isFolded ? "assign.table.unfold" : "assign.table.fold")}
          data-testid={`${testId}-toggle`}
          onClick={onToggle}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <ChevronDown size={12} strokeWidth={1.5} className="asg-tbox-chev" aria-hidden />
        </button>
        {menu}
      </div>
      <Collapse open={!isFolded}>{body}</Collapse>
    </div>
  );
}

/** 행 줄의 칸 - 서버가 나눈 칸 글을 상자의 열 틀(--tbl-cols)에 놓는다(화면은 " | "를 자르지 않는다) */
function RowCells({ line, lead }: { line: ParagraphLine; lead?: ReactNode }) {
  return (
    <span className="asg-rowcells" data-testid={`assign-line-${line.id}-cells`}>
      {(line.cells ?? []).map((cell, index) => (
        <span key={cell.col} className="asg-rowcell" style={{ gridColumn: cell.col + 1 }}>
          {index === 0 && lead}
          {cell.text}
        </span>
      ))}
    </span>
  );
}

/**
 * 줄 글 - 찾기에 걸린 줄이면 그 줄의 종류로 칠한다(Exact 진하게 · In order 옅게 · Similar 더 옅게 - tree-search markSearchFields), Similar면 맨 앞에 ≈, Meaning이면 ✦ 표지.
 * 아이콘이 든 줄은 글을 나눠 그리니 칠 없이 둔다(줄의 data-search-hit와 ≈는 단다)
 */
function renderLineText(line: ParagraphLine, search: LineSearch, plain: ReactNode): ReactNode {
  const kind = search?.hits.get(line.id);
  if (search === null || kind === undefined) return plain;
  const body = line.text === "" || line.icon_tokens.length > 0 ? plain : <TreeMarks pieces={markSearchFields([line.text], search.query, kind)[0]} />;
  if (kind !== "similar" && kind !== "meaning") return body;
  return (
    <>
      {kind === "similar" ? <TreeSimilar testId={`assign-line-${line.id}-similar`} /> : <TreeMeaning testId={`assign-line-${line.id}-meaning`} />}
      {body}
    </>
  );
}

interface LineRowProps {
  side: Side;
  info: ParagraphInfo;
  line: ParagraphLine;
  state: ParagraphState | undefined;
  pending: PendingPick | undefined;
  tobeIndex: ParagraphIndex | undefined;
  isSelected: boolean;
  /** 여럿 고른 줄의 첫 줄에만 - 수 뱃지 */
  selBadge?: string;
  /** 고른 줄 상자의 위 · 아래 끝인가 - 상자로 그리지 않는 줄(칸 격자의 칸)이면 undefined */
  isBoxFirst?: boolean;
  isBoxLast?: boolean;
  isArmed: boolean;
  /** 가리킨 추천의 근거 줄(사용자 결정 2026-12-15 줄 추천 Q2) */
  isReason: boolean;
  /** To-be Unassigned 거름을 켠 동안의 새 줄(TobeDecor.newLines) */
  isNew: boolean;
  /** 근거 줄에 올린 동안(시안 2) - null이면 평소, 빈 글이면 테두리만, 글이면 테두리 + 끝 꼬리표(첫 근거 줄) */
  reasonTag: string | null;
  /** 커서 As-is 문단이 이 To-be 줄로 보냈으면 그 번호(`← 7.1`) */
  followKey: string | null;
  pickedLines: readonly number[];
  search: LineSearch;
  menuId: string | null;
  canWrite: boolean;
  t: TFunc;
  onLineClick: LineClickHandler | undefined;
  onMenu: (menu: OpenMenu) => void;
  onJump: (request: JumpRequest, reveal: boolean) => void;
}

/**
 * 펼친 문단의 줄 하나 - 내용 줄은 두 쪽 모두 따로 고른다(As-is는 보낼 줄 · 칩, To-be는 문단 메뉴의 대상만). 숨은 줄 · 내용 아닌 줄(그림 · 캡션 · 표 자리)만 흐리게,
 * 그림 · 표 줄은 누르면 Preview가 원본의 그 자리로 간다. 메뉴는 두 쪽 같다(보내기 항목만 As-is)
 */
function LineRow({ side, info, line, state, pending, tobeIndex, isSelected, selBadge, isBoxFirst, isBoxLast, isArmed, isReason, isNew, reasonTag, followKey, pickedLines, search, menuId, canWrite, t, onLineClick, onMenu, onJump }: LineRowProps) {
  const hit = search?.hits.get(line.id);
  const isContent = line.is_content;
  // 고르기는 내용 줄 · 오브젝트 시작 줄(L-objline), 보내기 칩 · As-is 보내기 항목은 내용 줄만(진행 수 · 상태가 내용 줄만 센다)
  const isPickable = !line.hidden && isPickableLine(line) && onLineClick !== undefined;
  const jump = readJump(side, info, line);
  const id = `assign-menu-line-${line.id}`;
  const chip = isPickable && isContent && tobeIndex !== undefined ? buildLineChip(state, line.id, pending, tobeIndex) : null;
  const open = (anchor: HTMLElement) => {
    // 고른 줄 위에서 열면 고름을 그대로 둔다 - 조작이 고른 줄 전부에 닿는다
    if (isPickable && !isSelected) onLineClick?.(info.paragraph.id, line.id, { shift: false, ctrl: false }, { isDirect: true });
    const lines = isPickable ? readMenuLines(info, line, isSelected ? pickedLines : [line.id]) : [line];
    onMenu({ anchor, source: isPickable && isContent && side === "asis" ? { kind: "line", id: line.id } : null, subject: { kind: "line", info, line, lines }, id });
  };
  const isTableJump = jump !== null && line.kind !== "figure";
  const Icon = line.kind === "figure" ? ImageIcon : line.kind === "table" ? Table2 : null;
  const lead =
    jump !== null ? (
      <JumpMark kind={isTableJump ? "table" : "figure"} label={t("assign.preview.showIn")} testId={`assign-line-${line.id}-jump`} onReveal={() => onJump(jump, true)} />
    ) : (
      Icon !== null && <Icon size={13} strokeWidth={1.5} className="mr-1 inline-block align-[-2px]" aria-hidden />
    );
  // 격자 표의 행 줄은 칸을 상자의 열 틀에 놓는다 - 앞 표지는 첫 칸 안에(칸 밖에 두면 한 줄을 따로 차지해 칸이 아랫줄로 밀린다)
  const isGridRow = line.cells != null && line.cells.length > 0 && readGridTable(info, line);
  // 펼친 문단의 긴 줄은 여섯 줄 + 더 보기 - 한 줄이 화면을 다 덮지 않게(극단 자료 2,000px). 단추는 줄 고르기 · Preview로 가지 않는다
  const isLong = !isGridRow && line.text.length > LONG_TEXT_CHARS;
  return (
    <div
      className="asg-line"
      role={isPickable ? "option" : undefined}
      aria-selected={isPickable ? isSelected : undefined}
      data-testid={`assign-line-${line.id}`}
      data-line-id={line.id}
      data-kind={line.kind}
      data-dim={line.hidden || !isPickableLine(line) ? "" : undefined}
      data-hidden={line.hidden ? "" : undefined}
      data-edited={line.edited ? "" : undefined}
      data-inherited={chip?.inherited ?? undefined}
      data-struck={chip?.tone === "deleted" ? "" : undefined}
      data-selected={isSelected ? "" : undefined}
      data-sel-badge={selBadge === undefined ? undefined : ""}
      data-box={isBoxFirst === undefined ? undefined : ""}
      data-box-first={isBoxFirst ? "" : undefined}
      data-box-last={isBoxLast ? "" : undefined}
      data-armed={isArmed ? "" : undefined}
      data-reason={isReason ? "" : undefined}
      data-new={isNew ? "" : undefined}
      data-reason-hot={reasonTag !== null ? "" : undefined}
      data-reason-tag={reasonTag || undefined}
      data-jump={jump === null ? undefined : ""}
      data-search-hit={hit}
      data-search-miss={search !== null && hit === undefined && isContent ? "" : undefined}
      onMouseDown={isPickable ? preventModifierSelect : undefined}
      onClick={(event) => {
        if (isPickable) onLineClick?.(info.paragraph.id, line.id, readMods(event), { isDirect: false });
        // 표의 첫 줄은 내용 줄이라 고르기도 한다 - 열린 Preview는 그 표로 따라간다(닫혀 있으면 열지 않는다, 앞 표지가 연다)
        if (jump !== null) onJump(jump, false);
      }}
      onContextMenu={(event) => {
        if (!canWrite) return;
        event.preventDefault();
        open(event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]") ?? event.currentTarget);
      }}
    >
      {selBadge !== undefined && <span className="tree-sel-badge">{selBadge}</span>}
      <span className="asg-line-text">
        {!isGridRow && !isLong && lead}
        {isGridRow ? (
          <RowCells line={line} lead={lead} />
        ) : isLong ? (
          <ShowMore lines={6}>
            {lead}
            {renderLineText(line, search, <IconText text={line.text} tokens={line.icon_tokens} documentId={info.document.id} />)}
          </ShowMore>
        ) : (
          renderLineText(line, search, line.text === "" ? t(`assign.asis.kind.${line.kind === "figure" ? "figure" : "blank"}`) : <IconText text={line.text} tokens={line.icon_tokens} documentId={info.document.id} />)
        )}
        {isArmed && (
          <span className="asg-line-armed" data-testid={`assign-line-${line.id}-armed`}>
            {t("assign.line.armed")}
          </span>
        )}
      </span>
      {followKey !== null && (
        <span className="asg-follow" data-tip={t("assign.links.from", { key: followKey })} data-testid={`assign-line-${line.id}-follow`}>
          ← {followKey}
        </span>
      )}
      {chip !== null && tobeIndex !== undefined && (
        <StatusChip chip={chip} testId={`assign-line-${line.id}-chip`} t={t} nodeHover={buildTargetHover(listTargetIds(readLineTargets(state, line.id)), pending, tobeIndex, t)} isCompact />
      )}
      {canWrite && <MoreButton className="asg-more" label={t("assign.para.lineMenu")} testId={`assign-line-${line.id}-menu`} isExpanded={menuId === id} onOpen={(event) => open(event.currentTarget)} />}
    </div>
  );
}
