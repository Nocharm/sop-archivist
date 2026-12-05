// 배정 화면의 To-be Tree(두 Tree의 오른쪽) - To-be 문서 → Chapter → 단계(WI) · 조항(SOP). 줄 마디(A · B)는 숨긴다(1단계는 섹션 깊이까지).
// 마디 줄은 As-is Tree와 같은 Tree 줄 부품(components/ui/tree-row.tsx) - 아래 마디가 있으면 쉐브론(접기), 없으면 점(누르면 그 섹션의 글을 읽기 전용으로).
// 마디를 누르면 Send 탭의 "고른 섹션"이 되고, 두 번 누르면 Preview 탭이 열린다(사용자 결정 2026-12-05 D30 - 두 번 눌러 보내기는 없다, 보내기는 Enter · 단추).
// 커서 묶음과 상관없는 마디는 흐리고(D11), 커서 묶음이 보낸 마디에는 하늘색 막대와 `← 7.2.1`, 추천 마디에는 차례 - 무엇이 그런지는 links(lib/link-lines.ts planTobeLinks).
"use client";

import { ListTree, Search } from "lucide-react";
import { Fragment, memo, useMemo, type CSSProperties } from "react";

import { IconText } from "@/components/assign/icon-chip";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { LoadMoreBlock } from "@/components/ui/load-more";
import { TreeChevron, TreeDocHead, TreeGap, TreeLinesSwitch, TreePanelHead, TreeRow, TreeToggle } from "@/components/ui/tree-row";
import { getTobeNodeLines, type TobeDocument } from "@/lib/api-assign";
import type { TFunc } from "@/lib/api-errors";
import { isRowDoubleClick } from "@/lib/assign-keys";
import type { NodeInfo, TobeRow } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { buildTobeRowIndex, getAnchorKey, type TobeLinkView } from "@/lib/link-lines";
import { useLoaded } from "@/lib/use-loaded";
import { useProgressiveList } from "@/lib/use-progressive-list";

const ROW_HEIGHT = 29; // 더 붙이는 자리의 높이(px) - 마디 줄 하나(--row 28 + 테두리)
const PAGE_SIZE = 120;

interface TobeTreeProps {
  rows: readonly TobeRow[];
  /** To-be 문서가 하나도 없다 - 빈 화면의 문구를 가른다 */
  hasDocuments: boolean;
  /** 문서 거름 · 찾는 글이 바뀌면 처음 한 묶음으로 돌아간다 */
  resetKey: string;
  counts: ReadonlyMap<number, number>;
  /** 사람이 나무에서 고른 섹션("고른 섹션") - 왼쪽 막대 칠 */
  pickedNodeId: number | null;
  /** 가리킨 추천 섹션(D20, 처음엔 Enter가 갈 1) - 고른 섹션과 다른 칠 */
  pointedNodeId?: number | null;
  /** 처음부터 머리까지 그려 둘 문서(Documents에서 연 To-be 문서) - 아직 붙이지 않은 구간이어도 굴러 갈 수 있게 */
  focusDocumentId?: number | null;
  openNodes: ReadonlySet<number>;
  /** 아래 마디를 접은 마디 */
  foldedNodes: ReadonlySet<number>;
  /** 판 머리의 수 - To-be 문서 · 보낼 수 있는 섹션 */
  nDocuments: number;
  nSections: number;
  /** 커서 묶음에 맞춘 보이기 - 흐림 · 보낸 곳 막대 · 추천 차례, 선의 끝 줄은 아직 붙이지 않은 구간이어도 그려 둔다 */
  links: TobeLinkView;
  onPickNode: (nodeId: number) => void;
  /** 마디 줄을 두 번 눌렀다 - Preview 탭을 연다 */
  onOpenPreview: () => void;
  onToggleNode: (nodeId: number) => void;
  onFoldNode: (nodeId: number) => void;
  onToggleDocument: (documentId: number) => void;
}

/** memo - 커서를 옮기면 links만 바뀐다: 마디 줄(memo)은 흐림 · 막대 · 차례 · 가리킴이 바뀐 줄만 다시 그린다 */
export const TobeTree = memo(function TobeTree({ rows, hasDocuments, resetKey, counts, pickedNodeId, pointedNodeId = null, focusDocumentId = null, openNodes, foldedNodes, nDocuments, nSections, links, onPickNode, onOpenPreview, onToggleNode, onFoldNode, onToggleDocument }: TobeTreeProps) {
  const { t } = useI18n();
  const tip = useDelegatedTip();
  const findNodeIndex = (nodeId: number | null) => (nodeId === null ? -1 : rows.findIndex((row) => row.type === "node" && row.info.node.id === nodeId));
  const pickedIndex = Math.max(findNodeIndex(pickedNodeId), findNodeIndex(pointedNodeId));
  const focusIndex = focusDocumentId === null ? -1 : rows.findIndex((row) => row.type === "document" && row.document.id === focusDocumentId);
  const rowIndex = useMemo(() => buildTobeRowIndex(rows), [rows]);
  const linkIndex = Math.max(-1, ...links.ends.map((end) => rowIndex.get(getAnchorKey(end.anchor)) ?? -1));
  const list = useProgressiveList(rows, resetKey, { pageSize: PAGE_SIZE, minVisible: Math.max(pickedIndex, focusIndex, linkIndex) + 1 });

  return (
    <section className="asg-col" data-testid="assign-tobe" aria-label={t("assign.tobe.title")}>
      <header className="asg-col-head">
        <TreePanelHead title={t("tree.tobe.title")} meta={t("tree.meta.tobe", { docs: nDocuments, sections: nSections })} tools={<TreeLinesSwitch testId="assign-tobe-lines" />} />
      </header>
      <div className="asg-col-body" role="listbox" aria-label={t("assign.tobe.title")} tabIndex={0} data-testid="assign-tobe-list"
        {...tip.handlers}
        onDoubleClick={(event) => {
          if (isRowDoubleClick(event.target, ".asg-node")) onOpenPreview();
        }}
      >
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
              isPointed={pointedNodeId === row.info.node.id}
              isOff={links.bright !== null && !links.bright.has(row.info.node.id)}
              followKey={links.sent.has(row.info.node.id) ? links.cursorKey : null}
              suggestRank={links.suggestRank.get(row.info.node.id) ?? null}
              isOpen={openNodes.has(row.info.node.id)}
              isFolded={foldedNodes.has(row.info.node.id)}
              t={t}
              onPick={onPickNode}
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
  /** 가리킨 추천 섹션(D20) - 고른 섹션과 다른 칠 */
  isPointed: boolean;
  /** 커서 묶음과 상관없는 마디 - 38%(D11), 마우스를 올리면 밝아진다 */
  isOff: boolean;
  /** 커서 묶음이 보낸 마디면 그 묶음 번호 */
  followKey: string | null;
  /** 커서 묶음의 추천 차례(1~3) */
  suggestRank: number | null;
  isOpen: boolean;
  isFolded: boolean;
  t: TFunc;
  onPick: (nodeId: number) => void;
  onToggle: (nodeId: number) => void;
  onFold: (nodeId: number) => void;
}

const NodeRow = memo(function NodeRow({ info, count, isPicked, isPointed, isOff, followKey, suggestRank, isOpen, isFolded, t, onPick, onToggle, onFold }: NodeRowProps) {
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
        data-pointed={isPointed ? "" : undefined}
        data-off={isOff ? "" : undefined}
        data-follow={followKey === null ? undefined : ""}
        onClick={() => onPick(node.id)}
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
          <>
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
            <span className="asg-count" data-zero={count === 0 ? "" : undefined} data-tip={t("assign.tobe.count", { n: count })} data-testid={`assign-node-${node.id}-count`} tabIndex={-1}>
              {count}
            </span>
          </>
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
