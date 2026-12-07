// 배정 화면의 As-is Tree(두 Tree의 왼쪽) - As-is 문서 → 번호 묶음 → 줄. 묶음 줄은 To-be Tree와 같은 Tree 줄 부품(components/ui/tree-row.tsx)이고, 깊이 · 접기는
// lib/tree-model.ts가 정한 줄 차례(planAsisRows)를 그린다. 묶음 줄의 칩은 서버가 푼 상태를 그대로 보이고(보낸 것만 응답 전에 먼저, 미배정은 칩 없음 - D7, 여럿이면 하나 + n - D8),
// 묶음을 펼치면(점 · → · Space) 줄마다 자기 대상이나 물려받은 대상이 보인다. 그림 · 캡션 줄은 그 자리에 흐리게 보인다(고를 수 없다).
// 긴 목록은 처음 한 묶음만 그리고 굴리는 만큼 붙인다(최악 묶음 1,300개) - 글쇠로 간 묶음은 늘 그려 둔다.
// As-is 손질: 묶음 머리의 ⚠(번호 차례가 튄 곳 - 서버가 센다), 표 머리 줄(표 전체에 쓰는 도구의 손잡이), 사람이 정한 묶음 열쇠의 꼬리표,
// 숨은 줄 보기(다른 언어 · 잡음 줄 - 판 머리의 눈 단추). 상태 거름과 찾기는 위쪽 띠 · 찾기 줄에 있다. 메뉴의 손질 항목과 창은 components/assign/asis-edit-tools.tsx가 준다.
// 거를 때는 거름 보기(D15): 맞는 묶음 + 위 묶음(톤 다운) + 빠진 묶음은 "⋯ n hidden"(누르면 그 자리만), 찾은 글은 형광 칠(D14).
// 호버 연결(D24): 묶음 줄은 `data-hv`로 짚히고(hv1), 다른 판에서 짚은 묶음은 linked로 받아 점선 테를 두른다 - 판 밖이면 가장자리에 수만(components/assign/hover-edge.tsx).
// 그림 줄 · 표 머리 줄(사용자 요청 2026-12-06)은 누르면 열린 Preview가 원본의 그 그림 · 표로 가고, 앞 아이콘 표지(components/assign/jump-mark.tsx)는 Preview를 열고 간다 - 자리는 서버 값(xml_path).
"use client";

import { Check, Eye, EyeOff, Image as ImageIcon, MoreHorizontal, Search, Table2, TriangleAlert } from "lucide-react";
import { memo, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";

import { IconText } from "@/components/assign/icon-chip";
import { JumpMark } from "@/components/assign/jump-mark";
import { SourceMenu, type SourceAction } from "@/components/assign/source-menu";
import { HoverEdge } from "@/components/assign/hover-edge";
import { StatusChip, StatusChips, type NodeHover } from "@/components/assign/status-chip";
import { TreeSearchEmpty } from "@/components/assign/tree-search-bar";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMoreBlock } from "@/components/ui/load-more";
import { Menu } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { TreeDocHead, TreeGap, TreeInText, TreeLinesMore, TreeLinesSwitch, TreeMarks, TreePanelHead, TreeRow, TreeSimilar, TreeSkip, TreeToggle } from "@/components/ui/tree-row";
import type { AsisDocument, AsisGroup, AsisLine, AsisTable, GroupState, ResolvedTarget, SourceRef } from "@/lib/api-assign";
import { preventModifierSelect } from "@/lib/box-drag";
import type { TFunc } from "@/lib/api-errors";
import { formatBreakJumps, listLineRows, type EditSubject } from "@/lib/asis-edit-model";
import { isRowDoubleClick } from "@/lib/assign-keys";
import {
  buildDocumentChip,
  buildGroupChips,
  buildLineChip,
  findGroupLineHits,
  readLineTargets,
  type ClickMods,
  type GroupEntry,
  type NodeIndex,
  type PendingPick,
  type PickState,
  type StateFilter,
} from "@/lib/assign-model";
import { formatNodePaths } from "@/lib/hover-links";
import { useI18n } from "@/lib/i18n";
import { hasGroupLinesBelow, planShownLines, readLineLimit } from "@/lib/lines-open";
import { listSentNodeIds } from "@/lib/link-lines";
import { readAsisFigurePath, readAsisTablePath, type JumpRequest } from "@/lib/preview-jump-model";
import type { AsisTreePlan, FilterTone } from "@/lib/tree-model";
import { isMarked, markSearchFields, type MatchKind, type SearchQuery } from "@/lib/tree-search";
import { useProgressiveList } from "@/lib/use-progressive-list";

const NO_LINES: readonly number[] = [];
const NO_PENDING: ReadonlyMap<string, PendingPick> = new Map();
const NO_GROUPS: ReadonlySet<number> = new Set();
const ROW_HEIGHT = 29; // 더 붙이는 자리의 높이(px) - 묶음 줄 하나(--row 28 + 테두리)

interface AsisTreeProps {
  /** 거름 · 접기를 지난 줄 차례(lib/tree-model.ts planAsisRows) */
  plan: AsisTreePlan;
  /** 거름 전의 묶음 수 - 빈 화면의 문구를 가르고 판 머리에 보인다 */
  total: number;
  /** As-is 문서 수 - 판 머리 */
  nDocuments: number;
  /** No justification 칩을 달 묶음(서버가 사유 없음으로 본 행이 있는 묶음 - listNoJustificationGroups) */
  noJustification: ReadonlySet<number>;
  groups: ReadonlyMap<number, GroupState>;
  documentTargets: ReadonlyMap<number, readonly ResolvedTarget[]>;
  documentProgress: ReadonlyMap<number, { assigned: number; groups: number }>;
  nodeIndex: NodeIndex;
  pending: ReadonlyMap<string, PendingPick>;
  pick: PickState;
  openGroups: ReadonlySet<number>;
  /** 사람이 연 묶음(→ · 점) - 저절로 연 묶음은 앞 줄만 그린다(lib/lines-open.ts) */
  fullGroups: ReadonlySet<number>;
  /** 저절로 연 묶음의 "+ n more"를 눌렀다 - 사람이 연 것으로 바꿔 모두 보인다 */
  onShowAllLines: (groupId: number) => void;
  filter: StateFilter;
  /** 찾기 · 거름 보기가 바뀌면 바뀌는 열쇠(lib/use-tree-search.ts viewKey) - 긴 목록이 처음 한 묶음으로 */
  query: string;
  /** As-is에 걸린 찾기 - 맞는 묶음의 번호 · 머리 글을 칠한다 */
  search: SearchQuery | null;
  /** 거름 보기일 때 맞는 묶음 수(판 머리 "n matched · m hidden") - 거르지 않으면 null */
  nMatches: number | null;
  /** 찾기 결과 없음(tree-search isSearchEmpty)이면 찾는 글 - 걸러진 문서 머리 · 커서 줄 대신 빈 상태가 선다(사용자 요청 2026-12-06). 아니면 null */
  noResultText?: string | null;
  /** 빈 상태의 Clear find */
  onClearSearch?: () => void;
  /** "⋯ n hidden"을 눌렀다(첫 묶음 id) - 그 자리만 펼친다 */
  onOpenGap: (firstId: number) => void;
  canWrite: boolean;
  /** 오른쪽 나무에서 고른 섹션이 있다 */
  hasNode: boolean;
  /** 겨눈 줄 - 첫 누르기로 묶음을 고른 채, 한 번 더 누르면 그 줄만 고른다(점선 테로 보인다) */
  armedLineId: number | null;
  onGroupClick: (groupId: number, mods: ClickMods) => void;
  onLineClick: LineClickHandler;
  /** 묶음 줄 · 줄을 두 번 눌렀다 - Preview 탭을 연다(첫 누르기가 이미 골랐다) */
  /** 줄을 두 번 눌렀다 - 묶음 줄인지 묶음 안 줄인지(줄은 골라 둔 줄일 때만 Preview를 크게 - 화면이 정한다) */
  onOpenPreview: (row: "group" | "line") => void;
  /** 그림 줄 · 표 머리 줄을 눌렀다(reveal: 앞 표지를 눌러 Preview를 열고 간다) - lib/preview-jump-model */
  onJump: (request: JumpRequest, reveal: boolean) => void;
  onToggleGroup: (groupId: number) => void;
  /** 아래 묶음 접기 · 펴기 */
  onFoldGroup: (groupId: number) => void;
  onFoldDocument: (documentId: number) => void;
  onMenuAction: (source: SourceRef, action: SourceAction) => void;
  /** 판 머리의 도구 자리에 더할 것(문단 Excel - As-is 손질 모듈의 단추) */
  headTools?: ReactNode;
  /** 숨은 줄 보기(다른 언어 · 잡음 줄까지) */
  withHidden?: boolean;
  onWithHidden?: (withHidden: boolean) => void;
  /** As-is 손질 메뉴 항목 - 그 대상의 메뉴에 더한다(쓸 수 있을 때만 준다) */
  renderEditItems?: (subject: EditSubject, close: () => void) => ReactNode;
  /** 묶음 머리의 ⚠를 눌렀다 */
  onBreak?: (document: AsisDocument, group: AsisGroup) => void;
  /** 다른 판에서 짚은 것과 이어진 묶음(호버 연결 - lib/hover-links.ts planHoverLinks) */
  linked?: ReadonlySet<number>;
  /** 커서 묶음의 조상 묶음(P5 - tree-model.listSelectedAncestors) - 한 단계 낮은 선택 톤 */
  cursorAncestors?: ReadonlySet<number>;
  /** 방금 글쇠로 보내 넘어가기를 기다리는 묶음(lib/use-advance-motion.ts) - 줄 끝 ✓와 줄 아래 차오르는 띠 */
  confirmed?: ReadonlySet<number>;
}

interface OpenMenu {
  /** 보낼 수 있는 대상(문서 · 묶음 · 보이는 줄) - 표 머리 줄 · 숨은 줄은 null(손질 항목만 있는 메뉴) */
  source: SourceRef | null;
  subject: EditSubject;
  anchor: HTMLElement;
}

function readMods(event: MouseEvent): ClickMods {
  return { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey, count: event.detail };
}

/** 묶음 안 줄 누르기의 덧붙인 사정 - 바로 줄을 고를 누르기인가(오른쪽 클릭 메뉴는 겨누지 않고 바로 고른다) */
export interface LineClickHow {
  isDirect: boolean;
}

export type LineClickHandler = (groupId: number, lineId: number, mods: ClickMods, how: LineClickHow) => void;

/** 대상 가운데 섹션 id */
function listNodeIds(targets: readonly ResolvedTarget[] | undefined): number[] {
  return (targets ?? []).flatMap((target) => (target.kind === "node" && target.node_id !== null ? [target.node_id] : []));
}

/** 보낸 곳 칩의 짚기와 온 경로(hv3) - 보내는 중(응답 전)이면 서버 풀이가 아직 아니라 두지 않는다 */
function buildNodeHover(nodeIds: readonly number[], pending: PendingPick | undefined, nodeIndex: NodeIndex, t: TFunc): NodeHover | undefined {
  if (pending !== undefined || nodeIds.length === 0) return undefined;
  const path = formatNodePaths(nodeIds, nodeIndex);
  return path === "" ? undefined : { hv: `n:${nodeIds.join(",")}`, tip: t("assign.chip.tip.sentTo", { path }) };
}

export function AsisTree(props: AsisTreeProps) {
  const { t } = useI18n();
  const { plan, total, pick, filter, query, canWrite } = props;
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const tip = useDelegatedTip();

  // 찾기 결과 없음이면 줄을 그리지 않는다 - 맞은 것 없는 문서 머리 · 남긴 커서 줄이 "무언가 걸렸다"로 읽히지 않게
  const noResultText = props.noResultText ?? null;
  const items = noResultText === null ? plan.items : [];
  const cursorIndex = pick.cursor === null ? -1 : items.findIndex((item) => item.type === "group" && item.entry.group.id === pick.cursor);
  const list = useProgressiveList(items, `${filter}|${query}`, { minVisible: cursorIndex + 1 });
  const selected = new Set(pick.groups);
  const linked = props.linked ?? NO_GROUPS;
  const cursorAncestors = props.cursorAncestors ?? NO_GROUPS;
  const confirmed = props.confirmed ?? NO_GROUPS;
  // 판 밖 수의 아래 구간 - 짚힌 묶음 가운데 지금 줄 차례에 든 것(접힌 묶음은 그려지지 않고, 걸러진 묶음은 그 틈 줄 하나로 센다)
  const nLinked = linked.size === 0 ? 0 : items.reduce((n, item) => n + ((item.type === "group" && linked.has(item.entry.group.id)) || (item.type === "gap" && item.ids.some((id) => linked.has(id))) ? 1 : 0), 0);

  return (
    <section className="asg-col" data-testid="assign-asis" aria-label={t("assign.asis.title")}>
      <header className="asg-col-head">
        <TreePanelHead
          title={t("tree.asis.title")}
          meta={props.nMatches === null ? t("tree.meta.asis", { docs: props.nDocuments, groups: total }) : t("tree.meta.filtered", { matches: props.nMatches, hidden: total - props.nMatches })}
          shortMeta={props.nMatches === null ? undefined : t("tree.meta.filteredShort", { matches: props.nMatches, total })}
          tools={
            <>
              <TreeLinesSwitch testId="assign-asis-lines" />
              {props.headTools}
              {props.onWithHidden && (
                <Tooltip align="end" label={t("assign.edit.showHidden")}>
                  <button type="button" className="asg-tool" aria-pressed={props.withHidden === true} aria-label={t("assign.edit.showHidden")} data-testid="assign-asis-hidden" onClick={() => props.onWithHidden?.(props.withHidden !== true)}>
                    {props.withHidden === true ? <Eye size={14} strokeWidth={1.5} aria-hidden /> : <EyeOff size={14} strokeWidth={1.5} aria-hidden />}
                  </button>
                </Tooltip>
              )}
            </>
          }
        />
      </header>
      <div className="asg-col-body" role="listbox" aria-multiselectable="true" aria-label={t("assign.asis.title")} tabIndex={0} data-testid="assign-asis-list" data-hv-pane="asis" data-fold-motion
        {...tip.handlers}
        onDoubleClick={(event) => {
          if (!isRowDoubleClick(event.target, ".asg-group, .asg-line")) return;
          props.onOpenPreview(event.target instanceof Element && event.target.closest(".asg-line") !== null ? "line" : "group");
        }}
      >
        {noResultText !== null && <TreeSearchEmpty tree="asis" text={noResultText} onClear={() => props.onClearSearch?.()} />}
        {items.length === 0 && noResultText === null && (
          <EmptyState
            icon={Search}
            compact
            testId="assign-asis-empty"
            title={t(total === 0 ? "assign.asis.noneTitle" : "assign.asis.noMatchTitle")}
            body={t(total === 0 ? "assign.asis.noneBody" : "assign.asis.noMatchBody")}
          />
        )}
        {list.visible.map((item, index) =>
          item.type === "gap" ? (
            <TreeSkip key={`g${item.ids[0]}`} depth={item.depth} count={item.ids.length} isLinked={item.ids.some((id) => linked.has(id))} testId={`assign-asis-gap-${item.ids[0]}`} onOpen={() => props.onOpenGap(item.ids[0])} />
          ) : item.type === "ungrouped" ? (
            <UngroupedBlock key={`u${item.document.id}`} document={item.document} canEdit={canWrite && props.renderEditItems !== undefined} t={t} onMenu={setMenu} />
          ) : item.type === "document" ? (
            <DocumentRow
              key={`d${item.document.id}`}
              isFirst={index === 0}
              isFolded={item.isFolded}
              nMatches={item.nMatches}
              isEmpty={item.isEmpty === true}
              onFold={props.onFoldDocument}
              document={item.document}
              targets={props.documentTargets.get(item.document.id)}
              pendingPick={props.pending.get(`document:${item.document.id}`)}
              progress={props.documentProgress.get(item.document.id)}
              nodeIndex={props.nodeIndex}
              canWrite={canWrite}
              t={t}
              onMenu={setMenu}
            />
          ) : (
            <GroupRow
              key={item.entry.group.id}
              entry={item.entry}
              depth={item.depth}
              hasChildren={item.hasChildren}
              isFolded={item.isFolded}
              tone={item.tone}
              // 위 묶음(톤 다운)은 칠하지 않는다 - 구조만 보인다
              search={item.kind === undefined ? null : props.search}
              matchKind={item.kind ?? null}
              needsJustification={props.noJustification.has(item.entry.group.id)}
              state={props.groups.get(item.entry.group.id)}
              pendingPick={props.pending.get(`group:${item.entry.group.id}`)}
              // 줄의 낙관 칩은 펼친 묶음만 읽는다 - 접힌 행은 늘 같은 빈 표를 받아 보낼 때마다 다시 그려지지 않는다
              linePending={props.openGroups.has(item.entry.group.id) ? props.pending : NO_PENDING}
              nodeIndex={props.nodeIndex}
              isCursor={pick.cursor === item.entry.group.id}
              isAncestorOfCursor={cursorAncestors.has(item.entry.group.id)}
              isConfirmed={confirmed.has(item.entry.group.id)}
              isLinked={linked.has(item.entry.group.id)}
              isSelected={selected.has(item.entry.group.id)}
              isOpen={props.openGroups.has(item.entry.group.id)}
              lineLimit={readLineLimit(props.fullGroups, item.entry.group.id)}
              onShowAllLines={props.onShowAllLines}
              pickedLines={pick.cursor === item.entry.group.id ? pick.lines : NO_LINES}
              armedLineId={pick.cursor === item.entry.group.id ? props.armedLineId : null}
              canWrite={canWrite}
              canEdit={canWrite && props.renderEditItems !== undefined}
              t={t}
              onGroupClick={props.onGroupClick}
              onLineClick={props.onLineClick}
              onToggle={props.onToggleGroup}
              onFold={props.onFoldGroup}
              onMenu={setMenu}
              onBreak={props.onBreak}
              onJump={props.onJump}
            />
          ),
        )}
        {list.hasMore && <LoadMoreBlock sentinelRef={list.sentinelRef} rowHeight={ROW_HEIGHT} testId="assign-asis-more" />}
        {tip.node}
      </div>
      <HoverEdge scroller='[data-testid="assign-asis-list"]' links={linked} expected={nLinked} testId="assign-asis-hover" />
      {menu &&
        (menu.source !== null ? (
          <SourceMenu
            key={`${menu.source.kind}:${menu.source.id}`}
            anchor={menu.anchor}
            source={menu.source}
            hasNode={props.hasNode}
            onAction={props.onMenuAction}
            onClose={() => setMenu(null)}
            extra={props.renderEditItems?.(menu.subject, () => setMenu(null))}
          />
        ) : (
          <EditMenu menu={menu} label={t(menu.subject.kind === "table" ? "assign.edit.menuTable" : "assign.edit.menu")} onClose={() => setMenu(null)}>
            {props.renderEditItems?.(menu.subject, () => setMenu(null))}
          </EditMenu>
        ))}
    </section>
  );
}

/** 손질 항목만 있는 메뉴 - 표 머리 줄 · 숨은 줄 · 묶음 밖 줄(보내기 대상이 아니다) */
function EditMenu({ menu, label, onClose, children }: { menu: OpenMenu; label: string; onClose: () => void; children: ReactNode }) {
  // Menu는 ref를 받는다 - 이미 붙어 있는 단추를 한 번 감싼다
  const [anchorRef] = useState(() => ({ current: menu.anchor }));
  const id = menu.subject.kind === "table" ? `table-${menu.subject.table.index}` : menu.subject.kind === "line" ? `line-${menu.subject.line.id}` : "other";
  return (
    <Menu anchorRef={anchorRef} onClose={onClose} testId={`assign-edit-menu-${id}`} align="end" label={label}>
      {children}
    </Menu>
  );
}

/** 묶음에 들지 않은 줄(잡음 · 머리말 · 꼬리말 · 각주) - 숨은 줄 보기일 때 문서 끝에 흐리게 보인다. 메뉴로 잡음을 걷는다 */
function UngroupedBlock({ document, canEdit, t, onMenu }: { document: AsisDocument; canEdit: boolean; t: TFunc; onMenu: (menu: OpenMenu) => void }) {
  const lines = document.ungrouped_lines ?? [];
  return (
    <div className="asg-lines" data-tree-block data-testid={`assign-doc-${document.id}-ungrouped`}>
      <div className="text-xs text-ink-3">{t("assign.edit.ungrouped", { n: lines.length })}</div>
      {lines.map((line) => (
        <HiddenLineRow key={line.id} line={line} subject={{ kind: "line", document, group: null, line }} canEdit={canEdit} t={t} onMenu={onMenu} />
      ))}
    </div>
  );
}

interface DocumentRowProps {
  document: AsisDocument;
  /** 첫 문서 - 앞에 사이 띠를 두지 않는다 */
  isFirst: boolean;
  isFolded: boolean;
  /** 거름 보기일 때 이 문서에서 맞은 묶음 수 - 진행 수 대신 보이고, 0이면 머리를 흐린다 */
  nMatches: number | undefined;
  /** 맞는 것 없는 문서 - 이름 줄만(P7) */
  isEmpty: boolean;
  onFold: (documentId: number) => void;
  targets: readonly ResolvedTarget[] | undefined;
  pendingPick: PendingPick | undefined;
  progress: { assigned: number; groups: number } | undefined;
  nodeIndex: NodeIndex;
  canWrite: boolean;
  t: TFunc;
  onMenu: (menu: OpenMenu) => void;
}

const DocumentRow = memo(function DocumentRow({ document, isFirst, isFolded, nMatches, isEmpty, onFold, targets, pendingPick, progress, nodeIndex, canWrite, t, onMenu }: DocumentRowProps) {
  const chip = buildDocumentChip(targets, pendingPick, nodeIndex);
  const source: SourceRef = { kind: "document", id: document.id };
  const subject: EditSubject = { kind: "document", document };
  return (
    <>
      {!isFirst && <TreeGap />}
      <TreeDocHead
        data-testid={`assign-doc-${document.id}`}
        data-folded={isFolded ? "" : undefined}
        data-faded={nMatches === 0 ? "" : undefined}
        data-empty={isEmpty ? "" : undefined}
        onContextMenu={(event) => {
          const anchor = event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
          if (!anchor) return;
          event.preventDefault();
          onMenu({ source, subject, anchor });
        }}
        toggle={<TreeToggle kind="fold" isOpen={!isFolded} label={t(isFolded ? "assign.asis.unfoldDocument" : "assign.asis.foldDocument")} testId={`assign-doc-${document.id}-fold`} onToggle={() => onFold(document.id)} />}
        number={document.doc_no || t("assign.asis.noNumber")}
        title={document.title}
        right={
          <>
            {chip && <StatusChip chip={chip} testId={`assign-doc-${document.id}-chip`} t={t} nodeHover={buildNodeHover(listNodeIds(targets), pendingPick, nodeIndex, t)} />}
            {/* 남은 일은 여기와 띠의 수로 짚는다 - 줄에는 Unassigned 칩을 두지 않는다(D7) */}
            {nMatches === undefined ? (
              <span className="tree-doc-count" data-testid={`assign-doc-${document.id}-progress`}>
                {progress ? `${progress.assigned} / ${progress.groups}` : "0 / 0"}
              </span>
            ) : (
              <span className="tree-doc-count" data-testid={`assign-doc-${document.id}-matches`}>
                {t("tree.doc.matches", { n: nMatches })}
              </span>
            )}
          </>
        }
        more={canWrite && (
        <button
          type="button"
          className="asg-more"
          data-menu-anchor
          data-tip={t("assign.menu.document")}
          aria-label={t("assign.menu.document")}
          aria-haspopup="menu"
          data-testid={`assign-doc-${document.id}-menu`}
          onClick={(event) => onMenu({ source, subject, anchor: event.currentTarget })}
        >
          <MoreHorizontal size={14} strokeWidth={1.5} aria-hidden />
        </button>
        )}
      />
    </>
  );
});

interface GroupRowProps {
  entry: GroupEntry;
  /** 문서 안 깊이(lib/tree-model.ts) */
  depth: number;
  /** 아래 묶음이 있다 - 펼침 칸이 접기 쉐브론, 없으면 줄을 펼치는 점 */
  hasChildren: boolean;
  isFolded: boolean;
  /** 거름 보기의 톤 - ancestor는 톤 다운(구조만) */
  tone: FilterTone | undefined;
  /** 칠할 찾기 - 찾기에 맞은 묶음일 때만(조상 · 커서 · 펼친 틈은 칠하지 않는다) */
  search: SearchQuery | null;
  /** 그 묶음의 판정 - 칠 등급이 이것을 따른다(lib/tree-search.ts markSearchFields) */
  matchKind: MatchKind | null;
  needsJustification: boolean;
  state: GroupState | undefined;
  /** 이 묶음에 줄 선 보내기(응답 전) */
  pendingPick: PendingPick | undefined;
  /** 줄마다의 줄 선 보내기 - 접힌 묶음은 빈 표 */
  linePending: ReadonlyMap<string, PendingPick>;
  nodeIndex: NodeIndex;
  isCursor: boolean;
  /** 커서 묶음의 조상 묶음이다(P5) - 한 단계 낮은 선택 톤 */
  isAncestorOfCursor: boolean;
  /** 방금 글쇠로 보냈다 - 넘어가기 전 확정 표시(✓ · 차오르는 띠) */
  isConfirmed: boolean;
  /** 다른 판에서 짚은 것과 이어졌다(호버 연결) - 점선 테 + 옅은 칠 */
  isLinked: boolean;
  isSelected: boolean;
  isOpen: boolean;
  /** 펼친 줄에 그릴 줄 수 - 저절로 연 묶음은 앞 줄만, 사람이 연 묶음은 null(모두) */
  lineLimit: number | null;
  onShowAllLines: (groupId: number) => void;
  pickedLines: readonly number[];
  armedLineId: number | null;
  canWrite: boolean;
  /** As-is 손질 도구를 쓸 수 있다 - 표 머리 줄 · 숨은 줄의 메뉴 단추를 보인다 */
  canEdit: boolean;
  t: TFunc;
  onGroupClick: (groupId: number, mods: ClickMods) => void;
  onLineClick: LineClickHandler;
  onToggle: (groupId: number) => void;
  onFold: (groupId: number) => void;
  onMenu: (menu: OpenMenu) => void;
  onBreak: ((document: AsisDocument, group: AsisGroup) => void) | undefined;
  onJump: (request: JumpRequest, reveal: boolean) => void;
}

const GroupRow = memo(function GroupRow({ entry, depth, hasChildren, isFolded, tone, search, matchKind, needsJustification, state, pendingPick, linePending, nodeIndex, isCursor, isAncestorOfCursor, isConfirmed, isLinked, isSelected, isOpen, lineLimit, onShowAllLines, pickedLines, armedLineId, canWrite, canEdit, t, onGroupClick, onLineClick, onToggle, onFold, onMenu, onBreak, onJump }: GroupRowProps) {
  const { group, document } = entry;
  const chips = buildGroupChips(state, pendingPick, nodeIndex, needsJustification);
  const decided = chips.find((chip) => chip.tone === "deleted" || chip.tone === "na")?.tone;
  const source: SourceRef = { kind: "group", id: group.id };
  const subject: EditSubject = { kind: "group", document, group };
  const nBreaks = group.breaks?.length ?? 0;
  const marks = search === null || matchKind === null ? null : markSearchFields([group.key, group.heading_text], search, matchKind);
  // 줄 글로 걸렸으면 찾는 동안 걸린 줄을 펼쳐 칠한다(사용자 요청 2026-12-06) - 판정은 assign-model findGroupLineHits, 그릴 줄은 lines-open planShownLines
  const lineHits = search === null || matchKind === null ? null : findGroupLineHits(group, search);
  const lineRows = isOpen || (lineHits?.revealed.length ?? 0) > 0 ? listLineRows(group.lines, document.tables) : [];
  const shown = planShownLines(lineRows, (row) => (row.type === "line" ? row.line.id : null), { isOpen, lineLimit, revealed: lineHits?.revealed ?? NO_LINES });
  // 걸린 줄이 있는 묶음을 펼쳐 보면 걸리지 않은 내용 줄은 거름 보기 톤(흐리게)
  const lineSearch = lineHits === null || lineHits.hits.size === 0 || search === null ? null : { query: search, hits: lineHits.hits };
  return (
    <>
      <TreeRow
        className="asg-group"
        depth={depth}
        role="option"
        aria-selected={isSelected}
        data-testid={`assign-group-${group.id}`}
        data-cursor={isCursor ? "" : undefined}
        data-leaf={hasGroupLinesBelow(group, document.tables) ? undefined : ""}
        data-ancestor-of-selected={isAncestorOfCursor ? "" : undefined}
        data-confirmed={isConfirmed ? "" : undefined}
        data-selected={isSelected ? "" : undefined}
        data-linked={isLinked ? "" : undefined}
        data-hv={`g:${group.id}`}
        data-state={state?.state ?? "unassigned"}
        data-dim={decided !== undefined ? "" : undefined}
        data-struck={decided === "deleted" ? "" : undefined}
        data-tone={tone}
        data-search-hit={matchKind ?? undefined}
        onMouseDown={preventModifierSelect}
        onClick={(event) => onGroupClick(group.id, readMods(event))}
        onContextMenu={(event) => {
          const anchor = event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
          if (!anchor) return;
          event.preventDefault();
          // 고른 것 위에서 열면 고름을 그대로 둔다 - 손질 도구가 고른 묶음 전부에 닿는다
          if (!isSelected) onGroupClick(group.id, { shift: false, ctrl: false });
          onMenu({ source, subject, anchor });
        }}
        // 거름 보기(tone이 있다)는 묶음 접힘을 듣지 않는다 - 접기 단추를 두면 눌러도 화면은 그대로이고 접힘만 몰래 바뀐다
        toggle={
          hasChildren ? (
            tone !== undefined ? null : <TreeToggle kind="fold" isOpen={!isFolded} label={t(isFolded ? "assign.asis.unfold" : "assign.asis.fold")} testId={`assign-group-${group.id}-fold`} onToggle={() => onFold(group.id)} />
          ) : (
            <TreeToggle kind="lines" isOpen={isOpen} label={t(isOpen ? "assign.asis.collapse" : "assign.asis.expand")} testId={`assign-group-${group.id}-toggle`} onToggle={() => onToggle(group.id)} />
          )
        }
        number={marks === null ? group.key : <TreeMarks pieces={marks[0]} />}
        text={
          marks === null ? (
            group.heading_text
          ) : (
            <>
              {matchKind === "similar" && <TreeSimilar testId={`assign-group-${group.id}-similar`} />}
              <TreeMarks pieces={marks[1]} />
              {isMarked(marks) ? null : <TreeInText label={t("tree.inText")} tip={t("tree.inText.tip")} testId={`assign-group-${group.id}-intext`} />}
            </>
          )
        }
        right={
          <>
            {nBreaks > 0 && (
              <button
                type="button"
                className="asg-break pill warn"
                data-tip={t("assign.edit.breakTip", { jump: formatBreakJumps(group) })}
                aria-label={t("assign.edit.breakTip", { jump: formatBreakJumps(group) })}
                data-testid={`assign-group-${group.id}-break`}
                data-count={nBreaks}
                onClick={(event) => {
                  event.stopPropagation();
                  onBreak?.(document, group);
                }}
              >
                <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
                {nBreaks > 1 && <span className="tabular-nums">{nBreaks}</span>}
              </button>
            )}
            <StatusChips chips={chips} testId={`assign-group-${group.id}-chip`} t={t} nodeHover={buildNodeHover(listSentNodeIds(state), pendingPick, nodeIndex, t)} />
            {isConfirmed && (
              <span className="asg-confirm" data-testid={`assign-group-${group.id}-confirmed`} aria-hidden>
                <Check size={11} strokeWidth={3} />
              </span>
            )}
          </>
        }
        more={
          canWrite && (
            <button
              type="button"
              className="tree-menu"
              data-menu-anchor
              data-tip={t("assign.menu.group")}
              aria-label={t("assign.menu.group")}
              aria-haspopup="menu"
              data-testid={`assign-group-${group.id}-menu`}
              onClick={(event) => {
                event.stopPropagation();
                if (!isSelected) onGroupClick(group.id, { shift: false, ctrl: false });
                onMenu({ source, subject, anchor: event.currentTarget });
              }}
            >
              <MoreHorizontal size={14} strokeWidth={1.5} aria-hidden />
            </button>
          )
        }
      />
      {(isOpen || shown.isHitView) && (
        <div className="asg-lines" style={{ "--d": depth } as CSSProperties} data-tree-block data-search-lines={shown.isHitView ? "" : undefined} data-testid={`assign-group-${group.id}-lines`}>
          {shown.rows.map((row) =>
            row.type === "table" ? (
              <TableHeadRow key={`t${row.table.index}`} table={row.table} documentId={document.id} subject={{ kind: "table", document, table: row.table }} canEdit={canEdit} t={t} onMenu={onMenu} onJump={onJump} />
            ) : row.line.hidden === true ? (
              <HiddenLineRow key={row.line.id} line={row.line} subject={{ kind: "line", document, group, line: row.line }} search={lineSearch} canEdit={canEdit} t={t} onMenu={onMenu} />
            ) : (
              <LineRow
                key={row.line.id}
                line={row.line}
                documentId={document.id}
                groupId={group.id}
                subject={{ kind: "line", document, group, line: row.line }}
                chip={row.line.is_content === false ? null : buildLineChip(state, row.line.id, linePending.get(`line:${row.line.id}`), nodeIndex)}
                nodeHover={buildNodeHover(listNodeIds(readLineTargets(state, row.line.id)), linePending.get(`line:${row.line.id}`), nodeIndex, t)}
                isSelected={pickedLines.includes(row.line.id)}
                isArmed={armedLineId === row.line.id}
                search={lineSearch}
                canWrite={canWrite}
                t={t}
                onLineClick={onLineClick}
                onMenu={onMenu}
                onJump={onJump}
              />
            ),
          )}
          {shown.more > 0 && <TreeLinesMore count={shown.more} testId={`assign-group-${group.id}-lines-more`} onOpen={() => onShowAllLines(group.id)} />}
        </div>
      )}
    </>
  );
});

/** 표 머리 줄 - 그 표(안쪽 표 포함)의 줄 전부에 쓰는 도구의 손잡이. 읽는 방식(문단마다 · 행마다)을 함께 보인다. 누르면 열린 Preview가 원본의 그 표로 간다 */
function TableHeadRow({ table, documentId, subject, canEdit, t, onMenu, onJump }: { table: AsisTable; documentId: number; subject: EditSubject; canEdit: boolean; t: TFunc; onMenu: (menu: OpenMenu) => void; onJump: (request: JumpRequest, reveal: boolean) => void }) {
  const path = readAsisTablePath(table);
  const request: JumpRequest | null = path === null ? null : { side: "asis", documentId, path, nodeId: null };
  return (
    <div
      className="asg-line asg-table-head"
      data-dim
      data-jump={request === null ? undefined : ""}
      data-testid={`assign-table-${table.index}`}
      data-read-as={table.read_as}
      onClick={request === null ? undefined : () => onJump(request, false)}
      onContextMenu={(event) => {
        const anchor = event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
        if (!anchor) return;
        event.preventDefault();
        onMenu({ source: null, subject, anchor });
      }}
    >
      <span className="asg-line-text">
        {request === null ? (
          <Table2 size={13} strokeWidth={1.5} className="mr-1 inline-block align-[-2px]" aria-hidden />
        ) : (
          <JumpMark kind="table" label={t("assign.preview.showIn")} testId={`assign-table-${table.index}-jump`} onReveal={() => onJump(request, true)} />
        )}
        {t("assign.edit.tableHead", { rows: table.n_rows, cols: table.n_cols, mode: t(`assign.edit.readName.${table.read_as}`) })}
      </span>
      {canEdit && (
        <button
          type="button"
          className="asg-more"
          data-menu-anchor
          data-tip={t("assign.edit.menuTable")}
          aria-label={t("assign.edit.menuTable")}
          aria-haspopup="menu"
          data-testid={`assign-table-${table.index}-menu`}
          onClick={(event) => onMenu({ source: null, subject, anchor: event.currentTarget })}
        >
          <MoreHorizontal size={14} strokeWidth={1.5} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** 숨은 줄(다른 언어 · 잡음) - 흐리게 보이고 고르지 않는다. 메뉴로 언어 · 잡음을 고친다 */
function HiddenLineRow({ line, subject, search = null, canEdit, t, onMenu }: { line: AsisLine; subject: EditSubject; search?: LineSearch; canEdit: boolean; t: TFunc; onMenu: (menu: OpenMenu) => void }) {
  return (
    <div
      className="asg-line"
      data-dim
      data-hidden=""
      data-search-hit={search?.hits.get(line.id)}
      data-testid={`assign-line-${line.id}`}
      data-kind={line.kind}
      onContextMenu={(event) => {
        const anchor = event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
        if (!anchor) return;
        event.preventDefault();
        onMenu({ source: null, subject, anchor });
      }}
    >
      <span className="asg-line-text">
        <span className="asg-line-tag">{t(line.is_noise === true ? "assign.edit.tag.noise" : `assign.edit.tag.${line.lang}`)}</span>
        {renderLineText(line, search, line.text || t("assign.asis.kind.blank"))}
      </span>
      {canEdit && (
        <button
          type="button"
          className="asg-more"
          data-menu-anchor
          data-tip={t("assign.edit.menu")}
          aria-label={t("assign.edit.menu")}
          aria-haspopup="menu"
          data-testid={`assign-line-${line.id}-menu`}
          onClick={(event) => onMenu({ source: null, subject, anchor: event.currentTarget })}
        >
          <MoreHorizontal size={14} strokeWidth={1.5} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** 펼친 묶음의 줄 찾기 - 걸린 줄과 그 줄의 종류(assign-model findGroupLineHits). 걸린 줄이 없거나 찾지 않으면 null */
type LineSearch = { query: SearchQuery; hits: ReadonlyMap<number, MatchKind> } | null;

/**
 * 줄 글 - 찾기에 걸린 줄이면 그 줄의 종류로 칠한다(Exact 진하게 · In order 옅게 · Similar 더 옅게 - tree-search markSearchFields), Similar면 맨 앞에 ≈ 표지.
 * 아이콘이 든 줄은 글을 나눠 그리니 칠 없이 둔다(줄의 data-search-hit와 ≈는 단다)
 */
function renderLineText(line: AsisLine, search: LineSearch, plain: ReactNode): ReactNode {
  const kind = search?.hits.get(line.id);
  if (search === null || kind === undefined) return plain;
  const body = line.text === "" || line.icon_tokens.length > 0 ? plain : <TreeMarks pieces={markSearchFields([line.text], search.query, kind)[0]} />;
  if (kind !== "similar") return body;
  return (
    <>
      <TreeSimilar testId={`assign-line-${line.id}-similar`} />
      {body}
    </>
  );
}

/** 사람이 정한 묶음 열쇠의 꼬리표 - 여기서 시작(▸ 4.3) · 시작 아님 · 옮김(→ Appendix 1) */
function KeyTag({ line, t }: { line: AsisLine; t: TFunc }) {
  if (line.key_pin !== undefined) return <span className="asg-line-tag" data-testid={`assign-line-${line.id}-key`} data-key="pin">{t("assign.edit.tag.pin", { key: line.key_pin })}</span>;
  if (line.key_start === undefined) return null;
  return (
    <span className="asg-line-tag" data-testid={`assign-line-${line.id}-key`} data-key={line.key_start === "" ? "closed" : "start"}>
      {line.key_start === "" ? t("assign.edit.tag.closed") : t("assign.edit.tag.start", { key: line.key_start })}
    </span>
  );
}

interface LineRowProps {
  line: AsisLine;
  documentId: number;
  groupId: number;
  subject: EditSubject;
  chip: ReturnType<typeof buildLineChip>;
  /** 줄 칩의 보낸 곳 짚기와 경로(hv3) */
  nodeHover: NodeHover | undefined;
  isSelected: boolean;
  isArmed: boolean;
  /** 펼친 묶음의 줄 찾기 - 걸린 줄은 칠하고 data-search-hit, 걸리지 않은 내용 줄은 data-search-miss(흐리게) */
  search: LineSearch;
  canWrite: boolean;
  t: TFunc;
  onLineClick: LineClickHandler;
  onMenu: (menu: OpenMenu) => void;
  onJump: (request: JumpRequest, reveal: boolean) => void;
}

function LineRow({ line, documentId, groupId, subject, chip, nodeHover, isSelected, isArmed, search, canWrite, t, onLineClick, onMenu, onJump }: LineRowProps) {
  const hit = search?.hits.get(line.id);
  // 내용 줄이 아닌 줄(그림 · 캡션 · 글 없는 줄)은 서버가 표시해 보낸다 - 흐리게 그 자리에 보이고 고르지 않는다. 그림 줄은 누르면 열린 Preview가 그 그림으로 간다
  if (line.is_content === false) {
    const path = readAsisFigurePath(line);
    const request: JumpRequest | null = path === null ? null : { side: "asis", documentId, path, nodeId: null };
    return (
      <div
        className="asg-line"
        data-dim
        data-jump={request === null ? undefined : ""}
        data-search-hit={hit}
        data-testid={`assign-line-${line.id}`}
        data-kind={line.kind}
        onClick={request === null ? undefined : () => onJump(request, false)}
      >
        <span className="asg-line-text">
          {request !== null ? (
            <JumpMark kind="figure" label={t("assign.preview.showIn")} testId={`assign-line-${line.id}-jump`} onReveal={() => onJump(request, true)} />
          ) : (
            line.kind === "figure" && <ImageIcon size={13} strokeWidth={1.5} className="mr-1 inline-block align-[-2px]" aria-hidden />
          )}
          {renderLineText(line, search, line.text || t(`assign.asis.kind.${line.kind === "figure" ? "figure" : "blank"}`))}
        </span>
      </div>
    );
  }
  return (
    <div
      className="asg-line"
      role="option"
      data-inherited={chip?.inherited ?? undefined}
      aria-selected={isSelected}
      data-testid={`assign-line-${line.id}`}
      data-selected={isSelected ? "" : undefined}
      data-armed={isArmed ? "" : undefined}
      data-search-hit={hit}
      data-search-miss={search !== null && hit === undefined ? "" : undefined}
      onMouseDown={preventModifierSelect}
      onClick={(event) => onLineClick(groupId, line.id, readMods(event), { isDirect: false })}
      onContextMenu={(event) => {
        if (!canWrite) return;
        event.preventDefault();
        // 고른 줄 위에서 열면 고름을 그대로 둔다 - 손질 도구가 고른 범위에 닿는다
        if (!isSelected) onLineClick(groupId, line.id, { shift: false, ctrl: false }, { isDirect: true });
        onMenu({ source: { kind: "line", id: line.id }, subject, anchor: event.currentTarget });
      }}
    >
      <span className="asg-line-text">
        <KeyTag line={line} t={t} />
        {renderLineText(line, search, <IconText text={line.text} tokens={line.icon_tokens} documentId={documentId} />)}
        {isArmed && (
          <span className="asg-line-armed" data-testid={`assign-line-${line.id}-armed`}>
            {t("assign.line.armed")}
          </span>
        )}
      </span>
      {chip && <StatusChip chip={chip} testId={`assign-line-${line.id}-chip`} t={t} nodeHover={nodeHover} isCompact />}
    </div>
  );
}
