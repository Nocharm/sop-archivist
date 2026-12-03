// 배정 화면의 왼쪽 칸 - As-is 문서 → 번호 묶음 → 줄. 묶음 줄의 칩은 서버가 푼 상태를 그대로 보이고(보낸 것만 응답 전에 먼저),
// 묶음을 펼치면 줄마다 자기 대상이나 물려받은 대상이 보인다. 그림 · 캡션 줄은 그 자리에 흐리게 보인다(고를 수 없다).
// 긴 목록은 처음 한 묶음만 그리고 굴리는 만큼 붙인다(최악 묶음 1,300개) - 글쇠로 간 묶음은 늘 그려 둔다.
// As-is 손질: 묶음 머리의 ⚠(번호 차례가 튄 곳 - 서버가 센다), 표 머리 줄(표 전체에 쓰는 도구의 손잡이), 사람이 정한 묶음 열쇠의 꼬리표,
// 숨은 줄 보기(다른 언어 · 잡음 줄). 메뉴의 손질 항목과 창은 components/assign/asis-edit-tools.tsx가 준다.
"use client";

import { ChevronDown, ChevronRight, Image as ImageIcon, MoreHorizontal, Search, Table2, TriangleAlert } from "lucide-react";
import { memo, useState, type MouseEvent, type ReactNode } from "react";

import { SourceMenu, type SourceAction } from "@/components/assign/source-menu";
import { StatusChip } from "@/components/assign/status-chip";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMoreBlock } from "@/components/ui/load-more";
import { Menu } from "@/components/ui/menu";
import type { AsisDocument, AsisGroup, AsisLine, AsisTable, GroupState, ResolvedTarget, SourceRef } from "@/lib/api-assign";
import type { TFunc } from "@/lib/api-errors";
import { listLineRows, type EditSubject } from "@/lib/asis-edit-model";
import {
  STATE_FILTERS,
  buildDocumentChip,
  buildGroupChip,
  buildLineChip,
  type ClickMods,
  type GroupEntry,
  type NodeIndex,
  type PendingPick,
  type PickState,
  type StateFilter,
} from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { useProgressiveList } from "@/lib/use-progressive-list";

type TreeItem = { type: "document"; document: AsisDocument } | { type: "group"; entry: GroupEntry } | { type: "ungrouped"; document: AsisDocument };

const NO_LINES: readonly number[] = [];
const NO_PENDING: ReadonlyMap<string, PendingPick> = new Map();
const ROW_HEIGHT = 36; // 더 붙이는 자리의 높이(px) - 묶음 줄 하나

interface AsisTreeProps {
  /** 거름을 지난 묶음(문서 · 묶음 차례) */
  entries: readonly GroupEntry[];
  /** 거름 전의 묶음 수 - 빈 화면의 문구를 가른다 */
  total: number;
  groups: ReadonlyMap<number, GroupState>;
  documentTargets: ReadonlyMap<number, readonly ResolvedTarget[]>;
  documentProgress: ReadonlyMap<number, { assigned: number; groups: number }>;
  nodeIndex: NodeIndex;
  pending: ReadonlyMap<string, PendingPick>;
  pick: PickState;
  openGroups: ReadonlySet<number>;
  filter: StateFilter;
  query: string;
  canWrite: boolean;
  /** 오른쪽 나무에서 고른 섹션이 있다 */
  hasNode: boolean;
  onFilter: (filter: StateFilter) => void;
  onQuery: (query: string) => void;
  onGroupClick: (groupId: number, mods: ClickMods) => void;
  onLineClick: (groupId: number, lineId: number, mods: ClickMods) => void;
  onToggleGroup: (groupId: number) => void;
  onMenuAction: (source: SourceRef, action: SourceAction) => void;
  /** 숨은 줄 보기(다른 언어 · 잡음 줄까지) */
  withHidden?: boolean;
  onWithHidden?: (withHidden: boolean) => void;
  /** As-is 손질 메뉴 항목 - 그 대상의 메뉴에 더한다(쓸 수 있을 때만 준다) */
  renderEditItems?: (subject: EditSubject, close: () => void) => ReactNode;
  /** 묶음 머리의 ⚠를 눌렀다 */
  onBreak?: (document: AsisDocument, group: AsisGroup) => void;
}

interface OpenMenu {
  /** 보낼 수 있는 대상(문서 · 묶음 · 보이는 줄) - 표 머리 줄 · 숨은 줄은 null(손질 항목만 있는 메뉴) */
  source: SourceRef | null;
  subject: EditSubject;
  anchor: HTMLElement;
}

function readMods(event: MouseEvent): ClickMods {
  return { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey };
}

export function AsisTree(props: AsisTreeProps) {
  const { t } = useI18n();
  const { entries, total, pick, filter, query, canWrite } = props;
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const tip = useDelegatedTip();

  const items: TreeItem[] = [];
  let lastDocument: AsisDocument | null = null;
  let cursorIndex = -1;
  // 숨은 줄 보기일 때 문서의 묶음 뒤에 묶음 밖 줄(잡음 · 머리말 · 꼬리말)을 한 덩이로 둔다
  const closeDocument = () => {
    if (lastDocument !== null && (lastDocument.ungrouped_lines?.length ?? 0) > 0) items.push({ type: "ungrouped", document: lastDocument });
  };
  for (const entry of entries) {
    if (entry.document.id !== lastDocument?.id) {
      closeDocument();
      items.push({ type: "document", document: entry.document });
      lastDocument = entry.document;
    }
    if (entry.group.id === pick.cursor) cursorIndex = items.length;
    items.push({ type: "group", entry });
  }
  closeDocument();
  const list = useProgressiveList(items, `${filter}|${query}`, { minVisible: cursorIndex + 1 });
  const selected = new Set(pick.groups);

  return (
    <section className="asg-col" data-testid="assign-asis" aria-label={t("assign.asis.title")}>
      <header className="asg-col-head">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("assign.filter.label")}>
          {STATE_FILTERS.map((key) => (
            <button key={key} type="button" className="chip-toggle" aria-pressed={filter === key} data-testid={`assign-filter-${key}`} onClick={() => props.onFilter(key)}>
              {t(`assign.filter.${key}`)}
            </button>
          ))}
        </div>
        <label className="asg-search">
          <Search size={14} strokeWidth={1.5} aria-hidden />
          <input
            type="search"
            value={query}
            placeholder={t("assign.asis.search")}
            aria-label={t("assign.asis.search")}
            data-testid="assign-asis-search"
            onChange={(event) => props.onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") event.currentTarget.blur();
            }}
          />
        </label>
        {props.onWithHidden && (
          <button type="button" className="chip-toggle w-fit" aria-pressed={props.withHidden === true} data-testid="assign-asis-hidden" onClick={() => props.onWithHidden?.(props.withHidden !== true)}>
            {t("assign.edit.showHidden")}
          </button>
        )}
      </header>
      <div className="asg-col-body" role="listbox" aria-multiselectable="true" aria-label={t("assign.asis.title")} tabIndex={0} data-testid="assign-asis-list" {...tip.handlers}>
        {entries.length === 0 && (
          <EmptyState
            icon={Search}
            compact
            testId="assign-asis-empty"
            title={t(total === 0 ? "assign.asis.noneTitle" : "assign.asis.noMatchTitle")}
            body={t(total === 0 ? "assign.asis.noneBody" : "assign.asis.noMatchBody")}
          />
        )}
        {list.visible.map((item) =>
          item.type === "ungrouped" ? (
            <UngroupedBlock key={`u${item.document.id}`} document={item.document} canEdit={canWrite && props.renderEditItems !== undefined} t={t} onMenu={setMenu} />
          ) : item.type === "document" ? (
            <DocumentRow
              key={`d${item.document.id}`}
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
              state={props.groups.get(item.entry.group.id)}
              pendingPick={props.pending.get(`group:${item.entry.group.id}`)}
              // 줄의 낙관 칩은 펼친 묶음만 읽는다 - 접힌 행은 늘 같은 빈 표를 받아 보낼 때마다 다시 그려지지 않는다
              linePending={props.openGroups.has(item.entry.group.id) ? props.pending : NO_PENDING}
              nodeIndex={props.nodeIndex}
              isCursor={pick.cursor === item.entry.group.id}
              isSelected={selected.has(item.entry.group.id)}
              isOpen={props.openGroups.has(item.entry.group.id)}
              pickedLines={pick.cursor === item.entry.group.id ? pick.lines : NO_LINES}
              canWrite={canWrite}
              canEdit={canWrite && props.renderEditItems !== undefined}
              t={t}
              onGroupClick={props.onGroupClick}
              onLineClick={props.onLineClick}
              onToggle={props.onToggleGroup}
              onMenu={setMenu}
              onBreak={props.onBreak}
            />
          ),
        )}
        {list.hasMore && <LoadMoreBlock sentinelRef={list.sentinelRef} rowHeight={ROW_HEIGHT} testId="assign-asis-more" />}
        {tip.node}
      </div>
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
    <div className="asg-lines" data-testid={`assign-doc-${document.id}-ungrouped`}>
      <div className="text-xs text-ink-3">{t("assign.edit.ungrouped", { n: lines.length })}</div>
      {lines.map((line) => (
        <HiddenLineRow key={line.id} line={line} subject={{ kind: "line", document, group: null, line }} canEdit={canEdit} t={t} onMenu={onMenu} />
      ))}
    </div>
  );
}

interface DocumentRowProps {
  document: AsisDocument;
  targets: readonly ResolvedTarget[] | undefined;
  pendingPick: PendingPick | undefined;
  progress: { assigned: number; groups: number } | undefined;
  nodeIndex: NodeIndex;
  canWrite: boolean;
  t: TFunc;
  onMenu: (menu: OpenMenu) => void;
}

const DocumentRow = memo(function DocumentRow({ document, targets, pendingPick, progress, nodeIndex, canWrite, t, onMenu }: DocumentRowProps) {
  const chip = buildDocumentChip(targets, pendingPick, nodeIndex);
  const source: SourceRef = { kind: "document", id: document.id };
  const subject: EditSubject = { kind: "document", document };
  return (
    <div
      className="asg-doc"
      data-testid={`assign-doc-${document.id}`}
      onContextMenu={(event) => {
        const anchor = event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
        if (!anchor) return;
        event.preventDefault();
        onMenu({ source, subject, anchor });
      }}
    >
      <span className="asg-key">{document.doc_no || t("assign.asis.noNumber")}</span>
      <span className="asg-ellipsis text-ink-2">{document.title}</span>
      <span className="flex-1" />
      {chip && <StatusChip chip={chip} testId={`assign-doc-${document.id}-chip`} t={t} />}
      <span className="count" data-testid={`assign-doc-${document.id}-progress`}>
        {progress ? `${progress.assigned} / ${progress.groups}` : "0 / 0"}
      </span>
      {canWrite && (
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
    </div>
  );
});

interface GroupRowProps {
  entry: GroupEntry;
  state: GroupState | undefined;
  /** 이 묶음에 줄 선 보내기(응답 전) */
  pendingPick: PendingPick | undefined;
  /** 줄마다의 줄 선 보내기 - 접힌 묶음은 빈 표 */
  linePending: ReadonlyMap<string, PendingPick>;
  nodeIndex: NodeIndex;
  isCursor: boolean;
  isSelected: boolean;
  isOpen: boolean;
  pickedLines: readonly number[];
  canWrite: boolean;
  /** As-is 손질 도구를 쓸 수 있다 - 표 머리 줄 · 숨은 줄의 메뉴 단추를 보인다 */
  canEdit: boolean;
  t: TFunc;
  onGroupClick: (groupId: number, mods: ClickMods) => void;
  onLineClick: (groupId: number, lineId: number, mods: ClickMods) => void;
  onToggle: (groupId: number) => void;
  onMenu: (menu: OpenMenu) => void;
  onBreak: ((document: AsisDocument, group: AsisGroup) => void) | undefined;
}

const GroupRow = memo(function GroupRow({ entry, state, pendingPick, linePending, nodeIndex, isCursor, isSelected, isOpen, pickedLines, canWrite, canEdit, t, onGroupClick, onLineClick, onToggle, onMenu, onBreak }: GroupRowProps) {
  const { group, document } = entry;
  const chip = buildGroupChip(state, pendingPick, nodeIndex);
  const source: SourceRef = { kind: "group", id: group.id };
  const subject: EditSubject = { kind: "group", document, group };
  const nBreaks = group.breaks?.length ?? 0;
  return (
    <>
      <div
        className="asg-group"
        role="option"
        aria-selected={isSelected}
        data-testid={`assign-group-${group.id}`}
        data-cursor={isCursor ? "" : undefined}
        data-selected={isSelected ? "" : undefined}
        data-state={state?.state ?? "unassigned"}
        onClick={(event) => onGroupClick(group.id, readMods(event))}
        onContextMenu={(event) => {
          const anchor = event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
          if (!anchor) return;
          event.preventDefault();
          // 고른 것 위에서 열면 고름을 그대로 둔다 - 손질 도구가 고른 묶음 전부에 닿는다
          if (!isSelected) onGroupClick(group.id, { shift: false, ctrl: false });
          onMenu({ source, subject, anchor });
        }}
      >
        <button
          type="button"
          className="asg-toggle"
          aria-expanded={isOpen}
          aria-label={t(isOpen ? "assign.asis.collapse" : "assign.asis.expand")}
          data-tip={t(isOpen ? "assign.asis.collapse" : "assign.asis.expand")}
          data-testid={`assign-group-${group.id}-toggle`}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(group.id);
          }}
        >
          {isOpen ? <ChevronDown size={14} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={14} strokeWidth={1.5} aria-hidden />}
        </button>
        <span className="asg-group-text">
          <span className="asg-key">{group.key}</span>
          <span className="asg-ellipsis">{group.heading_text}</span>
        </span>
        {nBreaks > 0 && (
          <button
            type="button"
            className="asg-break pill warn"
            data-tip={t("assign.edit.breakTip")}
            aria-label={t("assign.edit.breakTip")}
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
        <StatusChip chip={chip} testId={`assign-group-${group.id}-chip`} t={t} />
        {canWrite && (
          <button
            type="button"
            className="asg-more"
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
        )}
      </div>
      {isOpen && (
        <div className="asg-lines" data-testid={`assign-group-${group.id}-lines`}>
          {listLineRows(group.lines, document.tables).map((row) =>
            row.type === "table" ? (
              <TableHeadRow key={`t${row.table.index}`} table={row.table} subject={{ kind: "table", document, table: row.table }} canEdit={canEdit} t={t} onMenu={onMenu} />
            ) : row.line.hidden === true ? (
              <HiddenLineRow key={row.line.id} line={row.line} subject={{ kind: "line", document, group, line: row.line }} canEdit={canEdit} t={t} onMenu={onMenu} />
            ) : (
              <LineRow
                key={row.line.id}
                line={row.line}
                groupId={group.id}
                subject={{ kind: "line", document, group, line: row.line }}
                chip={row.line.is_content === false ? null : buildLineChip(state, row.line.id, linePending.get(`line:${row.line.id}`), nodeIndex)}
                isSelected={pickedLines.includes(row.line.id)}
                canWrite={canWrite}
                t={t}
                onLineClick={onLineClick}
                onMenu={onMenu}
              />
            ),
          )}
        </div>
      )}
    </>
  );
});

/** 표 머리 줄 - 그 표(안쪽 표 포함)의 줄 전부에 쓰는 도구의 손잡이. 읽는 방식(문단마다 · 행마다)을 함께 보인다 */
function TableHeadRow({ table, subject, canEdit, t, onMenu }: { table: AsisTable; subject: EditSubject; canEdit: boolean; t: TFunc; onMenu: (menu: OpenMenu) => void }) {
  return (
    <div
      className="asg-line asg-table-head"
      data-dim
      data-testid={`assign-table-${table.index}`}
      data-read-as={table.read_as}
      onContextMenu={(event) => {
        const anchor = event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
        if (!anchor) return;
        event.preventDefault();
        onMenu({ source: null, subject, anchor });
      }}
    >
      <span className="asg-line-text">
        <Table2 size={13} strokeWidth={1.5} className="mr-1 inline-block align-[-2px]" aria-hidden />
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
function HiddenLineRow({ line, subject, canEdit, t, onMenu }: { line: AsisLine; subject: EditSubject; canEdit: boolean; t: TFunc; onMenu: (menu: OpenMenu) => void }) {
  return (
    <div
      className="asg-line"
      data-dim
      data-hidden=""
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
        {line.text || t("assign.asis.kind.blank")}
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
  groupId: number;
  subject: EditSubject;
  chip: ReturnType<typeof buildLineChip>;
  isSelected: boolean;
  canWrite: boolean;
  t: TFunc;
  onLineClick: (groupId: number, lineId: number, mods: ClickMods) => void;
  onMenu: (menu: OpenMenu) => void;
}

function LineRow({ line, groupId, subject, chip, isSelected, canWrite, t, onLineClick, onMenu }: LineRowProps) {
  // 내용 줄이 아닌 줄(그림 · 캡션 · 글 없는 줄)은 서버가 표시해 보낸다 - 흐리게 그 자리에 보이고 고르지 않는다
  if (line.is_content === false) {
    return (
      <div className="asg-line" data-dim data-testid={`assign-line-${line.id}`} data-kind={line.kind}>
        <span className="asg-line-text">
          {line.kind === "figure" && <ImageIcon size={13} strokeWidth={1.5} className="mr-1 inline-block align-[-2px]" aria-hidden />}
          {line.text || t(`assign.asis.kind.${line.kind === "figure" ? "figure" : "blank"}`)}
        </span>
      </div>
    );
  }
  return (
    <div
      className="asg-line"
      role="option"
      aria-selected={isSelected}
      data-testid={`assign-line-${line.id}`}
      data-selected={isSelected ? "" : undefined}
      onClick={(event) => onLineClick(groupId, line.id, readMods(event))}
      onContextMenu={(event) => {
        if (!canWrite) return;
        event.preventDefault();
        // 고른 줄 위에서 열면 고름을 그대로 둔다 - 손질 도구가 고른 범위에 닿는다
        if (!isSelected) onLineClick(groupId, line.id, { shift: false, ctrl: false });
        onMenu({ source: { kind: "line", id: line.id }, subject, anchor: event.currentTarget });
      }}
    >
      <span className="asg-line-text">
        <KeyTag line={line} t={t} />
        {renderLineText(line)}
      </span>
      {chip && <StatusChip chip={chip} testId={`assign-line-${line.id}-chip`} t={t} />}
    </div>
  );
}

/** 줄 글 - 글 속 그림 자리에 작은 네모를 둔다(아이콘의 이름은 아이콘 모듈이 붙인다) */
function renderLineText(line: AsisLine) {
  if (line.icon_tokens.length === 0) return line.text;
  const parts = [];
  let from = 0;
  for (const [index, token] of [...line.icon_tokens].sort((a, b) => a.at - b.at).entries()) {
    parts.push(line.text.slice(from, token.at), <span key={index} className="asg-icon" aria-hidden />);
    from = token.at;
  }
  parts.push(line.text.slice(from));
  return parts;
}
