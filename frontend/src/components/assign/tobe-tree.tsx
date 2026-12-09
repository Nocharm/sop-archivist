// 배정 화면의 To-be Tree(두 Tree의 오른쪽) - To-be 문서 → Chapter → 단계(WI) · 조항(SOP). 묶음(줄 마디 A · B, G1)은 나무 줄이 아니라 섹션 글을 펴면 그 줄 사이에
// 끼는 묶음 줄(GroupRow - 처음엔 접힘, 줄 계획 lib/tobe-group-model.ts)이고, 섹션 줄처럼 고르고(누르기 · 두 번 누르기) 보낸다. 묶음이 있는 섹션 줄에는 흐린 "Groups: n".
// 마디 줄은 As-is Tree와 같은 Tree 줄 부품(components/ui/tree-row.tsx) - 아래 마디가 있으면 쉐브론(접기), 없으면 점(누르면 그 섹션의 글을 읽기 전용으로).
// 마디를 누르면 Send 탭의 "고른 섹션"이 되고, 두 번 누르면 Preview 탭이 열린다(사용자 결정 2026-12-05 D30 - 두 번 눌러 보내기는 없다, 보내기는 Enter · 단추).
// 커서 묶음과 상관없는 마디는 흐리고(D11), 커서 묶음이 보낸 마디에는 하늘색 막대와 `← 7.2.1`, 추천 마디에는 차례 - 무엇이 그런지는 links(lib/link-lines.ts planTobeLinks).
// 찾는 동안은 거름 보기(D15): 맞는 마디 + 위 마디(톤 다운) + 빠진 마디는 "⋯ n hidden"(누르면 그 자리만), 찾은 글은 형광 칠(D14) - 줄 계획은 buildTobeRows.
// 섹션이 줄 글로 걸렸으면 찾는 동안 걸린 줄만 섹션 줄 밑에 펼쳐 칠한다(사용자 요청 2026-12-06, As-is 묶음과 같은 모양) - 판정은 assign-model findNodeLineHits, 그릴 줄은
// lines-open planShownLines, 글은 찾기용 묶음 줄(searchLines)에서. 사람이 연 섹션은 받은 글 모두 + 걸리지 않은 줄 흐림. 여는 상태는 바꾸지 않아 찾기를 지우면 원래대로다.
// 호버 연결(D24): 마디 줄은 `data-hv`로 짚히고(hv2 - 받은 수 배지 툴팁은 "from 7.1 · 7.2.1"), 다른 판에서 짚은 섹션은 그려진 줄의 열쇠(linked)로 받아 점선 테를 두른다.
// 구조 고침(2026-12-06 명세 §5): 섹션 줄 · 펼친 글 줄 · 문서 머리의 ⋯(오른쪽 클릭도) 메뉴 - 항목과 창은 components/assign/tobe-edit-tools.tsx가 준다.
// 고친 섹션에는 "고침" 표시(누가 · 언제 · 무엇은 툴팁, 서버 값 edited), 펼친 글은 그 문서의 마지막 고침이 바뀌면 다시 받는다.
// 펼친 글의 그림 · 표 줄(사용자 요청 2026-12-06 - 서버 값 place)은 누르면 열린 Preview가 원본의 그 그림 · 표로 가고, 앞 아이콘 표지(components/assign/jump-mark.tsx)는 Preview를 열고 간다.
"use client";

import { ListTree, MoreHorizontal, PencilLine, Search } from "lucide-react";
import { Fragment, createContext, memo, use, useMemo, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { HoverEdge } from "@/components/assign/hover-edge";
import { IconText } from "@/components/assign/icon-chip";
import { JumpMark } from "@/components/assign/jump-mark";
import { TreeSearchEmpty } from "@/components/assign/tree-search-bar";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { LoadMoreBlock } from "@/components/ui/load-more";
import { Menu } from "@/components/ui/menu";
import { TreeChevron, TreeDocHead, TreeGap, TreeInText, TreeLinesMore, TreeLinesSwitch, TreeMarks, TreePanelHead, TreeRow, TreeSimilar, TreeSkip, TreeToggle } from "@/components/ui/tree-row";
import { getTobeNodeLines, type TobeDocument, type TobeEditMark, type TobeNode } from "@/lib/api-assign";
import type { TFunc } from "@/lib/api-errors";
import { isRowDoubleClick } from "@/lib/assign-keys";
import { formatKstShort } from "@/lib/datetime";
import { preventModifierSelect } from "@/lib/box-drag";
import { findNodeLineHits, isGroupNode, type GroupLineHits, type NodeInfo, type TobeLineIndex, type TobeLineItem, type TobeNodeText, type TobeRow } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { hasNodeLinesBelow, planShownLines, readLineLimit, type ShownLines } from "@/lib/lines-open";
import { buildTobeRowIndex, getAnchorKey, type TobeLinkView } from "@/lib/link-lines";
import { isShownTobeLine, listTobeJumpMarks, readTobeLinePath, type JumpRequest } from "@/lib/preview-jump-model";
import { getEditOpKey, isMergedTitleLine, type TobeEditSubject } from "@/lib/tobe-edit-model";
import { mapGroupHolders, planNodeLineRows } from "@/lib/tobe-group-model";
import { foldLongLine } from "@/lib/tobe-line-fold";
import type { FilterTone } from "@/lib/tree-model";
import { isMarked, markSearchFields, type MatchKind, type SearchQuery } from "@/lib/tree-search";
import { useLoaded } from "@/lib/use-loaded";
import { useProgressiveList } from "@/lib/use-progressive-list";

const ROW_HEIGHT = 29; // 더 붙이는 자리의 높이(px) - 마디 줄 하나(--row 28 + 테두리)
const PAGE_SIZE = 120;
const NO_ANCHORS: ReadonlySet<string> = new Set();
const NO_FROM: ReadonlyMap<number, string> = new Map();
const NO_IDS: ReadonlySet<number> = new Set();
const NO_REVEALED: readonly number[] = [];
const NO_ROWS: readonly TobeRow[] = [];
const readItemId = (item: { id: number | null }) => item.id;

interface TobeTreeProps {
  rows: readonly TobeRow[];
  /** To-be 문서가 하나도 없다 - 빈 화면의 문구를 가른다 */
  hasDocuments: boolean;
  /** 문서 거름 · 찾는 글이 바뀌면 처음 한 묶음으로 돌아간다 */
  resetKey: string;
  counts: ReadonlyMap<number, number>;
  /** 사람이 나무에서 고른 섹션("고른 섹션") - 왼쪽 막대 칠 */
  pickedNodeId: number | null;
  /** 고른 섹션의 윗마디(P5 - tree-model.listSelectedAncestors) - 한 단계 낮은 선택 톤 */
  pickedAncestors?: ReadonlySet<number>;
  /** 가리킨 추천 섹션(D20, 처음엔 Enter가 갈 1) - 고른 섹션과 다른 칠 */
  pointedNodeId?: number | null;
  /** 처음부터 머리까지 그려 둘 문서(Documents에서 연 To-be 문서) - 아직 붙이지 않은 구간이어도 굴러 갈 수 있게 */
  focusDocumentId?: number | null;
  /** 그 줄까지 그려 둘 섹션(Batch 탭에서 누른 후보가 갈 섹션) - 고르지 않고 굴러 가 보이게만 */
  focusNodeId?: number | null;
  openNodes: ReadonlySet<number>;
  /** 사람이 글을 연 섹션(→ · 점) - 저절로 연 섹션은 글을 앞 줄만 그린다(lib/lines-open.ts) */
  fullNodes: ReadonlySet<number>;
  /** 저절로 연 섹션 글의 "+ n more"를 눌렀다 - 사람이 연 것으로 바꿔 모두 보인다 */
  onShowAllLines: (nodeId: number) => void;
  /** 아래 마디를 접은 마디 */
  foldedNodes: ReadonlySet<number>;
  /** 판 머리의 수 - To-be 문서 · 보낼 수 있는 섹션 */
  nDocuments: number;
  nSections: number;
  /** To-be에 걸린 찾기 - 맞는 마디의 번호 · 제목을 칠한다 */
  search?: SearchQuery | null;
  /** 찾기용 마디 글(assign-model buildTobeLineIndex) - 줄 글로 걸린 섹션의 걸린 줄을 펼쳐 칠한다. 받기 전이면 null */
  searchLines?: TobeLineIndex | null;
  /** 찾는 동안 맞은 섹션 수와 보낼 수 있는 섹션 수(판 머리 "n matched · m hidden") - 찾지 않으면 null */
  filtered?: { matches: number; total: number } | null;
  /** "⋯ n hidden"을 눌렀다(첫 섹션 id) - 그 자리만 펼친다 */
  onOpenGap?: (firstId: number) => void;
  /** 찾기 결과 없음(tree-search isSearchEmpty)이면 찾는 글 - 걸러진 문서 머리 대신 빈 상태가 선다(사용자 요청 2026-12-06). 아니면 null */
  noResultText?: string | null;
  /** 빈 상태의 Clear find - 늘 같은 함수를 준다(memo) */
  onClearSearch?: () => void;
  /** 커서 묶음에 맞춘 보이기 - 흐림 · 보낸 곳 막대 · 추천 차례, 선의 끝 줄은 아직 붙이지 않은 구간이어도 그려 둔다 */
  links: TobeLinkView;
  /** 다른 판에서 짚은 것과 이어진 줄의 열쇠(n · g · d - lib/hover-links.ts resolveLinkedAnchors) */
  linked?: ReadonlySet<string>;
  /** 섹션 → 거기로 간 As-is 번호(받은 수 배지 툴팁) */
  fromKeys?: ReadonlyMap<number, string>;
  onPickNode: (nodeId: number, count: number) => void;
  /** 마디 줄을 두 번 눌렀다 - Preview 탭을 연다 */
  onOpenPreview: () => void;
  /** 펼친 글의 그림 · 표 줄을 눌렀다(reveal: 앞 표지를 눌러 Preview를 열고 간다) - lib/preview-jump-model */
  onJump: (request: JumpRequest, reveal: boolean) => void;
  onToggleNode: (nodeId: number) => void;
  onFoldNode: (nodeId: number) => void;
  onToggleDocument: (documentId: number) => void;
  /** 구조 고침 메뉴 항목 - 그 대상의 메뉴에 더한다(쓸 수 있을 때만 준다 - 없으면 ⋯가 없다) */
  renderEditItems?: (subject: TobeEditSubject, close: () => void) => ReactNode;
  /** 숨은 줄 보기(lib/use-hidden-view.ts - 띠의 눈 단추 · H 누르고 있기) - 펼친 글에 숨은 줄(다른 언어)도 흐리게 보인다 */
  showHidden?: boolean;
}

// 숨은 줄 보기 - 펼친 글(NodeLines)만 읽는다. 섹션 줄(NodeRow) prop으로 내리면 켜고 끌 때 모든 섹션 줄이 다시 그려진다(넘김 L2)
const HiddenLinesContext = createContext(false);
// 펼친 묶음(G1 - 줄 펼침과 같은 openNodes) - 펼친 글(NodeLines)만 읽는다. 같은 까닭으로 섹션 줄 prop으로 내리지 않는다
const OpenGroupsContext = createContext<ReadonlySet<number>>(NO_IDS);

/** 묶음 줄(GroupRow)이 섹션 줄과 같은 손으로 그리고 고르는 데 쓰는 것 - 묶음 줄만 읽는다(커서를 옮겨도 섹션 줄 memo는 그대로) */
interface GroupView {
  counts: ReadonlyMap<number, number>;
  fromKeys: ReadonlyMap<number, string>;
  pickedNodeId: number | null;
  pointedNodeId: number | null;
  links: TobeLinkView;
  linked: ReadonlySet<string>;
  t: TFunc;
  onPick: (nodeId: number, count: number) => void;
  onToggle: (nodeId: number) => void;
}
const GroupViewContext = createContext<GroupView | null>(null);

interface OpenMenu {
  subject: TobeEditSubject;
  anchor: HTMLElement;
}

/** 메뉴의 열쇠 - testid · 다시 열 때 새로 그린다 · 연 ⋯의 aria-expanded */
function readMenuId(subject: TobeEditSubject): string {
  if (subject.kind === "node") return `node-${subject.node.id}`;
  if (subject.kind === "line") return `line-${subject.line.id}`;
  return `document-${subject.document.id}`;
}

/** 연 메뉴가 그 섹션 줄(과 펼친 글)의 것이면 메뉴 열쇠 - 줄(memo)에는 제 것만 내려 메뉴를 열고 닫을 때 그 줄만 다시 그린다 */
function readNodeMenuId(menu: OpenMenu | null, nodeId: number): string | null {
  if (menu === null) return null;
  const { subject } = menu;
  const owner = subject.kind === "node" ? subject.node.id : subject.kind === "line" ? subject.nodeId : null;
  return owner === nodeId ? readMenuId(subject) : null;
}

/** 줄 끝 ⋯를 눌렀다 · 줄에서 오른쪽 클릭했다 - 고르기 · 접기로 번지지 않는다 */
function openFrom(event: MouseEvent<HTMLElement>, subject: TobeEditSubject, onMenu: (menu: OpenMenu) => void, anchor?: HTMLElement | null): void {
  const at = anchor === undefined ? event.currentTarget : anchor;
  if (!at) return;
  event.preventDefault();
  event.stopPropagation();
  onMenu({ subject, anchor: at });
}

/** "고침" 표시의 툴팁 - 누가 · 언제 · 무엇(서버가 보낸 edited) */
function formatEditedTip(mark: TobeEditMark, t: TFunc): string {
  return t("assign.tobeEdit.editedTip", { what: t(getEditOpKey(mark)), who: mark.actor, when: formatKstShort(mark.at) });
}

/** memo - 커서를 옮기면 links만 바뀐다: 마디 줄(memo)은 흐림 · 막대 · 차례 · 가리킴이 바뀐 줄만 다시 그린다 */
export const TobeTree = memo(function TobeTree({ rows: allRows, hasDocuments, resetKey, counts, pickedNodeId, pickedAncestors = NO_IDS, pointedNodeId = null, focusDocumentId = null, focusNodeId = null, openNodes, fullNodes, onShowAllLines, foldedNodes, nDocuments, nSections, search = null, searchLines = null, filtered = null, onOpenGap, noResultText = null, onClearSearch, links, linked = NO_ANCHORS, fromKeys = NO_FROM, onPickNode, onOpenPreview, onJump, onToggleNode, onFoldNode, onToggleDocument, renderEditItems, showHidden = false }: TobeTreeProps) {
  const { t } = useI18n();
  const tip = useDelegatedTip();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const canEdit = renderEditItems !== undefined;
  // 찾기 결과 없음이면 줄을 그리지 않는다 - 맞은 것 없는 문서 머리만 남아 "무언가 걸렸다"로 읽히지 않게
  const rows = noResultText === null ? allRows : NO_ROWS;
  const openMenu = canEdit ? menu : null;
  // 묶음(G1)은 나무 줄이 없다 - 고른 · 가리킨 · 짚은 묶음은 그 묶음을 품은 섹션 줄까지 그려야 굴러 갈 수 있다
  const groupHolders = useMemo(() => mapGroupHolders(rows.flatMap((row) => (row.type === "document" ? row.document.nodes : []))), [rows]);
  const findNodeIndex = (nodeId: number | null) => {
    if (nodeId === null) return -1;
    const rowNodeId = groupHolders.get(nodeId) ?? nodeId;
    return rows.findIndex((row) => row.type === "node" && row.info.node.id === rowNodeId);
  };
  const pickedIndex = Math.max(findNodeIndex(pickedNodeId), findNodeIndex(pointedNodeId), findNodeIndex(focusNodeId));
  const focusIndex = focusDocumentId === null ? -1 : rows.findIndex((row) => row.type === "document" && row.document.id === focusDocumentId);
  const rowIndex = useMemo(() => buildTobeRowIndex(rows), [rows]);
  const linkIndex = Math.max(-1, ...links.ends.map((end) => rowIndex.get(getAnchorKey(end.anchor)) ?? -1));
  const list = useProgressiveList(rows, resetKey, { pageSize: PAGE_SIZE, minVisible: Math.max(pickedIndex, focusIndex, linkIndex) + 1 });
  const groupView: GroupView = { counts, fromKeys, pickedNodeId, pointedNodeId, links, linked, t, onPick: onPickNode, onToggle: onToggleNode };

  return (
    <HiddenLinesContext value={showHidden}>
    <OpenGroupsContext value={openNodes}>
    <GroupViewContext value={groupView}>
    <section className="asg-col" data-testid="assign-tobe" aria-label={t("assign.tobe.title")}>
      <header className="asg-col-head">
        <TreePanelHead
          title={t("tree.tobe.title")}
          meta={filtered === null ? t("tree.meta.tobe", { docs: nDocuments, sections: nSections }) : t("tree.meta.filtered", { matches: filtered.matches, hidden: filtered.total - filtered.matches })}
          shortMeta={filtered === null ? undefined : t("tree.meta.filteredShort", { matches: filtered.matches, total: filtered.total })}
          tools={<TreeLinesSwitch testId="assign-tobe-lines" />}
        />
      </header>
      <div className="asg-col-body" role="listbox" aria-label={t("assign.tobe.title")} tabIndex={0} data-testid="assign-tobe-list" data-hv-pane="tobe" data-fold-motion
        {...tip.handlers}
        onDoubleClick={(event) => {
          if (isRowDoubleClick(event.target, ".asg-node")) onOpenPreview();
        }}
      >
        {noResultText !== null && <TreeSearchEmpty tree="tobe" text={noResultText} onClear={() => onClearSearch?.()} />}
        {rows.length === 0 && noResultText === null && (
          <EmptyState
            icon={hasDocuments ? Search : ListTree}
            compact
            testId="assign-tobe-empty"
            title={t(hasDocuments ? "assign.tobe.noMatchTitle" : "assign.tobe.noneTitle")}
            body={t(hasDocuments ? "assign.tobe.noMatchBody" : "assign.tobe.noneBody")}
          />
        )}
        {list.visible.map((row, index) =>
          row.type === "document" ? (
            <Fragment key={`d${row.document.id}`}>
              {index > 0 && <TreeGap />}
              <TobeDocumentRow document={row.document} isOpen={row.isOpen} nMatches={row.nMatches} isEmpty={row.isEmpty === true} isLinked={linked.has(`d${row.document.id}`)} canEdit={canEdit} isMenuOpen={openMenu !== null && readMenuId(openMenu.subject) === `document-${row.document.id}`} t={t} onToggle={onToggleDocument} onMenu={setMenu} />
            </Fragment>
          ) : row.type === "gap" ? (
            <TreeSkip key={`g${row.ids[0]}`} depth={row.depth} count={row.ids.length} isLinked={linked.has(`g${row.ids[0]}`)} testId={`assign-tobe-gap-${row.ids[0]}`} onOpen={() => onOpenGap?.(row.ids[0])} />
          ) : (
            <NodeRow
              key={row.info.node.id}
              info={row.info}
              count={counts.get(row.info.node.id) ?? 0}
              from={fromKeys.get(row.info.node.id) ?? ""}
              isLinked={linked.has(`n${row.info.node.id}`)}
              tone={row.tone}
              // 위 마디(톤 다운)는 칠하지 않는다 - 구조만 보인다
              search={row.kind === undefined ? null : search}
              matchKind={row.kind ?? null}
              hitText={row.kind === undefined || search === null ? undefined : searchLines?.get(row.info.node.id)}
              lineHits={row.kind === undefined || search === null ? null : findNodeLineHits(searchLines?.get(row.info.node.id), search)}
              isPicked={pickedNodeId === row.info.node.id}
              isAncestorOfPicked={pickedAncestors.has(row.info.node.id)}
              isPointed={pointedNodeId === row.info.node.id}
              isOff={links.bright !== null && !links.bright.has(row.info.node.id)}
              followKey={links.sent.has(row.info.node.id) ? links.cursorKey : null}
              suggestRank={links.suggestRank.get(row.info.node.id) ?? null}
              isOpen={openNodes.has(row.info.node.id)}
              lineLimit={readLineLimit(fullNodes, row.info.node.id)}
              onShowAllLines={onShowAllLines}
              isFolded={foldedNodes.has(row.info.node.id)}
              t={t}
              onPick={onPickNode}
              onToggle={onToggleNode}
              onFold={onFoldNode}
              canEdit={canEdit}
              openMenuId={readNodeMenuId(openMenu, row.info.node.id)}
              onMenu={setMenu}
              onJump={onJump}
            />
          ),
        )}
        {list.hasMore && <LoadMoreBlock sentinelRef={list.sentinelRef} rowHeight={ROW_HEIGHT} testId="assign-tobe-more" />}
        {tip.node}
      </div>
      <HoverEdge scroller='[data-testid="assign-tobe-list"]' links={linked} expected={linked.size} testId="assign-tobe-hover" />
      {menu && renderEditItems && (
        <TobeEditMenu key={readMenuId(menu.subject)} menu={menu} label={t("assign.tobeEdit.menu")} onClose={() => setMenu(null)}>
          {renderEditItems(menu.subject, () => setMenu(null))}
        </TobeEditMenu>
      )}
    </section>
    </GroupViewContext>
    </OpenGroupsContext>
    </HiddenLinesContext>
  );
});

/** 구조 고침 메뉴 - 꺼진 항목의 까닭(data-tip)은 메뉴 안의 맡겨 두는 툴팁이 띄운다(메뉴는 body로 나가 Tree의 툴팁 영역 밖이다) */
function TobeEditMenu({ menu, label, onClose, children }: { menu: OpenMenu; label: string; onClose: () => void; children: ReactNode }) {
  // Menu는 ref를 받는다 - 이미 붙어 있는 단추를 한 번 감싼다
  const [anchorRef] = useState(() => ({ current: menu.anchor }));
  const tip = useDelegatedTip();
  return (
    <Menu anchorRef={anchorRef} onClose={onClose} testId={`assign-tobe-menu-${readMenuId(menu.subject)}`} align="end" label={label}>
      <div {...tip.handlers}>
        {children}
        {tip.node}
      </div>
    </Menu>
  );
}

/** 줄 끝 ⋯ - 줄에 올리거나 포커스일 때만 보인다(.tree-menu · .asg-more, 연 동안은 aria-expanded로 늘). 글쇠는 기본 단추 그대로(As-is ⋯와 같다) -
 * 키보드로 간 ⋯의 Enter · Space는 메뉴를 열고, 마우스로 누른 뒤 포커스만 남은 ⋯에서는 화면의 글쇠(Enter 보내기 · J/K · Space 시트)다 */
function MoreButton({ className, label, testId, isExpanded, onOpen }: { className: string; label: string; testId: string; isExpanded: boolean; onOpen: (event: MouseEvent<HTMLElement>) => void }) {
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
      onClick={onOpen}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <MoreHorizontal size={14} strokeWidth={1.5} aria-hidden />
    </button>
  );
}

/** 줄의 ⋯ 단추를 자리로 메뉴를 연다(오른쪽 클릭) - 단추가 없으면(쓸 수 없음) 브라우저 메뉴 그대로 */
function openFromRow(event: MouseEvent<HTMLElement>, subject: TobeEditSubject, onMenu: (menu: OpenMenu) => void): void {
  const anchor = event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
  if (anchor) openFrom(event, subject, onMenu, anchor);
}

/** nMatches - 찾는 동안 이 문서에서 맞은 섹션 수(0이면 머리를 흐린다). 머리 전체가 접기 단추이고(TreeDocHead button - 기본 단추라 Enter · Space는
 * 배정 화면의 규칙을 따른다), ⋯(구조 고침 되돌리기)는 그 단추의 형제다 */
const TobeDocumentRow = memo(function TobeDocumentRow({
  document,
  isOpen,
  nMatches,
  isEmpty,
  isLinked,
  canEdit,
  isMenuOpen,
  t,
  onToggle,
  onMenu,
}: {
  document: TobeDocument;
  isOpen: boolean;
  nMatches: number | undefined;
  isEmpty: boolean;
  isLinked: boolean;
  canEdit: boolean;
  isMenuOpen: boolean;
  t: TFunc;
  onToggle: (documentId: number) => void;
  onMenu: (menu: OpenMenu) => void;
}) {
  const subject: TobeEditSubject = { kind: "document", document };
  return (
    <TreeDocHead
      button={{ "aria-expanded": isOpen, "data-testid": `assign-tobe-doc-${document.id}`, onClick: () => onToggle(document.id) }}
      data-faded={nMatches === 0 ? "" : undefined}
      data-empty={isEmpty ? "" : undefined}
      data-linked={isLinked ? "" : undefined}
      onContextMenu={canEdit ? (event) => openFromRow(event, subject, onMenu) : undefined}
      toggle={<TreeChevron isOpen={isOpen} />}
      number={document.doc_no || t("assign.asis.noNumber")}
      title={document.title}
      right={
        <>
          {nMatches !== undefined && (
            <span className="tree-doc-count" data-testid={`assign-tobe-doc-${document.id}-matches`}>
              {t("tree.doc.matches", { n: nMatches })}
            </span>
          )}
          <span className="tree-typ">{document.kind}</span>
        </>
      }
      more={canEdit && !isEmpty && <MoreButton className="asg-more" label={t("assign.menu.document")} testId={`assign-tobe-doc-${document.id}-menu`} isExpanded={isMenuOpen} onOpen={(event) => openFrom(event, subject, onMenu)} />}
    />
  );
});

interface NodeRowProps {
  info: NodeInfo;
  count: number;
  /** 거기로 간 As-is 번호("7.1 · 7.2.1") - 받은 수 배지 툴팁(hv2) */
  from: string;
  /** 다른 판에서 짚은 것과 이어졌다(호버 연결) */
  isLinked: boolean;
  /** 거름 보기의 톤 - ancestor는 톤 다운(구조만) */
  tone: FilterTone | undefined;
  /** 칠할 찾기 - 찾기에 맞은 섹션일 때만 */
  search: SearchQuery | null;
  /** 그 섹션의 판정 - 칠 등급이 이것을 따른다 */
  matchKind: MatchKind | null;
  /** 찾기용 마디 글 - 찾는 동안 걸린 줄을 펼칠 때 그 줄 글 */
  hitText: TobeNodeText | undefined;
  /** 줄마다의 찾기 판정(findNodeLineHits) - 찾지 않거나 맞지 않은 섹션은 null */
  lineHits: GroupLineHits | null;
  isPicked: boolean;
  /** 고른 섹션의 윗마디다(P5) - 한 단계 낮은 선택 톤 */
  isAncestorOfPicked: boolean;
  /** 가리킨 추천 섹션(D20) - 고른 섹션과 다른 칠 */
  isPointed: boolean;
  /** 커서 묶음과 상관없는 마디 - 38%(D11), 마우스를 올리면 밝아진다 */
  isOff: boolean;
  /** 커서 묶음이 보낸 마디면 그 묶음 번호 */
  followKey: string | null;
  /** 커서 묶음의 추천 차례(1~3) */
  suggestRank: number | null;
  isOpen: boolean;
  /** 펼친 글에 그릴 줄 수 - 저절로 연 섹션은 앞 줄만, 사람이 연 섹션은 null(모두) */
  lineLimit: number | null;
  onShowAllLines: (nodeId: number) => void;
  isFolded: boolean;
  t: TFunc;
  /** count는 몇 번째 누르기인가(event.detail) - 고른 섹션을 다시 누르면 글을 여닫는다(화면이 정한다) */
  onPick: (nodeId: number, count: number) => void;
  onToggle: (nodeId: number) => void;
  onFold: (nodeId: number) => void;
  /** 구조 고침 메뉴를 쓸 수 있다 - 섹션 줄과 펼친 글 줄 끝에 ⋯ */
  canEdit: boolean;
  /** 이 섹션 줄이나 그 글 줄의 메뉴가 열려 있으면 그 열쇠(readMenuId) - 연 ⋯의 aria-expanded */
  openMenuId: string | null;
  onMenu: (menu: OpenMenu) => void;
  onJump: (request: JumpRequest, reveal: boolean) => void;
}

const NodeRow = memo(function NodeRow({ info, count, from, isLinked, tone, search, matchKind, hitText, lineHits, isPicked, isAncestorOfPicked, isPointed, isOff, followKey, suggestRank, isOpen, lineLimit, onShowAllLines, isFolded, t, onPick, onToggle, onFold, canEdit, openMenuId, onMenu, onJump }: NodeRowProps) {
  const { node, depth } = info;
  const marks = search === null || matchKind === null ? null : markSearchFields([node.label, node.title], search, matchKind);
  const subject: TobeEditSubject = { kind: "node", document: info.document, node };
  const edited = node.edited ?? null;
  // 줄 글로 걸렸으면 닫혔거나 저절로 연 섹션은 걸린 줄만(+ n more) - 그릴 줄은 lines-open planShownLines(As-is 묶음과 같은 규칙)
  const hitPlan = hitText === undefined ? null : planShownLines(hitText.lines, readItemId, { isOpen, lineLimit, revealed: lineHits?.revealed ?? NO_REVEALED });
  const lineSearch = search === null || lineHits === null || lineHits.hits.size === 0 ? null : { query: search, hits: lineHits.hits };
  return (
    <>
      <TreeRow
        className="asg-node"
        depth={depth}
        role="option"
        aria-selected={isPicked}
        data-testid={`assign-node-${node.id}`}
        data-path={node.path}
        data-picked={isPicked ? "" : undefined}
        data-leaf={hasNodeLinesBelow(node) ? undefined : ""}
        data-ancestor-of-selected={isAncestorOfPicked ? "" : undefined}
        data-pointed={isPointed ? "" : undefined}
        data-off={isOff ? "" : undefined}
        data-follow={followKey === null ? undefined : ""}
        data-linked={isLinked ? "" : undefined}
        data-edited={edited === null ? undefined : ""}
        data-hv={`n:${node.id}`}
        data-tone={tone}
        data-search-hit={matchKind ?? undefined}
        onMouseDown={preventModifierSelect}
        onClick={(event) => onPick(node.id, event.detail)}
        onContextMenu={canEdit ? (event) => openFromRow(event, subject, onMenu) : undefined}
        // 찾는 동안(tone이 있다)은 섹션 접힘을 듣지 않는다 - 접기 단추를 두면 눌러도 화면은 그대로이고 접힘만 몰래 바뀐다
        toggle={
          info.hasChildren ? (
            tone !== undefined ? null : <TreeToggle kind="fold" isOpen={!isFolded} label={t(isFolded ? "assign.tobe.unfold" : "assign.tobe.fold")} testId={`assign-node-${node.id}-fold`} onToggle={() => onFold(node.id)} />
          ) : (
            <TreeToggle kind="lines" isOpen={isOpen} label={t(isOpen ? "assign.tobe.hideText" : "assign.tobe.showText")} testId={`assign-node-${node.id}-toggle`} onToggle={() => onToggle(node.id)} />
          )
        }
        number={marks === null ? node.label : <TreeMarks pieces={marks[0]} />}
        text={
          marks === null ? (
            node.title
          ) : (
            <>
              {matchKind === "similar" && <TreeSimilar testId={`assign-node-${node.id}-similar`} />}
              <TreeMarks pieces={marks[1]} />
              {isMarked(marks) ? null : <TreeInText label={t("tree.inText")} tip={t("tree.inText.tip")} testId={`assign-node-${node.id}-intext`} />}
            </>
          )
        }
        right={
          <>
            {info.nGroups > 0 && (
              <span className="asg-groups" data-testid={`assign-node-${node.id}-groups`}>
                {t("assign.tobe.groups", { n: info.nGroups })}
              </span>
            )}
            {edited !== null && (
              <span className="asg-edited" role="img" aria-label={formatEditedTip(edited, t)} data-tip={formatEditedTip(edited, t)} data-op={edited.op} data-testid={`assign-node-${node.id}-edited`} tabIndex={-1}>
                <PencilLine size={11} strokeWidth={1.75} aria-hidden />
              </span>
            )}
            {followKey !== null && (
              <span className="asg-follow" data-tip={t("assign.links.from", { key: followKey })} data-testid={`assign-node-${node.id}-follow`}>
                ← {followKey}
              </span>
            )}
            {suggestRank !== null && (
              <span className="asg-sug" data-tip={t("assign.links.suggestion", { n: suggestRank })} data-testid={`assign-node-${node.id}-suggest`}>
                {suggestRank}
              </span>
            )}
            <span className="asg-count" data-zero={count === 0 ? "" : undefined} data-tip={from === "" ? t("assign.tobe.count", { n: count }) : t("assign.tobe.countFrom", { n: count, keys: from })} data-testid={`assign-node-${node.id}-count`} tabIndex={-1}>
              {count}
            </span>
          </>
        }
        more={canEdit && <MoreButton className="tree-menu" label={t("assign.tobeEdit.nodeMenu")} testId={`assign-node-${node.id}-menu`} isExpanded={openMenuId === `node-${node.id}`} onOpen={(event) => openFrom(event, subject, onMenu)} />}
      />
      {hitPlan !== null && hitPlan.isHitView && lineSearch !== null ? (
        <NodeHitLines nodeId={node.id} depth={depth} plan={hitPlan} search={lineSearch} onShowAll={onShowAllLines} />
      ) : (
        isOpen && <NodeLines nodeId={node.id} document={info.document} depth={depth} limit={lineLimit} search={lineSearch} canEdit={canEdit} openMenuId={openMenuId} t={t} onShowAll={onShowAllLines} onMenu={onMenu} onJump={onJump} />
      )}
    </>
  );
});

/** 펼친 섹션의 줄 찾기 - 걸린 줄과 그 줄의 종류(assign-model findNodeLineHits). 걸린 줄이 없거나 찾지 않으면 null */
type LineSearch = { query: SearchQuery; hits: ReadonlyMap<number, MatchKind> } | null;

/**
 * 줄 글 - 찾기에 걸린 줄이면 그 줄의 종류로 칠한다(tree-search markSearchFields), Similar면 맨 앞에 ≈ 표지. 아이콘이 든 줄(isIcon)은 글을 나눠 그리니 칠 없이 둔다
 * (줄의 data-search-hit와 ≈는 단다 - As-is와 같다)
 */
function renderLineText(lineId: number, text: string, kind: MatchKind | undefined, search: LineSearch, plain: ReactNode, isIcon = false): ReactNode {
  if (search === null || kind === undefined) return plain;
  const body = text === "" || isIcon ? plain : <TreeMarks pieces={markSearchFields([text], search.query, kind)[0]} />;
  if (kind !== "similar") return body;
  return (
    <>
      <TreeSimilar testId={`assign-tobe-line-${lineId}-similar`} />
      {body}
    </>
  );
}

/** 찾는 동안 줄 글로 걸린 섹션의 걸린 줄만(닫혔거나 저절로 연 섹션) - 글은 찾기용 묶음 줄에서(섹션마다 받지 않는다). 구조 고침 ⋯는 섹션을 열면(+ n more) 보인다 */
function NodeHitLines({ nodeId, depth, plan, search, onShowAll }: { nodeId: number; depth: number; plan: ShownLines<TobeLineItem>; search: NonNullable<LineSearch>; onShowAll: (nodeId: number) => void }) {
  return (
    <div className="asg-node-lines" style={{ "--d": depth } as CSSProperties} data-tree-block data-search-lines="" data-testid={`assign-node-${nodeId}-lines`}>
      {plan.rows.map((line) => {
        const kind = search.hits.get(line.id);
        return (
          <div key={line.id} className="asg-tline" data-testid={`assign-tobe-line-${line.id}`} data-search-hit={kind}>
            <span className="asg-tline-text">{renderLineText(line.id, line.text, kind, search, line.text)}</span>
          </div>
        );
      })}
      {plan.more > 0 && <TreeLinesMore count={plan.more} testId={`assign-node-${nodeId}-lines-more`} onOpen={() => onShowAll(nodeId)} />}
    </div>
  );
}

interface NodeLinesProps {
  nodeId: number;
  document: TobeDocument;
  depth: number;
  limit: number | null;
  /** 찾는 동안 이 섹션의 걸린 줄 - 칠하고 data-search-hit, 걸리지 않은 줄은 data-search-miss(흐리게) */
  search: LineSearch;
  canEdit: boolean;
  openMenuId: string | null;
  t: TFunc;
  onShowAll: (nodeId: number) => void;
  onMenu: (menu: OpenMenu) => void;
  onJump: (request: JumpRequest, reveal: boolean) => void;
}

/** 섹션의 글(읽기 전용) - 펼칠 때 받고, 그 문서의 구조가 고쳐지면(마지막 고침 id가 바뀌면) 다시 받는다. limit이 있으면(저절로 연 섹션) 앞 줄만과 "+ n more".
 * 줄 끝 ⋯는 구조 고침(새 섹션 · 앞뒤 섹션으로) - 무엇이 켜지는지는 서버가 보낸 줄의 경계(edge)와 새 섹션 가능(can_promote)이 정한다 */
function NodeLines({ nodeId, document, depth, limit, search, canEdit, openMenuId, t, onShowAll, onMenu, onJump }: NodeLinesProps) {
  const showHidden = use(HiddenLinesContext);
  const openGroups = use(OpenGroupsContext);
  const linesKey = `${nodeId}:${document.last_edit?.id ?? 0}`;
  // 숨은 줄까지 한 요청에(줄마다 hidden) - 숨은 줄 보기를 켜고 끌 때 다시 받지 않고 거르기만 한다
  const loaded = useLoaded((signal) => getTobeNodeLines(nodeId, signal), linesKey);
  // 아주 긴 칸(조각 아홉 이상)을 사람이 편 줄 - 섹션을 접었다 펴면 다시 접힌다
  const [openedLines, setOpenedLines] = useState<ReadonlySet<number>>(() => new Set());
  const indent = { "--d": depth } as CSSProperties;
  if (loaded.data === null) {
    if (loaded.error !== null) return <LoadError error={loaded.error} onRetry={loaded.reload} testId={`assign-node-${nodeId}-lines-error`} compact />;
    return (
      <div className="asg-node-lines" style={indent} data-tree-block data-testid={`assign-node-${nodeId}-lines-loading`}>
        <span className="sk h-3.5 w-3/4" aria-hidden />
      </div>
    );
  }
  // 글이 빈 줄은 빼되 자리가 있는 그림 줄은 "Figure"로 남긴다 - 누르면 Preview가 그 그림으로 간다(lib/preview-jump-model)
  const lines = loaded.data.lines.filter((line) => isShownTobeLine(line) && (showHidden || !line.hidden));
  // 묶음(G1) - 그 묶음의 첫 줄 앞에 묶음 줄, 접힌 묶음의 줄은 빠진다(찾기에 걸린 줄이 든 묶음은 펼친다)
  const groups = new Map(document.nodes.filter(isGroupNode).map((node) => [node.id, node]));
  const planned = planNodeLineRows(lines, groups, openGroups, search === null ? undefined : new Set(search.hits.keys()));
  const shown = planShownLines(planned, (row) => (row.type === "line" ? row.line.id : null), { isOpen: true, lineLimit: limit, revealed: NO_REVEALED });
  const jumpMarks = listTobeJumpMarks(lines.filter((line) => !isMergedTitleLine(line)));
  return (
    <div className="asg-node-lines" style={indent} data-tree-block data-testid={`assign-node-${nodeId}-lines`}>
      {lines.length === 0 ? <p className="text-ink-3">{t("assign.tobe.noText")}</p> : shown.rows.map((row) => {
            if (row.type === "group") return <GroupRow key={`group-${row.node.id}`} node={row.node} depth={row.depth} isOpen={row.isOpen} />;
            const { line } = row;
            const inGroup = row.groupId === null ? undefined : "";
            // 합친 섹션의 제목 줄(서버가 읽을 때 끼운 줄) - 꼬리표와 글만, 메뉴 · 오른쪽 클릭 · 짚기 · 찾기 칠이 없다
            if (isMergedTitleLine(line)) {
              return (
                <div
                  key={`merged-${line.merged_from}-${line.lang}`}
                  className="asg-tline"
                  data-testid={`assign-tobe-merged-title-${line.merged_from}-${line.lang}`}
                  data-in-group={inGroup}
                  data-hidden={line.hidden === true ? "" : undefined}
                  data-search-miss={search !== null ? "" : undefined}
                >
                  <span className="asg-tline-text">
                    <span className="tag asg-merged-tag">{t("assign.tobe.mergedTitle")}</span>
                    {line.text}
                  </span>
                </div>
              );
            }
            const subject: TobeEditSubject = { kind: "line", document, nodeId, line };
            const hit = search?.hits.get(line.id);
            const path = readTobeLinePath(line);
            const request: JumpRequest | null = path === null ? null : { side: "tobe", documentId: document.id, path, nodeId };
            const isFigure = line.place?.kind === "figure" && line.text === "";
            const isHidden = line.hidden === true;
            // 찾기에 걸린 줄은 접지 않는다 - 걸린 조각이 숨지 않게
            const fold = hit === undefined && !isFigure && !openedLines.has(line.id) ? foldLongLine(line.text, line.icon_tokens) : null;
            return (
              <div
                key={line.id}
                className="asg-tline"
                data-testid={`assign-tobe-line-${line.id}`}
                data-in-group={inGroup}
                data-hidden={isHidden ? "" : undefined}
                data-jump={request === null ? undefined : ""}
                data-kind={line.place?.kind}
                data-search-hit={hit}
                data-search-miss={search !== null && hit === undefined ? "" : undefined}
                onClick={request === null ? undefined : () => onJump(request, false)}
                onContextMenu={canEdit ? (event) => openFromRow(event, subject, onMenu) : undefined}
              >
                {request !== null && line.place != null && jumpMarks.has(line.id) && (
                  <JumpMark kind={line.place.kind} label={t("assign.preview.showIn")} testId={`assign-tobe-line-${line.id}-jump`} onReveal={() => onJump(request, true)} />
                )}
                <span className="asg-tline-text">
                  {isFigure ? (
                    <span className="text-ink-3">{t("assign.asis.kind.figure")}</span>
                  ) : (
                    renderLineText(line.id, line.text, hit, search, <IconText text={fold?.text ?? line.text} tokens={fold?.tokens ?? line.icon_tokens} documentId={document.id} />, line.icon_tokens.length > 0)
                  )}
                  {fold !== null && (
                    <span className="block">
                      <TreeLinesMore
                        count={fold.more}
                        testId={`assign-tobe-line-${line.id}-more`}
                        onOpen={(event) => {
                          event.stopPropagation(); // 표 줄이면 줄 누르기가 Preview를 옮긴다 - 펴기만 한다
                          setOpenedLines((opened) => new Set(opened).add(line.id));
                        }}
                      />
                    </span>
                  )}
                </span>
                {canEdit && !isHidden && <MoreButton className="asg-more" label={t("assign.tobeEdit.lineMenu")} testId={`assign-tobe-line-${line.id}-menu`} isExpanded={openMenuId === `line-${line.id}`} onOpen={(event) => openFrom(event, subject, onMenu)} />}
              </div>
            );
          })}
      {shown.more > 0 && <TreeLinesMore count={shown.more} testId={`assign-node-${nodeId}-lines-more`} onOpen={() => onShowAll(nodeId)} />}
    </div>
  );
}

/**
 * 섹션 글 안의 묶음 줄(G1) - 열쇠 + 첫 줄 글, 처음엔 접힘(점을 누르거나 고른 묶음을 다시 누르면 그 줄이 펼쳐진다 - 줄 펼침과 같은 openNodes).
 * 섹션 줄과 같은 손 - 누르면 고르고(Send 탭의 고른 섹션), 두 번 누르면 Preview(판의 .asg-node 두 번 누르기), Enter · Also로 보낸다. 흐림 · 보낸 곳 막대 · 추천 차례 ·
 * 받은 수 배지도 섹션 줄과 같은 값(GroupViewContext)이다. 선 띠의 끝은 품은 섹션 줄에 닿는다(lib/link-lines findTobeAnchor - 묶음 줄은 나무 줄이 아니다)
 */
function GroupRow({ node, depth, isOpen }: { node: TobeNode; depth: number; isOpen: boolean }) {
  const view = use(GroupViewContext);
  if (view === null) return null;
  const { t } = view;
  const id = node.id;
  const count = view.counts.get(id) ?? 0;
  const from = view.fromKeys.get(id) ?? "";
  const followKey = view.links.sent.has(id) ? view.links.cursorKey : null;
  const suggestRank = view.links.suggestRank.get(id) ?? null;
  const isPicked = view.pickedNodeId === id;
  return (
    <TreeRow
      className="asg-node asg-group"
      depth={depth}
      role="option"
      aria-selected={isPicked}
      data-testid={`assign-node-${id}`}
      data-path={node.path}
      data-group=""
      data-picked={isPicked ? "" : undefined}
      data-leaf={hasNodeLinesBelow(node) ? undefined : ""}
      data-pointed={view.pointedNodeId === id ? "" : undefined}
      data-off={view.links.bright !== null && !view.links.bright.has(id) ? "" : undefined}
      data-follow={followKey === null ? undefined : ""}
      data-linked={view.linked.has(`n${id}`) ? "" : undefined}
      data-hv={`n:${id}`}
      onMouseDown={preventModifierSelect}
      onClick={(event) => view.onPick(id, event.detail)}
      toggle={<TreeToggle kind="lines" isOpen={isOpen} label={t(isOpen ? "assign.tobe.hideGroup" : "assign.tobe.showGroup")} testId={`assign-node-${id}-toggle`} onToggle={() => view.onToggle(id)} />}
      number={node.label}
      text={node.head_text}
      right={
        <>
          {node.hand_start === true && (
            <span className="asg-line-tag" data-testid={`assign-node-${id}-hand`}>
              {t("assign.edit.tag.start", { key: node.label })}
            </span>
          )}
          {followKey !== null && (
            <span className="asg-follow" data-tip={t("assign.links.from", { key: followKey })} data-testid={`assign-node-${id}-follow`}>
              ← {followKey}
            </span>
          )}
          {suggestRank !== null && (
            <span className="asg-sug" data-tip={t("assign.links.suggestion", { n: suggestRank })} data-testid={`assign-node-${id}-suggest`}>
              {suggestRank}
            </span>
          )}
          <span className="asg-count" data-zero={count === 0 ? "" : undefined} data-tip={from === "" ? t("assign.tobe.count", { n: count }) : t("assign.tobe.countFrom", { n: count, keys: from })} data-testid={`assign-node-${id}-count`} tabIndex={-1}>
            {count}
          </span>
        </>
      }
    />
  );
}
