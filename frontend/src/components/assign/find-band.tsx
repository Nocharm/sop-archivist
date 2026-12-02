// Assign 같은 문장 찾기 띠(F7) - New 칸 위. 글을 치면 New 용지가 걸린 박스만 남기고 접히고, ↵ · ⇧↵가 다음 · 이전 찾은 곳, Esc가 닫고 원래 보기다.
// 칸의 글쇠는 이 칸이 먼저 받는다(화면 글쇠는 글 칸에서 쉰다). 포커스는 열 때 autoFocus, 열린 채 F · Ctrl+F면 부른 쪽이 inputRef로 - 새 effect가 없다.
"use client";

import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { KeyboardEvent, RefObject } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";

export interface FindBandProps {
  query: string;
  /** 지금 밟은 찾은 곳(0부터) - 아직 밟지 않았으면 null */
  at: number | null;
  /** 모든 New 문서의 찾은 곳 수 */
  total: number;
  /** 지금 연 New 문서의 찾은 곳 수 */
  inDoc: number;
  inputRef: RefObject<HTMLInputElement | null>;
  onQuery: (query: string) => void;
  onStep: (step: 1 | -1) => void;
  onClose: () => void;
}

/** 글을 모두 고르되 앞머리가 보이게 - 끝으로 고르면(기본) 좁은 칸에 미리 채운 문장의 꼬리만 보였다. 뒤로 고르면 커서가 앞에 서서 칸이 앞으로 굴러간다 */
function selectFromStart(input: HTMLInputElement) {
  input.setSelectionRange(0, input.value.length, "backward");
  input.scrollLeft = 0;
}

export function FindBand({ query, at, total, inDoc, inputRef, onQuery, onStep, onClose }: FindBandProps) {
  const { t } = useI18n();

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // 화면 글쇠(window)까지 가지 않게 - Esc가 고름을 거두거나 ↵가 확정하지 않는다
    if (event.key === "Enter" || event.key === "Escape") event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      if (!event.nativeEvent.isComposing) onStep(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      // 열린 띠에서 Ctrl+F - 브라우저 찾기 대신 글을 모두 골라 새로 치게
      event.preventDefault();
      selectFromStart(event.currentTarget);
    }
  }

  const status = query.trim() === "" ? "" : total === 0 ? t("assign.find.none") : at !== null && at < total ? t("assign.find.count", { at: at + 1, n: total }) : inDoc === 0 ? t("assign.find.notHere") : t("assign.find.found", { n: total });
  return (
    // 입력 칸이 남는 폭을 다 쓴다 - 결과 글은 문장 글꼴(식별자 글꼴 mono는 번호에만), 앞 · 다음 · 닫기는 붙여 둔다(1120 칸에서 입력 칸 약 145px → 약 170px)
    <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-1.5 text-xs" role="search" data-testid="assign-find">
      <Search size={14} strokeWidth={1.5} className="flex-none text-ink-3" aria-hidden />
      <input
        ref={inputRef}
        type="text"
        className="input h-7 min-w-0 flex-1 text-[13px] text-ink"
        value={query}
        placeholder={t("assign.find.placeholder")}
        aria-label={t("assign.find.label")}
        // 열 때 한 번 - 띠가 새로 그려질 때만이라 effect가 필요 없다
        autoFocus
        spellCheck={false}
        data-testid="assign-find-input"
        onFocus={(event) => selectFromStart(event.currentTarget)}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      <span className="flex-none whitespace-nowrap text-[11px] tabular-nums text-ink-3" role="status" data-testid="assign-find-count">
        {status}
      </span>
      <span className="flex flex-none items-center gap-0.5">
        <Tooltip label={`${t("assign.find.prev")} ⇧↵`}>
          <button type="button" className="pane-toggle" aria-label={t("assign.find.prev")} disabled={total === 0} data-testid="assign-find-prev" onClick={() => onStep(-1)}>
            <ChevronUp size={14} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip label={`${t("assign.find.next")} ↵`}>
          <button type="button" className="pane-toggle" aria-label={t("assign.find.next")} disabled={total === 0} data-testid="assign-find-next" onClick={() => onStep(1)}>
            <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip label={`${t("assign.find.close")} Esc`}>
          <button type="button" className="pane-toggle" aria-label={t("assign.find.close")} data-testid="assign-find-close" onClick={onClose}>
            <X size={14} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      </span>
    </div>
  );
}
