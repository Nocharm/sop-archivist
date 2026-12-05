// 두 Tree 위의 찾기 줄 하나(44px, 사용자 결정 2026-12-05 D14 · 시안 3-1) - 입력 · Exact n · In order n · 범위 Both | As-is | To-be · ↑↓, 띠의 거름 칩이 걸려 있으면 "Filter · Unassigned ✕".
// / 로 들어오고(assign-board), Enter · Shift+Enter = 다음 · 앞 결과, Esc = 지우고 Tree로. 맞춤 · 수는 lib/use-tree-search.ts가 정해 넘긴다 - 여기는 그리기만 한다.
"use client";

import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import { SEARCH_SCOPES, type SearchScope } from "@/lib/tree-search";

interface TreeSearchBarProps {
  text: string;
  onText: (text: string) => void;
  scope: SearchScope;
  onScope: (scope: SearchScope) => void;
  /** Exact · In order 수 - 찾지 않으면 null */
  counts: { exact: number; order: number } | null;
  /** 띠에서 건 상태 거름의 이름 - 없으면 null */
  filterName: string | null;
  onClearFilter: () => void;
  /** 다음(1) · 앞(-1) 결과 */
  onStep: (direction: 1 | -1) => void;
}

/** Esc 뒤에 갈 Tree - 범위가 To-be면 To-be Tree, 아니면 As-is Tree */
function focusTree(scope: SearchScope) {
  document.querySelector<HTMLElement>(`[data-testid="${scope === "tobe" ? "assign-tobe-list" : "assign-asis-list"}"]`)?.focus();
}

export function TreeSearchBar({ text, onText, scope, onScope, counts, filterName, onClearFilter, onStep }: TreeSearchBarProps) {
  const { t } = useI18n();
  const hasHits = counts !== null && counts.exact + counts.order > 0;
  return (
    <div className="asg-sbar" role="search">
      <label className="asg-search" data-on={text.trim() !== "" ? "" : undefined}>
        <Search size={14} strokeWidth={1.5} aria-hidden />
        <input
          type="search"
          value={text}
          placeholder={t("assign.search.placeholder")}
          aria-label={t("assign.search.label")}
          data-testid="assign-tree-search"
          onChange={(event) => onText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onStep(event.shiftKey ? -1 : 1);
            } else if (event.key === "Escape") {
              event.preventDefault();
              onText("");
              focusTree(scope);
            }
          }}
        />
        {counts !== null && (
          <span className="asg-search-res" data-testid="assign-search-counts">
            <mark className="tree-mark" data-kind="exact" data-testid="assign-search-exact" data-count={counts.exact}>
              {t("assign.search.exact")} <b className="tabular-nums">{counts.exact}</b>
            </mark>
            <mark className="tree-mark" data-kind="order" data-testid="assign-search-order" data-count={counts.order}>
              {t("assign.search.inOrder")} <b className="tabular-nums">{counts.order}</b>
            </mark>
          </span>
        )}
        <kbd>{text === "" ? formatAssignKey("find") : "Esc"}</kbd>
      </label>
      {filterName !== null && (
        <span className="pill active asg-sfilter" data-testid="assign-search-filter">
          {t("assign.search.filter", { name: filterName })}
          <button type="button" aria-label={t("assign.search.filterClear")} data-testid="assign-search-filter-clear" onClick={onClearFilter}>
            <X size={12} strokeWidth={1.5} aria-hidden />
          </button>
        </span>
      )}
      <div className="asg-scope" role="group" aria-label={t("assign.search.scope")}>
        {SEARCH_SCOPES.map((value) => (
          <button key={value} type="button" aria-pressed={scope === value} data-testid={`assign-search-scope-${value}`} onClick={() => onScope(value)}>
            {t(`assign.search.scope.${value}`)}
          </button>
        ))}
      </div>
      <div className="asg-snav">
        <Tooltip label={t("assign.search.prev")} align="end">
          <button type="button" className="asg-tool" disabled={!hasHits} aria-label={t("assign.search.prev")} data-testid="assign-search-prev" onClick={() => onStep(-1)}>
            <ChevronUp size={14} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip label={t("assign.search.next")} align="end">
          <button type="button" className="asg-tool" disabled={!hasHits} aria-label={t("assign.search.next")} data-testid="assign-search-next" onClick={() => onStep(1)}>
            <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
