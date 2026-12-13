// 두 Tree(As-is · To-be)가 함께 쓰는 찾기 맞춤 - 한 곳에만 둔다(사본 금지, 제품 명세 G15). 대소문자 · 연속 공백은 무시하고, 붙은 그대로(Exact)가 먼저,
// 낱말이 그 차례로 나오면(In order, 사이에 다른 말) 다음, 거의 같은 글의 줄(Similar - 찾는 글의 조각 대부분이 한 줄에), 낱말이 달라도 뜻이 가까운 줄(Meaning -
// 서버가 임베딩으로 가른 줄 id, lib/use-meaning-search.ts)이 마지막이다. 번호 · 한글도 같은 글로 본다.
// 도메인 판정이 아니라 보이기 계산이다(G15 밖). Similar는 사용자 결정 2026-12-06 - "에탄올 70%로 닦는다" ↔ "에탄올 70%로 문지른다".
// 설계: docs/design/2026-12-05-v2-ui-base.html 3-1, 층 2 "찾기 · 거름"(사용자 결정 2026-12-05 D14).

export type MatchKind = "exact" | "order" | "similar" | "meaning";

/** Similar의 글 단위 - 한국어는 글자 2-gram, 영어는 낱말 + 글자 3-gram(표현 단위가 달라 기준을 나눈다 - 사용자 결정 2026-12-06) */
export type SimilarScript = "ko" | "en";

export const SIMILAR_MIN_WORDS_EN = 3; // 영어 찾는 글이 Similar를 켜는 낱말 수(사용자 결정 2026-12-06 "3단어 이상") - 줄이면 두 낱말에도 엉뚱한 줄이 걸린다
export const SIMILAR_MIN_EOJEOL_KO = 2; // 한국어 찾는 글이 Similar를 켜는 어절(띄어쓰기 단위) 수 - 어절은 낱말 + 조사라 2어절이 영어 3낱말과 비슷한 양(가정)
export const SIMILAR_KO_SHARE = 0.5; // 섞인 글 - 글자(숫자 · 기호 빼고) 가운데 한글이 이 비율 이상이면 한국어 기준
/** Similar 수준 - 문서에 따라 너무 많이 · 적게 걸려 사람이 고른다(사용자 결정 2026-12-11). 값은 브라우저가 기억한다(lib/ui-prefs.ts similarLevel) */
export type SimilarLevel = "wide" | "normal" | "narrow";
export const SIMILAR_LEVELS: readonly SimilarLevel[] = ["wide", "normal", "narrow"];
/** 수준마다 찾는 글의 조각 가운데 한 줄에 있어야 하는 비율(0~1) - 올리면 거의 같은 글만, 내리면 낱말 몇 개만 겹쳐도 걸린다 */
export const SIMILAR_LEVEL_SHARE: Record<SimilarLevel, number> = { wide: 0.35, normal: 0.6, narrow: 0.8 };
const SIMILAR_TOKEN_SHARE = 0.6; // Similar 줄에서 칠할 토막의 조각이 찾는 글과 겹치는 비율 - 수준이 이보다 낮으면 그 수준을 따른다(걸렸는데 칠이 없는 줄을 줄인다)
const GRAM_CACHE_MAX = 60_000; // 글마다 조각 집합을 기억하는 수(글 종류 하나당) - 수천 줄 문서 몇 벌. 넘으면 비우고 다시 쌓는다(메모리 상한)

/** 찾는 글의 Similar 조각 - 기준 미만(짧은 찾는 글)이면 SearchQuery.similar가 null이다 */
export interface SimilarQuery {
  script: SimilarScript;
  grams: ReadonlySet<string>;
  /** 한 줄에 있어야 하는 조각 비율 - 고른 수준(SIMILAR_LEVEL_SHARE) */
  minShare: number;
}

/** 찾는 범위 - 찾기 줄의 Both · As-is · To-be */
export type SearchScope = "both" | "asis" | "tobe";
export const SEARCH_SCOPES: readonly SearchScope[] = ["both", "asis", "tobe"];

export interface SearchQuery {
  /** 소문자 · 공백 하나로 고른 찾는 글 - Exact는 이 글이 그대로 든 것 */
  phrase: string;
  /** phrase의 낱말 - In order는 이 낱말이 차례로 든 것(둘 이상일 때만) */
  words: readonly string[];
  /** Similar 조각 - 영어 낱말 3개 · 한국어 어절 2개 미만이면 null(Exact · In order만) */
  similar: SimilarQuery | null;
  /** 뜻이 가까운 줄의 id(서버 판정) - 끄거나 아직 받지 못했으면 null */
  meaning: ReadonlySet<number> | null;
}

/** 서버가 낸 뜻이 가까운 줄 가운데 고른 수준까지 - 넓은 수준은 좁은 수준의 줄을 품는다 */
export function listMeaningLines(hits: readonly { line_id: number; level: SimilarLevel }[], level: SimilarLevel): ReadonlySet<number> {
  const widest = SIMILAR_LEVELS.indexOf(level);
  return new Set(hits.filter((hit) => SIMILAR_LEVELS.indexOf(hit.level) >= widest).map((hit) => hit.line_id));
}

/**
 * 찾기 결과 없음(사용자 요청 2026-12-06) - 그 Tree에 찾는 글이 걸렸는데 맞은 것이 하나도 없다. 두 Tree가 이것으로 빈 상태를 가른다(한쪽만 0이면 그쪽만).
 * isPending - 찾기 글을 아직 받는 중(To-be 줄 글)이면 아니다: 받기 전 맞춤은 라벨 · 제목 · 첫 줄뿐이라 "없음"이 잠깐 떴다 사라진다
 */
export function isSearchEmpty(query: SearchQuery | null, nMatches: number | null | undefined, isPending = false): boolean {
  return query !== null && !isPending && nMatches === 0;
}

/** 빈 Tree의 까닭 - find: 찾기에 맞은 것이 없다 · filter: 상태 거름에 드는 문단이 없다 · outside: 찾기에는 걸렸는데 모두 거름 밖이다(nFound = 거름 없이 걸린 문단 수) */
export type TreeEmptyCause = { kind: "find" } | { kind: "filter" } | { kind: "outside"; nFound: number };

/**
 * As-is Tree가 빈 까닭(사용자 2026-12-13 F4) - 빈 상태가 까닭을 말하고 그에 맞는 단추(Clear find · Clear filter · Show all)를 둔다. 비지 않았으면 null.
 * nFoundUnfiltered - 거름 없이 찾기에만 걸린 문단 수(거름 · 찾기가 함께 걸려 맞은 것이 0일 때만 센다, 아니면 null). 찾기 글을 받는 중이면 isSearchEmpty처럼 기다린다
 */
export function readAsisEmptyCause(query: SearchQuery | null, nMatches: number | null | undefined, isFiltered: boolean, nFoundUnfiltered: number | null, isPending = false): TreeEmptyCause | null {
  if (nMatches !== 0) return null;
  if (query === null) return isFiltered ? { kind: "filter" } : null;
  if (isPending) return null;
  if (isFiltered && nFoundUnfiltered !== null && nFoundUnfiltered > 0) return { kind: "outside", nFound: nFoundUnfiltered };
  return { kind: "find" };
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

export function parseSearchQuery(raw: string, level: SimilarLevel = "normal", meaning: ReadonlySet<number> | null = null): SearchQuery | null {
  const phrase = normalizeSearchText(raw);
  if (phrase === "") return null;
  const words = phrase.split(" ");
  return { phrase, words, similar: buildSimilarQuery(phrase, words, SIMILAR_LEVEL_SHARE[level]), meaning };
}

// 조각을 뜰 토막 - 글자 · 숫자 · 기호 조각(% ‰ ° ℃)은 살리고(70%가 걸리게) 문장 부호 · 괄호는 버린다
const TOKEN = /[\p{L}\p{M}\p{N}%‰°℃]+/gu;
const HANGUL = /\p{Script=Hangul}/gu;
const LETTER = /\p{L}/gu;

function listTokens(text: string): string[] {
  return text.match(TOKEN) ?? [];
}

/** 한국어 기준인가 - 글자 가운데 한글 비율. 글자가 없으면(번호 · 숫자만) 영어 기준 */
function readSimilarScript(phrase: string): SimilarScript {
  const letters = phrase.match(LETTER)?.length ?? 0;
  const hangul = phrase.match(HANGUL)?.length ?? 0;
  return letters > 0 && hangul / letters >= SIMILAR_KO_SHARE ? "ko" : "en";
}

/** 토막 하나의 조각 - 한국어는 글자 2-gram(한 글자 토막은 그 글자), 영어는 낱말 하나 + 글자 3-gram(세 글자보다 짧으면 낱말만) */
function addTokenGrams(token: string, script: SimilarScript, out: Set<string>) {
  const chars = [...token];
  if (script === "ko") {
    if (chars.length === 1) out.add(chars[0]);
    for (let at = 0; at + 1 < chars.length; at += 1) out.add(chars[at] + chars[at + 1]);
    return;
  }
  out.add(`w:${token}`);
  for (let at = 0; at + 2 < chars.length; at += 1) out.add(`t:${chars[at]}${chars[at + 1]}${chars[at + 2]}`);
}

/** 글 하나의 조각 집합 - 한국어는 띄어쓰기를 지운 글 전체에서 2-gram(띄어쓰기가 달라도 같은 조각), 영어는 토막마다 */
function buildGrams(text: string, script: SimilarScript): Set<string> {
  const grams = new Set<string>();
  const tokens = listTokens(text);
  if (script === "ko") addTokenGrams(tokens.join(""), script, grams);
  else for (const token of tokens) addTokenGrams(token, script, grams);
  grams.delete("");
  return grams;
}

const GRAM_CACHE: Record<SimilarScript, Map<string, ReadonlySet<string>>> = { ko: new Map(), en: new Map() };

/** 찾기 글(이미 고른 글)의 조각 - 글자를 칠 때마다 수천 줄을 다시 뜨지 않게 글마다 한 번 */
function readGrams(text: string, script: SimilarScript): ReadonlySet<string> {
  const cache = GRAM_CACHE[script];
  let grams = cache.get(text);
  if (grams === undefined) {
    if (cache.size >= GRAM_CACHE_MAX) cache.clear();
    grams = buildGrams(text, script);
    cache.set(text, grams);
  }
  return grams;
}

function buildSimilarQuery(phrase: string, words: readonly string[], minShare: number): SimilarQuery | null {
  const script = readSimilarScript(phrase);
  const units = script === "ko" ? words.filter((word) => listTokens(word).length > 0).length : listTokens(phrase).length;
  if (units < (script === "ko" ? SIMILAR_MIN_EOJEOL_KO : SIMILAR_MIN_WORDS_EN)) return null;
  const grams = buildGrams(phrase, script);
  return grams.size === 0 ? null : { script, grams, minShare };
}

/** 찾는 글의 조각 가운데 이 조각 집합에 든 비율 */
function readGramShare(grams: ReadonlySet<string>, similar: SimilarQuery): number {
  let shared = 0;
  for (const gram of similar.grams) if (grams.has(gram)) shared += 1;
  return shared / similar.grams.size;
}

function isSimilarText(text: string, similar: SimilarQuery): boolean {
  return readGramShare(readGrams(text, similar.script), similar) >= similar.minShare;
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

/**
 * 찾기 글(buildSearchHaystack)이 맞는가 - Exact가 먼저, 낱말이 둘 이상이면 In order, 그다음 Similar(찾는 글이 기준 이상일 때만).
 * Similar는 줄 단위다 - pieces(묶음 · 섹션의 머리와 줄마다의 찾기 글)를 주면 그 가운데 한 줄이 문턱을 넘어야 한다(이은 글로 모아 넘는 것은 아니다).
 * 이은 글은 모든 줄의 조각을 다 가지니 먼저 이은 글로 걸러 수천 묶음에서도 걸릴 만한 묶음만 줄을 본다. pieces가 없으면 haystack이 곧 줄 하나다.
 * 글자로 걸리지 않으면 Meaning - lineIds(그 묶음 · 섹션의 줄) 가운데 하나가 서버가 낸 뜻이 가까운 줄이면 맞는다
 */
export function matchSearch(haystack: string, query: SearchQuery, pieces?: readonly string[], lineIds?: readonly number[]): MatchKind | null {
  if (haystack.includes(query.phrase)) return "exact";
  if (query.words.length > 1 && findInOrder(haystack, query.words) !== null) return "order";
  const similar = query.similar;
  if (similar !== null && isSimilarText(haystack, similar) && (pieces === undefined || pieces.some((piece) => isSimilarText(piece, similar)))) return "similar";
  const meaning = query.meaning;
  return meaning !== null && meaning.size > 0 && lineIds?.some((id) => meaning.has(id)) === true ? "meaning" : null;
}

export interface SearchItem {
  id: number;
  haystack: string;
  /** Similar를 줄 단위로 볼 줄마다의 찾기 글(matchSearch) - 없으면 haystack이 줄 하나다 */
  pieces?: readonly string[];
  /** 이 글이 품은 줄의 id - Meaning이 본다(없으면 Meaning으로는 걸리지 않는다) */
  lineIds?: readonly number[];
}

/** 맞는 것마다 그 종류 - 받은 차례 그대로 */
export function findSearchHits(items: Iterable<SearchItem>, query: SearchQuery): Map<number, MatchKind> {
  const hits = new Map<number, MatchKind>();
  for (const item of items) {
    const kind = matchSearch(item.haystack, query, item.pieces, item.lineIds);
    if (kind !== null) hits.set(item.id, kind);
  }
  return hits;
}

export interface SearchHit {
  tree: "asis" | "tobe";
  id: number;
  kind: MatchKind;
}

/** Enter · Shift+Enter가 도는 차례 - Exact 전부(As-is 다음 To-be) 뒤에 In order 전부, 그 뒤에 Similar, Meaning 전부. 같은 종류 안에서는 Tree 차례 */
export function orderSearchHits(asis: ReadonlyMap<number, MatchKind>, tobe: ReadonlyMap<number, MatchKind>): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const kind of ["exact", "order", "similar", "meaning"] as const) {
    for (const [id, found] of asis) if (found === kind) hits.push({ tree: "asis", id, kind });
    for (const [id, found] of tobe) if (found === kind) hits.push({ tree: "tobe", id, kind });
  }
  return hits;
}

/** 찾기 줄의 결과 수 - similar는 찾는 글이 Similar 기준 미만이면 null(칩을 그리지 않는다) */
export interface SearchCounts {
  exact: number;
  order: number;
  similar: number | null;
  /** 뜻으로 찾지 않았으면(꺼짐 · 기다리는 중) null */
  meaning: number | null;
}

export function countSearchHits(hits: readonly SearchHit[], query: SearchQuery): SearchCounts {
  const count = (kind: MatchKind) => hits.filter((hit) => hit.kind === kind).length;
  return { exact: count("exact"), order: count("order"), similar: query.similar === null ? null : count("similar"), meaning: query.meaning === null ? null : count("meaning") };
}

/** 다음 · 앞 결과의 차례 - 끝에서 처음으로 돈다. 아직 간 곳이 없으면(-1) 앞으로는 처음, 뒤로는 끝. 결과가 없으면 -1 */
export function stepSearchHit(at: number, count: number, direction: 1 | -1): number {
  if (count === 0) return -1;
  if (at < 0 || at >= count) return direction > 0 ? 0 : count - 1;
  return (at + direction + count) % count;
}

/**
 * last에서 다음 · 앞 결과 - 자리 번호가 아니라 그 줄을 찾아 이어 간다. 뜻으로 찾은 줄이 뒤늦게 더해져도 처음으로 돌아가지 않는다.
 * last가 결과에 이제 없으면(거름에서 빠짐) 처음 · 끝부터
 */
export function stepFromHit(hits: readonly SearchHit[], last: SearchHit | null, direction: 1 | -1): SearchHit | null {
  const at = last === null ? -1 : hits.findIndex((hit) => hit.tree === last.tree && hit.id === last.id);
  return hits[stepSearchHit(at, hits.length, direction)] ?? null;
}

/** 찾을 곳을 차례로 돌린다 - Both → As-is → To-be → Both(찾는 중의 Shift+/, 사용자 요청 2026-12-08) */
export function stepSearchScope(scope: SearchScope): SearchScope {
  return SEARCH_SCOPES[(SEARCH_SCOPES.indexOf(scope) + 1) % SEARCH_SCOPES.length];
}

export interface MarkPiece {
  text: string;
  /** exact = 진한 형광, order = 옅은 형광, similar = 더 옅은 형광, null = 칠 없음(meaning은 칠할 글자가 없다 - 줄 앞 표지만) */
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
 * 그려진 칸(번호 · 글)의 칠 조각 - kind는 그 줄의 판정(matchSearch)이다: exact면 Exact가 든 자리를 모두 진하게, order면 In order 낱말을 옅게,
 * similar면 찾는 글과 조각을 함께 가진 토막(토막 조각의 SIMILAR_TOKEN_SHARE 이상)을 더 옅게. 칠 등급이 판정과 늘 같다.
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
  } else if (kind === "order") {
    if (query.words.length > 1) for (const [start, end] of findInOrder(folded.text, query.words) ?? []) spreadRange(folded, start, end, "order", ranges);
  } else if (kind === "similar" && query.similar !== null) {
    for (const token of folded.text.matchAll(TOKEN)) {
      const grams = new Set<string>();
      addTokenGrams(token[0], query.similar.script, grams);
      let shared = 0;
      for (const gram of grams) if (query.similar.grams.has(gram)) shared += 1;
      if (grams.size > 0 && shared / grams.size >= Math.min(SIMILAR_TOKEN_SHARE, query.similar.minShare)) spreadRange(folded, token.index, token.index + token[0].length, "similar", ranges);
    }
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
