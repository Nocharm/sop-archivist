// Batch 탭(사용자 결정 2026-12-06, 넓힘 2026-12-15)의 화면 셈 - 서버가 판정해 보낸 후보 목록(GET /exact-matches)을 As-is 문서로 세고 거르고, 체크한 것을 고른다.
// 무엇이 후보인지 · 차례 · 처음 체크는 서버(exact_match.match_batch_paragraphs) 한 곳이 정한다 - 여기는 받은 목록을 나누고 세기만 한다(판정 사본 아님).
import type { BatchMeaning, BatchParams, ExactMatch, MappingWrite } from "./api-assign";
import type { BatchLinkTarget } from "./link-lines";

/** 낱말 적중률 조절(%) - 서버 exact_match.HIT_LOW · HIT_HIGH와 같다(ui-prefs batchHit의 값들) */
export const BATCH_HIT = { min: 50, max: 100, step: 5 } as const;
/** 글자 하한 조절(글자) - 서버 MIN_CHARS_LOW · MIN_CHARS_HIGH, basis는 카드 · Excel이 쓰는 기본(unchanged_rules.CONTAINED_MIN_CHARS) */
export const BATCH_MIN_CHARS = { min: 5, max: 40, step: 1, basis: 15 } as const;
export const BATCH_MEANINGS: readonly BatchMeaning[] = ["off", "wide", "normal", "narrow"];

/** 기억한 조절값(글) → 요청의 조절값 */
export function readBatchParams(hit: string, minChars: string, meaning: BatchMeaning): BatchParams {
  return { hit: Number(hit), min_chars: Number(minChars), meaning };
}

/** 체크를 사람이 바꾼 것 - 바꾸지 않은 후보는 서버의 처음 체크(is_preselected)를 따른다 */
export type CheckOverrides = ReadonlyMap<number, boolean>;

export function isMatchChecked(item: ExactMatch, overrides: CheckOverrides): boolean {
  return overrides.get(item.paragraph_id) ?? item.is_preselected;
}

export interface DocumentCount {
  documentId: number;
  n: number;
}

/** As-is 문서마다의 후보 수 - 받은 차례(문서 차례)로 */
export function countByDocument(items: readonly ExactMatch[]): DocumentCount[] {
  const counts = new Map<number, number>();
  for (const item of items) counts.set(item.document_id, (counts.get(item.document_id) ?? 0) + 1);
  return [...counts].map(([documentId, n]) => ({ documentId, n }));
}

/** 고른 As-is 문서가 아직 목록에 있으면 그것, 없으면 null(전부) - 그 문서의 후보를 다 보내면 거름이 저절로 풀린다 */
export function readShownDocument(items: readonly ExactMatch[], documentId: number | null): number | null {
  return documentId !== null && items.some((item) => item.document_id === documentId) ? documentId : null;
}

/** 보이는 후보 - 문서 거름(null이면 전부) */
export function listShownMatches(items: readonly ExactMatch[], documentId: number | null): ExactMatch[] {
  return documentId === null ? [...items] : items.filter((item) => item.document_id === documentId);
}

/** 보낼 후보 - 보이는 것 가운데 체크한 것(처음 체크는 서버가 정한다 - 한 곳인 Same text) */
export function listCheckedMatches(shown: readonly ExactMatch[], overrides: CheckOverrides): ExactMatch[] {
  return shown.filter((item) => isMatchChecked(item, overrides));
}

export type CheckAll = "all" | "some" | "none";

/** 머리 "모두 고르기" 칸의 모양 */
export function readCheckAll(shown: readonly ExactMatch[], overrides: CheckOverrides): CheckAll {
  const n = listCheckedMatches(shown, overrides).length;
  return n === 0 ? "none" : n === shown.length ? "all" : "some";
}

/** 보이는 후보를 모두 체크하거나 모두 뺀다 - 거름 밖의 체크는 그대로 둔다 */
export function setAllChecked(shown: readonly ExactMatch[], overrides: CheckOverrides, isChecked: boolean): CheckOverrides {
  const next = new Map(overrides);
  for (const item of shown) next.set(item.paragraph_id, isChecked);
  return next;
}

/** 후보 하나의 체크를 바꾼다 */
export function setOneChecked(overrides: CheckOverrides, paragraphId: number, isChecked: boolean): CheckOverrides {
  if (overrides.get(paragraphId) === isChecked) return overrides;
  return new Map(overrides).set(paragraphId, isChecked);
}

export interface BatchFocus {
  paragraphId: number;
  /** 그 후보가 갈 To-be 문단 모두(줄 단위면 split, 아니면 places 차례 - 맨 앞이 펼쳐 보일 곳) - 화면의 나무에 없는 곳(그새 합쳐지거나 지워짐)은 뺀다.
   * 줄마다 짚을 To-be 줄은 좁혀 보낼 줄, 없으면 근거 줄(Similar) */
  targets: BatchLinkTarget[];
}

/** 목록 줄을 눌렀다 - 커서가 갈 As-is 문단과 To-be Tree에서 보이고 선을 이을 문단(고르지는 않는다 - 보내기는 Batch 단추로만, 사용자 요청 2026-12-06). tobeIndex는 To-be 문단 색인 */
export function readBatchFocus(item: ExactMatch, tobeIndex: ReadonlyMap<number, unknown>): BatchFocus {
  const destinations = item.split.length > 0 ? item.split : item.places;
  const all = destinations.length > 0 ? destinations.map((place) => ({ paragraphId: place.target_paragraph_id, lineIds: place.line_ids.length > 0 ? place.line_ids : place.reason_line_ids })) : [{ paragraphId: item.target_paragraph_id, lineIds: [] }];
  return { paragraphId: item.paragraph_id, targets: all.filter((target) => tobeIndex.has(target.paragraphId)) };
}

export interface BatchResult {
  sent: number;
  skipped: number;
}

/** Batch 보내기 응답의 결과 수 - 보낸 수 · 그새 배정돼 건너뛴 수(서버 값). 다른 저장 응답이면 null */
export function readBatchResult(write: MappingWrite): BatchResult | null {
  if (!("sent" in write) || !("skipped" in write)) return null;
  const { sent, skipped } = write;
  return typeof sent === "number" && typeof skipped === "number" ? { sent, skipped } : null;
}
