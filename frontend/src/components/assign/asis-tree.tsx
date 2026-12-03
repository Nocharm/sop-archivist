// 배정 화면의 왼쪽 칸 - As-is 문서 → 번호 묶음 → 줄. 묶음 줄의 칩은 서버가 푼 상태를 그대로 보이고(보낸 것만 응답 전에 먼저),
// 묶음을 펼치면 줄마다 자기 대상이나 물려받은 대상이 보인다. 그림 · 캡션 줄은 그 자리에 흐리게 보인다(고를 수 없다).
// 긴 목록은 처음 한 묶음만 그리고 굴리는 만큼 붙인다(최악 묶음 1,300개) - 글쇠로 간 묶음은 늘 그려 둔다.
"use client";

import { ChevronDown, ChevronRight, Image as ImageIcon, MoreHorizontal, Search } from "lucide-react";
import { memo, useState, type MouseEvent } from "react";

import { SourceMenu, type SourceAction } from "@/components/assign/source-menu";
import { StatusChip } from "@/components/assign/status-chip";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMoreBlock } from "@/components/ui/load-more";
import type { AsisDocument, AsisLine, GroupState, ResolvedTarget, SourceRef } from "@/lib/api-assign";
import type { TFunc } from "@/lib/api-errors";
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

type TreeItem = { type: "document"; document: AsisDocument } | { type: "group"; entry: GroupEntry };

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
}

interface OpenMenu {
  source: SourceRef;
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
  let lastDocument: number | null = null;
  let cursorIndex = -1;
  for (const entry of entries) {
    if (entry.document.id !== lastDocument) {
      items.push({ type: "document", document: entry.document });
      lastDocument = entry.document.id;
    }
    if (entry.group.id === pick.cursor) cursorIndex = items.length;
    items.push({ type: "group", entry });
  }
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
          item.type === "document" ? (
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
              t={t}
              onGroupClick={props.onGroupClick}
              onLineClick={props.onLineClick}
              onToggle={props.onToggleGroup}
              onMenu={setMenu}
            />
          ),
        )}
        {list.hasMore && <LoadMoreBlock sentinelRef={list.sentinelRef} rowHeight={ROW_HEIGHT} testId="assign-asis-more" />}
        {tip.node}
      </div>
      {menu && <SourceMenu key={`${menu.source.kind}:${menu.source.id}`} anchor={menu.anchor} source={menu.source} hasNode={props.hasNode} onAction={props.onMenuAction} onClose={() => setMenu(null)} />}
    </section>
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
  return (
    <div
      className="asg-doc"
      data-testid={`assign-doc-${document.id}`}
      onContextMenu={(event) => {
        const anchor = event.currentTarget.querySelector<HTMLElement>("[data-menu-anchor]");
        if (!anchor) return;
        event.preventDefault();
        onMenu({ source, anchor });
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
          onClick={(event) => onMenu({ source, anchor: event.currentTarget })}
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
  t: TFunc;
  onGroupClick: (groupId: number, mods: ClickMods) => void;
  onLineClick: (groupId: number, lineId: number, mods: ClickMods) => void;
  onToggle: (groupId: number) => void;
  onMenu: (menu: OpenMenu) => void;
}

const GroupRow = memo(function GroupRow({ entry, state, pendingPick, linePending, nodeIndex, isCursor, isSelected, isOpen, pickedLines, canWrite, t, onGroupClick, onLineClick, onToggle, onMenu }: GroupRowProps) {
  const { group } = entry;
  const chip = buildGroupChip(state, pendingPick, nodeIndex);
  const source: SourceRef = { kind: "group", id: group.id };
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
          onGroupClick(group.id, { shift: false, ctrl: false });
          onMenu({ source, anchor });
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
              onGroupClick(group.id, { shift: false, ctrl: false });
              onMenu({ source, anchor: event.currentTarget });
            }}
          >
            <MoreHorizontal size={14} strokeWidth={1.5} aria-hidden />
          </button>
        )}
      </div>
      {isOpen && (
        <div className="asg-lines" data-testid={`assign-group-${group.id}-lines`}>
          {group.lines.map((line) => (
            <LineRow
              key={line.id}
              line={line}
              groupId={group.id}
              chip={line.is_content === false ? null : buildLineChip(state, line.id, linePending.get(`line:${line.id}`), nodeIndex)}
              isSelected={pickedLines.includes(line.id)}
              canWrite={canWrite}
              t={t}
              onLineClick={onLineClick}
              onMenu={onMenu}
            />
          ))}
        </div>
      )}
    </>
  );
});

interface LineRowProps {
  line: AsisLine;
  groupId: number;
  chip: ReturnType<typeof buildLineChip>;
  isSelected: boolean;
  canWrite: boolean;
  t: TFunc;
  onLineClick: (groupId: number, lineId: number, mods: ClickMods) => void;
  onMenu: (menu: OpenMenu) => void;
}

function LineRow({ line, groupId, chip, isSelected, canWrite, t, onLineClick, onMenu }: LineRowProps) {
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
        onLineClick(groupId, line.id, { shift: false, ctrl: false });
        onMenu({ source: { kind: "line", id: line.id }, anchor: event.currentTarget });
      }}
    >
      <span className="asg-line-text">{renderLineText(line)}</span>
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
