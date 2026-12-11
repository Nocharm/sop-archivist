// Batch 탭(사용자 결정 2026-12-06)의 화면 셈 - 서버가 판정해 보낸 후보 목록(GET /exact-matches)을 As-is 문서로 세고 거르고, 체크한 것을 고른다.
// 무엇이 글자까지 같은지는 서버(exact_match.match_exact_paragraphs) 한 곳이 정한다 - 여기는 받은 목록을 나누고 세기만 한다(판정 사본 아님).
import type { ExactMatch, MappingWrite } from "./api-assign";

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

/** 보낼 후보 - 보이는 것 가운데 체크를 뺀 것이 아닌 것(기본은 모두 체크) */
export function listCheckedMatches(shown: readonly ExactMatch[], unchecked: ReadonlySet<number>): ExactMatch[] {
  return shown.filter((item) => !unchecked.has(item.paragraph_id));
}

export type CheckAll = "all" | "some" | "none";

/** 머리 "모두 고르기" 칸의 모양 */
export function readCheckAll(shown: readonly ExactMatch[], unchecked: ReadonlySet<number>): CheckAll {
  const n = listCheckedMatches(shown, unchecked).length;
  return n === 0 ? "none" : n === shown.length ? "all" : "some";
}

/** 보이는 후보를 모두 체크하거나 모두 뺀다 - 거름 밖의 체크는 그대로 둔다 */
export function setAllChecked(shown: readonly ExactMatch[], unchecked: ReadonlySet<number>, isChecked: boolean): ReadonlySet<number> {
  const next = new Set(unchecked);
  for (const item of shown) {
    if (isChecked) next.delete(item.paragraph_id);
    else next.add(item.paragraph_id);
  }
  return next;
}

/** 후보 하나의 체크를 바꾼다 */
export function setOneChecked(unchecked: ReadonlySet<number>, paragraphId: number, isChecked: boolean): ReadonlySet<number> {
  if (unchecked.has(paragraphId) !== isChecked) return unchecked;
  const next = new Set(unchecked);
  if (isChecked) next.delete(paragraphId);
  else next.add(paragraphId);
  return next;
}

export interface BatchFocus {
  paragraphId: number;
  /** 그 후보가 갈 To-be 문단 - 화면의 나무에 없으면(그새 합쳐지거나 지워짐) null */
  targetId: number | null;
}

/** 목록 줄을 눌렀다 - 커서가 갈 As-is 문단과 To-be Tree에서 보이게 할 문단(고르지는 않는다 - 보내기는 Batch 단추로만, 사용자 요청 2026-12-06). tobeIndex는 To-be 문단 색인 */
export function readBatchFocus(item: ExactMatch, tobeIndex: ReadonlyMap<number, unknown>): BatchFocus {
  return { paragraphId: item.paragraph_id, targetId: tobeIndex.has(item.target_paragraph_id) ? item.target_paragraph_id : null };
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
