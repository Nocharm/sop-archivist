// 배정 화면의 오른쪽 칸(To-be Tree) - To-be 문서 → Chapter → 단계(WI) · 조항(SOP). 줄 마디(A · B)는 숨긴다(1단계는 섹션 깊이까지).
// 마디 줄은 As-is Tree와 같은 Tree 줄 부품(components/ui/tree-row.tsx) - 아래 마디가 있으면 쉐브론(접기), 없으면 점(누르면 그 섹션의 글을 읽기 전용으로).
// 마디를 누르면 가운데 판의 "고른 섹션"이 되고 두 번 누르면 바로 보낸다.
"use client";

import { ListTree, Search } from "lucide-react";
import { Fragment, memo, type CSSProperties } from "react";

import { IconText } from "@/components/assign/icon-chip";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { LoadMoreBlock } from "@/components/ui/load-more";
import { TreeChevron, TreeDocHead, TreeGap, TreeLinesSwitch, TreePanelHead, TreeRow, TreeToggle } from "@/components/ui/tree-row";
import { getTobeNodeLines, type TobeDocument } from "@/lib/api-assign";
import type { TFunc } from "@/lib/api-errors";
import { formatAssignKey } from "@/lib/assign-keys";
import type { NodeInfo, TobeRow } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { useLoaded } from "@/lib/use-loaded";
import { useProgressiveList } from "@/lib/use-progressive-list";

const ROW_HEIGHT = 29; // 더 붙이는 자리의 높이(px) - 마디 줄 하나(--row 28 + 테두리)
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
  /** 아래 마디를 접은 마디 */
  foldedNodes: ReadonlySet<number>;
  /** 판 머리의 수 - To-be 문서 · 보낼 수 있는 섹션 */
  nDocuments: number;
  nSections: number;
  canWrite: boolean;
  onQuery: (query: string) => void;
  onPickNode: (nodeId: number) => void;
  onSendNode: (nodeId: number) => void;
  onToggleNode: (nodeId: number) => void;
  onFoldNode: (nodeId: number) => void;
  onToggleDocument: (documentId: number) => void;
}

/** memo - 왼쪽에서 커서를 옮기는 동안(받는 값이 그대로다) 오른쪽 나무는 다시 그리지 않는다 */
export const TobeTree = memo(function TobeTree({ rows, hasDocuments, query, resetKey, counts, pickedNodeId, focusDocumentId = null, openNodes, foldedNodes, nDocuments, nSections, canWrite, onQuery, onPickNode, onSendNode, onToggleNode, onFoldNode, onToggleDocument }: TobeTreeProps) {
  const { t } = useI18n();
  const tip = useDelegatedTip();
  const pickedIndex = pickedNodeId === null ? -1 : rows.findIndex((row) => row.type === "node" && row.info.node.id === pickedNodeId);
  const focusIndex = focusDocumentId === null ? -1 : rows.findIndex((row) => row.type === "document" && row.document.id === focusDocumentId);
  const list = useProgressiveList(rows, resetKey, { pageSize: PAGE_SIZE, minVisible: Math.max(pickedIndex, focusIndex) + 1 });

  return (
    <section className="asg-col" data-testid="assign-tobe" aria-label={t("assign.tobe.title")}>
      <header className="asg-col-head">
        <TreePanelHead title={t("tree.tobe.title")} meta={t("tree.meta.tobe", { docs: nDocuments, sections: nSections })} tools={<TreeLinesSwitch testId="assign-tobe-lines" />} />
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
        {list.visible.map((row, index) =>
          row.type === "document" ? (
            <Fragment key={`d${row.document.id}`}>
              {index > 0 && <TreeGap />}
              <TobeDocumentRow document={row.document} isOpen={row.isOpen} t={t} onToggle={onToggleDocument} />
            </Fragment>
          ) : (
            <NodeRow
              key={row.info.node.id}
              info={row.info}
              count={counts.get(row.info.node.id) ?? 0}
              isPicked={pickedNodeId === row.info.node.id}
              isOpen={openNodes.has(row.info.node.id)}
              isFolded={foldedNodes.has(row.info.node.id)}
              canWrite={canWrite}
              t={t}
              onPick={onPickNode}
              onSend={onSendNode}
              onToggle={onToggleNode}
              onFold={onFoldNode}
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
    <TreeDocHead
      as="button"
      aria-expanded={isOpen}
      data-testid={`assign-tobe-doc-${document.id}`}
      onClick={() => onToggle(document.id)}
      toggle={<TreeChevron isOpen={isOpen} />}
      number={document.doc_no || t("assign.asis.noNumber")}
      title={document.title}
      right={<span className="tree-typ">{document.kind}</span>}
    />
  );
});

interface NodeRowProps {
  info: NodeInfo;
  count: number;
  isPicked: boolean;
  isOpen: boolean;
  isFolded: boolean;
  canWrite: boolean;
  t: TFunc;
  onPick: (nodeId: number) => void;
  onSend: (nodeId: number) => void;
  onToggle: (nodeId: number) => void;
  onFold: (nodeId: number) => void;
}

const NodeRow = memo(function NodeRow({ info, count, isPicked, isOpen, isFolded, canWrite, t, onPick, onSend, onToggle, onFold }: NodeRowProps) {
  const { node, depth } = info;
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
        onClick={() => onPick(node.id)}
        onDoubleClick={() => {
          if (canWrite) onSend(node.id);
        }}
        toggle={
          info.hasChildren ? (
            <TreeToggle kind="fold" isOpen={!isFolded} label={t(isFolded ? "assign.tobe.unfold" : "assign.tobe.fold")} testId={`assign-node-${node.id}-fold`} onToggle={() => onFold(node.id)} />
          ) : (
            <TreeToggle kind="lines" isOpen={isOpen} label={t(isOpen ? "assign.tobe.hideText" : "assign.tobe.showText")} testId={`assign-node-${node.id}-toggle`} onToggle={() => onToggle(node.id)} />
          )
        }
        number={node.label}
        text={node.title}
        right={
          <span className="asg-count" data-zero={count === 0 ? "" : undefined} data-tip={t("assign.tobe.count", { n: count })} data-testid={`assign-node-${node.id}-count`} tabIndex={-1}>
            {count}
          </span>
        }
      />
      {isOpen && <NodeLines nodeId={node.id} documentId={info.document.id} depth={depth} t={t} />}
    </>
  );
});

/** 섹션의 글(읽기 전용) - 펼칠 때 받는다 */
function NodeLines({ nodeId, documentId, depth, t }: { nodeId: number; documentId: number; depth: number; t: TFunc }) {
  const loaded = useLoaded((signal) => getTobeNodeLines(nodeId, signal), String(nodeId));
  const indent = { "--d": depth } as CSSProperties;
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
