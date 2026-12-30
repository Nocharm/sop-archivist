// New 탭의 남은 것 - To-be 문서마다 머리("12 / 19 받음")와 그 문서의 칸. 칸 하나가 Excel 한 행이 된다: 받지 않은 문단은 첫 줄, 받은 문단은 As-is에 없던 새 줄 둘까지.
// 누르면 커서가 가고 To-be Tree가 그 문단으로 간다, Shift+누르기는 닻부터 체크. 글쇠(↑ · ↓ · Space · Enter · X)는 배정 판이 받는다(assign-board.tsx).
"use client";

import { Check, Undo2 } from "lucide-react";
import type { CSSProperties } from "react";

import { getFindAnchor } from "@/components/assign/new-find";
import { LoadMoreBlock } from "@/components/ui/load-more";
import { Tooltip } from "@/components/ui/tooltip";
import type { RemainingItem } from "@/lib/api-tobe-only";
import type { SideDocument } from "@/lib/api-paragraphs";
import { formatAssignKey } from "@/lib/assign-keys";
import type { CoverageView } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { PROGRESSIVE_PAGE, useProgressiveList } from "@/lib/use-progressive-list";
import type { NewTab } from "@/lib/use-new-tab";
import { useScrollIntoView } from "@/lib/use-scroll-into-view";

const REVEAL_ROWS = 12; // 띠가 끝난 뒤 차례로 나타나는 칸 수 - 그 아래는 함께 나타난다(늘리면 마지막 칸이 늦게 온다)
const ROW_HEIGHT = 46; // 아직 그리지 않은 칸의 자리(px) - 두 줄 칸의 높이

interface NewRemainingProps {
  state: NewTab;
  coverage: CoverageView;
  tobe: readonly SideDocument[];
  canWrite: boolean;
  onReveal: (paragraphId: number) => void;
}

interface ItemRowProps {
  item: RemainingItem;
  isCursor: boolean;
  isChecked: boolean;
  /** 띠가 막 끝났을 때의 차례 - 움직임이 없으면 null */
  revealAt: number | null;
  canWrite: boolean;
  isFindOpen: boolean;
  onFind: () => void;
  onPick: (range: boolean) => void;
  onToggle: (range: boolean) => void;
}

function ItemRow({ item, isCursor, isChecked, revealAt, canWrite, isFindOpen, onFind, onPick, onToggle }: ItemRowProps) {
  const { t } = useI18n();
  const isLines = item.kind === "lines";
  const side = isLines ? t("assign.new.partly", { n: item.n_new }) : item.n_more > 0 ? t("assign.new.moreLines", { n: item.n_more }) : "";
  return (
    <li
      className="asg-new-row"
      data-cursor={isCursor ? "" : undefined}
      data-reveal={revealAt === null ? undefined : ""}
      style={revealAt === null ? undefined : ({ "--at": revealAt } as CSSProperties)}
      data-testid={`assign-new-item-${item.paragraph_id}`}
      data-hv={`n:${item.paragraph_id}`}
      // Shift+누르기가 글자를 긁지 않게
      onMouseDown={(event) => {
        if (event.shiftKey) event.preventDefault();
      }}
      onClick={(event) => onPick(event.shiftKey)}
    >
      <button
        type="button"
        role="checkbox"
        className="asg-new-ck"
        aria-checked={isChecked}
        aria-label={t("assign.new.check", { key: `${item.label} ${item.title}`.trim() })}
        disabled={!canWrite}
        data-testid={`assign-new-check-${item.paragraph_id}`}
        onClick={(event) => {
          event.stopPropagation();
          // 마우스로 눌렀으면 포커스를 뗀다(배정 판의 단추와 같다 - 여기서 멈춰 판까지 가지 않는다) - 남으면 다음 Space가 커서 칸이 아니라 이 칸을 뒤집는다
          if (event.detail > 0) event.currentTarget.blur();
          onToggle(event.shiftKey);
        }}
      >
        <span className={`cbx-box${isChecked ? " is-on" : ""}`} aria-hidden>
          {isChecked && <Check size={12} strokeWidth={2.5} />}
        </span>
      </button>
      <div className="asg-new-body">
        <div className="asg-new-t">
          {item.label !== "" && <b>{item.label}</b>}
          {item.title}
        </div>
        {item.lines.map((line) => (
          <p key={line.id} data-new={isLines ? "" : undefined}>
            {isLines ? `+ ${line.text}` : line.text}
          </p>
        ))}
        {isLines && item.n_more > 0 && <span className="asg-new-n">{t("assign.new.moreNew", { n: item.n_more })}</span>}
      </div>
      {isCursor && canWrite ? (
        // 커서 칸에서는 옆 글 자리에 단추가 선다(시안 list.png) - 칸 높이는 그대로다
        <Tooltip label={t("assign.new.find")} align="end" whenClipped suppressed={isFindOpen}>
          <button
            type="button"
            className="btn asg-mini asg-new-find"
            aria-label={t("assign.new.find")}
            aria-haspopup="dialog"
            aria-expanded={isFindOpen}
            data-fly={getFindAnchor(item.paragraph_id)}
            data-testid={`assign-new-find-${item.paragraph_id}`}
            onClick={(event) => {
              event.stopPropagation();
              onFind();
            }}
          >
            <Undo2 size={13} strokeWidth={1.75} aria-hidden />
            <span data-clip>{t("assign.new.find")}</span>
            <kbd aria-hidden>{formatAssignKey("new_find")}</kbd>
          </button>
        </Tooltip>
      ) : (
        side !== "" && <span className="asg-new-n">{side}</span>
      )}
    </li>
  );
}

export function NewRemaining({ state, coverage, tobe, canWrite, onReveal }: NewRemainingProps) {
  const { t } = useI18n();
  const { items, cursor, checked, scan } = state;
  const list = useProgressiveList(items, "", { minVisible: items.findIndex((item) => item.paragraph_id === cursor) + 1 });
  useScrollIntoView(state.scrollTo);
  const documents = new Map(tobe.map((document) => [document.id, document]));

  return (
    <div className="asg-new-list" data-testid="assign-new-list" data-hv-pane="send">
      {groupByDocument(list.visible).map(({ documentId, start, rows }) => {
        const document = documents.get(documentId);
        const count = coverage.documents.get(documentId);
        return (
          <section key={documentId} className="asg-new-doc">
            <header className="asg-new-dh">
              <span className="asg-ellipsis">{document === undefined ? `#${documentId}` : document.doc_no || document.title}</span>
              {count !== undefined && <span className="asg-new-dn">{t("assign.new.received", { n: count.received, m: count.total })}</span>}
            </header>
            <ul className="asg-new-rows">
              {rows.map((item, index) => (
                <ItemRow
                  key={item.paragraph_id}
                  item={item}
                  isCursor={item.paragraph_id === cursor}
                  isChecked={checked.has(item.paragraph_id)}
                  // 굴려 뒤에 붙은 칸은 바로 - 늦게 나타나면 빈 줄로 보인다
                  revealAt={scan.isRevealing && start + index < PROGRESSIVE_PAGE ? Math.min(start + index, REVEAL_ROWS) : null}
                  canWrite={canWrite}
                  isFindOpen={state.findFor === item.paragraph_id}
                  onFind={() => state.setFindFor(state.findFor === item.paragraph_id ? null : item.paragraph_id)}
                  onPick={(range) => {
                    state.pick(item.paragraph_id, range && canWrite);
                    onReveal(item.paragraph_id);
                  }}
                  onToggle={(range) => state.toggle(item.paragraph_id, range)}
                />
              ))}
            </ul>
          </section>
        );
      })}
      {list.hasMore && <LoadMoreBlock sentinelRef={list.sentinelRef} rowHeight={ROW_HEIGHT} testId="assign-new-more" />}
    </div>
  );
}

/** 이어진 같은 문서의 칸끼리 - 서버가 To-be 문서 차례로 보낸다 */
function groupByDocument(items: readonly RemainingItem[]): { documentId: number; start: number; rows: RemainingItem[] }[] {
  const groups: { documentId: number; start: number; rows: RemainingItem[] }[] = [];
  for (const [index, item] of items.entries()) {
    const last = groups.at(-1);
    if (last !== undefined && last.documentId === item.document_id) last.rows.push(item);
    else groups.push({ documentId: item.document_id, start: index, rows: [item] });
  }
  return groups;
}
