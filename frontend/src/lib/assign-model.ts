// 배정 화면의 순수 모델 - 고름(커서 · 범위 · 낱개), 다음 미배정 찾기, 칩 글, To-be 나무의 줄, 서버 풀이를 화면 상태에 넣기, 보낸 것의 낙관 칩,
// 바뀌지 않음의 칩 · 두 단 비교 줄(N10). 물려받기 · 묶음 상태 · 바뀌지 않음은 여기서 풀지 않는다 - 서버가 보낸 GroupState · MappingRow.unchanged를
// 그대로 읽는다(G15). 여기 있는 것은 고르기 · 세기 · 글 짓기뿐이다(단어 차이는 보이기만 하는 표시다).

import type { AsisEditInput } from "./api-asis-edit";
import type { TFunc } from "./api-errors";
import type {
  AsisDocument,
  AsisGroup,
  CompareBasis,
  DocumentTargets,
  GroupState,
  MappingCompare,
  MappingOp,
  MappingOrigin,
  MappingProgress,
  MappingRow,
  Mappings,
  MappingWrite,
  RecommendCandidate,
  ResolvedTarget,
  SourceRef,
  TargetInput,
  TargetKind,
  TargetRemoved,
  TobeDocument,
  TobeNode,
  TobeSearchLine,
  UnchangedOverride,
} from "./api-assign";
import type { IconToken } from "./api-icons";
import type { TobeEditInput } from "./api-tobe-edit";
import { buildSearchHaystack, clipSearchSeed, findSearchHits, matchSearch, normalizeSearchText, parseSearchQuery, pickSearchSeed, type MatchKind, type SearchItem, type SearchQuery } from "./tree-search";
import { isEmptyFilterDocument, planFilterView, type FilterTone } from "./tree-model";
import type { ScrollTarget } from "./use-scroll-into-view";

// --- As-is 목록 ---

export interface GroupEntry {
  group: AsisGroup;
  document: AsisDocument;
}

/** 문서 · 묶음 차례로 편 묶음 목록 - 이동(J/K) · 범위 고르기 · 다음 미배정이 이 차례를 쓴다 */
export function listGroupEntries(documents: readonly AsisDocument[]): GroupEntry[] {
  return documents.flatMap((document) => document.groups.map((group) => ({ group, document })));
}

export const STATE_FILTERS = ["all", "unassigned", "split", "deleted", "changed", "changedNoJustification", "breaks"] as const;
export type StateFilter = (typeof STATE_FILTERS)[number];

/** 띠에서 수가 0이면 숨기는 거름 칩 - 번호 튐(P6, 걸려 있는 동안에는 둔다) */
export const HIDDEN_WHEN_EMPTY: ReadonlySet<StateFilter> = new Set<StateFilter>(["breaks"]);

/** 번호 차례가 튄 묶음인가 - 서버가 보낸 group.breaks만 읽는다(asis_groups.find_order_breaks, G15 - 화면은 번호를 다시 견주지 않는다) */
export function hasOrderBreak(group: AsisGroup): boolean {
  return (group.breaks?.length ?? 0) > 0;
}

function hasDeleted(state: GroupState): boolean {
  if (state.line_targets !== null) return Object.values(state.line_targets).some((targets) => targets.some((target) => target.kind === "deleted"));
  return state.targets.some((target) => target.kind === "deleted");
}

/**
 * 그 묶음에서 고쳐 쓸 수 있는 매핑 행 - 묶음 자신의 행과 그 안 줄 자신의 행(서버가 푼 값의 via로). 문서째 보내 물려받은 행은 빼다 -
 * 그 묶음을 골라도 지금 대상에 물려받은 칩만 보이고 바뀌지 않음 칸이 없어 고칠 수 없다(문서 행의 판정은 Excel에만 쓰인다)
 */
function listGroupMappingIds(state: GroupState): Set<number> {
  const own = state.targets.filter((target) => target.via === "group");
  const lines = state.line_targets === null ? [] : Object.values(state.line_targets).flatMap((targets) => targets.filter((target) => target.via === "line"));
  return new Set([...own, ...lines].map((target) => target.mapping_id));
}

/** 바뀐 행인가(서버가 보낸 실효 상태) - noJustification면 서버가 사유 없음으로 본 것만(unchanged.no_justification - 판정 is_changed_without_justification, G15) */
export function isChangedRow(row: MappingRow | undefined, noJustification = false): boolean {
  if (row?.unchanged?.state !== "changed") return false;
  return !noJustification || row.unchanged.no_justification;
}

/**
 * 거름에 걸리나 - 미배정에는 일부만 보낸 묶음(partial)도, 갈라짐에는 partial도 든다(둘 다 손볼 것이 남았다). 바뀜 · 사유 없음은 묶음 자신의 행이나
 * 그 안 줄 자신의 행 가운데 바뀐 행(사유 없는 행)이 있는 묶음이다(rows - 서버가 보낸 행). 내용 줄이 없는 묶음은 전부에서만 보인다
 */
export function matchesStateFilter(state: GroupState | undefined, filter: StateFilter, rows: ReadonlyMap<number, MappingRow> = new Map()): boolean {
  if (filter === "all") return true;
  // 번호 튐은 매핑 상태가 아니라 묶음의 서버 값이다 - matchesGroupFilter가 본다
  if (filter === "breaks") return false;
  if (state === undefined || state.state === "empty") return false;
  if (filter === "unassigned") return state.state === "unassigned" || state.state === "partial";
  if (filter === "split") return state.state === "split" || state.state === "partial";
  if (filter === "changed" || filter === "changedNoJustification") {
    for (const id of listGroupMappingIds(state)) if (isChangedRow(rows.get(id), filter === "changedNoJustification")) return true;
    return false;
  }
  return hasDeleted(state);
}

/** 그 묶음이 거름에 걸리나 - 번호 튐은 묶음의 서버 값(내용 줄이 없는 묶음도), 나머지는 매핑 상태(matchesStateFilter) */
export function matchesGroupFilter(group: AsisGroup, state: GroupState | undefined, filter: StateFilter, rows: ReadonlyMap<number, MappingRow> = new Map()): boolean {
  return filter === "breaks" ? hasOrderBreak(group) : matchesStateFilter(state, filter, rows);
}

// 묶음마다의 찾기 글(열쇠 · 머리 글 · 줄 글)과 Similar를 줄 단위로 볼 조각(머리 하나 + 줄마다) - 받은 묶음 객체에 매어 한 번만 만든다(글자를 칠 때마다 수천 줄을 다시 고르지 않게,
// 다시 읽으면 새 객체라 새로 만든다)
const GROUP_HAYSTACKS = new WeakMap<AsisGroup, { haystack: string; pieces: readonly string[] }>();

function readGroupHaystack(group: AsisGroup): { haystack: string; pieces: readonly string[] } {
  let held = GROUP_HAYSTACKS.get(group);
  if (held === undefined) {
    const lines = group.lines.flatMap((line) => (line.text === "" ? [] : [normalizeSearchText(line.text)]));
    held = { haystack: buildSearchHaystack([group.key, group.heading_text, ...group.lines.map((line) => line.text)]), pieces: [buildSearchHaystack([group.key, group.heading_text]), ...lines] };
    GROUP_HAYSTACKS.set(group, held);
  }
  return held;
}

/** 찾는 글이 묶음의 열쇠 · 머리 글 · 줄 글에 맞는 종류(Exact · In order · Similar - lib/tree-search.ts). Similar는 머리나 줄 하나가 비슷할 때만 */
export function findGroupMatch(group: AsisGroup, query: SearchQuery): MatchKind | null {
  const { haystack, pieces } = readGroupHaystack(group);
  return matchSearch(haystack, query, pieces);
}

/** 묶음 · 섹션 안 줄마다의 찾기 판정(사용자 요청 2026-12-06 - 줄 글로 걸린 묶음 · 섹션은 왜 걸렸는지 보이게). As-is findGroupLineHits · To-be findNodeLineHits */
export interface GroupLineHits {
  /** 그 줄 글 하나에 맞은 줄과 그 줄의 종류 - 줄 차례. 보이는 줄은 모두 이 종류로 칠한다(머리 글 줄도) */
  hits: ReadonlyMap<number, MatchKind>;
  /** 찾는 동안 내용을 펼쳐 보일 걸린 줄 - 번호 · 머리 글이 이미 맞았으면 머리 글 줄(서버 heading_line_id)은 뺀다(위 줄을 되풀이할 뿐이다) */
  revealed: readonly number[];
}

const NO_LINE_HITS: GroupLineHits = { hits: new Map(), revealed: [] };

/**
 * 줄마다의 판정 한 길 - As-is 묶음과 To-be 섹션이 같은 맞춤(tree-search findSearchHits - Exact 먼저, 낱말이 둘 이상이면 In order, 찾는 글이 길면 Similar)을 쓴다(판정을 두 벌 두지 않는다).
 * readSkipped가 준 줄은 칠은 하되 펼치지 않는다(As-is 머리 글 줄)
 */
function judgeLineHits(items: readonly SearchItem[], query: SearchQuery, readSkipped: () => number | null): GroupLineHits {
  const hits = findSearchHits(items, query);
  if (hits.size === 0) return NO_LINE_HITS;
  const skipped = readSkipped();
  return { hits, revealed: [...hits.keys()].filter((id) => id !== skipped) };
}
// 묶음 · 찾기마다 한 번 - 같은 찾는 글(useTreeSearch의 같은 query 객체)로 다시 그릴 때 줄을 다시 보지 않는다. 묶음을 다시 읽으면 새 객체라 새로 본다
const GROUP_LINE_HITS = new WeakMap<AsisGroup, { query: SearchQuery; found: GroupLineHits }>();

/**
 * 묶음 안 어느 줄이 찾는 글에 맞나 - 줄 글 하나씩 matchSearch(Exact 먼저, 낱말이 둘 이상이면 In order). 줄을 넘어서야 맞는 묶음(묶음만 In order)은 걸린 줄이 없다.
 * 맞는 묶음(findGroupMatch)의 그려진 줄에만 부른다 - 수천 묶음 가운데 걸린 묶음만 줄을 본다
 */
export function findGroupLineHits(group: AsisGroup, query: SearchQuery): GroupLineHits {
  const cached = GROUP_LINE_HITS.get(group);
  if (cached !== undefined && cached.query === query) return cached.found;
  const items = group.lines.flatMap((line) => (line.text === "" ? [] : [{ id: line.id, haystack: normalizeSearchText(line.text) }]));
  const found = judgeLineHits(items, query, () => {
    if (matchSearch(buildSearchHaystack([group.key, group.heading_text]), query) === null) return null;
    return group.heading_line_id ?? null;
  });
  GROUP_LINE_HITS.set(group, { query, found });
  return found;
}

/** 거름 보기의 맞는 묶음 - 띠의 상태 거름과 찾기를 함께 지난 것. 거르지 않으면 matches는 null이고 차례는 모두 */
export interface AsisMatches {
  matches: ReadonlySet<number> | null;
  /** 거름을 지난 묶음 차례(접힌 곳 안도) - 다음 미배정 · 거름이 숨긴 묶음 찾기가 쓴다 */
  order: number[];
  /** 찾기에 맞은 묶음과 그 종류(Exact · In order) - 찾지 않으면 비었다 */
  hits: ReadonlyMap<number, MatchKind>;
}

const NO_MATCH_KINDS: ReadonlyMap<number, MatchKind> = new Map();

/** 상태 거름(matchesGroupFilter)과 찾기(findGroupMatch)를 함께 지난 묶음 - As-is 거름 보기 · 찾기 줄의 수가 이 하나를 쓴다 */
export function findAsisMatches(
  entries: readonly GroupEntry[],
  states: ReadonlyMap<number, GroupState>,
  filter: StateFilter,
  query: SearchQuery | null,
  rows: ReadonlyMap<number, MappingRow> = new Map(),
): AsisMatches {
  if (filter === "all" && query === null) return { matches: null, order: entries.map((entry) => entry.group.id), hits: NO_MATCH_KINDS };
  const hits = new Map<number, MatchKind>();
  const matches = new Set<number>();
  const order: number[] = [];
  for (const { group } of entries) {
    if (!matchesGroupFilter(group, states.get(group.id), filter, rows)) continue;
    const kind = query === null ? null : findGroupMatch(group, query);
    if (query !== null && kind === null) continue;
    if (kind !== null) hits.set(group.id, kind);
    matches.add(group.id);
    order.push(group.id);
  }
  return { matches, order, hits };
}

/**
 * 거름 칩마다 그 거름이 보일 묶음 수(찾는 글은 빼고) - 진행 띠의 칩 옆 수. 판정은 matchesGroupFilter 하나다.
 * 내용 줄이 없는 묶음(empty)은 상태 거름의 수에 들지 않는다 - All은 진행 수의 묶음 수와 같다. 번호 튐은 서버가 짚은 묶음 전부(띠 알림의 수와 같다)
 */
export function countStateFilters(entries: readonly GroupEntry[], states: ReadonlyMap<number, GroupState>, rows: ReadonlyMap<number, MappingRow> = new Map()): Record<StateFilter, number> {
  const counts: Record<StateFilter, number> = { all: 0, unassigned: 0, split: 0, deleted: 0, changed: 0, changedNoJustification: 0, breaks: 0 };
  for (const { group } of entries) {
    if (hasOrderBreak(group)) counts.breaks += 1;
    const state = states.get(group.id);
    if (state === undefined || state.state === "empty") continue;
    for (const filter of STATE_FILTERS) if (filter !== "breaks" && matchesStateFilter(state, filter, rows)) counts[filter] += 1;
  }
  return counts;
}

// --- 고름 ---

export interface PickState {
  /** 지금 묶음(커서) - Send 탭이 이 묶음을 보인다 */
  cursor: number | null;
  /** 범위의 한쪽 끝 - Shift로 넓힐 때 여기서부터 */
  anchor: number | null;
  /** 고른 묶음들(커서 포함, 목록 차례) */
  groups: readonly number[];
  /** 커서 묶음 안에서 고른 줄들 - 있으면 보내는 대상은 묶음이 아니라 이 줄들이다 */
  lines: readonly number[];
  lineAnchor: number | null;
}

export const EMPTY_PICK: PickState = { cursor: null, anchor: null, groups: [], lines: [], lineAnchor: null };

function pickRange(order: readonly number[], from: number, to: number): number[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return b < 0 ? [] : [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** 묶음 하나만 고른다 */
export function pickGroup(groupId: number): PickState {
  return { cursor: groupId, anchor: groupId, groups: [groupId], lines: [], lineAnchor: null };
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
 * 주소로 여는 자리 - `?group=<id>`(내보내기 화면 남은 일의 Go)는 그 묶음을 고르고, `?doc=<id>`(Documents 행)는 As-is 문서면 그 첫 묶음을 고르고
 * 문서 머리를 왼쪽 칸 위로, To-be 문서면 고름은 비운 채 오른쪽 나무의 그 문서 머리를 칸 위로 굴린다. 둘 다 오면 `?group=`이 먼저다.
 * 이 화면에 없는 묶음 · 문서이거나 꼴이 틀리면 그 값은 없는 것으로 본다
 */
export function readStartView(params: { group: string | null; doc: string | null }, asis: readonly AsisDocument[], tobe: readonly TobeDocument[]): StartView {
  const groupId = readIdParam(params.group);
  if (groupId !== null && asis.some((document) => document.groups.some((group) => group.id === groupId))) {
    return { pick: pickGroup(groupId), scrollTo: { selector: `[data-testid="assign-group-${groupId}"]`, block: "nearest" }, tobeDocumentId: null };
  }
  const documentId = readIdParam(params.doc);
  if (documentId === null) return NO_START;
  const first = asis.find((document) => document.id === documentId)?.groups[0];
  if (first !== undefined) return { pick: pickGroup(first.id), scrollTo: { selector: `[data-testid="assign-doc-${documentId}"]`, block: "start" }, tobeDocumentId: null };
  if (tobe.some((document) => document.id === documentId)) {
    return { pick: EMPTY_PICK, scrollTo: { selector: `[data-testid="assign-tobe-doc-${documentId}"]`, block: "start" }, tobeDocumentId: documentId };
  }
  return NO_START;
}

/** 커서를 delta만큼 옮긴다(J/K) - 목록 끝에서는 멈춘다. 커서가 없으면 첫 묶음 */
export function moveCursor(pick: PickState, order: readonly number[], delta: number): PickState {
  if (order.length === 0) return EMPTY_PICK;
  const at = pick.cursor === null ? -1 : order.indexOf(pick.cursor);
  const next = at < 0 ? 0 : Math.min(order.length - 1, Math.max(0, at + delta));
  return pickGroup(order[next]);
}

/** 범위를 delta만큼 넓히거나 줄인다(Shift+J/K) - 닻은 그대로, 커서만 옮긴다 */
export function extendPick(pick: PickState, order: readonly number[], delta: number): PickState {
  if (pick.cursor === null || pick.anchor === null) return moveCursor(pick, order, delta);
  const at = order.indexOf(pick.cursor);
  if (at < 0) return moveCursor(pick, order, delta);
  const cursor = order[Math.min(order.length - 1, Math.max(0, at + delta))];
  return { cursor, anchor: pick.anchor, groups: pickRange(order, pick.anchor, cursor), lines: [], lineAnchor: null };
}

export interface ClickMods {
  shift: boolean;
  ctrl: boolean;
  /** 몇 번째 누르기인가(event.detail - 두 번 누르기의 둘째는 2). 없으면 1 */
  count?: number;
}

/** 묶음 안 줄 누르기가 할 일 - pick은 그 줄을 따로 고르고(clickLine), arm은 묶음을 고른 채 그 줄을 겨눈다 */
export type LineClick = "pick" | "arm";

/**
 * 묶음 안 줄을 눌렀다(사용자 요청 2026-12-07) - 줄은 두 번 눌러야 따로 고른다: 첫 누르기는 묶음을 고르고 그 줄을 겨누고(arm), 겨눈 줄을 한 번 더 누르면 그 줄만(pick).
 * 이미 고른 줄 · Shift · Ctrl은 바로 줄이다(줄을 고르는 중이다). 그 묶음에서 줄을 고른 동안(하위 문단 모드 - inLineMode)은 같은 묶음의 다른 줄도
 * 한 번 누르기로 옮겨 간다(사용자 요청 2026-12-08). 다른 묶음의 줄은 다시 두 번이다
 */
export function readLineClick(armedLineId: number | null, lineId: number, isPicked: boolean, mods: ClickMods, inLineMode = false): LineClick {
  if (mods.shift || mods.ctrl || isPicked || inLineMode || armedLineId === lineId) return "pick";
  return "arm";
}

/** 줄을 겨눴다 - 그 묶음 하나만 고른다(이미 그렇다면 같은 값) */
export function armLineGroup(pick: PickState, groupId: number): PickState {
  const isSame = pick.cursor === groupId && pick.groups.length === 1 && pick.lines.length === 0;
  return isSame ? pick : pickGroup(groupId);
}

/** 고른 묶음을 그냥 다시 눌렀다 - 줄 펼침을 여닫는다(사용자 요청 2026-12-07). 줄 고르기 · 여럿 고르기 중에는 아니다(그 누르기는 묶음 하나로 고른다) */
export function isGroupReclick(pick: PickState, groupId: number, mods: ClickMods): boolean {
  return !mods.shift && !mods.ctrl && pick.cursor === groupId && pick.groups.length === 1 && pick.lines.length === 0;
}

/** 묶음을 눌렀다 - 그냥이면 하나만, Shift면 닻부터 범위, Ctrl이면 낱개를 더하거나 뺀다 */
export function clickGroup(pick: PickState, order: readonly number[], groupId: number, mods: ClickMods): PickState {
  if (mods.shift && pick.anchor !== null) {
    return { cursor: groupId, anchor: pick.anchor, groups: pickRange(order, pick.anchor, groupId), lines: [], lineAnchor: null };
  }
  if (mods.ctrl && pick.cursor !== null) {
    const has = pick.groups.includes(groupId);
    const groups = has ? pick.groups.filter((id) => id !== groupId) : order.filter((id) => id === groupId || pick.groups.includes(id));
    if (groups.length === 0) return EMPTY_PICK;
    const cursor = has ? (pick.cursor === groupId ? groups[groups.length - 1] : pick.cursor) : groupId;
    return { cursor, anchor: groupId, groups, lines: [], lineAnchor: null };
  }
  return pickGroup(groupId);
}

/** 줄을 눌렀다 - 그 줄의 묶음이 커서가 되고, 줄은 그냥이면 하나, Shift면 범위, Ctrl이면 낱개. lineOrder는 그 묶음에서 고를 수 있는 줄(내용 줄) 차례 */
export function clickLine(pick: PickState, groupId: number, lineOrder: readonly number[], lineId: number, mods: ClickMods): PickState {
  const base = pick.cursor === groupId ? pick : { ...pickGroup(groupId) };
  if (mods.shift && base.lineAnchor !== null) return { ...base, groups: [groupId], lines: pickRange(lineOrder, base.lineAnchor, lineId) };
  if (mods.ctrl && base.lines.length > 0) {
    const has = base.lines.includes(lineId);
    const lines = has ? base.lines.filter((id) => id !== lineId) : lineOrder.filter((id) => id === lineId || base.lines.includes(id));
    return { ...base, groups: [groupId], lines, lineAnchor: lineId };
  }
  return { cursor: groupId, anchor: groupId, groups: [groupId], lines: [lineId], lineAnchor: lineId };
}

/** 지금 고름이 보내는 As-is 대상 - 줄을 골랐으면 그 줄들, 아니면 고른 묶음들 */
export function listPickSources(pick: PickState): SourceRef[] {
  if (pick.lines.length > 0) return pick.lines.map((id) => ({ kind: "line", id }));
  return pick.groups.map((id) => ({ kind: "group", id }));
}

/**
 * 원본 보기(Original)가 보일 문서와 칠할 줄들 - 문서는 커서 묶음의 것이다. 줄을 골랐으면 그 줄들, 아니면 고른 묶음들의 줄 전부
 * (커서 묶음이 맨 앞 - 원본은 그 첫 줄의 자리로 간다). 다른 문서의 묶음은 뺀다. 커서가 없으면 null
 */
export function readOriginalPick(pick: PickState, entryById: ReadonlyMap<number, GroupEntry>): { document: AsisDocument; lineIds: number[] } | null {
  const head = pick.cursor === null ? undefined : entryById.get(pick.cursor);
  if (head === undefined) return null;
  if (pick.lines.length > 0) return { document: head.document, lineIds: [...pick.lines] };
  const others = pick.groups.flatMap((id) => {
    const entry = id === head.group.id ? undefined : entryById.get(id);
    return entry !== undefined && entry.document.id === head.document.id ? [entry] : [];
  });
  return { document: head.document, lineIds: [head, ...others].flatMap((entry) => entry.group.lines.map((line) => line.id)) };
}

/** 거름이 바뀌어 목록에서 사라진 것을 고름에서 뺀다 - 커서가 사라졌으면 고름을 비운다 */
export function keepVisiblePick(pick: PickState, order: readonly number[]): PickState {
  if (pick.cursor === null) return pick;
  const visible = new Set(order);
  if (!visible.has(pick.cursor)) return EMPTY_PICK;
  if (pick.groups.every((id) => visible.has(id))) return pick;
  return { ...pick, groups: pick.groups.filter((id) => visible.has(id)), anchor: pick.anchor !== null && visible.has(pick.anchor) ? pick.anchor : pick.cursor };
}

/**
 * 다음 미배정 묶음(N9-R11) - 목록 차례로 from 다음부터(같은 문서 안, 끝이면 다음 문서), 끝에서 돌아오지 않는다.
 * 마지막으로 받은 상태로 고르고, 방금 보낸 것(skip - 응답이 아직 오지 않았다)은 건너뛴다
 */
export function findNextUnassigned(order: readonly number[], states: ReadonlyMap<number, GroupState>, from: number | null, skip: ReadonlySet<number>): number | null {
  const start = from === null ? 0 : order.indexOf(from) + 1;
  for (let index = start; index < order.length; index += 1) {
    const id = order[index];
    if (!skip.has(id) && states.get(id)?.state === "unassigned") return id;
  }
  return null;
}

// --- To-be 마디 ---

export interface NodeInfo {
  node: TobeNode;
  document: TobeDocument;
  /** 문서 안 깊이(0부터) - 줄 마디를 뺀 나무에서 */
  depth: number;
  /** 찾기 글(라벨 · 제목 · 첫 줄 - lib/tree-search.ts buildSearchHaystack) */
  haystack: string;
  /** Similar를 줄 단위로 볼 조각 - 라벨 · 제목 하나, 첫 줄 하나(tree-search matchSearch) */
  pieces: readonly string[];
  /** 아래에 나무 줄로 그리는 마디(묶음이 아닌 것)가 있다 - Tree 줄의 쉐브론(D4) */
  hasChildren: boolean;
  /** 이 줄이 품은 To-be 묶음(줄 마디) 수 - 섹션 줄 오른쪽의 흐린 "Groups: n"(G1). 묶음은 섹션 글을 펴면 그 줄 사이에 낀다 */
  nGroups: number;
  /** 묶음이면 그것을 품은 나무 줄(가장 가까운 묶음 아닌 윗마디) id, 묶음이 아니면 null - 고르면 이 줄의 글이 열린다 */
  holder: number | null;
}

export type NodeIndex = ReadonlyMap<number, NodeInfo>;

/** 마디 머리의 Similar 조각 - 라벨 · 제목을 한 줄로, 첫 줄을 한 줄로 */
function listNodeHeadPieces(node: TobeNode): string[] {
  const head = normalizeSearchText(node.head_text);
  return head === "" ? [buildSearchHaystack([node.label, node.title])] : [buildSearchHaystack([node.label, node.title]), head];
}

export function buildNodeIndex(documents: readonly TobeDocument[]): Map<number, NodeInfo> {
  const index = new Map<number, NodeInfo>();
  for (const document of documents) {
    for (const node of document.nodes) {
      // nodes는 나무 차례라 윗마디가 먼저 온다
      const parent = node.parent_id === null ? undefined : index.get(node.parent_id);
      const holder = !isGroupNode(node) || parent === undefined ? null : (parent.holder ?? parent.node.id);
      if (parent !== undefined && !isGroupNode(node)) parent.hasChildren = true;
      // Groups: n은 섹션에 바로 든 묶음만 센다(C 아래 C-1은 C를 펼쳐야 보이는 묶음)
      if (holder !== null && parent?.holder === null) parent.nGroups += 1;
      index.set(node.id, { node, document, depth: parent === undefined ? 0 : parent.depth + 1, haystack: buildSearchHaystack([node.label, node.title, node.head_text]), pieces: listNodeHeadPieces(node), hasChildren: false, nGroups: 0, holder });
    }
  }
  return index;
}

/** 찾기용 마디 글(사용자 요청 2026-12-06 - To-be 찾기가 줄 글까지) - 묶음 To-be 줄(api-assign getBundleTobeLines)을 마디마다 모아 찾기 글을 미리 고른 것 */
export interface TobeNodeText {
  /** 라벨 · 제목 · 첫 줄 · 줄 글 전부를 이은 찾기 글 - As-is 묶음의 찾기 글(열쇠 · 머리 글 · 줄 글)과 같은 꼴. 줄을 넘어 In order로 맞으면 걸린 줄이 없다 */
  haystack: string;
  /** 줄마다 - id · 찾기 글(normalizeSearchText) · 원래 글(걸린 줄을 펼쳐 그린다). 줄 차례, 글이 빈 줄은 없다 */
  lines: readonly TobeLineItem[];
  /** Similar를 줄 단위로 볼 조각 - 머리(NodeInfo.pieces)와 줄마다의 찾기 글 */
  pieces: readonly string[];
}

export interface TobeLineItem extends SearchItem {
  text: string;
}

/** 마디 id → 찾기용 마디 글. 줄 글이 없는 마디는 빠진다(NodeInfo.haystack 그대로) */
export type TobeLineIndex = ReadonlyMap<number, TobeNodeText>;

/** 받은 줄로 찾기용 마디 글을 한 번에 짓는다 - 받을 때 한 번(글자를 칠 때마다 수천 줄을 다시 고르지 않게). 나무에 없는 마디의 줄은 버린다 */
export function buildTobeLineIndex(lines: readonly TobeSearchLine[], index: NodeIndex): TobeLineIndex {
  const byNode = new Map<number, { node: TobeNode; texts: string[]; items: TobeLineItem[] }>();
  for (const line of lines) {
    const info = line.text === "" ? undefined : index.get(line.node_id);
    if (info === undefined) continue;
    let held = byNode.get(line.node_id);
    if (held === undefined) {
      held = { node: info.node, texts: [], items: [] };
      byNode.set(line.node_id, held);
    }
    held.texts.push(line.text);
    held.items.push({ id: line.line_id, haystack: normalizeSearchText(line.text), text: line.text });
  }
  const out = new Map<number, TobeNodeText>();
  for (const [nodeId, { node, texts, items }] of byNode) {
    const head = index.get(nodeId)?.pieces ?? [];
    out.set(nodeId, { haystack: buildSearchHaystack([node.label, node.title, node.head_text, ...texts]), lines: items, pieces: [...head, ...items.map((item) => item.haystack)] });
  }
  return out;
}

/** 마디의 찾기 글과 Similar 조각 - 줄 글을 받았으면 줄 글까지, 아니면(받는 중 · 못 받음) 라벨 · 제목 · 첫 줄. findTobeHits · buildTobeRows가 같은 것을 쓴다 */
function readNodeSearch(info: NodeInfo, lines: TobeLineIndex | null | undefined): SearchItem {
  const text = lines?.get(info.node.id);
  return text === undefined ? { id: info.node.id, haystack: info.haystack, pieces: info.pieces } : { id: info.node.id, haystack: text.haystack, pieces: text.pieces };
}

// 마디 글 · 찾기마다 한 번 - 같은 찾는 글로 다시 그릴 때 줄을 다시 보지 않는다. 줄을 다시 받으면 새 객체라 새로 본다
const NODE_LINE_HITS = new WeakMap<TobeNodeText, { query: SearchQuery; found: GroupLineHits }>();

/**
 * 섹션 안 어느 줄이 찾는 글에 맞나 - As-is findGroupLineHits와 같은 판정(judgeLineHits). To-be 섹션의 글에는 머리 줄(번호 · 제목)이 없어 걸린 줄을 모두 펼친다.
 * 맞는 섹션의 그려진 줄에만 부른다
 */
export function findNodeLineHits(text: TobeNodeText | undefined, query: SearchQuery): GroupLineHits {
  if (text === undefined) return NO_LINE_HITS;
  const cached = NODE_LINE_HITS.get(text);
  if (cached !== undefined && cached.query === query) return cached.found;
  const found = judgeLineHits(text.lines, query, () => null);
  NODE_LINE_HITS.set(text, { query, found });
  return found;
}

/**
 * To-be 묶음인가(G1) - 섹션 안의 줄 마디(WI 글자 A · B · C-1). 섹션처럼 고르고 보내지만 나무 줄이 아니라 섹션 글을 펴면 그 줄 사이에 끼는 줄로 그린다.
 * 서버가 보낸 level을 읽기만 한다(묶음을 여는 판정은 서버 나무 읽기)
 */
export function isGroupNode(node: Pick<TobeNode, "level">): boolean {
  return node.level === "line";
}

/** F로 고른 줄의 글(P7) - 마지막으로 고른 Tree의 줄이다: To-be 마디(node)가 있으면 그 제목(없으면 라벨), 아니면 As-is 커서 묶음의 머리 글(없으면 열쇠). 고른 줄이 없으면 null */
export function readFindRowSeed(node: TobeNode | undefined, entry: GroupEntry | undefined): string | null {
  if (node !== undefined) return pickSearchSeed(node.title, node.label);
  if (entry !== undefined) return pickSearchSeed(entry.group.heading_text, entry.group.key);
  return null;
}

/** F로 고른 As-is 내용 줄의 글 - 줄을 여럿 골랐으면 초점이 있는 줄(없거나 고른 줄이 아니면 처음 고른 줄) 하나. 번호는 빼고 80자 안에서 낱말 경계로 자른다. 고른 줄이 없거나 글이 비면 null */
export function readFindLineSeed(entry: GroupEntry | undefined, lineIds: readonly number[], focusedLineId: number | null): string | null {
  if (entry === undefined || lineIds.length === 0) return null;
  const id = focusedLineId !== null && lineIds.includes(focusedLineId) ? focusedLineId : lineIds[0];
  const line = entry.group.lines.find((candidate) => candidate.id === id);
  if (line === undefined) return null;
  const seed = pickSearchSeed(line.text, line.number ?? "");
  return seed === "" ? null : clipSearchSeed(seed);
}

/** 마디의 화면 라벨 - 단계는 앞마디와 이어 `Chapter 2 › 2.1`, 묶음은 품은 섹션의 라벨과 이어 `Chapter 2 › 2.1 › B`, 그 밖에는 제 라벨(모두 서버 라벨을 잇기만 한다) */
export function formatNodeLabel(nodeId: number, index: NodeIndex): string {
  const info = index.get(nodeId);
  if (info === undefined) return `#${nodeId}`;
  if (info.holder !== null) return `${formatNodeLabel(info.holder, index)} › ${info.node.label}`;
  const parent = info.node.parent_id === null ? undefined : index.get(info.node.parent_id);
  return info.node.level === "step" && parent !== undefined ? `${parent.node.label} › ${info.node.label}` : info.node.label;
}

/** 문서 번호까지 붙인 라벨 - `WI-QA-0201 › Chapter 2 › 2.1`(Send 탭의 대상 목록) */
export function formatNodeLabelWithDoc(nodeId: number, index: NodeIndex): string {
  const info = index.get(nodeId);
  if (info === undefined) return `#${nodeId}`;
  const head = info.document.doc_no || info.document.title;
  return head ? `${head} › ${formatNodeLabel(nodeId, index)}` : formatNodeLabel(nodeId, index);
}

export type TobeRow =
  /** nMatches - 찾는 동안 그 문서에서 맞은 섹션 수(0이면 머리를 흐린다) */
  | { type: "document"; document: TobeDocument; isOpen: boolean; nMatches?: number; isEmpty?: true }
  /** tone - 찾는 동안의 거름 보기 톤(lib/tree-model.ts planFilterView) */
  | { type: "node"; info: NodeInfo; tone?: FilterTone; kind?: MatchKind }
  /** 찾는 동안 이어서 빠진 섹션 - "⋯ n hidden", 이름은 첫 섹션 id */
  | { type: "gap"; document: TobeDocument; ids: readonly number[]; depth: number };

export interface TobeView {
  /** 고른 To-be 문서(없으면 전부) */
  documentIds: ReadonlySet<number> | null;
  query: string;
  /** 접어 둔 문서 */
  closedDocuments: ReadonlySet<number>;
  /** 아래 마디를 접어 둔 마디 - 찾는 동안은 듣지 않는다 */
  foldedNodes?: ReadonlySet<number>;
  /** 찾는 동안에도 남길 마디(나무에서 고른 섹션 - 커서 줄) */
  keep?: number | null;
  /** 찾는 동안 펼친 "⋯ n hidden"(첫 섹션 id) */
  openedGaps?: ReadonlySet<number>;
  /** 찾기용 마디 글(buildTobeLineIndex) - 있으면 줄 글로도 맞는다. 없으면 라벨 · 제목 · 첫 줄만 */
  lines?: TobeLineIndex | null;
}

const NO_GAPS: ReadonlySet<number> = new Set();

/** 찾는 글에 맞는 섹션(나무 줄인 마디, 고른 문서만 - 묶음의 글은 품은 섹션의 줄 글로 맞는다) - 찾기 줄의 수 · Enter 차례. buildTobeRows와 같은 맞춤이다(줄 글을 받았으면 줄 글까지) */
export function findTobeHits(documents: readonly TobeDocument[], index: NodeIndex, documentIds: ReadonlySet<number> | null, query: SearchQuery, lines: TobeLineIndex | null = null): Map<number, MatchKind> {
  const items = documents.flatMap((document) => (documentIds !== null && !documentIds.has(document.id) ? [] : document.nodes.flatMap((node) => (isGroupNode(node) ? [] : (index.get(node.id) ?? [])))));
  return findSearchHits(items.map((info) => readNodeSearch(info, lines)), query);
}

/**
 * 오른쪽 나무의 줄 - 문서 머리와 그 아래 마디(묶음 - 줄 마디는 나무 줄이 아니라 섹션 글 안에 낀다, G1). 접은 마디의 아래 마디는 빠진다.
 * 찾는 글이 있으면 거름 보기(D15): 맞는 마디 + 위 조상(톤 다운) + 빠진 마디는 "⋯ n hidden" 한 줄, 고른 섹션(keep)은 맞지 않아도 남는다. 찾는 동안은 접힘을 넘는다
 */
export function buildTobeRows(documents: readonly TobeDocument[], index: NodeIndex, view: TobeView): TobeRow[] {
  const query = parseSearchQuery(view.query);
  if (query !== null) return buildFilteredTobeRows(documents, index, view, query);
  const folded = view.foldedNodes;
  const rows: TobeRow[] = [];
  for (const document of documents) {
    if (view.documentIds !== null && !view.documentIds.has(document.id)) continue;
    const isOpen = !view.closedDocuments.has(document.id);
    // nodes는 나무 차례라 윗마디가 먼저 온다 - 접힌 마디의 아래는 차례로 따라 빠진다
    const hidden = new Set<number>();
    const nodes = isOpen
      ? document.nodes.flatMap((node) => {
          if (folded !== undefined && node.parent_id !== null && (hidden.has(node.parent_id) || folded.has(node.parent_id))) {
            hidden.add(node.id);
            return [];
          }
          const info = isGroupNode(node) ? undefined : index.get(node.id);
          return info !== undefined ? [info] : [];
        })
      : [];
    rows.push({ type: "document", document, isOpen });
    for (const info of nodes) rows.push({ type: "node", info });
  }
  return rows;
}

function buildFilteredTobeRows(documents: readonly TobeDocument[], index: NodeIndex, view: TobeView, query: SearchQuery): TobeRow[] {
  const rows: TobeRow[] = [];
  for (const document of documents) {
    if (view.documentIds !== null && !view.documentIds.has(document.id)) continue;
    const infos = document.nodes.flatMap((node) => (isGroupNode(node) ? [] : (index.get(node.id) ?? [])));
    const kinds = infos.map((info) => {
      const item = readNodeSearch(info, view.lines);
      return matchSearch(item.haystack, query, item.pieces);
    });
    const plan = infos.map((info, at) => ({ id: info.node.id, depth: info.depth, isMatch: kinds[at] !== null, isKept: info.node.id === view.keep }));
    const nMatches = plan.filter((row) => row.isMatch).length;
    const steps = planFilterView(plan, view.openedGaps ?? NO_GAPS);
    // 맞는 마디도 남긴 마디도 없는 문서는 이름 줄만(P7) - "⋯ n hidden"도 없다
    if (isEmptyFilterDocument(nMatches, steps)) {
      rows.push({ type: "document", document, isOpen: true, nMatches, isEmpty: true });
      continue;
    }
    rows.push({ type: "document", document, isOpen: true, nMatches });
    for (const step of steps) {
      if (step.type === "gap") rows.push({ type: "gap", document, ids: step.ids, depth: step.depth });
      else rows.push({ type: "node", info: infos[step.at], tone: step.tone, kind: kinds[step.at] ?? undefined });
    }
  }
  return rows;
}

// --- 칩 ---

export type ChipTone = "unassigned" | "node" | "deleted" | "na" | "split" | "partial" | "empty" | "noJustification" | "targetRemoved";

/**
 * 칩이 여럿인 줄은 이 차례의 첫 칩 하나와 +n(D8) - 손볼 것이 먼저: Target removed › No justification › Split(Partial) › 보낸 곳 › Deleted · N/A.
 * Target removed는 서버가 보낸 GroupState.target_removed(U10 · D25) - 값이 없으면 그리지 않는다. Unassigned는 줄에 그리지 않는다(D7, 남은 수는 문서 머리)
 */
export const CHIP_ORDER: Readonly<Record<ChipTone, number>> = { targetRemoved: 0, noJustification: 1, split: 2, partial: 2, node: 3, deleted: 4, na: 4, empty: 4, unassigned: 5 };

/** 칩을 D8 차례로 - 같은 차례끼리는 받은 차례 그대로 */
export function sortChips(chips: readonly Chip[]): Chip[] {
  return [...chips].sort((a, b) => CHIP_ORDER[a.tone] - CHIP_ORDER[b.tone]);
}

export interface Chip {
  tone: ChipTone;
  /** 마디 칩의 글(`Chapter 2 › 2.1` · `2.1`) */
  label: string;
  /** 대상이 더 있으면 그 수(`+1`) */
  more: number;
  /** 위에서 물려받았으면 어디서(흐린 칩) */
  inherited: "document" | "group" | null;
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
  node_id?: number | null;
}

/** 대상 목록 → 칩의 색과 글 - 하나면 긴 라벨(`Chapter 2 › 2.1`), 여럿이면 첫 대상의 짧은 라벨과 나머지 수(`2.1 +1`) */
export function describeTargets(targets: readonly TargetLike[], index: NodeIndex): TargetText {
  const first = targets[0];
  if (first === undefined) return { tone: "unassigned", label: "", more: 0 };
  if (first.kind !== "node" || first.node_id == null) return { tone: first.kind === "na" ? "na" : "deleted", label: "", more: 0 };
  const more = targets.length - 1;
  return { tone: "node", label: more > 0 ? (index.get(first.node_id)?.node.label ?? `#${first.node_id}`) : formatNodeLabel(first.node_id, index), more };
}

/** 줄 칩의 짧은 글 - 전체 경로(`Chapter 5 › 5.1`)의 마지막 마디만(`5.1`). 전체 경로는 툴팁이 맡는다 */
export function shortenChipLabel(label: string): string {
  const at = label.lastIndexOf(" › ");
  return at < 0 ? label : label.slice(at + 3);
}

/** 물려받은 줄 칩의 툴팁 - 무엇을 따르는지와 전체 경로(`Follows the group → Chapter 5 › 5.1`). 대상이 Deleted · N/A면 그 단어 */
export function formatFollowTip(chip: Chip, t: TFunc): string {
  const path = chip.label || t(chip.tone === "na" ? "assign.chip.na" : "assign.chip.deleted");
  return t(`assign.chip.follows.${chip.inherited === "document" ? "document" : "group"}`, { path });
}

/** 응답 전에 화면이 먼저 보이는 것(K2) - 사람이 고른 대상 그대로 */
export interface PendingPick {
  mode: "set" | "add" | "clear";
  targets: readonly TargetInput[];
}

/** 그 대상 자신의 행에서 온 대상인가(물려받지 않았다) - 줄 칩의 "from group"(readInherited)과 선의 시작 줄(link-lines.listSentOrigins)이 같은 읽기를 쓴다 */
export function hasOwnTargets(targets: readonly ResolvedTarget[], own: "group" | "line"): boolean {
  return targets[0]?.via === own;
}

function readInherited(targets: readonly ResolvedTarget[], own: "group" | "line"): "document" | "group" | null {
  const via = targets[0]?.via;
  if (via === undefined || hasOwnTargets(targets, own)) return null;
  return via === "document" ? "document" : "group";
}

function buildPendingChip(pending: PendingPick, known: readonly ResolvedTarget[], own: "group" | "line", index: NodeIndex): Chip {
  // 지우기는 무엇을 물려받을지 서버만 안다 - 지금 칩을 흐리게 둔 채 응답을 기다린다
  if (pending.mode === "clear") return { ...NO_CHIP, ...describeTargets(known, index), inherited: readInherited(known, own), isPending: true };
  // 또 보내기는 이 대상 자신의 행 뒤에 붙는다 - 물려받은 것 위에 더하면 자기 행이 새로 생긴다
  const ownTargets = pending.mode === "add" ? known.filter((target) => target.via === own) : [];
  return { ...NO_CHIP, ...describeTargets([...ownTargets, ...pending.targets], index), isPending: true };
}

/** 묶음 줄의 상태 칩 - 서버가 보낸 상태와 대상을 그대로 그린다. pending이 있으면 사람이 고른 대상을 먼저 보인다 */
export function buildGroupChip(state: GroupState | undefined, pending: PendingPick | undefined, index: NodeIndex): Chip {
  if (pending !== undefined) return buildPendingChip(pending, state?.targets ?? [], "group", index);
  if (state === undefined || state.state === "unassigned") return { ...NO_CHIP, tone: "unassigned" };
  if (state.state === "empty" || state.state === "split" || state.state === "partial") return { ...NO_CHIP, tone: state.state };
  // assigned - 줄 자신의 행으로 모두 같은 곳에 갔으면 그 대상을 보인다
  const targets = state.line_targets === null ? state.targets : (Object.values(state.line_targets)[0] ?? []);
  return { ...NO_CHIP, ...describeTargets(targets, index), inherited: state.line_targets === null ? readInherited(targets, "group") : null };
}

/** 그 묶음 안 줄의 대상 - 서버가 줄마다 풀어 보냈으면 그것, 아니면 모든 내용 줄이 묶음 머리와 같다(GroupState.line_targets의 뜻) */
export function readLineTargets(state: GroupState | undefined, lineId: number): readonly ResolvedTarget[] {
  if (state === undefined) return [];
  return state.line_targets === null ? state.targets : (state.line_targets[String(lineId)] ?? []);
}

/**
 * 묶음 줄의 칩들(D7 · D8 차례) - 서버가 보낸 Target removed 까닭(D25), 상태 칩(미배정이면 없음)과, 서버가 바뀐 행으로 본 그 묶음의 행에
 * 사유가 비었으면 No justification. needsJustification는 listNoJustificationGroups가 서버 값으로 정한다(거름 No justification과 같은 뜻).
 * 사람이 새로 보낸 것(set · add)은 응답 전에 먼저 보이니 까닭도 그동안 내린다 - 지우기는 서버 답을 기다린다
 */
export function buildGroupChips(state: GroupState | undefined, pending: PendingPick | undefined, index: NodeIndex, needsJustification: boolean): Chip[] {
  const chips: Chip[] = [];
  const removal = state?.target_removed ?? null;
  if (removal !== null && (pending === undefined || pending.mode === "clear")) chips.push({ ...NO_CHIP, tone: "targetRemoved", removal });
  const main = buildGroupChip(state, pending, index);
  if (main.tone !== "unassigned") chips.push(main);
  if (needsJustification) chips.push({ ...NO_CHIP, tone: "noJustification" });
  return sortChips(chips);
}

/** No justification 칩을 달 묶음 - 그 묶음 자신이나 그 안 줄의 행 가운데 서버가 사유 없음(no_justification)으로 본 것이 있는 묶음 */
export function listNoJustificationGroups(groups: Iterable<GroupState>, rows: ReadonlyMap<number, MappingRow>): Set<number> {
  const ids = new Set<number>();
  for (const state of groups) {
    for (const id of listGroupMappingIds(state)) {
      if (isChangedRow(rows.get(id), true)) {
        ids.add(state.id);
        break;
      }
    }
  }
  return ids;
}

/** 펼친 묶음 안 줄의 칩 - 대상이 없으면 null(칩을 그리지 않는다) */
export function buildLineChip(state: GroupState | undefined, lineId: number, pending: PendingPick | undefined, index: NodeIndex): Chip | null {
  const targets = readLineTargets(state, lineId);
  if (pending !== undefined) return buildPendingChip(pending, targets, "line", index);
  if (targets.length === 0) return null;
  return { ...NO_CHIP, ...describeTargets(targets, index), inherited: readInherited(targets, "line") };
}

/** 문서 줄의 칩 - 문서째 보낸 대상이 있을 때만 */
export function buildDocumentChip(targets: readonly ResolvedTarget[] | undefined, pending: PendingPick | undefined, index: NodeIndex): Chip | null {
  if (pending !== undefined && pending.mode !== "clear") return { ...NO_CHIP, ...describeTargets(pending.targets, index), isPending: true };
  if (targets === undefined || targets.length === 0) return null;
  return { ...NO_CHIP, ...describeTargets(targets, index), isPending: pending !== undefined };
}

// --- 서버 풀이를 화면 상태로 ---

export interface MappingView {
  /** 이 값을 읽은(또는 쓴) 때의 묶음 revision - 매핑이 바뀌면 추천(앞 묶음 가산)을 다시 묻는 열쇠 */
  revision: number;
  rows: ReadonlyMap<number, MappingRow>;
  /** As-is 대상(`group:12`) → 그 대상 자신의 행(position 차례) */
  rowsBySource: ReadonlyMap<string, readonly MappingRow[]>;
  groups: ReadonlyMap<number, GroupState>;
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
  return { revision: mappings.revision, rows, rowsBySource: indexRows(rows), groups: new Map(mappings.groups.map((group) => [group.id, group])), documents: indexDocuments(mappings.documents) };
}

/** 쓰기 응답의 revision이 내가 아는 것보다 2 이상 앞서는가 - 내 쓰기는 한 번에 1만 올리므로, 그 사이에 남의 쓰기가 끼었다(화면이 모르는 변경이 있다) */
export function hasRevisionGap(known: number | null, next: number): boolean {
  return known !== null && next > known + 1;
}

/** 저장 · 되돌리기 응답을 넣는다 - 바뀐 행과, 서버가 다시 푼 문서 · 묶음 · 바뀌지 않음만 바꾼다 */
export function applyMappingWrite(view: MappingView, write: MappingWrite): MappingView {
  const rows = new Map(view.rows);
  for (const id of write.rows_deleted) rows.delete(id);
  for (const row of write.rows_changed) rows.set(row.id, row);
  // 바뀌지 않은 행도 견줄 줄이 달라졌을 수 있다(같은 묶음의 줄 하나를 다른 곳으로) - 서버가 다시 계산한 값으로
  for (const [key, unchanged] of Object.entries(write.unchanged ?? {})) {
    const row = rows.get(Number(key));
    if (row !== undefined && row.unchanged !== unchanged) rows.set(row.id, { ...row, unchanged });
  }
  const groups = new Map(view.groups);
  for (const group of write.groups) groups.set(group.id, group);
  return { revision: write.revision, rows, rowsBySource: indexRows(rows), groups, documents: indexDocuments(write.documents, view.documents) };
}

/** 진행 수 - 서버가 보낸 상태를 센다(내용 줄이 없는 묶음은 빼고) */
export function countProgress(states: Iterable<GroupState>): MappingProgress {
  const progress: MappingProgress = { groups: 0, assigned: 0, split: 0, partial: 0, unassigned: 0 };
  for (const state of states) {
    if (state.state === "empty") continue;
    progress.groups += 1;
    progress[state.state] += 1;
  }
  return progress;
}

/** 문서마다 (배정 끝난 묶음, 묶음) 수 - 문서 줄의 진행 수 */
export function countDocumentProgress(states: Iterable<GroupState>): Map<number, { assigned: number; groups: number }> {
  const counts = new Map<number, { assigned: number; groups: number }>();
  for (const state of states) {
    if (state.state === "empty") continue;
    const count = counts.get(state.document_id) ?? { assigned: 0, groups: 0 };
    count.groups += 1;
    if (state.state === "assigned") count.assigned += 1;
    counts.set(state.document_id, count);
  }
  return counts;
}

/** 마디마다 그 마디로 간 As-is 묶음 수 - 묶음 하나는 마디마다 한 번만 센다(줄 여럿이 같은 마디로 가도) */
export function countGroupsByNode(states: Iterable<GroupState>): Map<number, number> {
  const counts = new Map<number, number>();
  for (const state of states) {
    if (state.state === "empty") continue;
    const lists = state.line_targets === null ? [state.targets] : Object.values(state.line_targets);
    const nodes = new Set<number>();
    for (const targets of lists) for (const target of targets) if (target.node_id !== null) nodes.add(target.node_id);
    for (const nodeId of nodes) counts.set(nodeId, (counts.get(nodeId) ?? 0) + 1);
  }
  return counts;
}

// --- 보내기 ---

export type AssignCommand =
  /** sources는 누른 때의 대상 - 칩의 낙관 표시와 "방금 보낸 것 건너뛰기"가 읽는다 */
  | { type: "save"; ops: MappingOp[]; sources: readonly SourceRef[]; pick: PendingPick | null }
  /** 이 화면에서 마지막으로 한 쓰기를 되돌린다 - 매핑 저장이거나 As-is 손질 · To-be 구조 고침(lib/asis-edit-model.ts peekUndo) */
  | { type: "undo" }
  /** As-is 손질 하나 - 같은 줄에 서서 차례대로 나간다(손질도 묶음 revision을 올린다) */
  | { type: "asis_edit"; input: AsisEditInput }
  /** 그 문서의 마지막 As-is 손질을 되돌린다(문서 메뉴) */
  | { type: "asis_undo"; documentId: number }
  /** Batch 탭의 후보를 한꺼번에(POST /exact-matches/send) - 저장 한 번이라 되돌리기도 한 번. 서버가 다시 판정해 그새 배정된 것은 건너뛴다 */
  | { type: "exact_send"; items: readonly { group_id: number; node_id: number }[] }
  /** Batch 탭 사유 갈래(2026-12-06 명세 §3) - 사유가 from과 같은 행 전부를 to로(POST /justifications/replace). 저장 한 번이라 Ctrl+Z도 한 번. 같은 글 판정은 서버 */
  | { type: "justification_replace"; from: string; to: string }
  /** To-be 구조 고침 하나(2026-12-06 명세) - 같은 줄에 선다(묶음 revision을 올린다). 받아들여지면 Ctrl+Z의 차례 기억에 든다 */
  | { type: "tobe_edit"; input: TobeEditInput }
  /** 그 문서의 마지막 구조 고침을 되돌린다(To-be 문서 머리 메뉴) - confirm은 새 섹션에 보낸 매핑이 원래 섹션으로 옮겨지는 것을 확인했다 */
  | { type: "tobe_undo"; documentId: number; confirm?: boolean };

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

/** 대상 하나를 뺀다(1:다의 목록에서) - 남는 대상으로 다시 정한다(서버가 남는 행의 사유 · 요약을 지킨다). 마지막 하나면 지우기 */
export function buildRemoveTargetCommand(source: SourceRef, rows: readonly MappingRow[], mappingId: number): AssignCommand {
  const left = rows.filter((row) => row.id !== mappingId);
  if (left.length === 0) return buildClearCommand([source]);
  const targets: TargetInput[] = left.map((row) => (row.target_kind === "node" && row.target_node_id !== null ? { kind: "node", node_id: row.target_node_id } : { kind: row.target_kind === "na" ? "na" : "deleted" }));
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

/** Batch 탭에서 고른 후보 → 한꺼번에 보내는 명령 하나(묶음마다 그 섹션으로) */
export function buildExactSendCommand(items: readonly { group_id: number; node_id: number }[]): AssignCommand {
  return { type: "exact_send", items: items.map((item) => ({ group_id: item.group_id, node_id: item.node_id })) };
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
      for (const item of command.items) pending.set(getSourceKey({ kind: "group", id: item.group_id }), { mode: "set", targets: [{ kind: "node", node_id: item.node_id }] });
      continue;
    }
    if (command.type !== "save" || command.pick === null) continue;
    for (const source of command.sources) pending.set(getSourceKey(source), command.pick);
  }
  return pending;
}

/** 줄 선 명령이 보낸 묶음들 - 다음 미배정을 찾을 때 건너뛴다 */
export function listPendingGroupIds(commands: Iterable<AssignCommand>): Set<number> {
  const ids = new Set<number>();
  for (const command of commands) {
    if (command.type === "exact_send") {
      for (const item of command.items) ids.add(item.group_id);
      continue;
    }
    if (command.type !== "save") continue;
    for (const source of command.sources) if (source.kind === "group") ids.add(source.id);
  }
  return ids;
}

/** 덧붙일 사유의 고르는 목록 - 친 글이 든 것만(대소문자 무시), 받은 차례(최근에 쓴 것부터) 그대로 limit개 */
export function filterPhrases<T extends { text: string }>(phrases: readonly T[], typed: string, limit = 8): T[] {
  const needle = typed.trim().toLowerCase();
  const found = needle === "" ? phrases : phrases.filter((phrase) => phrase.text.toLowerCase().includes(needle) && phrase.text.toLowerCase() !== needle);
  return found.slice(0, limit);
}

// --- 섹션 추천 ---

/** 한 번에 묻는 묶음 수 - 서버 상한(backend app/sop/recommend.py MAX_GROUPS)과 같다 */
export const RECOMMEND_PAGE = 100;

/** 추천을 물을 묶음 - 보이는 목록 차례에서 anchor(고른 것 가운데 첫 묶음)가 든 100개 덩이. 덩이 안에서 움직이면 다시 묻지 않는다 */
export function pickRecommendPage(order: readonly number[], anchor: number | null, size = RECOMMEND_PAGE): number[] {
  if (anchor === null) return [];
  const at = order.indexOf(anchor);
  if (at < 0) return [anchor];
  const start = Math.floor(at / size) * size;
  return order.slice(start, start + size);
}

/**
 * 화면에 남는 To-be 고름(사용자 요청 2026-12-06) - To-be를 찾는 동안 찾기에 걸리지 않은 섹션의 고름은 없는 것이다: 고름 칠 · Send 탭의 Selected section ·
 * Enter · Also 대상(pickEnterTarget · pickAlsoTarget에는 이 값을 넘긴다)에서 빠진다. 고름 값은 지우지 않아 찾기를 지우면 돌아온다.
 * found는 찾는 동안 선 띠가 긋는 섹션 집합과 같은 것(use-tree-search tobeHitIds - link-lines planLinkPaint의 found). 찾지 않으면 null.
 * isPickedInView - 지금 거름 보기(같은 찾는 글)에서 누른 고름: 걸러 보이는 위 마디 · 펼친 "⋯ n hidden"의 섹션은 찾기가 숨긴 것이 아니라 그대로 둔다
 */
export function readFoundPick(pickedNodeId: number | null, found: ReadonlySet<number> | null, isPickedInView: boolean): number | null {
  if (pickedNodeId === null || found === null || isPickedInView) return pickedNodeId;
  return found.has(pickedNodeId) ? pickedNodeId : null;
}

/** 나무에서 고른 섹션이 지금 고름의 것인가 - 고를 때의 커서 묶음이 아직 고른 묶음들 안에 있다(Shift로 넓혀 커서가 옮겨 가도 그대로) */
export function isPickedForSubject(pick: PickState, pickedFor: number | null): boolean {
  return pickedFor !== null && pick.groups.includes(pickedFor);
}

/** Preview To-be 판에 넘길 나무 고른 섹션 - 지금 고름의 것이면 그것, As-is를 하나도 고르지 않았으면(As-is 없는 묶음 등) 그래도 그것을 짚는다.
 * 보내기(pickEnterTarget)는 이 값이 아니라 isPickedForSubject를 따른다 - 보낼 As-is가 없으면 막힌 채다(사용자 결정 2026-12-09, 넘김 M) */
export function readPreviewPickedNodeId(pick: PickState, pickedFor: number | null, pickedNodeId: number | null): number | null {
  const isPickEmpty = pick.groups.length === 0 && pick.lines.length === 0;
  return isPickEmpty || isPickedForSubject(pick, pickedFor) ? pickedNodeId : null;
}

export interface AssignTargetInput {
  candidates: readonly RecommendCandidate[];
  /** 추천을 다시 받는 중 - 보이는 후보가 낡았을 수 있어 첫 추천으로 보내지 않는다 */
  isLoading: boolean;
  /** 나무에서 고른 섹션 - 찾기로 숨긴 고름을 뺀 값(readFoundPick, 사용자 요청 2026-12-06): 찾는 동안 걸리지 않은 고름으로는 보내지 않는다 */
  pickedNodeId: number | null;
  /** 나무에서 고른 섹션이 지금 고름의 것(isPickedForSubject) */
  pickedForSubject: boolean;
}

/**
 * Enter · Assign이 보낼 섹션 - 지금 고름에서 나무로 고른 섹션이 있으면 그것, 없으면 첫 추천(받는 중이면 없음), 추천도 없으면 전에 고른 섹션.
 * 여러 묶음을 골랐으면 첫 묶음의 추천이다. 추천으로 보낸 것은 origin이 recommended · ai(getCandidateOrigin), 나무에서 고른 것은 human. 보낼 곳이 없으면 null
 */
export function pickAssignTarget({ candidates, isLoading, pickedNodeId, pickedForSubject }: AssignTargetInput): { nodeId: number; origin: MappingOrigin } | null {
  if (pickedNodeId !== null && pickedForSubject) return { nodeId: pickedNodeId, origin: "human" };
  if (isLoading) return null;
  const first = candidates[0];
  if (first !== undefined) return { nodeId: first.node_id, origin: getCandidateOrigin(first) };
  return pickedNodeId === null ? null : { nodeId: pickedNodeId, origin: "human" };
}

export interface EnterTargetInput extends AssignTargetInput {
  /** 사람이 가리킨 추천 카드(D20 suggest-model.findPointedIndex) - 있으면 그것이 먼저 */
  pointed: RecommendCandidate | undefined;
  /** 고른 묶음의 AI 순위를 기다리는 중(P4 suggest-model.isAiRankWaiting) - 추천 · 가리킨 카드는 없는 것이고, 사람이 나무에서 고른 섹션만 대상이다(사용자 요청 2026-12-06) */
  isAiWaiting: boolean;
}

/**
 * Enter · Assign이 지금 보낼 섹션 - 보내기(assign-board assign)와 두 Tree 사이의 Enter 선(link-lines.planTobeLinks enterNodeId)이 함께 읽는 판정 하나.
 * AI 순위를 기다리는 동안은 사람이 지금 고름에서 나무로 고른 섹션뿐(없으면 null - 첫 추천으로 가는 Enter는 막는다). 가리킨 카드가 있으면 그 카드(추천을 다시 받는 중이면 없음 - 보이는 카드가 낡았을 수 있다), 없으면 pickAssignTarget
 */
export function pickEnterTarget({ pointed, isAiWaiting, ...rest }: EnterTargetInput): { nodeId: number; origin: MappingOrigin } | null {
  if (isAiWaiting) return pickAlsoTarget(rest.pickedNodeId, rest.pickedForSubject);
  if (pointed !== undefined) return rest.isLoading ? null : { nodeId: pointed.node_id, origin: getCandidateOrigin(pointed) };
  return pickAssignTarget(rest);
}

/** Also(Ctrl+Enter)가 보낼 섹션 - 지금 고름에서 나무로 고른 것만. 앞 묶음에서 고른 섹션은 쓰지 않는다(1:다 대상이 엉뚱한 묶음에 붙는다). 없으면 null */
export function pickAlsoTarget(pickedNodeId: number | null, pickedForSubject: boolean): { nodeId: number; origin: MappingOrigin } | null {
  return pickedNodeId !== null && pickedForSubject ? { nodeId: pickedNodeId, origin: "human" } : null;
}

/** 추천 후보를 눌러 받은 출처(N12-R8) - 근거에 AI가 있으면 ai, 글자 겹침 · 앞 묶음뿐이면 recommended. 나무에서 고른 것은 human(부른 쪽) */
export function getCandidateOrigin(candidate: RecommendCandidate): MappingOrigin {
  return candidate.basis.includes("ai") ? "ai" : "recommended";
}

function hasAiCandidate(candidates: readonly RecommendCandidate[]): boolean {
  return candidates.some((candidate) => candidate.basis.includes("ai"));
}

/**
 * 보일 후보 - 새로 받은 후보를 쓰되, AI 순위가 막 도착한 묶음(앞에 보인 후보에 AI가 없고 새 후보에 있다)을 사람이 이미 보냈으면 앞의 후보를
 * 그대로 둔다(N12-R11 - 숫자 글쇠가 가리키는 섹션이 사람이 누르는 사이에 바뀌지 않게). 차례 · 근거는 서버가 합친 그대로다(G15).
 */
export function keepShownCandidates(
  shown: ReadonlyMap<number, readonly RecommendCandidate[]>,
  incoming: ReadonlyMap<number, readonly RecommendCandidate[]>,
  isSent: (groupId: number) => boolean,
): Map<number, readonly RecommendCandidate[]> {
  const next = new Map<number, readonly RecommendCandidate[]>();
  for (const [groupId, candidates] of incoming) {
    const before = shown.get(groupId);
    const isAiArrival = before !== undefined && !hasAiCandidate(before) && hasAiCandidate(candidates);
    next.set(groupId, isAiArrival && isSent(groupId) ? before : candidates);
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

/** 대상 행의 바뀌지 않음 칩 - 서버가 보낸 값을 그린다. 판정하지 않는 행(Deleted · N/A)은 null */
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
  /** To-be 줄의 마디 라벨(서버의 format_node_label) */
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
      return { basis: pair.basis, asis: diff.before, tobe: diff.after, tobeLabel: tobeLine?.node_label ?? null, ...icons };
    }
    return {
      basis: pair.basis,
      asis: asis === null ? null : [{ text: asis, changed: false }],
      tobe: tobe === null ? null : [{ text: tobe, changed: false }],
      tobeLabel: tobeLine?.node_label ?? null,
      ...icons,
    };
  });
}
