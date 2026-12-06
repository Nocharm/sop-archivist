// 사유(Justification) 화면 셈(2026-12-06 명세 §3) - 입력 칸의 다시 쓰기 제안과 Batch 탭 사유 갈래의 고유값 목록(정렬 · 거름 · 바꾸기 확인).
// 고유값과 같은 글 판정은 서버(GET /justifications - mappings.normalize_justification)가 정한다 - 여기는 받은 목록을 늘어놓고 거르기만 한다(판정 사본 아님).
import type { BundleJustification, MappingWrite, Phrase } from "./api-assign";
import { filterPhrases } from "./assign-model";

export interface JustificationSuggestion {
  text: string;
  /** bundle = 이 묶음에서 쓴 사유(행 수), list = 전사 사유 목록(쓴 수) */
  source: "bundle" | "list";
  count: number;
}

const SUGGESTION_LIMIT = 8; // 칸 아래 제안 수 - 늘리면 인스펙터가 길어져 보낸 곳 카드가 밀린다

/**
 * 다시 쓰기 제안(v1처럼) - 이 묶음에서 쓴 사유(많이 쓴 것부터)를 먼저, 그다음 사유 목록(최근에 쓴 것부터). 같은 글은 한 번(서버가 앞뒤 공백을 걷어 보낸 글
 * 그대로 견준다 - 같은 글 판정을 새로 하지 않는다). 친 글이 든 것만(filterPhrases - 친 글과 똑같은 것은 뺀다)
 */
export function listJustificationSuggestions(own: readonly BundleJustification[], phrases: readonly Phrase[], typed: string, limit = SUGGESTION_LIMIT): JustificationSuggestion[] {
  const merged: JustificationSuggestion[] = [];
  const seen = new Set<string>();
  const byRows = [...own].sort((a, b) => b.rows - a.rows);
  for (const item of byRows) {
    if (seen.has(item.text)) continue;
    seen.add(item.text);
    merged.push({ text: item.text, source: "bundle", count: item.rows });
  }
  for (const phrase of phrases) {
    if (seen.has(phrase.text)) continue;
    seen.add(phrase.text);
    merged.push({ text: phrase.text, source: "list", count: phrase.use_count });
  }
  return filterPhrases(merged, typed, limit);
}

export type JustificationOrder = "asc" | "desc";

/** 사유 갈래의 보이는 목록 - 거름(친 글이 든 것, 대소문자 무시) 뒤 차례. 서버가 대소문자를 접은 글 차례(오름)로 보내므로 내림은 뒤집기만 한다 */
export function listShownJustifications(items: readonly BundleJustification[], query: string, order: JustificationOrder): BundleJustification[] {
  const needle = query.trim().toLowerCase();
  const found = needle === "" ? [...items] : items.filter((item) => item.text.toLowerCase().includes(needle));
  return order === "asc" ? found : found.reverse();
}

export type ReplacePlan = { kind: "same" } | { kind: "replace" | "clear"; rows: number };

/** 고친 글을 보내면 무엇이 되나 - 확인 한 줄("n행이 바뀝니다" · 비우면 "n행의 사유를 지웁니다")과 단추 켜짐. 앞뒤 공백만 걷는다(서버도 같다) */
export function planJustificationReplace(item: BundleJustification, draft: string): ReplacePlan {
  const next = draft.trim();
  if (next === item.text) return { kind: "same" };
  return { kind: next === "" ? "clear" : "replace", rows: item.rows };
}

/** 바꾸기 응답의 결과 수 - 사유가 바뀐 행 수(서버가 돌려준 rows_changed). 바뀐 것이 없으면 0 */
export function countReplacedRows(write: MappingWrite): number {
  return write.changed ? write.rows_changed.length : 0;
}
