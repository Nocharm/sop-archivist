// Old 조각 오른쪽 아래 모서리의 연결 배지. 오른쪽에 열린 New 문서와 이어지면 아이콘만(보이면 연결, 화면 밖이면 위·아래 갈매기), 다른 문서와만 이어지면 옅은 문서 번호 글자만.
// 방향은 오른쪽 칸 스크롤마다 바뀌므로 React 상태가 아니라 LinkLines가 data-dir 속성으로 단다(Old 조각이 수천 개여도 다시 그리지 않는다) - 세 모양을 다 두고 CSS가 하나만 보인다.
// 고른 줄이 New 문서 둘 이상에 이어졌으면 배지 옆에 'n ⌄'(v1.6.50 F2 · D8 장면 F′ ①) - 누르면 이은 New 문서 목록이고, 배지 자체는 지금처럼 바로 그 문장으로 간다.
"use client";

import { ChevronDown, ChevronUp, Link2 } from "lucide-react";
import { useRef, useState } from "react";

import { placeBelow, type FloatingPos } from "@/components/ui/floating";
import { Menu } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import type { WrittenSentence } from "@/lib/api-sop";
import { useI18n } from "@/lib/i18n";

/** 이은 New 문서 목록을 열 때 - 묶음의 문서 차례와 고른 문장으로 가는 길 */
export interface LinkDocsOptions {
  /** 묶음의 New 문서 차례(New 칸 문서 고르개와 같은 차례) */
  order: readonly number[];
  onPick: (targetId: number) => void;
}

interface LinkBadgeProps {
  unitId: number;
  /** 이 조각이 출처로 붙은 New 문장들(저장된 것) */
  targets: WrittenSentence[];
  /** 지금 열린 New 문서 - 그 문서의 문장을 먼저 가리킨다 */
  currentDocId: number | null;
  onJump: (unitId: number, targetId: number) => void;
  /** 있으면 New 문서 둘 이상에 이어졌을 때 'n ⌄' 목록을 붙인다(고른 박스에만 - 화면이 정한다) */
  docs?: LinkDocsOptions | null;
}

/** 이은 New 문서 목록의 한 줄 - 문서마다 하나, 그 문서에서 문서 안 차례가 가장 앞인 문장을 가리킨다 */
export interface LinkedDoc {
  docId: number;
  code: string;
  targetId: number;
  /** 그 문장의 자리(절 경로) - 없으면 빈 글 */
  place: string;
  text: string;
  /** 지금 오른쪽에 열린 문서 */
  isOpen: boolean;
  /** 그 문서에 이은 문장 수 */
  count: number;
  /** 가리키는 문장의 이음이 아직 확정 전인 AI 제안 - 배지의 AI 모양과 같은 표시(수에는 그대로 든다) */
  isAi: boolean;
}

/** 배지가 가리키는 문장 - 지금 열린 문서의 첫 문장, 없으면 첫 문장 */
export function pickBadgeTarget(targets: WrittenSentence[], currentDocId: number | null): WrittenSentence | null {
  return targets.find((item) => item.target_doc_id === currentDocId) ?? targets[0] ?? null;
}

/** 다른 문서 배지 글자 - 첫 문서 번호, 문서가 더 있으면 " +N" */
export function formatOtherDocs(targets: WrittenSentence[]): string {
  const codes = [...new Set(targets.map((item) => item.doc_code))];
  return codes.length > 1 ? `${codes[0]} +${codes.length - 1}` : (codes[0] ?? "");
}

/** 이은 New 문서 목록(F2) - 문서마다 한 줄을 묶음의 문서 차례로(차례에 없는 문서는 뒤에 문서 번호 순) */
export function listLinkedDocs(targets: readonly WrittenSentence[], order: readonly number[], currentDocId: number | null): LinkedDoc[] {
  const byDoc = new Map<number, WrittenSentence[]>();
  for (const item of targets) byDoc.set(item.target_doc_id, [...(byDoc.get(item.target_doc_id) ?? []), item]);
  const rank = new Map(order.map((docId, index) => [docId, index]));
  const rows = [...byDoc].map(([docId, items]): LinkedDoc => {
    const first = items.reduce((best, item) => (item.order_index < best.order_index ? item : best));
    return { docId, code: first.doc_code, targetId: first.target_id, place: first.section_path, text: first.text, isOpen: docId === currentDocId, count: items.length, isAi: first.status === "ai_suggested" };
  });
  return rows.sort((a, b) => (rank.get(a.docId) ?? order.length) - (rank.get(b.docId) ?? order.length) || a.code.localeCompare(b.code));
}

/** 목록 자리 - 배지 아래, 모자라 위로 뒤집히면 조각 위로 비켜 조각 안의 글과 여러 줄 잇기 띠를 덮지 않는다 */
function placeOffBox(anchor: HTMLElement | null, rect: DOMRect, size: { width: number; height: number }): FloatingPos {
  const below = placeBelow(rect, size, "end");
  if (below.top >= rect.bottom) return below;
  const box = anchor?.closest(".strip, .cell-piece")?.getBoundingClientRect();
  return box ? { ...below, top: Math.max(8, box.top - 4 - size.height) } : below;
}

export function LinkBadge({ unitId, targets, currentDocId, onJump, docs = null }: LinkBadgeProps) {
  const { t } = useI18n();
  const target = pickBadgeTarget(targets, currentDocId);
  if (!target) return null;
  const isAi = target.status === "ai_suggested";
  const codes = [...new Set(targets.map((item) => item.doc_code))].join(", ");
  const label = t("assign.jumpBadge", { id: codes });
  const badge = (
    <button
      type="button"
      className="lbadge"
      aria-label={label}
      data-tip={isAi ? `${label} · ${t("assign.linkBadge.ai")}` : label}
      data-ai={isAi ? "" : undefined}
      data-link-badge={unitId}
      data-targets={targets.map((item) => `${item.target_doc_id}:${item.target_id}`).join(",")}
      data-testid={`assign-link-badge-${unitId}`}
      onClick={(event) => {
        event.stopPropagation();
        onJump(unitId, target.target_id);
      }}
    >
      <Link2 size={13} strokeWidth={2.25} className="lbadge-dir" data-d="visible" aria-hidden />
      <ChevronUp size={14} strokeWidth={2.5} className="lbadge-dir" data-d="above" aria-hidden />
      <ChevronDown size={14} strokeWidth={2.5} className="lbadge-dir" data-d="below" aria-hidden />
      <span className="lbadge-dir lbadge-code" data-d="otherDoc">
        {formatOtherDocs(targets)}
      </span>
    </button>
  );
  const linkedDocs = docs === null ? [] : listLinkedDocs(targets, docs.order, currentDocId);
  if (docs === null || linkedDocs.length < 2) return badge;
  return (
    <span className="lbadge-set">
      {badge}
      <LinkDocs unitId={unitId} docs={linkedDocs} onPick={docs.onPick} />
    </span>
  );
}

/** 배지 옆 'n ⌄'와 이은 New 문서 목록 - 고르면 New 칸이 그 문서 그 문장으로 간다(배지와 같은 길) */
function LinkDocs({ unitId, docs, onPick }: { unitId: number; docs: readonly LinkedDoc[]; onPick: (targetId: number) => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  const label = t("assign.linkDocs.tip", { n: docs.length });
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="lbadge-more"
        aria-label={label}
        data-tip={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        data-testid={`assign-link-docs-${unitId}`}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((open) => !open);
        }}
      >
        {docs.length}
        <ChevronDown size={12} strokeWidth={2.25} aria-hidden />
      </button>
      {isOpen && (
        <Menu anchorRef={ref} onClose={() => setOpen(false)} testId={`assign-link-docs-list-${unitId}`} align="end" label={label} place={(rect, size) => placeOffBox(ref.current, rect, size)}>
          <div className="menu-label">{t("assign.linkDocs.head", { n: docs.length })}</div>
          {docs.map((doc) => (
            <button
              key={doc.docId}
              type="button"
              role="menuitem"
              className="menu-item link-docs-item"
              data-open={doc.isOpen ? "" : undefined}
              data-testid={`assign-link-docs-item-${doc.docId}`}
              onClick={(event) => {
                event.stopPropagation();
                // 고른 뒤 포커스는 용지로 - 'n ⌄'에 남으면 Enter가 목록을 다시 연다(단추 줄과 같은 일)
                ref.current?.closest<HTMLElement>(".pane-body")?.focus({ preventScroll: true });
                setOpen(false);
                onPick(doc.targetId);
              }}
            >
              <span className="link-docs-place">
                <span className="link-docs-code">{doc.code}</span>
                {doc.place !== "" && <span className="link-docs-path"> · {doc.place}</span>}
                {doc.count > 1 && <span className="link-docs-count"> · {t("assign.linkDocs.count", { n: doc.count })}</span>}
                {doc.isAi && (
                  <Tooltip label={t("assign.linkBadge.ai")}>
                    <span className="link-docs-ai" data-testid={`assign-link-docs-ai-${doc.docId}`}>
                      {t("assign.linkDocs.ai")}
                    </span>
                  </Tooltip>
                )}
                {doc.isOpen && <span className="link-docs-open">{t("assign.linkDocs.opened")}</span>}
              </span>
              <span className="link-docs-text">{doc.text}</span>
            </button>
          ))}
        </Menu>
      )}
    </>
  );
}
