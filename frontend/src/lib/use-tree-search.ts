// 두 Tree 위 찾기 줄 하나(D14)와 거름 보기(D15)의 상태 - 찾는 글 · 범위(Both · As-is · To-be) · Enter가 간 결과 · 펼친 "⋯ n hidden".
// 맞춤은 lib/tree-search.ts 하나, 줄 계획은 lib/tree-model.ts planFilterView 하나다 - 여기는 둘을 이어 화면이 쓸 값을 메모해 둔다.
// 긴 문서(6,690줄)에서도 입력이 밀리지 않게 찾기는 미룬 글(useDeferredValue)로 하고, 묶음 · 섹션의 찾기 글은 미리 만들어 둔다(assign-model).
// To-be 찾기는 섹션의 줄 글까지 본다(사용자 요청 2026-12-06) - To-be에 찾기가 걸리면 묶음 To-be 줄을 한 번 받아(lib/use-loaded.ts) 찾기 글을 미리 고르고, 받기 전에는 라벨 · 제목 · 첫 줄만 본다.
// 여기에는 이펙트 · 타이머를 새로 쓰지 않는다(받기는 useLoaded가 한다). 설계: docs/design/2026-12-05-v2-ui-base.html 3-1.
"use client";

import { useDeferredValue, useMemo, useState } from "react";

import type { GroupState, MappingRow, TobeDocument, TobeSearchLines } from "./api-assign";
import { buildTobeLineIndex, findAsisMatches, findTobeHits, isGroupNode, type GroupEntry, type NodeIndex, type StateFilter, type TobeLineIndex } from "./assign-model";
import { countSearchHits, orderSearchHits, parseSearchQuery, stepSearchHit, type MatchKind, type SearchCounts, type SearchHit, type SearchQuery, type SearchScope } from "./tree-search";
import { useLoaded } from "./use-loaded";

const NO_HITS: ReadonlyMap<number, MatchKind> = new Map();
const NO_GAPS: ReadonlySet<number> = new Set();

export interface TreeSearchInput {
  entries: readonly GroupEntry[];
  states: ReadonlyMap<number, GroupState>;
  rows: ReadonlyMap<number, MappingRow>;
  /** 띠의 상태 거름 - As-is Tree의 거름 보기에 찾기와 함께 걸린다 */
  filter: StateFilter;
  tobe: readonly TobeDocument[];
  nodeIndex: NodeIndex;
  /** Send 탭의 To-be 문서 거름(없으면 전부) */
  tobeDocumentIds: ReadonlySet<number> | null;
  /** 묶음 To-be 줄 받기(api-assign getBundleTobeLines) - To-be에 찾기가 걸린 동안만 부른다. 없으면 줄 글을 보지 않는다 */
  loadTobeLines?: (signal: AbortSignal) => Promise<TobeSearchLines>;
  /** 받은 줄이 맞는 To-be 나무의 열쇠(문서 · 마지막 구조 고침) - 바뀌면 다시 받는다 */
  tobeLinesKey?: string;
}

export interface TreeSearch {
  /** 입력 칸의 글(바로) */
  text: string;
  setText: (text: string) => void;
  scope: SearchScope;
  setScope: (scope: SearchScope) => void;
  /** 미룬 글로 고른 찾기 - 빈 글이면 null. 칠과 거름이 이것을 쓴다 */
  query: SearchQuery | null;
  /** As-is · To-be에 걸린 찾기(범위 밖이면 null) */
  asisQuery: SearchQuery | null;
  tobeQuery: SearchQuery | null;
  /** buildTobeRows에 넘길 찾는 글(범위 밖이면 빈 글) */
  tobeQueryText: string;
  /** 찾기용 To-be 마디 글(줄 글까지) - 받는 중 · 못 받음 · To-be에 찾기가 없으면 null(라벨 · 제목 · 첫 줄만 본다) */
  tobeLines: TobeLineIndex | null;
  /** To-be에서 찾기에 걸린 섹션 - 찾는 동안 선 띠가 이 마디로 가는 선만 긋고(link-lines planLinkPaint), 걸리지 않은 고름은 없는 것이다(assign-model readFoundPick). To-be에 찾기가 없으면 null */
  tobeHitIds: ReadonlySet<number> | null;
  /** To-be 찾기용 줄 글을 받는 중 - 그동안의 맞춤은 라벨 · 제목 · 첫 줄뿐이라 "결과 없음"을 세우지 않는다(tree-search isSearchEmpty) */
  isTobeLinesPending: boolean;
  /** As-is 거름 보기의 맞는 묶음(상태 거름과 찾기를 함께 지난 것) - 거르지 않으면 null */
  asisMatches: ReadonlySet<number> | null;
  /** As-is에서 찾기에 맞은 묶음과 종류 - 칠 등급이 이것을 따른다 */
  asisHits: ReadonlyMap<number, MatchKind>;
  /** 거름을 지난 묶음 차례 - 다음 미배정이 이 차례에서 찾는다(접힌 곳 안도) */
  asisMatchOrder: readonly number[];
  /** To-be 거름 보기에서 맞은 섹션 수와 보낼 수 있는 섹션 수(판 머리 "n matched · m hidden") - 찾지 않으면 null */
  tobeCount: { matches: number; total: number } | null;
  /** 찾기 줄의 Exact · In order · Similar 수(범위 안, 거름을 지난 것) - 찾지 않으면 null. similar는 찾는 글이 Similar 기준 미만이면 null(칩을 그리지 않는다) */
  counts: SearchCounts | null;
  openedAsisGaps: ReadonlySet<number>;
  openedTobeGaps: ReadonlySet<number>;
  /** "⋯ n hidden"을 눌렀다 - 그 자리만 펼친다(찾는 글 · 거름이 바뀌면 다시 접힌다) */
  openGap: (tree: "asis" | "tobe", firstId: number) => void;
  /** Enter · Shift+Enter - 다음 · 앞 결과(Exact 먼저, 끝에서 처음으로) */
  step: (direction: 1 | -1) => SearchHit | null;
  /** 거름 보기 · 찾기가 바뀌면 바뀌는 열쇠 - 긴 목록이 처음 한 묶음으로 돌아간다 */
  viewKey: string;
}

const NO_LINES_LOADER = (): Promise<TobeSearchLines> => Promise.resolve({ lines: [] });

export function useTreeSearch({ entries, states, rows, filter, tobe, nodeIndex, tobeDocumentIds, loadTobeLines, tobeLinesKey = "" }: TreeSearchInput): TreeSearch {
  const [text, setText] = useState("");
  const [scope, setScope] = useState<SearchScope>("both");
  const [opened, setOpened] = useState<{ key: string; asis: ReadonlySet<number>; tobe: ReadonlySet<number> }>({ key: "", asis: NO_GAPS, tobe: NO_GAPS });
  const [cursor, setCursor] = useState<{ key: string; at: number }>({ key: "", at: -1 });
  // 글자를 칠 때 입력은 바로, 수천 줄의 거름 · 칠은 그 뒤에 - 긴 문서에서 입력이 밀리지 않는다
  const deferred = useDeferredValue(text);
  const query = useMemo(() => parseSearchQuery(deferred), [deferred]);
  const asisQuery = scope === "tobe" ? null : query;
  const tobeQuery = scope === "asis" ? null : query;

  const asis = useMemo(() => findAsisMatches(entries, states, filter, asisQuery, rows), [entries, states, rows, filter, asisQuery]);

  // 같은 열쇠로 돌아오면(찾기를 지웠다 다시) 다시 받지 않는다. 열쇠가 바뀌어 받는 동안은 지난 줄을 쓰지 않는다(지운 · 옮긴 줄이 걸리지 않게)
  const loadedLines = useLoaded(loadTobeLines ?? NO_LINES_LOADER, tobeQuery === null || loadTobeLines === undefined ? null : tobeLinesKey, { cacheSize: 1 });
  const linesData = loadedLines.isLoading ? null : loadedLines.data;
  // 찾는 글마다가 아니라 To-be 찾기를 켜고 끌 때 · 줄을 새로 받을 때만 다시 짓는다
  const isTobeFinding = tobeQuery !== null;
  const tobeLines = useMemo(() => (!isTobeFinding || linesData === null ? null : buildTobeLineIndex(linesData.lines, nodeIndex)), [isTobeFinding, linesData, nodeIndex]);
  const tobeHits = useMemo(() => (tobeQuery === null ? NO_HITS : findTobeHits(tobe, nodeIndex, tobeDocumentIds, tobeQuery, tobeLines)), [tobe, nodeIndex, tobeDocumentIds, tobeQuery, tobeLines]);
  const tobeHitIds = useMemo(() => (tobeQuery === null ? null : new Set(tobeHits.keys())), [tobeQuery, tobeHits]);
  const tobeTotal = useMemo(
    () => (tobeQuery === null ? 0 : tobe.reduce((sum, document) => (tobeDocumentIds !== null && !tobeDocumentIds.has(document.id) ? sum : sum + document.nodes.filter((node) => !isGroupNode(node)).length), 0)),
    [tobe, tobeDocumentIds, tobeQuery],
  );
  // To-be Tree는 memo다 - 같은 수면 같은 객체를 넘겨 커서를 옮길 때 다시 그리지 않게 한다
  const tobeCount = useMemo(() => (tobeQuery === null ? null : { matches: tobeHits.size, total: tobeTotal }), [tobeQuery, tobeHits, tobeTotal]);
  const hits = useMemo(() => orderSearchHits(asis.hits, tobeHits), [asis.hits, tobeHits]);
  const counts = useMemo(() => (query === null ? null : countSearchHits(hits, query)), [query, hits]);

  const viewKey = `${filter}|${scope}|${query?.phrase ?? ""}`;
  // 펼친 틈과 Enter가 간 자리는 거름 보기가 바뀌면 버린다 - 상태를 고쳐 쓰지 않고 열쇠가 다르면 비었다고 읽는다
  const isOpenedHere = opened.key === viewKey;
  const hitKey = `${viewKey}|${hits.length}`;
  return {
    text,
    setText,
    scope,
    setScope,
    query,
    asisQuery,
    tobeQuery,
    tobeQueryText: tobeQuery === null ? "" : deferred,
    tobeLines,
    tobeHitIds,
    isTobeLinesPending: tobeQuery !== null && loadedLines.isLoading,
    asisMatches: asis.matches,
    asisHits: asis.hits,
    asisMatchOrder: asis.order,
    tobeCount,
    counts,
    openedAsisGaps: isOpenedHere ? opened.asis : NO_GAPS,
    openedTobeGaps: isOpenedHere ? opened.tobe : NO_GAPS,
    openGap(tree, firstId) {
      setOpened((prev) => {
        const base = prev.key === viewKey ? prev : { key: viewKey, asis: NO_GAPS, tobe: NO_GAPS };
        return tree === "asis" ? { ...base, asis: new Set([...base.asis, firstId]) } : { ...base, tobe: new Set([...base.tobe, firstId]) };
      });
    },
    step(direction) {
      const at = stepSearchHit(cursor.key === hitKey ? cursor.at : -1, hits.length, direction);
      setCursor({ key: hitKey, at });
      return hits[at] ?? null;
    },
    viewKey,
  };
}
