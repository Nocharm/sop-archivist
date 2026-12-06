// 두 Tree(As-is · To-be)가 함께 쓰는 찾기 맞춤 - 한 곳에만 둔다(사본 금지, 장부 0.3). 대소문자 · 연속 공백은 무시하고, 붙은 그대로(Exact)가 먼저,
// 낱말이 그 차례로 나오면(In order, 사이에 다른 말) 다음이다. 번호 · 한글도 같은 글로 본다. 도메인 판정이 아니라 보이기 계산이다(G15 밖).
// 설계: docs/design/2026-12-05-v2-ui-base.html 3-1, 층 2 "찾기 · 거름"(사용자 결정 2026-12-05 D14).

export type MatchKind = "exact" | "order";

/** 찾는 범위 - 찾기 줄의 Both · As-is · To-be */
export type SearchScope = "both" | "asis" | "tobe";
export const SEARCH_SCOPES: readonly SearchScope[] = ["both", "asis", "tobe"];

export interface SearchQuery {
  /** 소문자 · 공백 하나로 고른 찾는 글 - Exact는 이 글이 그대로 든 것 */
  phrase: string;
  /** phrase의 낱말 - In order는 이 낱말이 차례로 든 것(둘 이상일 때만) */
  words: readonly string[];
}

/**
 * 찾기 결과 없음(사용자 요청 2026-12-06) - 그 Tree에 찾는 글이 걸렸는데 맞은 것이 하나도 없다. 두 Tree가 이것으로 빈 상태를 가른다(한쪽만 0이면 그쪽만).
 * isPending - 찾기 글을 아직 받는 중(To-be 줄 글)이면 아니다: 받기 전 맞춤은 라벨 · 제목 · 첫 줄뿐이라 "없음"이 잠깐 떴다 사라진다
 */
export function isSearchEmpty(query: SearchQuery | null, nMatches: number | null | undefined, isPending = false): boolean {
  return query !== null && !isPending && nMatches === 0;
}

/** 찾기에 쓰는 글 - 소문자, 연속 공백은 하나, 앞뒤 공백 없음 */
export function normalizeSearchText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** 칸 여럿(번호 · 글 · 숨은 글)을 이은 찾기 글 - 번호와 글에 걸친 찾는 글("7.2.1 remove")도 맞게 공백 하나로 잇는다. 미리 만들어 두고 글자를 칠 때마다 다시 만들지 않는다 */
export function buildSearchHaystack(fields: readonly string[]): string {
  return normalizeSearchText(fields.join(" "));
}

/** 번호로 쓰이는 앞머리 - 열쇠 · 라벨이 글머리에 그대로 들어 있을 때 떼는 글자(점 · 괄호 · 줄표 · 쌍점) */
const LEAD_SEPARATORS = /^[\s.)\]:\-–·]+/;

/**
 * F로 고른 줄의 글을 찾기 칸에 넣을 때의 글(P7) - 번호를 뺀 제목, 제목이 비면 번호다. 제목 앞에 번호가 그대로 붙어 있으면(예: "7.2 Remove …") 그 번호를 뗀다.
 * 두 Tree(묶음의 열쇠 · 머리 글, 마디의 라벨 · 제목)가 같은 함수를 쓴다
 */
export function pickSearchSeed(title: string, number: string): string {
  const head = number.trim();
  let text = title.trim();
  if (head !== "" && text.toLowerCase().startsWith(head.toLowerCase())) text = text.slice(head.length).replace(LEAD_SEPARATORS, "");
  text = text.replace(/\s+/g, " ").trim();
  return text === "" ? head : text;
}

/** 찾기 칸에 넣을 글의 길이 한도(글자) - 넘치면 낱말 경계에서 자른다. 앞부분이 Exact로 자기 줄에 맞으니 잘라도 그 줄을 찾는다 */
export const SEARCH_SEED_MAX = 80;

export function clipSearchSeed(text: string, max: number = SEARCH_SEED_MAX): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut.slice(0, max)).trim();
}

export function parseSearchQuery(raw: string): SearchQuery | null {
  const phrase = normalizeSearchText(raw);
  return phrase === "" ? null : { phrase, words: phrase.split(" ") };
}

/** 낱말이 차례로 나오는 자리 - 낱말마다 [시작, 끝), 없으면 null */
function findInOrder(text: string, words: readonly string[]): [number, number][] | null {
  const cuts: [number, number][] = [];
  let from = 0;
  for (const word of words) {
    const at = text.indexOf(word, from);
    if (at < 0) return null;
    cuts.push([at, at + word.length]);
    from = at + word.length;
  }
  return cuts;
}

/** 찾기 글(buildSearchHaystack)이 맞는가 - Exact가 먼저, 낱말이 둘 이상이면 In order */
export function matchSearch(haystack: string, query: SearchQuery): MatchKind | null {
  if (haystack.includes(query.phrase)) return "exact";
  if (query.words.length > 1 && findInOrder(haystack, query.words) !== null) return "order";
  return null;
}

export interface SearchItem {
  id: number;
  haystack: string;
}

/** 맞는 것마다 그 종류 - 받은 차례 그대로 */
export function findSearchHits(items: Iterable<SearchItem>, query: SearchQuery): Map<number, MatchKind> {
  const hits = new Map<number, MatchKind>();
  for (const item of items) {
    const kind = matchSearch(item.haystack, query);
    if (kind !== null) hits.set(item.id, kind);
  }
  return hits;
}

export interface SearchHit {
  tree: "asis" | "tobe";
  id: number;
  kind: MatchKind;
}

/** Enter · Shift+Enter가 도는 차례 - Exact 전부(As-is 다음 To-be) 뒤에 In order 전부. 같은 종류 안에서는 Tree 차례 */
export function orderSearchHits(asis: ReadonlyMap<number, MatchKind>, tobe: ReadonlyMap<number, MatchKind>): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const kind of ["exact", "order"] as const) {
    for (const [id, found] of asis) if (found === kind) hits.push({ tree: "asis", id, kind });
    for (const [id, found] of tobe) if (found === kind) hits.push({ tree: "tobe", id, kind });
  }
  return hits;
}

/** 다음 · 앞 결과의 차례 - 끝에서 처음으로 돈다. 아직 간 곳이 없으면(-1) 앞으로는 처음, 뒤로는 끝. 결과가 없으면 -1 */
export function stepSearchHit(at: number, count: number, direction: 1 | -1): number {
  if (count === 0) return -1;
  if (at < 0 || at >= count) return direction > 0 ? 0 : count - 1;
  return (at + direction + count) % count;
}

export interface MarkPiece {
  text: string;
  /** exact = 진한 형광, order = 옅은 형광, null = 칠 없음 */
  mark: MatchKind | null;
}

interface FoldedFields {
  text: string;
  /** 고른 글의 글자마다 원래 칸(-1 = 이은 공백) · 원래 글의 [시작, 끝) */
  field: number[];
  start: number[];
  end: number[];
}

/** normalizeSearchText와 같은 고르기를 칸마다 하되 고른 글자가 원래 어디였는지 적어 둔다 - 칠할 줄(그려진 줄)에만 쓴다 */
function foldFields(fields: readonly string[]): FoldedFields {
  const folded: FoldedFields = { text: "", field: [], start: [], end: [] };
  let pendingSpace = false;
  fields.forEach((value, fieldIndex) => {
    if (folded.text !== "") pendingSpace = true;
    let at = 0;
    for (const char of value) {
      const from = at;
      at += char.length;
      if (/\s/.test(char)) {
        if (folded.text !== "") pendingSpace = true;
        continue;
      }
      if (pendingSpace) {
        folded.text += " ";
        folded.field.push(-1);
        folded.start.push(0);
        folded.end.push(0);
        pendingSpace = false;
      }
      for (const unit of char.toLowerCase()) {
        folded.text += unit;
        folded.field.push(fieldIndex);
        folded.start.push(from);
        folded.end.push(at);
      }
    }
  });
  return folded;
}

/** 고른 글의 [시작, 끝)을 칸마다의 원래 자리로 */
function spreadRange(folded: FoldedFields, from: number, to: number, mark: MatchKind, out: [number, number, MatchKind][][]) {
  const spans = new Map<number, [number, number]>();
  for (let k = from; k < to; k += 1) {
    const fieldIndex = folded.field[k];
    if (fieldIndex < 0) continue;
    const span = spans.get(fieldIndex);
    if (span === undefined) spans.set(fieldIndex, [folded.start[k], folded.end[k]]);
    else span[1] = Math.max(span[1], folded.end[k]);
  }
  for (const [fieldIndex, [start, end]] of spans) out[fieldIndex].push([start, end, mark]);
}

/**
 * 그려진 칸(번호 · 글)의 칠 조각 - kind는 그 줄의 판정(matchSearch)이다: exact면 Exact가 든 자리를 모두 진하게, order면 In order 낱말을 옅게. 칠 등급이 판정과 늘 같다.
 * 보이는 칸에 그 종류로 맞는 글이 없으면(줄 글 · 첫 줄처럼 숨은 글에서 맞았다) 칠 없음 - 화면은 isMarked로 가려 "in text" 표식을 단다.
 * 칸마다 조각 목록을 돌려준다(원래 글자 그대로, 이어 붙이면 원래 글)
 */
export function markSearchFields(fields: readonly string[], query: SearchQuery, kind: MatchKind): MarkPiece[][] {
  const folded = foldFields(fields);
  const ranges: [number, number, MatchKind][][] = fields.map(() => []);
  if (kind === "exact") {
    for (let from = folded.text.indexOf(query.phrase); from >= 0; from = folded.text.indexOf(query.phrase, from + query.phrase.length)) {
      spreadRange(folded, from, from + query.phrase.length, "exact", ranges);
    }
  } else if (query.words.length > 1) {
    for (const [start, end] of findInOrder(folded.text, query.words) ?? []) spreadRange(folded, start, end, "order", ranges);
  }
  return fields.map((value, fieldIndex) => {
    const pieces: MarkPiece[] = [];
    let at = 0;
    for (const [start, end, mark] of ranges[fieldIndex].sort((a, b) => a[0] - b[0])) {
      if (end <= at) continue;
      if (start > at) pieces.push({ text: value.slice(at, start), mark: null });
      pieces.push({ text: value.slice(Math.max(at, start), end), mark });
      at = end;
    }
    if (at < value.length || pieces.length === 0) pieces.push({ text: value.slice(at), mark: null });
    return pieces;
  });
}

/** 칠 조각에 칠한 곳이 하나라도 있나 - 없으면 숨은 글에서 맞은 줄이다 */
export function isMarked(fields: readonly (readonly MarkPiece[])[]): boolean {
  return fields.some((pieces) => pieces.some((piece) => piece.mark !== null));
}
