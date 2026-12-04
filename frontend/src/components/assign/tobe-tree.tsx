// 배정 화면의 오른쪽 칸 - To-be 문서 → Chapter → 단계(WI) · 조항(SOP). 줄 마디(A · B)는 숨긴다(1단계는 섹션 깊이까지).
// 마디를 누르면 가운데 판의 "고른 섹션"이 되고 두 번 누르면 바로 보낸다. 마디를 펼치면 그 섹션의 글을 읽기 전용으로 보인다.
"use client";

import { ChevronDown, ChevronRight, ListTree, Search } from "lucide-react";
import { memo } from "react";

import { IconText } from "@/components/assign/icon-chip";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { LoadMoreBlock } from "@/components/ui/load-more";
import { getTobeNodeLines, type TobeDocument } from "@/lib/api-assign";
import type { TFunc } from "@/lib/api-errors";
import { formatAssignKey } from "@/lib/assign-keys";
import type { NodeInfo, TobeRow } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { useLoaded } from "@/lib/use-loaded";
import { useProgressiveList } from "@/lib/use-progressive-list";

const ROW_HEIGHT = 30; // 더 붙이는 자리의 높이(px) - 마디 줄 하나
const PAGE_SIZE = 120;

interface TobeTreeProps {
  rows: readonly TobeRow[];
  /** To-be 문서가 하나도 없다 - 빈 화면의 문구를 가른다 */
  hasDocuments: boolean;
  query: string;
  /** 문서 거름 · 찾는 글이 바뀌면 처음 한 묶음으로 돌아간다 */
  resetKey: string;
  counts: ReadonlyMap<number, number>;
  pickedNodeId: number | null;
  /** 처음부터 머리까지 그려 둘 문서(Documents에서 연 To-be 문서) - 아직 붙이지 않은 구간이어도 굴러 갈 수 있게 */
  focusDocumentId?: number | null;
  openNodes: ReadonlySet<number>;
  canWrite: boolean;
  onQuery: (query: string) => void;
  onPickNode: (nodeId: number) => void;
  onSendNode: (nodeId: number) => void;
  onToggleNode: (nodeId: number) => void;
  onToggleDocument: (documentId: number) => void;
}

/** memo - 왼쪽에서 커서를 옮기는 동안(받는 값이 그대로다) 오른쪽 나무는 다시 그리지 않는다 */
export const TobeTree = memo(function TobeTree({ rows, hasDocuments, query, resetKey, counts, pickedNodeId, focusDocumentId = null, openNodes, canWrite, onQuery, onPickNode, onSendNode, onToggleNode, onToggleDocument }: TobeTreeProps) {
  const { t } = useI18n();
  const tip = useDelegatedTip();
  const pickedIndex = pickedNodeId === null ? -1 : rows.findIndex((row) => row.type === "node" && row.info.node.id === pickedNodeId);
  const focusIndex = focusDocumentId === null ? -1 : rows.findIndex((row) => row.type === "document" && row.document.id === focusDocumentId);
  const list = useProgressiveList(rows, resetKey, { pageSize: PAGE_SIZE, minVisible: Math.max(pickedIndex, focusIndex) + 1 });

  return (
    <section className="asg-col" data-testid="assign-tobe" aria-label={t("assign.tobe.title")}>
      <header className="asg-col-head">
        <label className="asg-search">
          <Search size={14} strokeWidth={1.5} aria-hidden />
          <input
            type="search"
            value={query}
            placeholder={t("assign.tobe.search")}
            aria-label={t("assign.tobe.search")}
            data-testid="assign-tobe-search"
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") event.currentTarget.blur();
            }}
          />
          <kbd>{formatAssignKey("find")}</kbd>
        </label>
      </header>
      <div className="asg-col-body" role="listbox" aria-label={t("assign.tobe.title")} tabIndex={0} data-testid="assign-tobe-list" {...tip.handlers}>
        {rows.length === 0 && (
          <EmptyState
            icon={hasDocuments ? Search : ListTree}
            compact
            testId="assign-tobe-empty"
            title={t(hasDocuments ? "assign.tobe.noMatchTitle" : "assign.tobe.noneTitle")}
            body={t(hasDocuments ? "assign.tobe.noMatchBody" : "assign.tobe.noneBody")}
          />
        )}
        {list.visible.map((row) =>
          row.type === "document" ? (
            <TobeDocumentRow key={`d${row.document.id}`} document={row.document} isOpen={row.isOpen} t={t} onToggle={onToggleDocument} />
          ) : (
            <NodeRow
              key={row.info.node.id}
              info={row.info}
              count={counts.get(row.info.node.id) ?? 0}
              isPicked={pickedNodeId === row.info.node.id}
              isOpen={openNodes.has(row.info.node.id)}
              canWrite={canWrite}
              t={t}
              onPick={onPickNode}
              onSend={onSendNode}
              onToggle={onToggleNode}
            />
          ),
        )}
        {list.hasMore && <LoadMoreBlock sentinelRef={list.sentinelRef} rowHeight={ROW_HEIGHT} testId="assign-tobe-more" />}
        {tip.node}
      </div>
    </section>
  );
});

const TobeDocumentRow = memo(function TobeDocumentRow({ document, isOpen, t, onToggle }: { document: TobeDocument; isOpen: boolean; t: TFunc; onToggle: (documentId: number) => void }) {
  return (
    <button type="button" className="asg-doc w-full text-left" aria-expanded={isOpen} data-testid={`assign-tobe-doc-${document.id}`} onClick={() => onToggle(document.id)}>
      {isOpen ? <ChevronDown size={14} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={14} strokeWidth={1.5} aria-hidden />}
      <span className="asg-key">{document.doc_no || t("assign.asis.noNumber")}</span>
      <span className="asg-ellipsis text-ink-2">{document.title}</span>
      <span className="flex-1" />
      <span className="tag flex-none">{document.kind}</span>
    </button>
  );
});

interface NodeRowProps {
  info: NodeInfo;
  count: number;
  isPicked: boolean;
  isOpen: boolean;
  canWrite: boolean;
  t: TFunc;
  onPick: (nodeId: number) => void;
  onSend: (nodeId: number) => void;
  onToggle: (nodeId: number) => void;
}

const NodeRow = memo(function NodeRow({ info, count, isPicked, isOpen, canWrite, t, onPick, onSend, onToggle }: NodeRowProps) {
  const { node, depth } = info;
  return (
    <>
      <div
        className="asg-node"
        role="option"
        aria-selected={isPicked}
        style={{ paddingLeft: 8 + depth * 14 }}
        data-testid={`assign-node-${node.id}`}
        data-path={node.path}
        data-picked={isPicked ? "" : undefined}
        onClick={() => onPick(node.id)}
        onDoubleClick={() => {
          if (canWrite) onSend(node.id);
        }}
      >
        <button
          type="button"
          className="asg-toggle"
          aria-expanded={isOpen}
          aria-label={t(isOpen ? "assign.tobe.hideText" : "assign.tobe.showText")}
          data-tip={t(isOpen ? "assign.tobe.hideText" : "assign.tobe.showText")}
          data-testid={`assign-node-${node.id}-toggle`}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(node.id);
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {isOpen ? <ChevronDown size={14} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={14} strokeWidth={1.5} aria-hidden />}
        </button>
        <span className="asg-group-text">
          <span className="asg-key">{node.label}</span>
          <span className="asg-ellipsis">{node.title}</span>
        </span>
        <span className="asg-count" data-zero={count === 0 ? "" : undefined} data-tip={t("assign.tobe.count", { n: count })} data-testid={`assign-node-${node.id}-count`} tabIndex={-1}>
          {count}
        </span>
      </div>
      {isOpen && <NodeLines nodeId={node.id} documentId={info.document.id} depth={depth} t={t} />}
    </>
  );
});

/** 섹션의 글(읽기 전용) - 펼칠 때 받는다 */
function NodeLines({ nodeId, documentId, depth, t }: { nodeId: number; documentId: number; depth: number; t: TFunc }) {
  const loaded = useLoaded((signal) => getTobeNodeLines(nodeId, signal), String(nodeId));
  const indent = { paddingLeft: 30 + depth * 14 };
  if (loaded.data === null) {
    if (loaded.error !== null) return <LoadError error={loaded.error} onRetry={loaded.reload} testId={`assign-node-${nodeId}-lines-error`} compact />;
    return (
      <div className="asg-node-lines" style={indent} data-testid={`assign-node-${nodeId}-lines-loading`}>
        <span className="sk h-3.5 w-3/4" aria-hidden />
      </div>
    );
  }
  const lines = loaded.data.lines.filter((line) => line.text !== "");
  return (
    <div className="asg-node-lines" style={indent} data-testid={`assign-node-${nodeId}-lines`}>
      {lines.length === 0 ? <p className="text-ink-3">{t("assign.tobe.noText")}</p> : lines.map((line) => (
            <p key={line.id}>
              <IconText text={line.text} tokens={line.icon_tokens} documentId={documentId} />
            </p>
          ))}
    </div>
  );
}
