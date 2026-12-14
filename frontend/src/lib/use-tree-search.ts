// 두 Tree 위 찾기 줄 하나(D14)와 거름 보기(D15)의 상태 - 찾는 글 · 범위(Both · As-is · To-be) · Enter가 간 결과 · 펼친 "⋯ n hidden".
// 맞춤은 lib/tree-search.ts 하나, 줄 계획은 lib/tree-model.ts planFilterView 하나다 - 여기는 둘을 이어 화면이 쓸 값을 메모해 둔다.
// 두 쪽 모두 받은 줄 전부(숨은 줄 포함)에서 화면이 찾는다(한 문단 모델 - 줄 글을 따로 받지 않는다). 숨은 문단은 숨은 줄 보기일 때만 찾는다.
// 긴 문서(6,690줄)에서도 입력이 밀리지 않게 찾기는 미룬 글(useDeferredValue)로 하고, 문단의 찾기 글은 미리 만들어 둔다(paragraph-model).
// 여기에는 이펙트 · 타이머를 새로 쓰지 않는다. 설계: docs/design/2026-12-05-v2-ui-base.html 3-1.
"use client";

import { useDeferredValue, useMemo, useState } from "react";

import type { ParagraphState } from "./api-assign";
import { findAsisMatches, findParagraphHits, type StateFilter } from "./assign-model";
import type { ParagraphInfo } from "./paragraph-model";
import { countSearchHits, orderSearchHits, parseSearchQuery, SIMILAR_LEVELS, stepFromHit, type MatchKind, type SearchCounts, type SearchHit, type SearchQuery, type SearchScope, type SimilarLevel } from "./tree-search";
import { useMeaningSearch, type MeaningFind } from "./use-meaning-search";
import { setUiPref, useUiPref } from "./use-ui-pref";

const NO_HITS: ReadonlyMap<number, MatchKind> = new Map();
const NO_GAPS: ReadonlySet<number> = new Set();

/** 받은 줄의 지문 - 줄을 나누거나 붙이거나 문서를 다시 읽으면 바뀐다(서버는 지운 줄 id를 다시 쓰지 않는다) */
function readLinesKey(infos: readonly ParagraphInfo[]): string {
  let count = 0;
  let last = 0;
  for (const info of infos) {
    count += info.lines.length;
    for (const line of info.lines) last = Math.max(last, line.id);
  }
  return `${count}:${last}`;
}

export interface TreeSearchInput {
  bundleId: number;
  /** As-is 문단(문서 · 문단 차례) */
  asis: readonly ParagraphInfo[];
  states: ReadonlyMap<number, ParagraphState>;
  /** 띠의 상태 거름 - As-is Tree의 거름 보기에 찾기와 함께 걸린다 */
  filter: StateFilter;
  /** To-be 문단(문서 · 문단 차례) */
  tobe: readonly ParagraphInfo[];
  /** Send 탭의 To-be 문서 거름(없으면 전부) */
  tobeDocumentIds: ReadonlySet<number> | null;
  /** 숨은 줄 보기 - 꺼져 있으면 숨은 문단은 찾지 않는다(그리지 않는 문단이 수에 들지 않게) */
  showHidden: boolean;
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
  /** To-be에서 찾기에 맞은 문단과 종류 - 거름 보기의 맞는 문단 · 칠 등급 */
  tobeHits: ReadonlyMap<number, MatchKind>;
  /** To-be에서 찾기에 걸린 문단 - 찾는 동안 선 띠가 이 문단으로 가는 선만 긋고(link-lines planLinkPaint), 걸리지 않은 고름은 없는 것이다(assign-model readFoundPick). To-be에 찾기가 없으면 null */
  tobeHitIds: ReadonlySet<number> | null;
  /** As-is 거름 보기의 맞는 문단(상태 거름과 찾기를 함께 지난 것) - 거르지 않으면 null */
  asisMatches: ReadonlySet<number> | null;
  /** As-is에서 찾기에 맞은 문단과 종류 - 칠 등급이 이것을 따른다 */
  asisHits: ReadonlyMap<number, MatchKind>;
  /** 거름을 지난 문단 차례 - 다음 미배정이 이 차례에서 찾는다(접힌 곳 안도) */
  asisMatchOrder: readonly number[];
  /** 거름과 찾기를 함께 지난 것이 없을 때 거름 없이 찾기에만 걸린 As-is 문단 수(빈 상태의 "거름 밖에 n개", tree-search readAsisEmptyCause) - 그 밖에는 null */
  asisFoundUnfiltered: number | null;
  /** To-be 거름 보기에서 맞은 문단 수와 보낼 수 있는 문단 수(판 머리 "n matched · m hidden") - 찾지 않으면 null */
  tobeCount: { matches: number; total: number } | null;
  /** 찾기 줄의 Exact · In order · Similar · Meaning 수(범위 안, 거름을 지난 것) - 찾지 않으면 null. similar는 찾는 글이 Similar 기준 미만이면 null(칩을 그리지 않는다) */
  counts: SearchCounts | null;
  /** Similar 수준 - 이 브라우저가 기억한다 */
  similarLevel: SimilarLevel;
  setSimilarLevel: (level: SimilarLevel) => void;
  /** 뜻으로 찾기 - 서버 상태와, 사람이 켜 두었나(이 브라우저가 기억한다) */
  meaning: MeaningFind & { isOn: boolean; setOn: (isOn: boolean) => void };
  /** 지금 찾는 글이 수준마다 Similar로 걸릴 수 - 수준 메뉴를 열 때만 센다(세 번 찾는 셈) */
  countSimilarLevels: () => Record<SimilarLevel, number>;
  openedAsisGaps: ReadonlySet<number>;
  openedTobeGaps: ReadonlySet<number>;
  /** "⋯ n hidden"을 눌렀다 - 그 자리만 펼친다(찾는 글 · 거름이 바뀌면 다시 접힌다) */
  openGap: (tree: "asis" | "tobe", firstId: number) => void;
  /** Enter · Shift+Enter - 다음 · 앞 결과(Exact 먼저, 끝에서 처음으로) */
  step: (direction: 1 | -1) => SearchHit | null;
  /** 거름 보기 · 찾기가 바뀌면 바뀌는 열쇠 - 긴 목록이 처음 한 묶음으로 돌아간다 */
  viewKey: string;
}

export function useTreeSearch({ bundleId, asis, states, filter, tobe, tobeDocumentIds, showHidden }: TreeSearchInput): TreeSearch {
  const [text, setText] = useState("");
  const [scope, setScope] = useState<SearchScope>("both");
  const [opened, setOpened] = useState<{ key: string; asis: ReadonlySet<number>; tobe: ReadonlySet<number> }>({ key: "", asis: NO_GAPS, tobe: NO_GAPS });
  const [cursor, setCursor] = useState<{ key: string; hit: SearchHit | null }>({ key: "", hit: null });
  // 글자를 칠 때 입력은 바로, 수천 줄의 거름 · 칠은 그 뒤에 - 긴 문서에서 입력이 밀리지 않는다
  const deferred = useDeferredValue(text);
  const similarLevel = useUiPref("similarLevel");
  const isMeaningOn = useUiPref("meaningFind") === "on";
  // Similar와 같은 길이 기준 - 한두 낱말은 뜻이 넓어 엉뚱한 줄이 걸린다
  const isLongEnough = useMemo(() => (parseSearchQuery(deferred)?.similar ?? null) !== null, [deferred]);
  const linesKey = useMemo(() => `${readLinesKey(asis)}|${readLinesKey(tobe)}`, [asis, tobe]);
  const meaning = useMeaningSearch(bundleId, isMeaningOn && isLongEnough ? deferred : null, similarLevel, linesKey);
  const query = useMemo(() => parseSearchQuery(deferred, similarLevel, meaning.lineIds), [deferred, similarLevel, meaning.lineIds]);
  const asisQuery = scope === "tobe" ? null : query;
  const tobeQuery = scope === "asis" ? null : query;

  const asisShown = useMemo(() => (showHidden ? asis : asis.filter((info) => !info.paragraph.hidden)), [asis, showHidden]);
  const tobeShown = useMemo(
    () => tobe.filter((info) => (showHidden || !info.paragraph.hidden) && (tobeDocumentIds === null || tobeDocumentIds.has(info.document.id))),
    [tobe, showHidden, tobeDocumentIds],
  );
  const asisFound = useMemo(() => findAsisMatches(asisShown, states, filter, asisQuery), [asisShown, states, filter, asisQuery]);
  // 다 걸러졌을 때만 다시 센다 - 글자를 칠 때마다 두 번 훑지 않게
  const asisFoundUnfiltered = useMemo(
    () => (filter === "all" || asisQuery === null || asisFound.matches?.size !== 0 ? null : findAsisMatches(asisShown, states, "all", asisQuery).order.length),
    [filter, asisQuery, asisFound.matches, asisShown, states],
  );
  const tobeHits = useMemo(() => (tobeQuery === null ? NO_HITS : findParagraphHits(tobeShown, tobeQuery)), [tobeShown, tobeQuery]);
  const tobeHitIds = useMemo(() => (tobeQuery === null ? null : new Set(tobeHits.keys())), [tobeQuery, tobeHits]);
  // To-be Tree는 memo다 - 같은 수면 같은 객체를 넘겨 커서를 옮길 때 다시 그리지 않게 한다
  const tobeCount = useMemo(() => (tobeQuery === null ? null : { matches: tobeHits.size, total: tobeShown.length }), [tobeQuery, tobeHits, tobeShown]);
  const hits = useMemo(() => orderSearchHits(asisFound.hits, tobeHits), [asisFound.hits, tobeHits]);
  const counts = useMemo(() => (query === null ? null : countSearchHits(hits, query)), [query, hits]);

  const viewKey = `${filter}|${scope}|${query?.similar?.minShare ?? ""}|${query?.phrase ?? ""}`;
  // 펼친 틈과 Enter가 간 자리는 거름 보기가 바뀌면 버린다 - 상태를 고쳐 쓰지 않고 열쇠가 다르면 비었다고 읽는다
  const isOpenedHere = opened.key === viewKey;
  return {
    text,
    setText,
    scope,
    setScope,
    query,
    asisQuery,
    tobeQuery,
    tobeHits,
    tobeHitIds,
    asisMatches: asisFound.matches,
    asisHits: asisFound.hits,
    asisMatchOrder: asisFound.order,
    asisFoundUnfiltered,
    tobeCount,
    counts,
    similarLevel,
    setSimilarLevel: (level) => setUiPref("similarLevel", level),
    meaning: { ...meaning, isOn: isMeaningOn, setOn: (isOn) => setUiPref("meaningFind", isOn ? "on" : "off") },
    countSimilarLevels() {
      const count = (level: SimilarLevel) => {
        const asked = parseSearchQuery(deferred, level);
        if (asked === null) return 0;
        const inAsis = scope === "tobe" ? NO_HITS : findAsisMatches(asisShown, states, filter, asked).hits;
        const inTobe = scope === "asis" ? NO_HITS : findParagraphHits(tobeShown, asked);
        return countSearchHits(orderSearchHits(inAsis, inTobe), asked).similar ?? 0;
      };
      return Object.fromEntries(SIMILAR_LEVELS.map((level) => [level, count(level)])) as Record<SimilarLevel, number>;
    },
    openedAsisGaps: isOpenedHere ? opened.asis : NO_GAPS,
    openedTobeGaps: isOpenedHere ? opened.tobe : NO_GAPS,
    openGap(tree, firstId) {
      setOpened((prev) => {
        const base = prev.key === viewKey ? prev : { key: viewKey, asis: NO_GAPS, tobe: NO_GAPS };
        return tree === "asis" ? { ...base, asis: new Set([...base.asis, firstId]) } : { ...base, tobe: new Set([...base.tobe, firstId]) };
      });
    },
    step(direction) {
      const hit = stepFromHit(hits, cursor.key === viewKey ? cursor.hit : null, direction);
      setCursor({ key: viewKey, hit });
      return hit;
    },
    viewKey,
  };
}
