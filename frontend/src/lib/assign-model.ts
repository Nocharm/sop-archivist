// 배정 화면의 순수 모델 - 고름(커서 · 범위 · 낱개), 다음 미배정 찾기, 거름 · 찾기, 칩 글, 서버 풀이를 화면 상태에 넣기, 보낸 것의 낙관 칩,
// 바뀌지 않음의 칩 · 두 단 비교 줄(N10). 물려받기 · 문단 상태 · 바뀌지 않음은 여기서 풀지 않는다 - 서버가 보낸 ParagraphState · MappingRow.unchanged를
// 그대로 읽는다(G15). 여기 있는 것은 고르기 · 세기 · 글 짓기뿐이다(단어 차이는 보이기만 하는 표시다). 두 기둥의 문단 색인은 lib/paragraph-model.ts.

import type { TFunc } from "./api-errors";
import type {
  CompareBasis,
  DocumentTargets,
  MappingCompare,
  MappingOp,
  MappingOrigin,
  MappingProgress,
  MappingRow,
  Mappings,
  MappingWrite,
  ParagraphState,
  RecommendCandidate,
  ResolvedTarget,
  SourceRef,
  TargetInput,
  TargetKind,
  TargetRemoved,
  UnchangedOverride,
} from "./api-assign";
import type { IconToken } from "./api-icons";
import type { ObjectSendItem, Paragraph, ParagraphEditInput, ParagraphLine, Side, SideDocument } from "./api-paragraphs";
import { findLineOwner, formatParagraphLabel, type ParagraphIndex, type ParagraphInfo, type UndoEntry } from "./paragraph-model";
import { clipSearchSeed, findSearchHits, matchSearch, pickSearchSeed, type MatchKind, type SearchItem, type SearchQuery } from "./tree-search";
import type { ScrollTarget } from "./use-scroll-into-view";

// --- 거름 ---

export const STATE_FILTERS = ["all", "unassigned", "split", "deleted", "changed", "changedNoJustification", "breaks"] as const;
export type StateFilter = (typeof STATE_FILTERS)[number];

/** 띠에서 수가 0이면 숨기는 거름 칩 - 번호 튐(P6, 걸려 있는 동안에는 둔다) */
export const HIDDEN_WHEN_EMPTY: ReadonlySet<StateFilter> = new Set<StateFilter>(["breaks"]);

function hasDeleted(state: ParagraphState): boolean {
  if (state.line_targets !== null) return Object.values(state.line_targets).some((targets) => targets.some((target) => target.kind === "deleted"));
  return state.targets.some((target) => target.kind === "deleted");
}

/**
 * 그 문단에서 고쳐 쓸 수 있는 매핑 행 - 문단 자신의 행과 그 안 줄 자신의 행(서버가 푼 값의 via로). 문서째 보내 물려받은 행은 빼다 -
 * 그 문단을 골라도 지금 대상에 물려받은 칩만 보이고 바뀌지 않음 칸이 없어 고칠 수 없다(문서 행의 판정은 Excel에만 쓰인다)
 */
function listParagraphMappingIds(state: ParagraphState): Set<number> {
  const own = state.targets.filter((target) => target.via === "paragraph");
  const lines = state.line_targets === null ? [] : Object.values(state.line_targets).flatMap((targets) => targets.filter((target) => target.via === "line"));
  return new Set([...own, ...lines].map((target) => target.mapping_id));
}

/** 바뀐 행인가(서버가 보낸 실효 상태) - noJustification면 서버가 사유 없음으로 본 것만(unchanged.no_justification - 판정 is_changed_without_justification, G15) */
export function isChangedRow(row: MappingRow | undefined, noJustification = false): boolean {
  if (row?.unchanged?.state !== "changed") return false;
  return !noJustification || row.unchanged.no_justification;
}

/**
 * 거름에 걸리나 - 미배정에는 일부만 보낸 문단(partial)도, 갈라짐에는 partial도 든다(둘 다 손볼 것이 남았다). 바뀜 · 사유 없음은 문단 자신의 행이나
 * 그 안 줄 자신의 행 가운데 바뀐 행(사유 없는 행)이 있는 문단이다(rows - 서버가 보낸 행). 내용 줄이 없는 문단 · 숨은 문단은 전부에서만 보인다
 */
export function matchesStateFilter(state: ParagraphState | undefined, filter: StateFilter, rows: ReadonlyMap<number, MappingRow> = new Map()): boolean {
  if (filter === "all") return true;
  // 번호 튐은 매핑 상태가 아니라 문단의 서버 값이다 - matchesParagraphFilter가 본다
  if (filter === "breaks") return false;
  if (state === undefined || state.state === "empty" || state.hidden) return false;
  if (filter === "unassigned") return state.state === "unassigned" || state.state === "partial";
  if (filter === "split") return state.state === "split" || state.state === "partial";
  if (filter === "changed" || filter === "changedNoJustification") {
    for (const id of listParagraphMappingIds(state)) if (isChangedRow(rows.get(id), filter === "changedNoJustification")) return true;
    return false;
  }
  return hasDeleted(state);
}

/** 그 문단이 거름에 걸리나 - 번호 튐은 문단의 서버 값(order_break), 나머지는 매핑 상태(matchesStateFilter) */
export function matchesParagraphFilter(paragraph: Paragraph, state: ParagraphState | undefined, filter: StateFilter, rows: ReadonlyMap<number, MappingRow> = new Map()): boolean {
  return filter === "breaks" ? paragraph.order_break : matchesStateFilter(state, filter, rows);
}

// --- 찾기 ---

/** 찾는 글이 문단의 라벨 · 제목 · 줄 글에 맞는 종류(Exact · In order · Similar - lib/tree-search.ts). Similar는 머리나 줄 하나가 비슷할 때만 */
export function findParagraphMatch(info: Pick<ParagraphInfo, "haystack" | "pieces">, query: SearchQuery): MatchKind | null {
  return matchSearch(info.haystack, query, info.pieces);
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
  return findSearchHits(infos.map((info): SearchItem => ({ id: info.paragraph.id, haystack: info.haystack, pieces: info.pieces })), query);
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
  rows: ReadonlyMap<number, MappingRow> = new Map(),
): AsisMatches {
  if (filter === "all" && query === null) return { matches: null, order: infos.map((info) => info.paragraph.id), hits: NO_MATCH_KINDS };
  const hits = new Map<number, MatchKind>();
  const matches = new Set<number>();
  const order: number[] = [];
  for (const info of infos) {
    const id = info.paragraph.id;
    if (!matchesParagraphFilter(info.paragraph, states.get(id), filter, rows)) continue;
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
export function countStateFilters(infos: readonly ParagraphInfo[], states: ReadonlyMap<number, ParagraphState>, rows: ReadonlyMap<number, MappingRow> = new Map()): Record<StateFilter, number> {
  const counts: Record<StateFilter, number> = { all: 0, unassigned: 0, split: 0, deleted: 0, changed: 0, changedNoJustification: 0, breaks: 0 };
  for (const info of infos) {
    if (info.paragraph.order_break) counts.breaks += 1;
    const state = states.get(info.paragraph.id);
    if (state === undefined || state.state === "empty" || state.hidden) continue;
    for (const filter of STATE_FILTERS) if (filter !== "breaks" && matchesStateFilter(state, filter, rows)) counts[filter] += 1;
  }
  return counts;
}

/** F로 고른 줄의 글(P7) - 마지막으로 고른 Tree의 문단이다: To-be 문단이 있으면 그 제목(없으면 라벨), 아니면 As-is 커서 문단의 제목(없으면 라벨). 고른 문단이 없으면 null */
export function readFindRowSeed(tobe: ParagraphInfo | undefined, asis: ParagraphInfo | undefined): string | null {
  const info = tobe ?? asis;
  return info === undefined ? null : pickSearchSeed(info.paragraph.title, info.paragraph.label);
}

/** F로 고른 As-is 내용 줄의 글 - 줄을 여럿 골랐으면 초점이 있는 줄(없거나 고른 줄이 아니면 처음 고른 줄) 하나. 번호는 빼고 80자 안에서 낱말 경계로 자른다. 고른 줄이 없거나 글이 비면 null */
export function readFindLineSeed(info: ParagraphInfo | undefined, lineIds: readonly number[], focusedLineId: number | null): string | null {
  if (info === undefined || lineIds.length === 0) return null;
  const id = focusedLineId !== null && lineIds.includes(focusedLineId) ? focusedLineId : lineIds[0];
  const line = info.lines.find((candidate) => candidate.id === id);
  if (line === undefined) return null;
  const seed = pickSearchSeed(line.text, line.number ?? "");
  return seed === "" ? null : clipSearchSeed(seed);
}

// --- 고름 ---

export interface PickState {
  /** 지금 문단(커서) - Send 탭이 이 문단을 보인다 */
  cursor: number | null;
  /** 범위의 한쪽 끝 - Shift로 넓힐 때 여기서부터 */
  anchor: number | null;
  /** 고른 문단들(커서 포함, 목록 차례) */
  paragraphs: readonly number[];
  /** 커서 문단 안에서 고른 줄들 - 있으면 보내는 대상은 문단이 아니라 이 줄들이다 */
  lines: readonly number[];
  lineAnchor: number | null;
}

export const EMPTY_PICK: PickState = { cursor: null, anchor: null, paragraphs: [], lines: [], lineAnchor: null };

function pickRange(order: readonly number[], from: number, to: number): number[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return b < 0 ? [] : [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** 문단 하나만 고른다 */
export function pickParagraph(paragraphId: number): PickState {
  return { cursor: paragraphId, anchor: paragraphId, paragraphs: [paragraphId], lines: [], lineAnchor: null };
}

/** 화면을 열 때의 고름과 굴릴 자리 */
export interface StartView {
  pick: PickState;
  scrollTo: ScrollTarget | null;
  /** 오른쪽 나무가 처음부터 그 머리까지 그려 둘 To-be 문서(`?doc=`이 To-be 문서일 때) */
  tobeDocumentId: number | null;
}

const NO_START: StartView = { pick: EMPTY_PICK, scrollTo: null, tobeDocumentId: null };

function readIdParam(param: string | null): number | null {
  return param !== null && /^\d+$/.test(param) ? Number(param) : null;
}

/**
 * 주소로 여는 자리 - `?paragraph=<id>`(내보내기 화면 남은 일의 Go)는 그 As-is 문단을 고르고, `?doc=<id>`(Documents 행)는 As-is 문서면 그 첫 문단을 고르고
 * 문서 머리를 왼쪽 칸 위로, To-be 문서면 고름은 비운 채 오른쪽 나무의 그 문서 머리를 칸 위로 굴린다. 둘 다 오면 `?paragraph=`이 먼저다.
 * 이 화면에 없는 문단 · 문서이거나 꼴이 틀리면 그 값은 없는 것으로 본다
 */
export function readStartView(params: { paragraph: string | null; doc: string | null }, asis: readonly SideDocument[], tobe: readonly SideDocument[]): StartView {
  const paragraphId = readIdParam(params.paragraph);
  if (paragraphId !== null && asis.some((document) => document.paragraphs.some((paragraph) => paragraph.id === paragraphId))) {
    return { pick: pickParagraph(paragraphId), scrollTo: { selector: `[data-testid="assign-para-${paragraphId}"]`, block: "nearest" }, tobeDocumentId: null };
  }
  const documentId = readIdParam(params.doc);
  if (documentId === null) return NO_START;
  const first = asis.find((document) => document.id === documentId)?.paragraphs.find((paragraph) => !paragraph.hidden);
  if (first !== undefined) return { pick: pickParagraph(first.id), scrollTo: { selector: `[data-testid="assign-doc-${documentId}"]`, block: "start" }, tobeDocumentId: null };
  if (tobe.some((document) => document.id === documentId)) {
    return { pick: EMPTY_PICK, scrollTo: { selector: `[data-testid="assign-doc-${documentId}"]`, block: "start" }, tobeDocumentId: documentId };
  }
  return NO_START;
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
  return { cursor, anchor: pick.anchor, paragraphs: pickRange(order, pick.anchor, cursor), lines: [], lineAnchor: null };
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

/** 문단을 눌렀다 - 그냥이면 하나만, Shift면 닻부터 범위, Ctrl이면 낱개를 더하거나 뺀다 */
export function clickParagraph(pick: PickState, order: readonly number[], paragraphId: number, mods: ClickMods): PickState {
  if (mods.shift && pick.anchor !== null) {
    return { cursor: paragraphId, anchor: pick.anchor, paragraphs: pickRange(order, pick.anchor, paragraphId), lines: [], lineAnchor: null };
  }
  if (mods.ctrl && pick.cursor !== null) {
    const has = pick.paragraphs.includes(paragraphId);
    const paragraphs = has ? pick.paragraphs.filter((id) => id !== paragraphId) : order.filter((id) => id === paragraphId || pick.paragraphs.includes(id));
    if (paragraphs.length === 0) return EMPTY_PICK;
    const cursor = has ? (pick.cursor === paragraphId ? paragraphs[paragraphs.length - 1] : pick.cursor) : paragraphId;
    return { cursor, anchor: paragraphId, paragraphs, lines: [], lineAnchor: null };
  }
  return pickParagraph(paragraphId);
}

/** 줄을 눌렀다 - 그 줄의 문단이 커서가 되고, 줄은 그냥이면 하나, Shift면 범위, Ctrl이면 낱개. lineOrder는 그 문단에서 고를 수 있는 줄(내용 줄) 차례 */
export function clickLine(pick: PickState, paragraphId: number, lineOrder: readonly number[], lineId: number, mods: ClickMods): PickState {
  const base = pick.cursor === paragraphId ? pick : { ...pickParagraph(paragraphId) };
  if (mods.shift && base.lineAnchor !== null) return { ...base, paragraphs: [paragraphId], lines: pickRange(lineOrder, base.lineAnchor, lineId) };
  if (mods.ctrl && base.lines.length > 0) {
    const has = base.lines.includes(lineId);
    const lines = has ? base.lines.filter((id) => id !== lineId) : lineOrder.filter((id) => id === lineId || base.lines.includes(id));
    return { ...base, paragraphs: [paragraphId], lines, lineAnchor: lineId };
  }
  return { cursor: paragraphId, anchor: paragraphId, paragraphs: [paragraphId], lines: [lineId], lineAnchor: lineId };
}

/**
 * 고른 줄 범위를 delta만큼 넓히거나 줄인다(To-be 줄의 Shift+J/K - 문단 메뉴의 대상만 정하고 보낼 곳은 바꾸지 않는다). 닻 줄은 그대로,
 * 움직이는 끝은 닻의 반대쪽 끝이다. 그 문단의 고를 줄 차례(lineOrder) 밖으로는 가지 않는다. 고른 줄이 없으면 그대로
 */
export function extendLines(pick: PickState, lineOrder: readonly number[], delta: number): PickState {
  if (pick.lineAnchor === null || pick.lines.length === 0) return pick;
  const anchorAt = lineOrder.indexOf(pick.lineAnchor);
  if (anchorAt < 0) return pick;
  const firstAt = lineOrder.indexOf(pick.lines[0]);
  const lastAt = lineOrder.indexOf(pick.lines[pick.lines.length - 1]);
  const endAt = firstAt < anchorAt ? firstAt : lastAt;
  const next = lineOrder[Math.min(lineOrder.length - 1, Math.max(0, endAt + delta))];
  return { ...pick, lines: pickRange(lineOrder, pick.lineAnchor, next) };
}

/** 지금 고름이 보내는 As-is 대상 - 줄을 골랐으면 그 줄들, 아니면 고른 문단들 */
export function listPickSources(pick: PickState, canSendLine: (lineId: number) => boolean = () => true): SourceRef[] {
  // 고른 줄 가운데 내용 줄만 보낸다 - 그림 · 캡션 줄은 고를 수 있어도(Shift+N 오브젝트 만들기) 진행 수 · 상태 · Excel이 세지 않는 줄이다(L-objline)
  if (pick.lines.length > 0) return pick.lines.filter(canSendLine).map((id) => ({ kind: "line", id }));
  return pick.paragraphs.map((id) => ({ kind: "paragraph", id }));
}

/**
 * 원본 보기(Original)가 보일 문서와 칠할 줄들 - 문서는 커서 문단의 것이다. 줄을 골랐으면 그 줄들, 아니면 고른 문단들의 줄 전부
 * (커서 문단이 맨 앞 - 원본은 그 첫 줄의 자리로 간다). 다른 문서의 문단은 뺀다. 커서가 없으면 null
 */
export function readOriginalPick(pick: PickState, index: ParagraphIndex): { document: SideDocument; lineIds: number[] } | null {
  const head = pick.cursor === null ? undefined : index.get(pick.cursor);
  if (head === undefined) return null;
  if (pick.lines.length > 0) return { document: head.document, lineIds: [...pick.lines] };
  const others = pick.paragraphs.flatMap((id) => {
    const info = id === head.paragraph.id ? undefined : index.get(id);
    return info !== undefined && info.document.id === head.document.id ? [info] : [];
  });
  return { document: head.document, lineIds: [head, ...others].flatMap((info) => info.lines.map((line) => line.id)) };
}

/** 거름이 바뀌어 목록에서 사라진 것을 고름에서 뺀다 - 커서가 사라졌으면 고름을 비운다 */
/**
 * To-be 여럿 고름(사용자 요청 2026-12-10 — As-is와 같은 Shift 범위 · Ctrl 낱개) - 고른 문단(pickedTargetId)이 그 고름 안에 있을 때만 그 문단들, 아니면 고른 문단 하나.
 * 보이지 않는 문단(접힘 · 거름)은 뺀다. Assign · Also는 이 문단 전부로 보내고, 문단 메뉴의 숨기기 · 보이기도 이 문단들에 닿는다
 */
export function readTargetSelection(multi: PickState, pickedTargetId: number | null, order: readonly number[]): readonly number[] {
  if (pickedTargetId === null) return [];
  if (multi.paragraphs.length < 2 || !multi.paragraphs.includes(pickedTargetId)) return [pickedTargetId];
  const visible = new Set(order);
  return multi.paragraphs.filter((id) => id === pickedTargetId || visible.has(id));
}

export function keepVisiblePick(pick: PickState, order: readonly number[]): PickState {
  if (pick.cursor === null) return pick;
  const visible = new Set(order);
  if (!visible.has(pick.cursor)) return EMPTY_PICK;
  if (pick.paragraphs.every((id) => visible.has(id))) return pick;
  return { ...pick, paragraphs: pick.paragraphs.filter((id) => visible.has(id)), anchor: pick.anchor !== null && visible.has(pick.anchor) ? pick.anchor : pick.cursor };
}

/**
 * 다음 미배정 문단(N9-R11) - 목록 차례로 from 다음부터(같은 문서 안, 끝이면 다음 문서), 끝에서 돌아오지 않는다.
 * 마지막으로 받은 상태로 고르고, 방금 보낸 것(skip - 응답이 아직 오지 않았다)은 건너뛴다
 */
export function findNextUnassigned(order: readonly number[], states: ReadonlyMap<number, ParagraphState>, from: number | null, skip: ReadonlySet<number>): number | null {
  const start = from === null ? 0 : order.indexOf(from) + 1;
  for (let index = start; index < order.length; index += 1) {
    const id = order[index];
    const state = states.get(id);
    if (!skip.has(id) && state?.state === "unassigned" && !state.hidden) return id;
  }
  return null;
}

// --- 칩 ---

export type ChipTone = "unassigned" | "node" | "deleted" | "split" | "partial" | "empty" | "noJustification" | "targetRemoved";

/**
 * 칩이 여럿인 줄은 이 차례의 첫 칩 하나와 +n(D8) - 손볼 것이 먼저: Target removed › No justification › Split(Partial) › 보낸 곳 › Deleted.
 * Target removed는 서버가 보낸 ParagraphState.target_removed(U10 · D25) - 값이 없으면 그리지 않는다. Unassigned는 줄에 그리지 않는다(D7, 남은 수는 문서 머리)
 */
export const CHIP_ORDER: Readonly<Record<ChipTone, number>> = { targetRemoved: 0, noJustification: 1, split: 2, partial: 2, node: 3, deleted: 4, empty: 4, unassigned: 5 };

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
}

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
 * 사유가 비었으면 No justification. needsJustification는 listNoJustificationParagraphs가 서버 값으로 정한다(거름 No justification과 같은 뜻).
 * 사람이 새로 보낸 것(set · add)은 응답 전에 먼저 보이니 까닭도 그동안 내린다 - 지우기는 서버 답을 기다린다
 */
export function buildParagraphChips(state: ParagraphState | undefined, pending: PendingPick | undefined, index: ParagraphIndex, needsJustification: boolean): Chip[] {
  const chips: Chip[] = [];
  const removal = state?.target_removed ?? null;
  if (removal !== null && (pending === undefined || pending.mode === "clear")) chips.push({ ...NO_CHIP, tone: "targetRemoved", removal });
  const main = buildParagraphChip(state, pending, index);
  if (main.tone !== "unassigned") chips.push(main);
  if (needsJustification) chips.push({ ...NO_CHIP, tone: "noJustification" });
  return sortChips(chips);
}

/** No justification 칩을 달 문단 - 그 문단 자신이나 그 안 줄의 행 가운데 서버가 사유 없음(no_justification)으로 본 것이 있는 문단 */
export function listNoJustificationParagraphs(paragraphs: Iterable<ParagraphState>, rows: ReadonlyMap<number, MappingRow>): Set<number> {
  const ids = new Set<number>();
  for (const state of paragraphs) {
    for (const id of listParagraphMappingIds(state)) {
      if (isChangedRow(rows.get(id), true)) {
        ids.add(state.id);
        break;
      }
    }
  }
  return ids;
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
  return { revision: mappings.revision, rows, rowsBySource: indexRows(rows), paragraphs: new Map(mappings.paragraphs.map((paragraph) => [paragraph.id, paragraph])), documents: indexDocuments(mappings.documents) };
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
  return { revision: write.revision, rows, rowsBySource: indexRows(rows), paragraphs, documents: indexDocuments(write.documents, view.documents) };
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
  | { type: "save"; ops: MappingOp[]; sources: readonly SourceRef[]; pick: PendingPick | null }
  /** 이 화면에서 마지막으로 한 쓰기를 되돌린다 - 매핑 저장이거나 문단 조작(lib/paragraph-model.ts peekUndo). expect가 있으면 그 칸이 아직 맨 위일 때만(알림의 Undo) */
  | { type: "undo"; expect?: UndoEntry }
  /** 문단 조작 하나(두 쪽 같은 메뉴) - 같은 줄에 서서 차례대로 나간다(조작도 묶음 revision을 올린다). confirm은 지워질 매핑을 사람이 확인한 뒤 다시 보낸 것 */
  | { type: "paragraph_edit"; side: Side; input: ParagraphEditInput }
  /** Batch 탭의 후보를 한꺼번에(POST /exact-matches/send) - 저장 한 번이라 되돌리기도 한 번. 서버가 다시 판정해 그새 배정된 것은 건너뛴다 */
  | { type: "exact_send"; items: readonly ExactSendItem[] }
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

/** Batch 후보 하나 - As-is 문단 → To-be 문단 */
export interface ExactSendItem {
  paragraph_id: number;
  target_paragraph_id: number;
}

export interface SendInput {
  sources: readonly SourceRef[];
  targets: readonly TargetInput[];
  /** set = 바꾸기, add = 또 보내기(1:다) */
  mode: "set" | "add";
  justificationExtra: string;
  origin: MappingOrigin;
}

/** 보내기 한 번 → 저장 명령 하나(여럿을 골랐어도 요청 하나, 되돌리기 한 번) */
export function buildSendCommand({ sources, targets, mode, justificationExtra, origin }: SendInput): AssignCommand {
  const extra = justificationExtra.trim();
  const op: MappingOp = { op: mode, sources: [...sources], targets: [...targets], origin, ...(extra === "" ? {} : { justification_extra: extra }) };
  return { type: "save", ops: [op], sources, pick: { mode, targets } };
}

export function buildClearCommand(sources: readonly SourceRef[]): AssignCommand {
  return { type: "save", ops: [{ op: "clear", sources: [...sources] }], sources, pick: { mode: "clear", targets: [] } };
}

/** 행의 대상을 보낼 꼴로 - 문단 · 줄 · Deleted(줄 대상은 줄 id, 0019) */
export function readRowTarget(row: Pick<MappingRow, "target_kind" | "target_paragraph_id" | "target_line_id">): TargetInput {
  if (row.target_kind === "paragraph" && row.target_paragraph_id !== null) return { kind: "paragraph", id: row.target_paragraph_id };
  if (row.target_kind === "line" && row.target_line_id != null) return { kind: "line", id: row.target_line_id };
  return { kind: "deleted" };
}

/** 대상 하나를 뺀다(1:다의 목록에서) - 남는 대상으로 다시 정한다(서버가 남는 행의 사유 · 요약을 지킨다). 마지막 하나면 지우기 */
export function buildRemoveTargetCommand(source: SourceRef, rows: readonly MappingRow[], mappingId: number): AssignCommand {
  const left = rows.filter((row) => row.id !== mappingId);
  if (left.length === 0) return buildClearCommand([source]);
  const targets: TargetInput[] = left.map(readRowTarget);
  return { type: "save", ops: [{ op: "set", sources: [source], targets }], sources: [source], pick: { mode: "set", targets } };
}

/** 바뀌지 않음 판정을 뒤집는다(Mark as unchanged · Mark as changed) - null이면 기계 판정으로 되돌린다 */
export function buildOverrideCommand(mappingId: number, override: UnchangedOverride): AssignCommand {
  return { type: "save", ops: [{ op: "edit", mapping_id: mappingId, unchanged_override: override }], sources: [], pick: null };
}

/** 사유를 고친다 - 그 행만(칩은 그대로라 낙관 표시가 없다) */
export function buildEditExtraCommand(mappingId: number, justificationExtra: string): AssignCommand {
  return { type: "save", ops: [{ op: "edit", mapping_id: mappingId, justification_extra: justificationExtra.trim() }], sources: [], pick: null };
}

/** Batch 탭에서 고른 후보 → 한꺼번에 보내는 명령 하나(문단마다 그 To-be 문단으로) */
export function buildExactSendCommand(items: readonly ExactSendItem[]): AssignCommand {
  return { type: "exact_send", items: items.map((item) => ({ paragraph_id: item.paragraph_id, target_paragraph_id: item.target_paragraph_id })) };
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
      for (const item of command.items) pending.set(getSourceKey({ kind: "paragraph", id: item.paragraph_id }), { mode: "set", targets: [{ kind: "paragraph", id: item.target_paragraph_id }] });
      continue;
    }
    const save = command.type === "object_send" ? command.save : command;
    if (save.type !== "save" || save.pick === null) continue;
    for (const source of save.sources) pending.set(getSourceKey(source), save.pick);
  }
  return pending;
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

/** 덧붙일 사유의 고르는 목록 - 친 글이 든 것만(대소문자 무시), 받은 차례(최근에 쓴 것부터) 그대로 limit개 */
export function filterPhrases<T extends { text: string }>(phrases: readonly T[], typed: string, limit = 8): T[] {
  const needle = typed.trim().toLowerCase();
  const found = needle === "" ? phrases : phrases.filter((phrase) => phrase.text.toLowerCase().includes(needle) && phrase.text.toLowerCase() !== needle);
  return found.slice(0, limit);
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

// --- 바뀌지 않음 (N10) ---

export interface UnchangedChip {
  tone: "same" | "changed";
  /** 칩 글의 메시지 열쇠와 값 - Same text · Changed · 2/3 same · Changed */
  labelKey: "assign.unchanged.same" | "assign.unchanged.changedCount" | "assign.unchanged.changed";
  params: { matched: number; total: number };
  /** 사람이 판정을 뒤집었다 */
  byHuman: boolean;
}

/** 대상 행의 바뀌지 않음 칩 - 서버가 보낸 값을 그린다. 판정하지 않는 행(Deleted)은 null */
export function describeUnchanged(row: MappingRow): UnchangedChip | null {
  const unchanged = row.unchanged;
  if (unchanged === null) return null;
  const params = { matched: unchanged.matched, total: unchanged.total };
  const byHuman = unchanged.override !== null;
  if (unchanged.state === "same") return { tone: "same", labelKey: "assign.unchanged.same", params, byHuman };
  // 사람이 바뀜으로 둔 행은 기계 수를 보이지 않는다(기계는 같음이라 했을 수 있다)
  return { tone: "changed", labelKey: byHuman ? "assign.unchanged.changed" : "assign.unchanged.changedCount", params, byHuman };
}

/** 진행 띠의 "바뀐 행 · 사유 없음" - 서버가 보낸 실효 상태 · 사유 없음을 센다 */
export function countChangedRows(rows: Iterable<MappingRow>): { changed: number; noJustification: number } {
  let changed = 0;
  let noJustification = 0;
  for (const row of rows) {
    if (!isChangedRow(row)) continue;
    changed += 1;
    if (row.unchanged?.no_justification === true) noJustification += 1;
  }
  return { changed, noJustification };
}

export interface DiffPart {
  text: string;
  changed: boolean;
}

const MAX_DIFF_CELLS = 250_000; // 단어 표의 칸 수 상한 - 넘으면(아주 긴 문단 둘) 차이를 짚지 않고 통째로 바뀐 것으로 보인다

function joinParts(parts: DiffPart[]): DiffPart[] {
  const joined: DiffPart[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    if (last !== undefined && last.changed === part.changed) last.text += part.text;
    else joined.push({ ...part });
  }
  return joined;
}

/** 단어 단위 차이 - 두 글을 낱말(과 그 사이 빈칸)로 나눠 가장 긴 같은 줄을 남기고 나머지를 바뀐 것으로 짚는다. 보이기만 하는 표시다(판정은 서버) */
export function diffWords(before: string, after: string): { before: DiffPart[]; after: DiffPart[] } {
  const a = before.split(/(\s+)/).filter((token) => token !== "");
  const b = after.split(/(\s+)/).filter((token) => token !== "");
  if (a.length * b.length > MAX_DIFF_CELLS) return { before: [{ text: before, changed: true }], after: [{ text: after, changed: true }] };
  // lcs[i][j] = a[i:] · b[j:]의 가장 긴 같은 줄 길이
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const left: DiffPart[] = [];
  const right: DiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      left.push({ text: a[i], changed: false });
      right.push({ text: b[j], changed: false });
      i += 1;
      j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      left.push({ text: a[i], changed: true });
      i += 1;
    } else {
      right.push({ text: b[j], changed: true });
      j += 1;
    }
  }
  for (; i < a.length; i += 1) left.push({ text: a[i], changed: true });
  for (; j < b.length; j += 1) right.push({ text: b[j], changed: true });
  // 빈칸은 바뀐 낱말 사이에 있을 때만 바뀐 것으로 잇는다 - 빈칸만 바뀐 것은 짚지 않는다
  const unmark = (parts: DiffPart[]) =>
    parts.map((part, at) => (part.text.trim() === "" ? { ...part, changed: Boolean(parts[at - 1]?.changed && parts[at + 1]?.changed) } : part));
  return { before: joinParts(unmark(left)), after: joinParts(unmark(right)) };
}

export interface CompareRow {
  basis: CompareBasis;
  asis: DiffPart[] | null;
  tobe: DiffPart[] | null;
  /** 그 줄의 아이콘(이름째 견준 것)과 그림을 읽을 문서 - 칩은 글 조각 사이 그 자리에 그린다 */
  asisIcons: CompareIcons | null;
  tobeIcons: CompareIcons | null;
  /** To-be 줄의 문단 라벨(서버 Step No. 꼴) */
  tobeLabel: string | null;
}

export interface CompareIcons {
  tokens: IconToken[];
  documentId: number;
}

function readIcons(line: { icon_tokens?: IconToken[]; document_id?: number } | undefined): CompareIcons | null {
  return line?.icon_tokens && line.icon_tokens.length > 0 ? { tokens: line.icon_tokens, documentId: line.document_id ?? 0 } : null;
}

/** 두 단 비교의 줄 - 맺은 쌍은 한 줄에. order 쌍만 단어 차이를 짚고, same · contained는 차이 없이 보인다 */
export function buildCompareRows(compare: MappingCompare): CompareRow[] {
  return compare.pairs.map((pair) => {
    const asisLine = pair.asis_index === null ? undefined : compare.asis[pair.asis_index];
    const asis = pair.asis_index === null ? null : (asisLine?.text ?? "");
    const tobeLine = pair.tobe_index === null ? undefined : compare.tobe[pair.tobe_index];
    const tobe = tobeLine === undefined ? null : tobeLine.text;
    const icons = { asisIcons: readIcons(asisLine), tobeIcons: readIcons(tobeLine) };
    if (pair.basis === "order" && asis !== null && tobe !== null) {
      const diff = diffWords(asis, tobe);
      return { basis: pair.basis, asis: diff.before, tobe: diff.after, tobeLabel: tobeLine?.paragraph_label ?? null, ...icons };
    }
    return {
      basis: pair.basis,
      asis: asis === null ? null : [{ text: asis, changed: false }],
      tobe: tobe === null ? null : [{ text: tobe, changed: false }],
      tobeLabel: tobeLine?.paragraph_label ?? null,
      ...icons,
    };
  });
}
