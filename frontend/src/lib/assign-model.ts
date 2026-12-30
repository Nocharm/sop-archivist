// 배정 화면의 순수 모델 - 고름(커서 · 범위 · 낱개), 다음 미배정 찾기, 거름 · 찾기, 칩 글, 서버 풀이를 화면 상태에 넣기, 보낸 것의 낙관 칩,
// 물려받기 · 문단 상태 · 바뀌지 않음은 여기서 풀지 않는다 - 서버가 보낸 ParagraphState(카드 포함)를 그대로 읽는다(G15).
// 여기 있는 것은 고르기 · 세기 · 글 짓기뿐이다. 보낸 곳 카드 · 비교 · Pick list는 lib/row-card-model.ts, 두 기둥의 문단 색인은 lib/paragraph-model.ts.

import type { TFunc } from "./api-errors";
import type {
  Coverage,
  DocumentTargets,
  MappingOp,
  MappingOrigin,
  MappingProgress,
  MappingRow,
  Mappings,
  BatchParams,
  ExactMatch,
  MappingWrite,
  ParagraphState,
  RecommendCandidate,
  ResolvedTarget,
  RowCard,
  SourceRef,
  ToBeOnlyMark,
  TargetInput,
  TargetKind,
  TargetRemoved,
  Recheck,
} from "./api-assign";
import type { ObjectSendItem, Paragraph, ParagraphEditInput, ParagraphLine, Side, SideDocument } from "./api-paragraphs";
import { findLineOwner, formatParagraphLabel, isPickableLine, listPickableLines, readTableBox, type ParagraphIndex, type ParagraphInfo, type UndoEntry } from "./paragraph-model";
import { findSearchHits, matchSearch, pickSearchSeed, type MatchKind, type SearchItem, type SearchQuery } from "./tree-search";
import type { ScrollTarget } from "./use-scroll-into-view";

// --- 거름 ---

// 이름은 화면 언어와 상관없이 영어(i18n-messages.test "state filter labels"). 빈 글은 Change summary · Justification을 한 거름으로 - 칩 안 주황 점과 같은 기준(사용자 결정 2026-12-15)
export const STATE_FILTERS = ["all", "unassigned", "recheck", "split", "deleted", "changed", "textsToWrite", "breaks"] as const;
export type StateFilter = (typeof STATE_FILTERS)[number];

/** 띠에서 수가 0이면 숨기는 거름 칩 - 다시 확인 · 번호 튐(P6, 걸려 있는 동안에는 둔다) */
export const HIDDEN_WHEN_EMPTY: ReadonlySet<StateFilter> = new Set<StateFilter>(["recheck", "breaks"]);

function hasDeleted(state: ParagraphState): boolean {
  if (state.line_targets !== null) return Object.values(state.line_targets).some((targets) => targets.some((target) => target.kind === "deleted"));
  return state.targets.some((target) => target.kind === "deleted");
}

/** 카드 거름 - 문서째 보내 물려받은 카드(editable = false)는 뺀다. 그 문단을 골라도 고칠 수 없다(문서 전체가 바뀐다) */
const CARD_FILTERS: Partial<Record<StateFilter, (card: RowCard) => boolean>> = {
  changed: (card) => card.state === "changed",
  textsToWrite: (card) => card.no_change_summary || card.no_justification,
};

/**
 * 거름에 걸리나 - 미배정에는 일부만 보낸 문단(partial)도, 갈라짐에는 partial도 든다(둘 다 손볼 것이 남았다). 바뀜 · 빈 글(요약이나 사유가 빔)은 그런
 * 보낸 곳 카드가 있는 문단이다(판정은 서버 - RowCard.state · no_change_summary · no_justification). 내용 줄이 없는 문단 · 숨은 문단은 전부에서만 보인다
 */
export function matchesStateFilter(state: ParagraphState | undefined, filter: StateFilter): boolean {
  if (filter === "all") return true;
  // 번호 튐은 매핑 상태가 아니라 문단의 서버 값이다 - matchesParagraphFilter가 본다
  if (filter === "breaks") return false;
  if (state === undefined || state.state === "empty" || state.hidden) return false;
  if (filter === "unassigned") return state.state === "unassigned" || state.state === "partial";
  if (filter === "recheck") return state.recheck != null;
  if (filter === "split") return state.state === "split" || state.state === "partial";
  const matchesCard = CARD_FILTERS[filter];
  if (matchesCard !== undefined) return state.cards.some((card) => card.editable && matchesCard(card));
  return hasDeleted(state);
}

/** 그 문단이 거름에 걸리나 - 번호 튐은 문단의 서버 값(order_break), 나머지는 매핑 상태(matchesStateFilter) */
export function matchesParagraphFilter(paragraph: Paragraph, state: ParagraphState | undefined, filter: StateFilter): boolean {
  return filter === "breaks" ? paragraph.order_break : matchesStateFilter(state, filter);
}

// --- 찾기 ---

/** 찾는 글이 문단의 라벨 · 제목 · 줄 글에 맞는 종류(Exact · In order · Similar · Meaning - lib/tree-search.ts). Similar · Meaning은 머리나 줄 하나가 그럴 때만 */
export function findParagraphMatch(info: Pick<ParagraphInfo, "haystack" | "pieces"> & Partial<Pick<ParagraphInfo, "lineIds">>, query: SearchQuery): MatchKind | null {
  return matchSearch(info.haystack, query, info.pieces, info.lineIds);
}

/** 문단 안 줄마다의 찾기 판정(사용자 요청 2026-12-06 - 줄 글로 걸린 문단은 왜 걸렸는지 보이게). 두 기둥이 같은 판정을 쓴다 */
export interface ParagraphLineHits {
  /** 그 줄 글 하나에 맞은 줄과 그 줄의 종류 - 줄 차례. 보이는 줄은 모두 이 종류로 칠한다(대표 줄도) */
  hits: ReadonlyMap<number, MatchKind>;
  /** 찾는 동안 내용을 펼쳐 보일 걸린 줄 - 대표 줄은 문단 행이 이미 보이므로 뺀다 */
  revealed: readonly number[];
}

const NO_LINE_HITS: ParagraphLineHits = { hits: new Map(), revealed: [] };

// 문단 · 찾기마다 한 번 - 같은 찾는 글(useTreeSearch의 같은 query 객체)로 다시 그릴 때 줄을 다시 보지 않는다. 문단을 다시 읽으면 새 객체라 새로 본다
const LINE_HITS = new WeakMap<ParagraphInfo, { query: SearchQuery; found: ParagraphLineHits }>();

/**
 * 문단 안 어느 줄이 찾는 글에 맞나 - 줄 글 하나씩(tree-search findSearchHits - Exact 먼저, 낱말이 둘 이상이면 In order, 찾는 글이 길면 Similar).
 * 줄을 넘어서야 맞는 문단(문단만 In order)은 걸린 줄이 없다. 맞는 문단(findParagraphMatch)의 그려진 줄에만 부른다
 */
export function findParagraphLineHits(info: ParagraphInfo, query: SearchQuery): ParagraphLineHits {
  const cached = LINE_HITS.get(info);
  if (cached !== undefined && cached.query === query) return cached.found;
  const hits = findSearchHits(info.searchLines, query);
  const found = hits.size === 0 ? NO_LINE_HITS : { hits, revealed: [...hits.keys()].filter((id) => id !== info.paragraph.head_line_id) };
  LINE_HITS.set(info, { query, found });
  return found;
}

/** 찾는 글에 맞는 문단과 그 종류(문단 차례) - To-be 찾기 줄의 수 · Enter 차례. 상태 거름이 없는 쪽(To-be)이 쓴다 */
export function findParagraphHits(infos: readonly ParagraphInfo[], query: SearchQuery): Map<number, MatchKind> {
  return findSearchHits(infos.map((info): SearchItem => ({ id: info.paragraph.id, haystack: info.haystack, pieces: info.pieces, lineIds: info.lineIds })), query);
}

/** 거름 보기의 맞는 문단 - 띠의 상태 거름과 찾기를 함께 지난 것. 거르지 않으면 matches는 null이고 차례는 모두 */
export interface AsisMatches {
  matches: ReadonlySet<number> | null;
  /** 거름을 지난 문단 차례(접힌 곳 안도) - 다음 미배정 · 거름이 숨긴 문단 찾기가 쓴다 */
  order: number[];
  /** 찾기에 맞은 문단과 그 종류(Exact · In order) - 찾지 않으면 비었다 */
  hits: ReadonlyMap<number, MatchKind>;
}

const NO_MATCH_KINDS: ReadonlyMap<number, MatchKind> = new Map();

/** 상태 거름(matchesParagraphFilter)과 찾기(findParagraphMatch)를 함께 지난 As-is 문단 - As-is 거름 보기 · 찾기 줄의 수가 이 하나를 쓴다 */
export function findAsisMatches(
  infos: readonly ParagraphInfo[],
  states: ReadonlyMap<number, ParagraphState>,
  filter: StateFilter,
  query: SearchQuery | null,
): AsisMatches {
  if (filter === "all" && query === null) return { matches: null, order: infos.map((info) => info.paragraph.id), hits: NO_MATCH_KINDS };
  const hits = new Map<number, MatchKind>();
  const matches = new Set<number>();
  const order: number[] = [];
  for (const info of infos) {
    const id = info.paragraph.id;
    if (!matchesParagraphFilter(info.paragraph, states.get(id), filter)) continue;
    const kind = query === null ? null : findParagraphMatch(info, query);
    if (query !== null && kind === null) continue;
    if (kind !== null) hits.set(id, kind);
    matches.add(id);
    order.push(id);
  }
  return { matches, order, hits };
}

/**
 * 거름 칩마다 그 거름이 보일 문단 수(찾는 글은 빼고) - 진행 띠의 칩 옆 수. 판정은 matchesParagraphFilter 하나다.
 * 내용 줄이 없는 문단(empty) · 숨은 문단은 상태 거름의 수에 들지 않는다 - All은 진행 수의 문단 수와 같다. 번호 튐은 서버가 짚은 문단 전부
 */
export function countStateFilters(infos: readonly ParagraphInfo[], states: ReadonlyMap<number, ParagraphState>): Record<StateFilter, number> {
  const counts: Record<StateFilter, number> = { all: 0, unassigned: 0, recheck: 0, split: 0, deleted: 0, changed: 0, textsToWrite: 0, breaks: 0 };
  for (const info of infos) {
    if (info.paragraph.order_break) counts.breaks += 1;
    const state = states.get(info.paragraph.id);
    if (state === undefined || state.state === "empty" || state.hidden) continue;
    for (const filter of STATE_FILTERS) if (filter !== "breaks" && matchesStateFilter(state, filter)) counts[filter] += 1;
  }
  return counts;
}

/** F로 고른 줄의 글(P7) - 마지막으로 고른 Tree의 문단이다: To-be 문단이 있으면 그 제목(없으면 라벨), 아니면 As-is 커서 문단의 제목(없으면 라벨). 고른 문단이 없으면 null */
export function readFindRowSeed(tobe: ParagraphInfo | undefined, asis: ParagraphInfo | undefined): string | null {
  const info = tobe ?? asis;
  return info === undefined ? null : pickSearchSeed(info.paragraph.title, info.paragraph.label);
}

/** F로 고른 As-is 내용 줄의 글 - 줄을 여럿 골랐으면 초점이 있는 줄(없거나 고른 줄이 아니면 처음 고른 줄) 하나. 번호만 빼고 긴 글도 자르지 않는다(사용자 2026-12-11). 고른 줄이 없거나 글이 비면 null */
export function readFindLineSeed(info: ParagraphInfo | undefined, lineIds: readonly number[], focusedLineId: number | null): string | null {
  if (info === undefined || lineIds.length === 0) return null;
  const id = focusedLineId !== null && lineIds.includes(focusedLineId) ? focusedLineId : lineIds[0];
  const line = info.lines.find((candidate) => candidate.id === id);
  if (line === undefined) return null;
  const seed = pickSearchSeed(line.text, line.number ?? "");
  return seed === "" ? null : seed;
}

// --- 고름 ---

/**
 * 한쪽 Tree의 고름(두 Tree 같은 꼴) - 문단과 그 안의 줄을 섞어 고를 수 있고, 줄은 여러 문단에 걸쳐도 된다(사용자 결정 2026-12-29).
 * 문단과 그 문단의 줄을 함께 골랐으면 둘 다 보낸다 - 문단 매핑은 나머지 줄의 것이다(서버 규칙)
 */
export interface PickState {
  /** 지금 문단(커서) - Send 탭이 이 문단을 보인다. 줄을 눌렀으면 그 줄의 문단 */
  cursor: number | null;
  /** 범위의 한쪽 끝 - Shift로 넓힐 때 여기서부터(줄이면 lineAnchor가 그 줄) */
  anchor: number | null;
  /** 고름이 닿은 문단들(커서 포함, 목록 차례) - 문단째 골랐거나 그 안의 줄을 골랐다 */
  paragraphs: readonly number[];
  /** 그 가운데 문단째(제목) 고른 것 */
  titles: readonly number[];
  /** 고른 줄들(목록 차례, 여러 문단의 것일 수 있다) */
  lines: readonly number[];
  lineAnchor: number | null;
}

export const EMPTY_PICK: PickState = { cursor: null, anchor: null, paragraphs: [], titles: [], lines: [], lineAnchor: null };

/** 누를 수 있는 줄 하나 - 문단 행(lineId null) 또는 그 문단에서 고를 수 있는 줄. 차례는 Tree에 그린 차례다(listPickRows) */
export interface PickRow {
  paragraphId: number;
  lineId: number | null;
  /** 그림(캡션 · 표 자리)의 열쇠 - 다른 것과 함께 고르지 않는다(사용자 결정 2026-12-29: 그림은 하나씩). 아니면 null */
  figureKey: string | null;
  /** 표 상자의 열쇠 - 행은 보통 줄처럼 섞이고(사용자 결정 2026-12-30), 표 전체를 고른 채 더하면 행으로 바뀐 것을 알리려고 본다. 아니면 null */
  tableKey: string | null;
  /** 지금 펼쳐져 보이는가 - Shift 범위는 보이는 줄만 담는다 */
  isShown: boolean;
}

/** 알릴 것 - alone 그림은 따로만 골라 고름이 그대로다, table 표 전체도 따로만(표 머리), skipped 범위 안의 그림을 빼고 골랐다, rows 표 전체가 행들로 바뀌었다 */
export type PickNote = "alone" | "table" | "skipped" | "rows";

/** 누른 뒤의 고름 */
export interface PickChange {
  pick: PickState;
  note: PickNote | null;
  /** 고르지 못한 줄 - 눌렀거나 범위에서 빠진 그림. 화면이 그 자리를 짚는다 */
  refused?: readonly number[];
}

type LineOwner = (lineId: number) => number | undefined;

function pickRange(order: readonly number[], from: number, to: number): number[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return b < 0 ? [] : [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** 문단 하나만 고른다 */
export function pickParagraph(paragraphId: number): PickState {
  return { cursor: paragraphId, anchor: paragraphId, paragraphs: [paragraphId], titles: [paragraphId], lines: [], lineAnchor: null };
}

/** 한 문단의 줄만 고른다 - 줄 하나, 또는 표 머리로 고른 그 표의 줄 전부 */
export function pickLines(paragraphId: number, lineIds: readonly number[]): PickState {
  if (lineIds.length === 0) return pickParagraph(paragraphId);
  return { cursor: paragraphId, anchor: paragraphId, paragraphs: [paragraphId], titles: [], lines: [...lineIds], lineAnchor: lineIds[0] };
}

/** 줄 고름만 비운다 - 문단째 고른 것이 없으면 커서 문단이 남는다(조작 뒤 줄 id가 사라졌을 때) */
export function dropPickedLines(pick: PickState): PickState {
  if (pick.lines.length === 0) return pick;
  if (pick.titles.length === 0) return pick.cursor === null ? EMPTY_PICK : pickParagraph(pick.cursor);
  const cursor = pick.cursor !== null && pick.titles.includes(pick.cursor) ? pick.cursor : pick.titles[pick.titles.length - 1];
  return { cursor, anchor: cursor, paragraphs: pick.titles, titles: pick.titles, lines: [], lineAnchor: null };
}

/** 화면을 열 때의 고름과 굴릴 자리 */
export interface StartView {
  pick: PickState;
  scrollTo: ScrollTarget | null;
  /** 오른쪽 나무가 처음부터 그 머리까지 그려 둘 To-be 문서(`?doc=`이 To-be 문서일 때) */
  tobeDocumentId: number | null;
  /** To-be Tree에서 고른 채 펼쳐 보일 문단(As-is가 없는 Excel 행에서 온 것) */
  tobeParagraphId: number | null;
}

const NO_START: StartView = { pick: EMPTY_PICK, scrollTo: null, tobeDocumentId: null, tobeParagraphId: null };

function readIdParam(param: string | null): number | null {
  return param !== null && /^\d+$/.test(param) ? Number(param) : null;
}

/**
 * 주소로 여는 자리 - `?paragraph=<id>`(내보내기 화면 남은 일의 Go)는 그 As-is 문단을 고르고, `?doc=<id>`(Documents 행)는 As-is 문서면 그 첫 문단을 고르고
 * 문서 머리를 왼쪽 칸 위로, To-be 문서면 고름은 비운 채 오른쪽 나무의 그 문서 머리를 칸 위로 굴린다. `?tobe=<id>`(As-is가 "-"인 Excel 행)는 그 To-be 문단이다.
 * 여럿이 오면 `?paragraph=`, `?doc=`, `?tobe=` 차례다.
 * 이 화면에 없는 문단 · 문서이거나 꼴이 틀리면 그 값은 없는 것으로 본다
 */
export function readStartView(params: { paragraph: string | null; doc: string | null; tobe: string | null }, asis: readonly SideDocument[], tobe: readonly SideDocument[]): StartView {
  const paragraphId = readIdParam(params.paragraph);
  if (paragraphId !== null && asis.some((document) => document.paragraphs.some((paragraph) => paragraph.id === paragraphId))) {
    return { pick: pickParagraph(paragraphId), scrollTo: { selector: `[data-testid="assign-para-${paragraphId}"]`, block: "nearest" }, tobeDocumentId: null, tobeParagraphId: null };
  }
  const documentId = readIdParam(params.doc);
  const first = asis.find((document) => document.id === documentId)?.paragraphs.find((paragraph) => !paragraph.hidden);
  if (first !== undefined) return { pick: pickParagraph(first.id), scrollTo: { selector: `[data-testid="assign-doc-${documentId}"]`, block: "start" }, tobeDocumentId: null, tobeParagraphId: null };
  if (tobe.some((document) => document.id === documentId)) {
    return { pick: EMPTY_PICK, scrollTo: { selector: `[data-testid="assign-doc-${documentId}"]`, block: "start" }, tobeDocumentId: documentId, tobeParagraphId: null };
  }
  const tobeParagraphId = readIdParam(params.tobe);
  if (tobeParagraphId === null || !tobe.some((document) => document.paragraphs.some((paragraph) => paragraph.id === tobeParagraphId))) return NO_START;
  return { ...NO_START, tobeParagraphId };
}

/** 커서를 delta만큼 옮긴다(J/K) - 목록 끝에서는 멈춘다. 커서가 없으면 첫 문단 */
export function moveCursor(pick: PickState, order: readonly number[], delta: number): PickState {
  if (order.length === 0) return EMPTY_PICK;
  const at = pick.cursor === null ? -1 : order.indexOf(pick.cursor);
  const next = at < 0 ? 0 : Math.min(order.length - 1, Math.max(0, at + delta));
  return pickParagraph(order[next]);
}

/** 범위를 delta만큼 넓히거나 줄인다(Shift+J/K) - 닻은 그대로, 커서만 옮긴다 */
export function extendPick(pick: PickState, order: readonly number[], delta: number): PickState {
  if (pick.cursor === null || pick.anchor === null) return moveCursor(pick, order, delta);
  const at = order.indexOf(pick.cursor);
  if (at < 0) return moveCursor(pick, order, delta);
  const cursor = order[Math.min(order.length - 1, Math.max(0, at + delta))];
  const range = pickRange(order, pick.anchor, cursor);
  return { cursor, anchor: pick.anchor, paragraphs: range, titles: range, lines: [], lineAnchor: null };
}

export interface ClickMods {
  shift: boolean;
  ctrl: boolean;
  /** 몇 번째 누르기인가(event.detail - 두 번 누르기의 둘째는 2). 없으면 1 */
  count?: number;
}

/** 문단 안 줄 누르기가 할 일 - pick은 그 줄을 따로 고르고(clickLine), arm은 문단을 고른 채 그 줄을 겨눈다 */
export type LineClick = "pick" | "arm";

/**
 * 문단 안 줄을 눌렀다(사용자 요청 2026-12-07) - 줄은 두 번 눌러야 따로 고른다: 첫 누르기는 문단을 고르고 그 줄을 겨누고(arm), 겨눈 줄을 한 번 더 누르면 그 줄만(pick).
 * 이미 고른 줄 · Shift · Ctrl은 바로 줄이다(줄을 고르는 중이다). 그 문단에서 줄을 고른 동안(하위 문단 모드 - inLineMode)은 같은 문단의 다른 줄도
 * 한 번 누르기로 옮겨 간다(사용자 요청 2026-12-08). 다른 문단의 줄은 다시 두 번이다
 */
export function readLineClick(armedLineId: number | null, lineId: number, isPicked: boolean, mods: ClickMods, inLineMode = false): LineClick {
  if (mods.shift || mods.ctrl || isPicked || inLineMode || armedLineId === lineId) return "pick";
  return "arm";
}

/** 줄을 겨눴다 - 그 문단 하나만 고른다(이미 그렇다면 같은 값) */
export function armLineParagraph(pick: PickState, paragraphId: number): PickState {
  const isSame = pick.cursor === paragraphId && pick.paragraphs.length === 1 && pick.lines.length === 0;
  return isSame ? pick : pickParagraph(paragraphId);
}

/** 고른 문단을 그냥 다시 눌렀다 - 줄 펼침을 여닫는다(사용자 요청 2026-12-07). 줄 고르기 · 여럿 고르기 중에는 아니다(그 누르기는 문단 하나로 고른다) */
export function isParagraphReclick(pick: PickState, paragraphId: number, mods: ClickMods): boolean {
  return !mods.shift && !mods.ctrl && pick.cursor === paragraphId && pick.paragraphs.length === 1 && pick.lines.length === 0;
}

/**
 * Tree에서 누를 수 있는 줄들 - 목록 차례의 문단마다 문단 행과 그 안에서 고를 수 있는 줄. 그려지지 않은 줄(접힌 문단 · 찾기로 접힌 줄 · "+ n more")도 담되 isShown이 거짓이다(고름의 차례만 정한다). readShown은 shown-lines.readShownLineIds.
 * 표 상자로 그린 표의 줄은 그 상자, 그림 · 캡션 · 표 자리 줄은 그 줄이 열쇠다 - 문단 뼈대인 표(WI 틀 등)의 줄은 보통 줄이다
 */
export function listPickRows(order: readonly number[], index: ParagraphIndex, readShown: (info: ParagraphInfo) => ReadonlySet<number>): PickRow[] {
  const rows: PickRow[] = [];
  for (const paragraphId of order) {
    rows.push({ paragraphId, lineId: null, figureKey: null, tableKey: null, isShown: true });
    const info = index.get(paragraphId);
    if (info === undefined) continue;
    const pickable = new Set(listPickableLines(info));
    const shown = readShown(info);
    for (const line of info.lines) {
      if (!pickable.has(line.id)) continue;
      const key = readObjectKey(info, line);
      const isTable = readTableBox(info.document, line) !== null;
      rows.push({ paragraphId, lineId: line.id, figureKey: isTable ? null : key, tableKey: isTable ? key : null, isShown: shown.has(line.id) });
    }
  }
  return rows;
}

/** 표 상자 · 그림의 열쇠 - 보통 줄이면 null. 문단 뼈대인 표(WI 틀 등)의 칸에 든 그림도 그림이다 */
export function readObjectKey(info: ParagraphInfo, line: ParagraphLine): string | null {
  const box = readTableBox(info.document, line);
  if (box !== null) return `table:${info.document.id}:${box}`;
  return line.object == null ? null : `object:${line.id}`;
}

/**
 * 고른 줄들이 표 하나 전체이거나 그림 하나인가 - 보낼 때 오브젝트 하나로 센다(짝 창을 거치지 않고 이름 창으로). 표의 행 일부는 보통 줄이고, 첫 행이 문단 제목인 표도
 * 그 행을 고를 수 없어 일부다. 거르기일 뿐 판정은 서버 게이트가 한다(paragraph_edit.read_object_pick) - 오브젝트가 아니라고 답하면 짝 창으로 돌아간다
 */
export function isWholeObjectPick(pick: PickState, index: ParagraphIndex): boolean {
  const info = pick.titles.length > 0 || pick.paragraphs.length !== 1 ? undefined : index.get(pick.paragraphs[0]);
  if (info === undefined || pick.lines.length === 0) return false;
  const first = info.lines.find((line) => line.id === pick.lines[0]);
  const key = first === undefined ? null : readObjectKey(info, first);
  if (key === null) return false;
  const picked = new Set(pick.lines);
  return info.lines.every((line) => line.hidden || !isPickableLine(line) || (readObjectKey(info, line) === key) === picked.has(line.id));
}

function isRowPicked(pick: PickState, row: PickRow): boolean {
  return row.lineId === null ? pick.titles.includes(row.paragraphId) : pick.lines.includes(row.lineId);
}

/** 고른 줄들로 고름을 짓는다 - rows는 목록 차례 */
function buildPick(rows: readonly PickRow[], cursor: number, anchor: PickRow): PickState {
  const lines = rows.flatMap((row) => (row.lineId === null ? [] : [row.lineId]));
  return {
    cursor,
    anchor: anchor.paragraphId,
    paragraphs: [...new Set(rows.map((row) => row.paragraphId))],
    titles: rows.flatMap((row) => (row.lineId === null ? [row.paragraphId] : [])),
    lines,
    lineAnchor: anchor.lineId,
  };
}

/**
 * 문단 행이나 줄을 눌렀다(두 Tree 같은 규칙) - 그냥이면 그것만, Ctrl이면 하나를 더하거나 빼고, Shift면 닻부터 누른 곳까지 보이는 것.
 * Shift의 두 끝이 모두 문단이면 문단만, 한쪽이라도 줄이면 그 사이의 문단과 줄을 함께 고른다. 표의 행은 보통 줄이고(사용자 결정 2026-12-30), 그림은 다른 것과 섞지 않는다.
 * 표 전체를 고른 채 다른 것을 더하면 그 표는 행으로 간다 - 막지 않고 알린다(rows)
 */
export function pressRow(pick: PickState, rows: readonly PickRow[], paragraphId: number, lineId: number | null, mods: ClickMods): PickChange {
  const plain: PickChange = { pick: lineId === null ? pickParagraph(paragraphId) : pickLines(paragraphId, [lineId]), note: null };
  const at = rows.findIndex((row) => row.paragraphId === paragraphId && row.lineId === lineId);
  if (at < 0 || pick.cursor === null || (!mods.shift && !mods.ctrl)) return plain;
  const target = rows[at];
  if (mods.shift) {
    const from = rows.findIndex((row) => row.paragraphId === pick.anchor && row.lineId === pick.lineAnchor);
    if (from < 0) return plain;
    const anchor = rows[from];
    if (anchor.figureKey !== target.figureKey) return refuse(pick, target);
    const isTitlesOnly = anchor.lineId === null && target.lineId === null;
    const between = rows.slice(Math.min(from, at), Math.max(from, at) + 1).filter((row) => row === anchor || row === target || (row.isShown && (row.lineId === null || !isTitlesOnly)));
    const range = between.filter((row) => row.figureKey === anchor.figureKey);
    const left = anchor.figureKey === null ? between.flatMap((row) => (row.figureKey === null || row.lineId === null ? [] : [row.lineId])) : [];
    const next = buildPick(range, paragraphId, anchor);
    if (left.length > 0) return { pick: next, note: "skipped", refused: left };
    return { pick: next, note: isTableOpened(rows, pick, range) ? "rows" : null };
  }
  const held = rows.filter((row) => isRowPicked(pick, row));
  if (held.includes(target)) {
    const left = held.filter((row) => row !== target);
    if (left.length === 0) return { pick: EMPTY_PICK, note: null };
    const cursor = left.some((row) => row.paragraphId === pick.cursor) ? pick.cursor : left[left.length - 1].paragraphId;
    return { pick: buildPick(left, cursor, target), note: null };
  }
  if (held.some((row) => row.figureKey !== target.figureKey)) return refuse(pick, target);
  const all = rows.filter((row) => row === target || isRowPicked(pick, row));
  return { pick: buildPick(all, paragraphId, target), note: isTableOpened(rows, pick, all) ? "rows" : null };
}

function refuse(pick: PickState, target: PickRow): PickChange {
  return { pick, note: "alone", refused: target.lineId === null ? [] : [target.lineId] };
}

/** 표 하나 전체를 골랐던 것이 다른 것과 함께 골라졌다 - 이제 표 하나가 아니라 행들로 간다 */
function isTableOpened(rows: readonly PickRow[], before: PickState, after: readonly PickRow[]): boolean {
  const held = rows.filter((row) => isRowPicked(before, row));
  const key = held[0]?.tableKey ?? null;
  if (key === null || held.length < 2 || held.length !== rows.filter((row) => row.tableKey === key).length || held.some((row) => row.tableKey !== key)) return false;
  return held.every((row) => after.includes(row)) && after.length > held.length;
}

/** 표 상자 머리를 눌렀다 - 표 전체는 하나씩이다(사용자 결정 2026-12-30). 그냥이면 그 표만, Shift · Ctrl로 다른 것에 더하려 하면 고름을 두고 알린다(행을 고르면 섞인다) */
export function pressTableHead(pick: PickState, paragraphId: number, lineIds: readonly number[], mods: ClickMods): PickChange {
  const isAdding = (mods.shift || mods.ctrl) && (pick.titles.length > 0 || pick.lines.some((id) => !lineIds.includes(id)));
  return isAdding ? { pick, note: "table", refused: [] } : { pick: pickLines(paragraphId, lineIds), note: null };
}

/**
 * 고른 줄 범위를 delta만큼 넓히거나 줄인다(To-be 줄의 Shift+J/K - 문단 메뉴의 대상만 정하고 보낼 곳은 바꾸지 않는다). 닻 줄은 그대로,
 * 움직이는 끝은 닻의 반대쪽 끝이다. 그 문단의 고를 줄 차례(lineOrder) 밖으로는 가지 않는다. 고른 줄이 없으면 그대로
 */
export function extendLines(pick: PickState, lineOrder: readonly number[], delta: number): PickState {
  if (pick.anchor === null || pick.lineAnchor === null || pick.lines.length === 0) return pick;
  const anchorAt = lineOrder.indexOf(pick.lineAnchor);
  if (anchorAt < 0) return pick;
  const picked = lineOrder.filter((id) => pick.lines.includes(id)); // 여러 문단에 걸친 고름이면 닻의 문단 안 줄로 좁힌다
  const firstAt = lineOrder.indexOf(picked[0]);
  const lastAt = lineOrder.indexOf(picked[picked.length - 1]);
  const endAt = firstAt < anchorAt ? firstAt : lastAt;
  const next = lineOrder[Math.min(lineOrder.length - 1, Math.max(0, endAt + delta))];
  return { ...pickLines(pick.anchor, pickRange(lineOrder, pick.lineAnchor, next)), lineAnchor: pick.lineAnchor };
}

/**
 * 지금 고름이 보내는(받는) 것 - 목록 차례로 문단은 문단, 고른 줄은 줄. 문단과 그 문단의 줄을 함께 골랐으면 문단이 먼저다.
 * 고른 줄 가운데 보낼 수 있는 줄(내용 줄)만 - 그림 · 캡션 줄은 고를 수 있어도(Shift+N 오브젝트 만들기) 진행 수 · 상태 · Excel이 세지 않는 줄이다(L-objline)
 */
export function listPickSources(pick: PickState, readOwner: LineOwner, canSendLine: (lineId: number) => boolean = () => true): (SourceRef & { kind: "paragraph" | "line" })[] {
  const lines = pick.lines.filter(canSendLine).map((id) => ({ kind: "line" as const, id }));
  if (pick.titles.length === 0) return lines;
  const byOwner = new Map<number | undefined, typeof lines>();
  for (const line of lines) {
    const owner = readOwner(line.id);
    const list = byOwner.get(owner);
    if (list === undefined) byOwner.set(owner, [line]);
    else list.push(line);
  }
  const titles = new Set(pick.titles);
  return pick.paragraphs.flatMap((id) => [...(titles.has(id) ? [{ kind: "paragraph" as const, id }] : []), ...(byOwner.get(id) ?? [])]);
}

/** 고른 줄을 문단마다 - Tree의 행은 제 문단의 것만 받는다 */
export function groupPickedLines(lines: readonly number[], readOwner: LineOwner): ReadonlyMap<number, readonly number[]> {
  const groups = new Map<number, number[]>();
  for (const id of lines) {
    const owner = readOwner(id);
    if (owner === undefined) continue;
    const list = groups.get(owner);
    if (list === undefined) groups.set(owner, [id]);
    else list.push(id);
  }
  return groups;
}

/**
 * 원본 보기(Original)가 보일 문서와 칠할 줄들 - 문서는 커서 문단의 것이다. 문단째 고른 것은 그 줄 전부, 줄을 고른 문단은 그 줄들
 * (커서 문단이 맨 앞 - 원본은 그 첫 줄의 자리로 간다). 다른 문서의 문단은 뺀다. 커서가 없으면 null
 */
export function readOriginalPick(pick: PickState, index: ParagraphIndex): { document: SideDocument; lineIds: number[] } | null {
  const head = pick.cursor === null ? undefined : index.get(pick.cursor);
  if (head === undefined) return null;
  const titles = new Set(pick.titles);
  const picked = new Set(pick.lines);
  const others = pick.paragraphs.flatMap((id) => {
    const info = id === head.paragraph.id ? undefined : index.get(id);
    return info !== undefined && info.document.id === head.document.id ? [info] : [];
  });
  const listLines = (info: ParagraphInfo) => info.lines.filter((line) => titles.has(info.paragraph.id) || picked.has(line.id)).map((line) => line.id);
  return { document: head.document, lineIds: [head, ...others].flatMap(listLines) };
}

/** 거름이 바뀌어 목록에서 사라진 문단과 그 문단의 줄을 고름에서 뺀다 - 커서가 사라졌으면 고름을 비운다 */
export function keepVisiblePick(pick: PickState, order: readonly number[], readOwner: LineOwner): PickState {
  if (pick.cursor === null) return pick;
  const visible = new Set(order);
  if (!visible.has(pick.cursor)) return EMPTY_PICK;
  if (pick.paragraphs.every((id) => visible.has(id))) return pick;
  const isAnchorShown = pick.anchor !== null && visible.has(pick.anchor);
  return {
    cursor: pick.cursor,
    anchor: isAnchorShown ? pick.anchor : pick.cursor,
    paragraphs: pick.paragraphs.filter((id) => visible.has(id)),
    titles: pick.titles.filter((id) => visible.has(id)),
    lines: pick.lines.filter((id) => visible.has(readOwner(id) ?? -1)),
    lineAnchor: isAnchorShown ? pick.lineAnchor : null,
  };
}

/** 보이는 To-be 고름 - 찾기가 숨겼으면(pickedTargetId null) 없는 것, 아니면 커서 문단과 보이는 나머지(접힘 · 거름으로 안 보이는 것은 뺀다) */
export function readShownTargets(pick: PickState, pickedTargetId: number | null, order: readonly number[], readOwner: LineOwner): PickState {
  if (pickedTargetId === null) return EMPTY_PICK;
  return keepVisiblePick(pick, [...order, pickedTargetId], readOwner);
}

/**
 * 다음 미배정 문단(N9-R11) - 목록 차례로 from 다음부터(같은 문서 안, 끝이면 다음 문서), 끝에서 돌아오지 않는다.
 * 마지막으로 받은 상태로 고르고, 방금 보낸 것(skip - 응답이 아직 오지 않았다)은 건너뛴다.
 * order가 거른 차례면 from이 그 안에 없을 수 있다(Unassigned 거름에서 보낸 문단은 응답이 오면 거름을 벗어난다) - 그때는 전체 차례 allOrder에서 from 뒤에 오는
 * 첫 문단부터 찾는다. 맨 위부터 다시 찾으면 커서와 화면이 문서 위로 되돌아간다(사용자 보고 2026-12-14)
 */
export function findNextUnassigned(
  order: readonly number[],
  states: ReadonlyMap<number, ParagraphState>,
  from: number | null,
  skip: ReadonlySet<number>,
  allOrder: readonly number[] = order,
): number | null {
  for (let index = findStartAfter(order, from, allOrder); index < order.length; index += 1) {
    const id = order[index];
    const state = states.get(id);
    if (!skip.has(id) && state?.state === "unassigned" && !state.hidden) return id;
  }
  return null;
}

/** order에서 from 다음 자리 - from이 order에 없으면 allOrder 차례로 from보다 뒤인 첫 자리(없으면 order 끝), allOrder에도 없으면(지워진 문단) 처음 */
function findStartAfter(order: readonly number[], from: number | null, allOrder: readonly number[]): number {
  if (from === null) return 0;
  const at = order.indexOf(from);
  if (at !== -1) return at + 1;
  const place = new Map(allOrder.map((id, index) => [id, index]));
  const fromPlace = place.get(from);
  if (fromPlace === undefined) return 0;
  const after = order.findIndex((id) => (place.get(id) ?? -1) > fromPlace);
  return after === -1 ? order.length : after;
}

// --- 칩 ---

export type ChipTone = "unassigned" | "node" | "deleted" | "split" | "partial" | "empty" | "noSummary" | "noJustification" | "targetRemoved" | "recheck";

/**
 * 칩이 여럿인 줄은 이 차례의 첫 칩 하나와 +n(D8) - 고장 › 상태 › 할 일(사용자 결정 2026-12-11): Target removed › 보낸 곳 · Split · Partial · Deleted · N/A ›
 * No change summary · No justification. 할 일은 보통 상태 칩 안의 주황 점이고(Chip.todos), 상태 칩이 없을 때만 칩으로 남는다.
 * 고장 자리에는 Recheck(파일이 바뀐 문단 - ParagraphState.recheck)도 선다.
 * Target removed는 서버가 보낸 ParagraphState.target_removed(U10 · D25) - 값이 없으면 그리지 않는다. Unassigned는 줄에 그리지 않는다(D7, 남은 수는 문서 머리)
 */
export const CHIP_ORDER: Readonly<Record<ChipTone, number>> = { targetRemoved: 0, recheck: 0, split: 1, partial: 1, node: 1, deleted: 1, empty: 1, noSummary: 2, noJustification: 2, unassigned: 3 };

/** 칩을 D8 차례로 - 같은 차례끼리는 받은 차례 그대로 */
export function sortChips(chips: readonly Chip[]): Chip[] {
  return [...chips].sort((a, b) => CHIP_ORDER[a.tone] - CHIP_ORDER[b.tone]);
}

export interface Chip {
  tone: ChipTone;
  /** 보낸 곳(To-be 문단) 칩의 글(`Chapter 2 › 2.1` · `2.1`) - 칩 tone "node"는 To-be 문단 대상이다 */
  label: string;
  /** 대상이 더 있으면 그 수(`+1`) */
  more: number;
  /** 위에서 물려받았으면 어디서(흐린 칩) */
  inherited: "document" | "paragraph" | null;
  /** 보냈지만 아직 응답이 오지 않았다 */
  isPending: boolean;
  /** Target removed 칩만: 어느 문서를 언제 누가 지웠나(서버 값 그대로 - 툴팁이 읽는다) */
  removal?: TargetRemoved;
  /** Recheck 칩만: 어느 문서의 파일이 언제 누가 바꿨나(서버 값) */
  recheck?: Pick<Recheck, "document_name" | "at" | "actor">;
  /** 보낸 행에 아직 빈 칸(Change summary · Justification) - 칩 따로가 아니라 이 칩 안의 주황 점 하나(사용자 결정 2026-12-11). 없으면 빈 칸 없음 */
  todos?: readonly TodoTone[];
}

/** 칩 안 점으로 알리는 할 일 - 서버가 바뀐 행으로 본 카드의 빈 칸(no_change_summary · no_justification) */
export type TodoTone = "noSummary" | "noJustification";

const NO_CHIP: Omit<Chip, "tone"> = { label: "", more: 0, inherited: null, isPending: false };

interface TargetText {
  tone: ChipTone;
  label: string;
  more: number;
}

interface TargetLike {
  kind: TargetKind;
  paragraph_id?: number | null;
  id?: number;
  line_id?: number | null;
}

/** 줄 대상 칩에서 표지 없는 줄의 글 길이(자) - 늘리면 칩이 넓어진다 */
const LINE_TEXT_MAX = 12;

/** 대상의 To-be 줄 - 서버 풀이(line_id)와 보낸 대상(TargetInput id)이 다른 칸 이름을 쓴다 */
function readTargetLine(target: TargetLike): number | null {
  if (target.kind !== "line") return null;
  return target.line_id ?? target.id ?? null;
}

/** 대상의 To-be 문단 - 줄 대상은 서버가 채운 그 줄의 문단, 보낸 대상(TargetInput)이면 색인에서 그 줄의 문단 */
export function readTargetParagraph(target: TargetLike, index: ParagraphIndex): number | null {
  if (target.kind === "paragraph") return target.paragraph_id ?? target.id ?? null;
  if (target.kind !== "line") return null;
  if (target.paragraph_id != null) return target.paragraph_id;
  const lineId = readTargetLine(target);
  return lineId === null ? null : (findLineOwner(index, lineId)?.info.paragraph.id ?? null);
}

/** 글 없는 줄(그림 · 표 자리 - 고를 수 있는 오브젝트 시작 줄)의 대상 글. 캡션 · 오브젝트 이름과 같은 영어 낱말(Excel Step No.의 `Table 1`) */
const LINE_KIND_WORDS: Partial<Record<ParagraphLine["kind"], string>> = { figure: "Figure", table: "Table" };

/** 줄 대상의 글(`2.1 · 1)` · `2.1 · 1), 2)`) - 줄마다 서버 표지(marker), 없으면 줄 글 앞 12자 + …, 글도 없으면 줄 종류(`2.1 · Figure`, 줄 단위 매핑 설계 §5.7) */
export function formatLineTargetLabel(paragraphLabel: string, lines: readonly Pick<ParagraphLine, "marker" | "text" | "kind">[]): string {
  const marks = lines.map((line) => line.marker || (line.text.length > LINE_TEXT_MAX ? `${line.text.slice(0, LINE_TEXT_MAX)}…` : line.text) || (LINE_KIND_WORDS[line.kind] ?? "…"));
  return `${paragraphLabel} · ${marks.join(", ")}`;
}

/**
 * 대상 목록 → 칩의 색과 글 - 하나면 긴 라벨(`Chapter 2 › 2.1`), 여럿이면 첫 대상의 짧은 라벨과 나머지 수(`2.1 +1`).
 * 같은 문단의 줄 대상들은 한 덩어리(`2.1 · 1), 2)`), 다른 문단 · 문단째 대상은 나머지 수에 든다
 */
export function describeTargets(targets: readonly TargetLike[], index: ParagraphIndex): TargetText {
  const first = targets[0];
  if (first === undefined) return { tone: "unassigned", label: "", more: 0 };
  const groups: { paragraphId: number; lines: number[] }[] = [];
  const byKey = new Map<string, { paragraphId: number; lines: number[] }>();
  for (const target of targets) {
    const paragraphId = readTargetParagraph(target, index);
    if (paragraphId === null) continue;
    const lineId = readTargetLine(target);
    const key = `${lineId === null ? "p" : "l"}${paragraphId}`;
    let group = byKey.get(key);
    if (group === undefined) {
      group = { paragraphId, lines: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    if (lineId !== null) group.lines.push(lineId);
  }
  const head = groups[0];
  if (head === undefined) return { tone: "deleted", label: "", more: 0 };
  const more = groups.length - 1;
  const short = index.get(head.paragraphId)?.paragraph;
  const base = more > 0 ? (short === undefined ? `#${head.paragraphId}` : short.label || short.title) : formatParagraphLabel(head.paragraphId, index);
  if (head.lines.length === 0) return { tone: "node", label: base, more };
  const lines = head.lines.map((lineId) => findLineOwner(index, lineId)?.line ?? { marker: "", text: `#${lineId}`, kind: "sentence" as const });
  return { tone: "node", label: formatLineTargetLabel(base, lines), more };
}

/** 보낼 To-be 대상 - To-be 줄을 골라 두었으면 그 줄들(줄 대상), 아니면 문단 하나(줄 단위 매핑 설계 L-click) */
export function buildSendTargets(paragraphId: number, lineIds: readonly number[]): TargetInput[] {
  return lineIds.length > 0 ? lineIds.map((id) => ({ kind: "line", id })) : [{ kind: "paragraph", id: paragraphId }];
}

/** 줄 칩의 짧은 글 - 전체 경로(`Chapter 5 › 5.1`)의 마지막 마디만(`5.1`). 전체 경로는 툴팁이 맡는다 */
export function shortenChipLabel(label: string): string {
  const at = label.lastIndexOf(" › ");
  return at < 0 ? label : label.slice(at + 3);
}

/** 물려받은 줄 칩의 툴팁 - 무엇을 따르는지와 전체 경로(`Follows the paragraph → Chapter 5 › 5.1`). 대상이 Deleted면 그 단어 */
export function formatFollowTip(chip: Chip, t: TFunc): string {
  const path = chip.label || t("assign.chip.deleted");
  return t(`assign.chip.follows.${chip.inherited === "document" ? "document" : "paragraph"}`, { path });
}

/** 응답 전에 화면이 먼저 보이는 것(K2) - 사람이 고른 대상 그대로 */
export interface PendingPick {
  mode: "set" | "add" | "clear";
  targets: readonly TargetInput[];
  /** Batch 줄 단위 보내기(split_target_ids) - 줄마다 다른 곳으로 가니 칩은 대상 목록이 아니라 Split이다(답이 온 뒤의 모양, v2.5.x 검토 N7) */
  isSplit?: boolean;
}

/**
 * 배정 풀기가 지울 것이 있는가 - 그 대상 자신의 행이 있거나 보내는 중이다. 물려받은 대상은 풀 것이 없다(서버 clear는 그 대상의 행만 지운다).
 * 메뉴 · 판단 단추 · U 글쇠가 같이 읽는다(사용자 요청 2026-12-10 - 효과 없는 항목은 꺼 둔다). via는 서버가 푼 값이다
 */
export function canClearSource(source: SourceRef, state: ParagraphState | undefined, documentTargets: readonly ResolvedTarget[] | undefined, pending: PendingPick | undefined): boolean {
  if (pending !== undefined) return pending.mode !== "clear";
  if (source.kind === "document") return (documentTargets ?? []).some((target) => target.via === "document");
  if (source.kind === "paragraph") return state !== undefined && hasOwnTargets(state.targets, "paragraph");
  return hasOwnTargets(readLineTargets(state, source.id), "line");
}

/** 그 대상 자신의 행에서 온 대상인가(물려받지 않았다) - 줄 칩의 "from paragraph"(readInherited)과 선의 시작 줄(link-lines.listSentOrigins)이 같은 읽기를 쓴다 */
export function hasOwnTargets(targets: readonly ResolvedTarget[], own: "paragraph" | "line"): boolean {
  return targets[0]?.via === own;
}

function readInherited(targets: readonly ResolvedTarget[], own: "paragraph" | "line"): "document" | "paragraph" | null {
  const via = targets[0]?.via;
  if (via === undefined || hasOwnTargets(targets, own)) return null;
  return via === "document" ? "document" : "paragraph";
}

function buildPendingChip(pending: PendingPick, known: readonly ResolvedTarget[], own: "paragraph" | "line", index: ParagraphIndex): Chip {
  // 지우기는 무엇을 물려받을지 서버만 안다 - 지금 칩을 흐리게 둔 채 응답을 기다린다
  if (pending.mode === "clear") return { ...NO_CHIP, ...describeTargets(known, index), inherited: readInherited(known, own), isPending: true };
  if (pending.isSplit === true) return { ...NO_CHIP, tone: "split", isPending: true };
  // 또 보내기는 이 대상 자신의 행 뒤에 붙는다 - 물려받은 것 위에 더하면 자기 행이 새로 생긴다
  const ownTargets = pending.mode === "add" ? known.filter((target) => target.via === own) : [];
  return { ...NO_CHIP, ...describeTargets([...ownTargets, ...pending.targets], index), isPending: true };
}

/** 문단 행의 상태 칩 - 서버가 보낸 상태와 대상을 그대로 그린다. pending이 있으면 사람이 고른 대상을 먼저 보인다 */
export function buildParagraphChip(state: ParagraphState | undefined, pending: PendingPick | undefined, index: ParagraphIndex): Chip {
  if (pending !== undefined) return buildPendingChip(pending, state?.targets ?? [], "paragraph", index);
  if (state === undefined || state.state === "unassigned") return { ...NO_CHIP, tone: "unassigned" };
  if (state.state === "empty" || state.state === "split" || state.state === "partial") return { ...NO_CHIP, tone: state.state };
  // assigned - 줄 자신의 행으로 모두 같은 곳에 갔으면 그 대상을 보인다
  const targets = state.line_targets === null ? state.targets : (Object.values(state.line_targets)[0] ?? []);
  return { ...NO_CHIP, ...describeTargets(targets, index), inherited: state.line_targets === null ? readInherited(targets, "paragraph") : null };
}

/** 그 문단 안 줄의 대상 - 서버가 줄마다 풀어 보냈으면 그것, 아니면 모든 내용 줄이 문단 머리와 같다(ParagraphState.line_targets의 뜻) */
export function readLineTargets(state: ParagraphState | undefined, lineId: number): readonly ResolvedTarget[] {
  if (state === undefined) return [];
  return state.line_targets === null ? state.targets : (state.line_targets[String(lineId)] ?? []);
}

/**
 * 문단 행의 칩들(D7 · D8 차례) - 서버가 보낸 Target removed 까닭(D25), 상태 칩(미배정이면 없음)과, 서버가 바뀐 행으로 본 그 문단의 행에
 * 빈 칸(todos - listParagraphTodos, 거름 No change summary · No justification과 같은 뜻)이 있으면 상태 칩 안의 주황 점. 상태 칩이 없을 때만 할 일을 칩으로.
 * 사람이 새로 보낸 것(set · add)은 응답 전에 먼저 보이니 까닭도 그동안 내린다 - 지우기는 서버 답을 기다린다
 */
export function buildParagraphChips(state: ParagraphState | undefined, pending: PendingPick | undefined, index: ParagraphIndex, todos: readonly TodoTone[]): Chip[] {
  const chips: Chip[] = [];
  const removal = state?.target_removed ?? null;
  if (removal !== null && (pending === undefined || pending.mode === "clear")) chips.push({ ...NO_CHIP, tone: "targetRemoved", removal });
  if (state?.recheck != null && (pending === undefined || pending.mode === "clear")) chips.push({ ...NO_CHIP, tone: "recheck", recheck: state.recheck });
  const main = buildParagraphChip(state, pending, index);
  if (main.tone !== "unassigned") chips.push(todos.length > 0 ? { ...main, todos } : main);
  else for (const tone of todos) chips.push({ ...NO_CHIP, tone });
  return sortChips(chips);
}

/** 카드 하나의 빈 칸(점) - 서버가 바뀐 행으로 본 그 문단 자신의 카드(editable)만, Change summary가 먼저. 문서째 물려받은 카드는 여기서 고치지 못해 없음 */
export function listCardTodos(card: RowCard): TodoTone[] {
  if (!card.editable) return [];
  const found: TodoTone[] = [];
  if (card.no_change_summary) found.push("noSummary");
  if (card.no_justification) found.push("noJustification");
  return found;
}

/** 문단마다 보낸 행의 빈 칸(점) - 그 문단 카드들의 listCardTodos를 합친 것(Change summary가 먼저). 빈 칸 없는 문단은 넣지 않는다 */
export function listParagraphTodos(paragraphs: Iterable<ParagraphState>): Map<number, readonly TodoTone[]> {
  const todos = new Map<number, readonly TodoTone[]>();
  for (const state of paragraphs) {
    const tones = new Set(state.cards.flatMap(listCardTodos));
    const found = (["noSummary", "noJustification"] as const).filter((tone) => tones.has(tone));
    if (found.length > 0) todos.set(state.id, found);
  }
  return todos;
}


/** 펼친 문단 안 줄의 칩 - 대상이 없으면 null(칩을 그리지 않는다) */
export function buildLineChip(state: ParagraphState | undefined, lineId: number, pending: PendingPick | undefined, index: ParagraphIndex): Chip | null {
  const targets = readLineTargets(state, lineId);
  if (pending !== undefined) return buildPendingChip(pending, targets, "line", index);
  if (targets.length === 0) return null;
  return { ...NO_CHIP, ...describeTargets(targets, index), inherited: readInherited(targets, "line") };
}

/** 문서 줄의 칩 - 문서째 보낸 대상이 있을 때만 */
export function buildDocumentChip(targets: readonly ResolvedTarget[] | undefined, pending: PendingPick | undefined, index: ParagraphIndex): Chip | null {
  if (pending !== undefined && pending.mode !== "clear") return { ...NO_CHIP, ...describeTargets(pending.targets, index), isPending: true };
  if (targets === undefined || targets.length === 0) return null;
  return { ...NO_CHIP, ...describeTargets(targets, index), isPending: pending !== undefined };
}

// --- 서버 풀이를 화면 상태로 ---

export interface MappingView {
  /** 이 값을 읽은(또는 쓴) 때의 묶음 revision - 매핑이 바뀌면 추천(앞 문단 가산)을 다시 묻는 열쇠 */
  revision: number;
  rows: ReadonlyMap<number, MappingRow>;
  /** As-is 대상(`paragraph:12`) → 그 대상 자신의 행(position 차례) */
  rowsBySource: ReadonlyMap<string, readonly MappingRow[]>;
  paragraphs: ReadonlyMap<number, ParagraphState>;
  /** As-is 문서 → 문서째 보낸 대상 */
  documents: ReadonlyMap<number, readonly ResolvedTarget[]>;
  coverage: CoverageView;
}

/** To-be 쪽의 채움(서버 coverage를 찾기 쉽게) */
export interface CoverageView {
  /** To-be 문서 → 받은 문단 / 셀 문단 */
  documents: ReadonlyMap<number, { received: number; total: number }>;
  /** To-be 문단 → 꼬리표 */
  marks: ReadonlyMap<number, ToBeOnlyMark>;
}

function indexCoverage(coverage: Coverage): CoverageView {
  return {
    documents: new Map(coverage.documents.map((document) => [document.document_id, { received: document.received, total: document.total }])),
    marks: new Map(coverage.marks.map((item) => [item.paragraph_id, item.mark])),
  };
}

export function getSourceKey(source: SourceRef): string {
  return `${source.kind}:${source.id}`;
}

function indexRows(rows: ReadonlyMap<number, MappingRow>): Map<string, MappingRow[]> {
  const bySource = new Map<string, MappingRow[]>();
  for (const row of rows.values()) {
    const key = `${row.source_kind}:${row.source_id}`;
    const list = bySource.get(key);
    if (list) list.push(row);
    else bySource.set(key, [row]);
  }
  for (const list of bySource.values()) list.sort((a, b) => a.position - b.position || a.id - b.id);
  return bySource;
}

function indexDocuments(documents: readonly DocumentTargets[], base?: ReadonlyMap<number, readonly ResolvedTarget[]>): Map<number, readonly ResolvedTarget[]> {
  const map = new Map(base);
  for (const document of documents) map.set(document.id, document.targets);
  return map;
}

export function buildMappingView(mappings: Mappings): MappingView {
  const rows = new Map(mappings.rows.map((row) => [row.id, row]));
  return { revision: mappings.revision, rows, rowsBySource: indexRows(rows), paragraphs: new Map(mappings.paragraphs.map((paragraph) => [paragraph.id, paragraph])), documents: indexDocuments(mappings.documents), coverage: indexCoverage(mappings.coverage) };
}

/** 쓰기 응답의 revision이 내가 아는 것보다 2 이상 앞서는가 - 내 쓰기는 한 번에 1만 올리므로, 그 사이에 남의 쓰기가 끼었다(화면이 모르는 변경이 있다) */
export function hasRevisionGap(known: number | null, next: number): boolean {
  return known !== null && next > known + 1;
}

/** 저장 · 되돌리기 응답을 넣는다 - 바뀐 행과, 서버가 다시 푼 문서 · 문단 · 바뀌지 않음만 바꾼다 */
export function applyMappingWrite(view: MappingView, write: MappingWrite): MappingView {
  const rows = new Map(view.rows);
  for (const id of write.rows_deleted) rows.delete(id);
  for (const row of write.rows_changed) rows.set(row.id, row);
  // 바뀌지 않은 행도 견줄 줄이 달라졌을 수 있다(같은 문단의 줄 하나를 다른 곳으로) - 서버가 다시 계산한 값으로
  for (const [key, unchanged] of Object.entries(write.unchanged ?? {})) {
    const row = rows.get(Number(key));
    if (row !== undefined && row.unchanged !== unchanged) rows.set(row.id, { ...row, unchanged });
  }
  const paragraphs = new Map(view.paragraphs);
  for (const paragraph of write.paragraphs) paragraphs.set(paragraph.id, paragraph);
  return { revision: write.revision, rows, rowsBySource: indexRows(rows), paragraphs, documents: indexDocuments(write.documents, view.documents), coverage: indexCoverage(write.coverage) };
}

/** 진행 수 - 서버가 보낸 상태를 센다(내용 줄이 없는 문단 · 숨은 문단은 빼고 - 서버 progress와 같은 셈) */
export function countProgress(states: Iterable<ParagraphState>): MappingProgress {
  const progress: MappingProgress = { paragraphs: 0, assigned: 0, split: 0, partial: 0, unassigned: 0 };
  for (const state of states) {
    if (state.state === "empty" || state.hidden) continue;
    progress.paragraphs += 1;
    progress[state.state] += 1;
  }
  return progress;
}

/** 문서마다 (배정 끝난 문단, 문단) 수 - 문서 줄의 진행 수 */
export function countDocumentProgress(states: Iterable<ParagraphState>): Map<number, { assigned: number; paragraphs: number }> {
  const counts = new Map<number, { assigned: number; paragraphs: number }>();
  for (const state of states) {
    if (state.state === "empty" || state.hidden) continue;
    const count = counts.get(state.document_id) ?? { assigned: 0, paragraphs: 0 };
    count.paragraphs += 1;
    if (state.state === "assigned") count.assigned += 1;
    counts.set(state.document_id, count);
  }
  return counts;
}

/** To-be 문단마다 그 문단으로 간 As-is 문단 수 - As-is 문단 하나는 To-be 문단마다 한 번만 센다(줄 여럿이 같은 곳으로 가도) */
export function countSourcesByTarget(states: Iterable<ParagraphState>): Map<number, number> {
  const counts = new Map<number, number>();
  for (const state of states) {
    if (state.state === "empty") continue;
    const lists = state.line_targets === null ? [state.targets] : Object.values(state.line_targets);
    const targetIds = new Set<number>();
    for (const targets of lists) for (const target of targets) if (target.paragraph_id !== null) targetIds.add(target.paragraph_id);
    for (const targetId of targetIds) counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
  }
  return counts;
}

// --- 보내기 ---

export type AssignCommand =
  /** sources는 누른 때의 대상 - 칩의 낙관 표시와 "방금 보낸 것 건너뛰기"가 읽는다 */
  | { type: "save"; ops: MappingOp[]; sources: readonly SourceRef[]; pick: PendingPick | null; isSheet?: true } // isSheet - 바닥 시트의 표에서 쓴 것
  /** 이 화면에서 마지막으로 한 쓰기를 되돌린다 - 매핑 저장이거나 문단 조작(lib/paragraph-model.ts peekUndo). expect가 있으면 그 칸이 아직 맨 위일 때만(알림의 Undo), onlySheet면 맨 위가 바닥 시트의 표에서 쓴 것일 때만(그 칸의 Ctrl+Z) */
  | { type: "undo"; expect?: UndoEntry; onlySheet?: true }
  /** Ctrl+Y의 자리 - 무엇을 다시 할지는 보낼 때 다시 하기 차례에서 고른다. 앞의 되돌리기 · 새 쓰기의 답이 그 차례를 바꾼 뒤에(검토 M1, 되돌리기와 같은 방식) */
  | { type: "redo" }
  /** 문단 조작 하나(두 쪽 같은 메뉴) - 같은 줄에 서서 차례대로 나간다(조작도 묶음 revision을 올린다). confirm은 지워질 매핑을 사람이 확인한 뒤 다시 보낸 것 */
  | { type: "paragraph_edit"; side: Side; input: ParagraphEditInput }
  /** Batch 탭의 후보를 한꺼번에(POST /exact-matches/send) - 저장 한 번이라 되돌리기도 한 번. 서버가 다시 판정해 그새 배정된 것은 건너뛴다 */
  | { type: "exact_send"; items: readonly ExactSendItem[]; params: BatchParams }
  /** Batch 탭 사유 갈래(2026-12-06 명세 §3) - 사유가 from과 같은 행 전부를 to로(POST /justifications/replace). 저장 한 번이라 Ctrl+Z도 한 번. 같은 글 판정은 서버 */
  | { type: "justification_replace"; from: string; to: string }
  /** 표 · 그림 게이트 보내기(POST /object-sends) - 이름 창 뒤 오브젝트 만들기 + save의 매핑을 한 쓰기로. 칩의 낙관 표시는 save 그대로 읽는다. Ctrl+Z 한 번 */
  | { type: "object_send"; objects: readonly ObjectSendItem[]; save: SaveCommand; picked: GatePicked };

/** 게이트를 물을 때 쪽마다 고른 줄 - 응답 뒤 고름이 그대로일 때만 새 오브젝트로 옮긴다(그새 다른 것을 골랐으면 두기) */
export interface GatePicked {
  asis: readonly number[];
  tobe: readonly number[];
}

export type SaveCommand = Extract<AssignCommand, { type: "save" }>;

/** 고름이 게이트를 물을 때 그대로인가 - 같은 줄들(차례는 보지 않는다) */
export function isSamePickedLines(lines: readonly number[], sent: readonly number[]): boolean {
  if (lines.length !== sent.length) return false;
  const wanted = new Set(sent);
  return lines.every((id) => wanted.has(id));
}

/** 보내기 명령을 게이트 보내기로 - 이름 창에서 Send를 누른 뒤(save는 buildSendCommand가 지은 그대로) */
export function buildObjectSendCommand(objects: readonly ObjectSendItem[], save: AssignCommand, picked: GatePicked): AssignCommand {
  if (save.type !== "save") throw new Error("object_send wraps a save command");
  return { type: "object_send", objects, save, picked };
}

/** Batch 후보 하나 - As-is 문단 → To-be 문단(줄 단위 후보면 split_target_ids가 목록의 갈 곳 차례, 여러 곳이면 place_ids가 모두 - 서버가 다시 판정한 것과 다르면 건너뛴다) */
export interface ExactSendItem {
  paragraph_id: number;
  target_paragraph_id: number;
  split_target_ids: readonly number[];
  place_ids: readonly number[];
  /** 줄로 좁힌 To-be 줄 모두(목록 갈 곳 차례의 line_ids를 이은 것) - 서버가 다시 판정한 줄과 다르면 건너뛴다 */
  line_target_ids: readonly number[];
}

export interface SendInput {
  sources: readonly SourceRef[];
  targets: readonly TargetInput[];
  /** set = 바꾸기, add = 또 보내기(1:다) */
  mode: "set" | "add";
  justificationExtra: string;
  /** 그 사유가 이 묶음에서 쓴 글을 골라 고친 것이면 고르기 전의 글 */
  justificationBase?: string;
  origin: MappingOrigin;
}

/** 보내기 한 번 → 저장 명령 하나(여럿을 골랐어도 요청 하나, 되돌리기 한 번) */
export function buildSendCommand({ sources, targets, mode, justificationExtra, justificationBase, origin }: SendInput): AssignCommand {
  const extra = justificationExtra.trim();
  const op: MappingOp = { op: mode, sources: [...sources], targets: [...targets], origin, ...(extra === "" ? {} : { justification_extra: extra, ...(justificationBase === undefined ? {} : { justification_base: justificationBase }) }) };
  return { type: "save", ops: [op], sources, pick: { mode, targets } };
}

/** 차례대로 짝지어 보내기(op pairs) - 짝 여럿을 저장 한 번에, Ctrl+Z도 한 번. 칩의 낙관 표시는 짝마다(listPendingPicks가 op에서 읽는다) */
export function buildPairSendCommand({ items, mode, justificationExtra, justificationBase, origin }: { items: readonly { sources: readonly SourceRef[]; targets: readonly TargetInput[] }[]; mode: "set" | "add"; justificationExtra: string; justificationBase?: string; origin: MappingOrigin }): AssignCommand {
  const extra = justificationExtra.trim();
  const op: MappingOp = {
    op: "pairs",
    mode,
    items: items.map((item) => ({ sources: [...item.sources], targets: [...item.targets] })),
    origin,
    ...(extra === "" ? {} : { justification_extra: extra, ...(justificationBase === undefined ? {} : { justification_base: justificationBase }) }),
  };
  return { type: "save", ops: [op], sources: items.flatMap((item) => item.sources), pick: null };
}

/** 다시 확인할 문단을 이전에 보낸 곳 그대로 보낸다(op restore) - 글까지 서버가 되살린다. 칩의 낙관 표시는 이전 대상 */
export function buildRestoreCommand(paragraphId: number, recheck: Pick<Recheck, "ids" | "targets">): AssignCommand {
  const targets = recheck.targets.flatMap((target): TargetInput[] => {
    if (target.kind === "deleted") return [{ kind: "deleted" }];
    const id = target.kind === "line" ? target.line_id : target.paragraph_id;
    return id === null ? [] : [{ kind: target.kind, id }];
  });
  return { type: "save", ops: [{ op: "restore", recheck_ids: recheck.ids }], sources: [{ kind: "paragraph", id: paragraphId }], pick: { mode: "set", targets } };
}

export function buildClearCommand(sources: readonly SourceRef[]): AssignCommand {
  return { type: "save", ops: [{ op: "clear", sources: [...sources] }], sources, pick: { mode: "clear", targets: [] } };
}

/** Batch 탭에서 고른 후보 → 한꺼번에 보내는 명령 하나(문단마다 그 To-be 문단들로, 줄 단위 후보는 줄마다 제자리로 - 서버가 나눈다). params는 목록을 받은 조절값(서버가 같은 값으로 다시 판정한다) */
export function buildExactSendCommand(items: readonly Pick<ExactMatch, "paragraph_id" | "target_paragraph_id" | "split" | "places">[], params: BatchParams): AssignCommand {
  return {
    type: "exact_send",
    params,
    items: items.map((item) => ({
      paragraph_id: item.paragraph_id,
      target_paragraph_id: item.target_paragraph_id,
      split_target_ids: item.split.map((split) => split.target_paragraph_id),
      place_ids: item.places.map((place) => place.target_paragraph_id),
      line_target_ids: (item.split.length > 0 ? item.split : item.places).flatMap((destination) => destination.line_ids),
    })),
  };
}

/** Batch 사유 갈래에서 고친 글 → 같은 글 행 전부를 바꾸는 명령 하나(to가 비면 지우기). 친 글 그대로 - 앞뒤 공백 · 같은 글은 서버가 본다(G15) */
export function buildJustificationReplaceCommand(from: string, to: string): AssignCommand {
  return { type: "justification_replace", from, to };
}

/** 줄 선 명령들 → 대상마다 마지막으로 고른 것(칩이 그릴 낙관 표시) */
export function listPendingPicks(commands: Iterable<AssignCommand>): Map<string, PendingPick> {
  const pending = new Map<string, PendingPick>();
  for (const command of commands) {
    if (command.type === "exact_send") {
      for (const item of command.items) {
        const isSplit = item.split_target_ids.length > 0;
        const targetIds = isSplit ? item.split_target_ids : item.place_ids.length > 0 ? item.place_ids : [item.target_paragraph_id];
        pending.set(getSourceKey({ kind: "paragraph", id: item.paragraph_id }), { mode: "set", targets: targetIds.map((id) => ({ kind: "paragraph" as const, id })), ...(isSplit ? { isSplit } : {}) });
      }
      continue;
    }
    const save = command.type === "object_send" ? command.save : command;
    if (save.type !== "save") continue;
    for (const op of save.ops) {
      if (op.op !== "pairs") continue;
      for (const item of op.items) for (const source of item.sources) pending.set(getSourceKey(source), { mode: op.mode, targets: item.targets });
    }
    if (save.pick === null) continue;
    for (const source of save.sources) pending.set(getSourceKey(source), save.pick);
  }
  return pending;
}

/** 보내는 중인 것들이 가는 To-be 문단(줄로 보내면 그 줄의 문단) */
export function listPendingTargetIds(pending: ReadonlyMap<string, PendingPick>, readOwner: (lineId: number) => number | undefined): number[] {
  const ids = new Set<number>();
  for (const { mode, targets } of pending.values()) {
    if (mode === "clear") continue;
    for (const target of targets) {
      const id = target.kind === "paragraph" ? target.id : target.kind === "line" ? readOwner(target.id) : undefined;
      if (id !== undefined) ids.add(id);
    }
  }
  return [...ids];
}

/** 줄 선 명령이 보낸 문단들 - 다음 미배정을 찾을 때 건너뛴다 */
export function listPendingParagraphIds(commands: Iterable<AssignCommand>): Set<number> {
  const ids = new Set<number>();
  for (const command of commands) {
    if (command.type === "exact_send") {
      for (const item of command.items) ids.add(item.paragraph_id);
      continue;
    }
    const save = command.type === "object_send" ? command.save : command;
    if (save.type !== "save") continue;
    for (const source of save.sources) if (source.kind === "paragraph") ids.add(source.id);
  }
  return ids;
}

// --- 문단 추천 ---

/** 한 번에 묻는 문단 수 - 서버 상한(backend app/sop/recommend.py)과 같다 */
export const RECOMMEND_PAGE = 100;

/** 추천을 물을 문단 - 보이는 목록 차례에서 anchor(고른 것 가운데 첫 문단)가 든 100개 덩이. 덩이 안에서 움직이면 다시 묻지 않는다 */
export function pickRecommendPage(order: readonly number[], anchor: number | null, size = RECOMMEND_PAGE): number[] {
  if (anchor === null) return [];
  const at = order.indexOf(anchor);
  if (at < 0) return [anchor];
  const start = Math.floor(at / size) * size;
  return order.slice(start, start + size);
}

/**
 * 화면에 남는 To-be 고름(사용자 요청 2026-12-06) - To-be를 찾는 동안 찾기에 걸리지 않은 To-be 문단의 고름은 없는 것이다: 고름 칠 · Send 탭의 Selected section ·
 * Enter · Also 대상(pickEnterTarget · pickAlsoTarget에는 이 값을 넘긴다)에서 빠진다. 고름 값은 지우지 않아 찾기를 지우면 돌아온다.
 * found는 찾는 동안 선 띠가 긋는 To-be 문단 집합과 같은 것(use-tree-search tobeHitIds - link-lines planLinkPaint의 found). 찾지 않으면 null.
 * isPickedInView - 지금 거름 보기(같은 찾는 글)에서 누른 고름: 걸러 보이는 위 문단 · 펼친 "⋯ n hidden"의 To-be 문단은 찾기가 숨긴 것이 아니라 그대로 둔다
 */
export function readFoundPick(pickedTargetId: number | null, found: ReadonlySet<number> | null, isPickedInView: boolean): number | null {
  if (pickedTargetId === null || found === null || isPickedInView) return pickedTargetId;
  return found.has(pickedTargetId) ? pickedTargetId : null;
}

/** 나무에서 고른 To-be 문단이 지금 고름의 것인가 - 고를 때의 커서 문단이 아직 고른 문단들 안에 있다(Shift로 넓혀 커서가 옮겨 가도 그대로) */
export function isPickedForSubject(pick: PickState, pickedFor: number | null): boolean {
  return pickedFor !== null && pick.paragraphs.includes(pickedFor);
}

/** Preview To-be 판에 넘길 나무 고른 To-be 문단 - 지금 고름의 것이면 그것, As-is를 하나도 고르지 않았으면(As-is 없는 문단 등) 그래도 그것을 짚는다.
 * 보내기(pickEnterTarget)는 이 값이 아니라 isPickedForSubject를 따른다 - 보낼 As-is가 없으면 막힌 채다(사용자 결정 2026-12-09, 넘김 M) */
export function readPreviewPickedTargetId(pick: PickState, pickedFor: number | null, pickedTargetId: number | null): number | null {
  const isPickEmpty = pick.paragraphs.length === 0 && pick.lines.length === 0;
  return isPickEmpty || isPickedForSubject(pick, pickedFor) ? pickedTargetId : null;
}

/** 보낼 To-be 문단과 받은 출처 */
export interface SendTarget {
  paragraphId: number;
  origin: MappingOrigin;
}

export interface AssignTargetInput {
  candidates: readonly RecommendCandidate[];
  /** 추천을 다시 받는 중 - 보이는 후보가 낡았을 수 있어 첫 추천으로 보내지 않는다 */
  isLoading: boolean;
  /** 나무에서 고른 To-be 문단 - 찾기로 숨긴 고름을 뺀 값(readFoundPick, 사용자 요청 2026-12-06): 찾는 동안 걸리지 않은 고름으로는 보내지 않는다 */
  pickedTargetId: number | null;
  /** 나무에서 고른 To-be 문단이 지금 고름의 것(isPickedForSubject) */
  pickedForSubject: boolean;
}

/**
 * Enter · Assign이 보낼 To-be 문단 - 지금 고름에서 나무로 고른 To-be 문단이 있으면 그것, 없으면 첫 추천(받는 중이면 없음), 추천도 없으면 전에 고른 To-be 문단.
 * 여러 문단을 골랐으면 첫 문단의 추천이다. 추천으로 보낸 것은 origin이 recommended · ai(getCandidateOrigin), 나무에서 고른 것은 human. 보낼 곳이 없으면 null
 */
export function pickAssignTarget({ candidates, isLoading, pickedTargetId, pickedForSubject }: AssignTargetInput): SendTarget | null {
  if (pickedTargetId !== null && pickedForSubject) return { paragraphId: pickedTargetId, origin: "human" };
  if (isLoading) return null;
  const first = candidates[0];
  if (first !== undefined) return { paragraphId: first.paragraph_id, origin: getCandidateOrigin(first) };
  return pickedTargetId === null ? null : { paragraphId: pickedTargetId, origin: "human" };
}

export interface EnterTargetInput extends AssignTargetInput {
  /** 사람이 가리킨 추천 카드(D20 suggest-model.findPointedIndex) - 있으면 그것이 먼저 */
  pointed: RecommendCandidate | undefined;
  /** 고른 문단의 AI 순위를 기다리는 중(P4 suggest-model.isAiRankWaiting) - 추천 · 가리킨 카드는 없는 것이고, 사람이 나무에서 고른 To-be 문단만 대상이다(사용자 요청 2026-12-06) */
  isAiWaiting: boolean;
}

/**
 * Enter · Assign이 지금 보낼 To-be 문단 - 보내기(assign-board assign)와 두 Tree 사이의 Enter 선(link-lines.planTobeLinks enterNodeId)이 함께 읽는 판정 하나.
 * AI 순위를 기다리는 동안은 사람이 지금 고름에서 나무로 고른 To-be 문단뿐(없으면 null - 첫 추천으로 가는 Enter는 막는다). 가리킨 카드가 있으면 그 카드(추천을 다시 받는 중이면 없음 - 보이는 카드가 낡았을 수 있다), 없으면 pickAssignTarget
 */
export function pickEnterTarget({ pointed, isAiWaiting, ...rest }: EnterTargetInput): SendTarget | null {
  if (isAiWaiting) return pickAlsoTarget(rest.pickedTargetId, rest.pickedForSubject);
  if (pointed !== undefined) return rest.isLoading ? null : { paragraphId: pointed.paragraph_id, origin: getCandidateOrigin(pointed) };
  return pickAssignTarget(rest);
}

/** Also(Ctrl+Enter)가 보낼 To-be 문단 - 지금 고름에서 나무로 고른 것만. 앞 문단에서 고른 To-be 문단은 쓰지 않는다(1:다 대상이 엉뚱한 문단에 붙는다). 없으면 null */
export function pickAlsoTarget(pickedTargetId: number | null, pickedForSubject: boolean): SendTarget | null {
  return pickedTargetId !== null && pickedForSubject ? { paragraphId: pickedTargetId, origin: "human" } : null;
}

/** 추천 후보를 눌러 받은 출처(N12-R8) - 근거에 AI가 있으면 ai, 글자 겹침 · 앞 문단뿐이면 recommended. 나무에서 고른 것은 human(부른 쪽) */
export function getCandidateOrigin(candidate: RecommendCandidate): MappingOrigin {
  return candidate.basis.includes("ai") ? "ai" : "recommended";
}

function hasAiCandidate(candidates: readonly RecommendCandidate[]): boolean {
  return candidates.some((candidate) => candidate.basis.includes("ai"));
}

/**
 * 보일 후보 - 새로 받은 후보를 쓰되, AI 순위가 막 도착한 문단(앞에 보인 후보에 AI가 없고 새 후보에 있다)을 사람이 이미 보냈으면 앞의 후보를
 * 그대로 둔다(N12-R11 - 숫자 글쇠가 가리키는 To-be 문단이 사람이 누르는 사이에 바뀌지 않게). 차례 · 근거는 서버가 합친 그대로다(G15).
 */
export function keepShownCandidates(
  shown: ReadonlyMap<number, readonly RecommendCandidate[]>,
  incoming: ReadonlyMap<number, readonly RecommendCandidate[]>,
  isSent: (paragraphId: number) => boolean,
): Map<number, readonly RecommendCandidate[]> {
  const next = new Map<number, readonly RecommendCandidate[]>();
  for (const [paragraphId, candidates] of incoming) {
    const before = shown.get(paragraphId);
    const isAiArrival = before !== undefined && !hasAiCandidate(before) && hasAiCandidate(candidates);
    next.set(paragraphId, isAiArrival && isSent(paragraphId) ? before : candidates);
  }
  return next;
}

// --- 바뀐 행의 수 ---

/** 진행 수의 풀이 - 바뀐 카드(Excel 행)와 그 가운데 Change summary · 사유가 빈 수. 서버가 보낸 값을 센다 */
export function countChangedCards(states: Iterable<ParagraphState>): { changed: number; noSummary: number; noJustification: number } {
  const counts = { changed: 0, noSummary: 0, noJustification: 0 };
  for (const state of states) {
    for (const card of state.cards) {
      if (card.state === "changed") counts.changed += 1;
      if (card.no_change_summary) counts.noSummary += 1;
      if (card.no_justification) counts.noJustification += 1;
    }
  }
  return counts;
}
