// 두 Tree 위의 찾기 줄 하나(44px, 사용자 결정 2026-12-05 D14 · 시안 3-1) - 입력 · Exact n · In order n · Similar n(찾는 글이 길 때 - 사용자 결정 2026-12-06) · Meaning n(뜻으로 찾기, 되는지 점으로 - 사용자 결정 2026-12-11) · 범위 Both | As-is | To-be · ↑↓,
// As-is Tree 머리의 거름이 걸려 있으면 "Filter · Unassigned ✕", 끝에 화면의 도구(숨은 줄 · 되돌리기 · 알림 - components/assign/assign-top-tools.tsx, 사용자 결정 2026-12-11 Q1).
// / 로 들어오고(assign-board), Enter · Shift+Enter = 다음 · 앞 결과, Shift+/ = 찾을 곳 돌리기, Esc = 지우고 Tree로. 맞춤 · 수는 lib/use-tree-search.ts가 정해 넘긴다 - 여기는 그리기만 한다.
// 찾기 결과 없음(사용자 요청 2026-12-06)의 Tree 칸 빈 상태 TreeSearchEmpty도 여기 하나 - 두 Tree가 같은 것을 쓴다(언제 서는지는 lib/tree-search.ts readTreeEmptyCause).
"use client";

import { ChevronDown, ChevronUp, FilterX, Search, SearchX } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { Menu, MenuRadio } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import { SEARCH_SCOPES, SIMILAR_LEVELS, stepSearchScope, type SearchCounts, type SearchScope, type SimilarLevel, type TreeEmptyCause } from "@/lib/tree-search";
import { BUTTON_SECONDARY } from "@/lib/ui-classes";
import type { TreeSearch } from "@/lib/use-tree-search";

const SCOPE_KEY = "Shift+/"; // 찾을 곳을 돌리는 글쇠의 글 - 글쇠 표의 ?(help)와 같은 글쇠, 찾는 동안만 이 일을 한다(assign-board)
const SHOWN_QUERY_MAX = 40; // 빈 상태 제목에 보일 찾는 글의 최대 글자 수 - 넘으면 말줄임(긴 글이 칸을 여러 줄 덮지 않게)

interface TreeSearchBarProps {
  text: string;
  onText: (text: string) => void;
  scope: SearchScope;
  onScope: (scope: SearchScope) => void;
  /** Exact · In order · Similar 수 - 찾지 않으면 null(Similar 기준 미만이면 similar가 null) */
  counts: SearchCounts | null;
  similarLevel: SimilarLevel;
  onSimilarLevel: (level: SimilarLevel) => void;
  /** 수준마다 걸릴 수 - 메뉴를 열 때 부른다 */
  countSimilarLevels: () => Record<SimilarLevel, number>;
  meaning: TreeSearch["meaning"];
  /** 다음(1) · 앞(-1) 결과 */
  onStep: (direction: 1 | -1) => void;
  /** 줄 끝의 화면 도구 */
  tools?: ReactNode;
}

/** Esc 뒤에 갈 Tree - 범위가 To-be면 To-be Tree, 아니면 As-is Tree */
function focusTree(scope: SearchScope) {
  document.querySelector<HTMLElement>(`[data-testid="${scope === "tobe" ? "assign-tobe-list" : "assign-asis-list"}"]`)?.focus();
}

/** 빈 Tree에 서는 것 - 까닭(tree-search readTreeEmptyCause)과 찾는 글 · 건 거름의 이름 */
export interface TreeEmpty {
  cause: TreeEmptyCause;
  text: string;
  filterName: string;
}

/**
 * 빈 Tree의 빈 상태 - 걸러진 문서 머리 대신 그 Tree 칸에 선다. 까닭마다 글과 단추가 다르다(사용자 2026-12-13 F4):
 * find - 찾는 글에 맞는 것이 없다 · Clear find, filter - 거름에 드는 문단이 없다 · Show all, outside - 찾기는 걸렸는데 모두 거름 밖이다 · Clear filter와 Clear find.
 * 단추를 누르면 지우고 그 Tree로 간다
 */
export function TreeEmptyState({ tree, empty, onClearFind, onClearFilter }: { tree: "asis" | "tobe"; empty: TreeEmpty; onClearFind: () => void; onClearFilter?: () => void }) {
  const { t } = useI18n();
  const shown = empty.text.trim();
  const q = shown.length > SHOWN_QUERY_MAX ? `${shown.slice(0, SHOWN_QUERY_MAX)}…` : shown;
  const { cause, filterName: name } = empty;
  const testId = cause.kind === "filter" ? `assign-${tree}-filter-empty` : `assign-${tree}-no-result`;
  const clearFind = (
    <button
      type="button"
      className={BUTTON_SECONDARY}
      data-testid={`${testId}-clear`}
      onClick={() => {
        onClearFind();
        focusTree(tree);
      }}
    >
      {t("assign.search.clearFind")}
    </button>
  );
  const clearFilter = (
    <button
      type="button"
      className={BUTTON_SECONDARY}
      data-testid={`${testId}-clear-filter`}
      onClick={() => {
        onClearFilter?.();
        focusTree(tree);
      }}
    >
      {t(cause.kind === "filter" ? "assign.filter.showAll" : "assign.filter.clear")}
    </button>
  );
  if (cause.kind === "filter") return <EmptyState icon={FilterX} compact testId={testId} title={t("assign.filter.emptyTitle", { name })} body={t("assign.filter.emptyBody")} action={clearFilter} />;
  if (cause.kind === "outside")
    return (
      <EmptyState
        icon={SearchX}
        compact
        testId={testId}
        title={t("assign.search.outsideTitle", { q, name })}
        body={t("assign.search.outsideBody", { n: cause.nFound })}
        action={
          <span className="flex flex-wrap justify-center gap-2">
            {clearFilter}
            {clearFind}
          </span>
        }
      />
    );
  return <EmptyState icon={SearchX} compact testId={testId} title={t("assign.search.noResultTitle", { q })} body={t("assign.search.noResultBody")} action={clearFind} />;
}

function focusSearch() {
  document.querySelector<HTMLElement>('[data-testid="assign-tree-search"]')?.focus();
}

interface SimilarChipProps {
  count: number;
  level: SimilarLevel;
  onLevel: (level: SimilarLevel) => void;
  countLevels: () => Record<SimilarLevel, number>;
}

/** Similar n - 누르면 수준(넓게 · 보통 · 좁게)을 수준마다 걸릴 수와 함께 고른다(사용자 결정 2026-12-11). 보통이 아니면 칩에 수준 이름이 붙는다 */
function SimilarChip({ count, level, onLevel, countLevels }: SimilarChipProps) {
  const { t } = useI18n();
  const anchorRef = useRef<HTMLButtonElement>(null);
  // 연 순간에 센 수 - null이면 닫혔다
  const [levels, setLevels] = useState<Record<SimilarLevel, number> | null>(null);
  return (
    <>
      <Tooltip label={t("assign.search.similarLevel")}>
        <button
          ref={anchorRef}
          type="button"
          className="tree-mark asg-similar"
          data-kind="similar"
          data-testid="assign-search-similar"
          data-count={count}
          data-level={level}
          aria-haspopup="menu"
          aria-expanded={levels !== null}
          onClick={() => setLevels(levels === null ? countLevels() : null)}
        >
          {t("assign.search.similar")}
          {level !== "normal" && <span className="asg-similar-level">{` · ${t(`assign.search.similarLevel.${level}`)}`}</span>} <b className="tabular-nums">{count}</b>
          <ChevronDown size={11} strokeWidth={1.5} aria-hidden />
        </button>
      </Tooltip>
      {levels !== null && (
        <Menu anchorRef={anchorRef} align="end" testId="assign-similar-menu" label={t("assign.search.similarLevel")} onClose={() => setLevels(null)}>
          {SIMILAR_LEVELS.map((value) => (
            <MenuRadio
              key={value}
              checked={value === level}
              testId={`assign-similar-${value}`}
              onSelect={() => {
                onLevel(value);
                focusSearch(); // 고른 뒤 바로 Enter로 결과를 돌게
                setLevels(null);
              }}
            >
              <span className="asg-similar-item">
                <span>{t(`assign.search.similarLevel.${value}`)}</span>
                <small>{t(`assign.search.similarLevel.${value}.hint`)}</small>
                <b className="tabular-nums" data-testid={`assign-similar-${value}-count`}>{levels[value]}</b>
              </span>
            </MenuRadio>
          ))}
        </Menu>
      )}
    </>
  );
}

/**
 * Meaning n - 낱말이 달라도 뜻이 가까운 줄(사내 임베딩 서버). 점이 차 있으면 되는 것이고, 서버가 없거나 답하지 않으면 흐린 칩 · 빈 점에
 * 까닭이 툴팁으로 선다(누르지 못한다). 되는 동안 누르면 켜고 끈다
 */
function MeaningChip({ count, meaning }: { count: number | null; meaning: TreeSearch["meaning"] }) {
  const { t } = useI18n();
  const { state, isOn } = meaning;
  const isReachable = state === "ready" || state === "indexing";
  const isActive = isReachable && isOn;
  const tip = isReachable && !isOn ? "userOff" : (state ?? "checking");
  return (
    <Tooltip label={t(`assign.search.meaning.${tip}`, { indexed: meaning.indexed, total: meaning.total })}>
      <button
        type="button"
        className="tree-mark asg-meaning"
        data-kind="meaning"
        data-testid="assign-search-meaning"
        data-state={state ?? "checking"}
        data-active={isActive ? "" : undefined}
        data-count={count ?? undefined}
        aria-pressed={isActive}
        aria-disabled={!isReachable}
        onClick={() => {
          if (!isReachable) return;
          meaning.setOn(!isOn);
          focusSearch();
        }}
      >
        <i aria-hidden />
        {t("assign.search.meaning")} {isActive ? <b className="tabular-nums">{count ?? "…"}</b> : <b>{t("assign.search.meaningOff")}</b>}
      </button>
    </Tooltip>
  );
}

export function TreeSearchBar({ text, onText, scope, onScope, counts, similarLevel, onSimilarLevel, countSimilarLevels, meaning, onStep, tools }: TreeSearchBarProps) {
  const { t } = useI18n();
  const hasHits = counts !== null && counts.exact + counts.order + (counts.similar ?? 0) + (counts.meaning ?? 0) > 0;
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
            } else if (event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey) {
              // Shift+/ - 칸 안에서도 찾을 곳을 돌린다(사용자 요청 2026-12-08). 물음표는 찾는 글에 치지 않는다
              event.preventDefault();
              onScope(stepSearchScope(scope));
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
            {counts.similar !== null && <SimilarChip count={counts.similar} level={similarLevel} onLevel={onSimilarLevel} countLevels={countSimilarLevels} />}
            {counts.similar !== null && <MeaningChip count={counts.meaning} meaning={meaning} />}
          </span>
        )}
        <kbd>{text === "" ? formatAssignKey("find") : "Esc"}</kbd>
      </label>
      {/* 찾을 곳 - 찾는 동안 Shift+/ 로 차례로 돈다(사용자 요청 2026-12-08), 올리면 그 글쇠를 알린다 */}
      <Tooltip label={t("assign.search.scopeKey", { key: SCOPE_KEY })}>
        <div className="asg-scope" role="group" aria-label={t("assign.search.scope")} data-testid="assign-search-scope">
          {SEARCH_SCOPES.map((value) => (
            <button key={value} type="button" aria-pressed={scope === value} data-testid={`assign-search-scope-${value}`} onClick={() => onScope(value)}>
              {t(`assign.search.scope.${value}`)}
            </button>
          ))}
        </div>
      </Tooltip>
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
      {tools}
    </div>
  );
}
