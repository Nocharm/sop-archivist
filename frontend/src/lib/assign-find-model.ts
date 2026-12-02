// Assign 같은 문장 찾기(F7)의 순수 모델 - 화면에 받은 New 문장 목록(written-sentences)에서 글을 찾아 문서마다 걸린 문장을 센다. 서버에 묻지 않는다(F7-R8).
// 맞춤은 같은 글 정규화(identity-text normalizeIdentity, 공용 계약 C2) 뒤 부분 일치, 표 칸 문장도 찾고 숨긴 구역(F9)의 문장은 뺀다.
import type { WrittenSentence } from "@/lib/api-sop";
import { normalizeIdentity } from "@/lib/identity-text";
import { isTextTarget } from "./target-kind";

/** 찾을 문장 하나 - needle은 미리 정규화해 둔 글(글자를 칠 때마다 모든 문장을 다시 정규화하지 않게) */
export interface FindEntry {
  targetId: number;
  needle: string;
}

/** 찾을 New 문서 하나 - entries는 문서 순서(문장 줄, 표 줄이면 그 칸들 행 → 열), 숨긴 줄과 그 칸은 이미 빠졌다. buildFindDocs가 만든다 */
export interface NewDocView {
  docId: number;
  /** 문서 번호(SOP-0300 …) - 보낼 곳의 문서마다 줄 */
  code: string;
  entries: readonly FindEntry[];
}

/** 걸린 문장 하나 - 문서 순서 */
export interface FindHit {
  docId: number;
  targetId: number;
}

/** 문서 하나의 걸림 - 걸린 문서만, 넘겨받은 문서 차례대로 */
export interface FindDocHits {
  docId: number;
  code: string;
  targetIds: readonly number[];
}

export interface FindResult {
  /** 견준 글(정규화 뒤 소문자) - 비면 아무것도 찾지 않는다 */
  needle: string;
  docs: readonly FindDocHits[];
  /** 모든 걸림을 문서 차례 · 문서 순서로 - Enter · Shift+Enter가 밟는다 */
  hits: readonly FindHit[];
}

/** 견줄 꼴 - 같은 글 정규화에 대소문자만 더 접는다(브라우저 찾기처럼 "the scope"로 "The scope"를 찾는다) */
function toNeedle(text: string): string {
  return normalizeIdentity(text).toLowerCase();
}

/**
 * New 문장 목록(written-sentences, 문서 차례 · 문서 순서)을 문서마다 찾을 꼴로 - 문장 줄(새로 올린 문서는 제목 줄도, F8)의 글과 표 칸 글을 보고, 그림 · 표 줄 자체의 글은 보지 않는다
 * (표는 칸이 걸린다). 사람이 숨긴 줄(is_hidden)은 칸까지 뺀다. 목록이 바뀔 때만 부른다(화면은 memo)
 */
export function buildFindDocs(rows: readonly Pick<WrittenSentence, "target_doc_id" | "doc_code" | "target_id" | "kind" | "text" | "is_hidden" | "table">[]): NewDocView[] {
  const byDoc = new Map<number, { docId: number; code: string; entries: FindEntry[] }>();
  for (const row of rows) {
    const doc = byDoc.get(row.target_doc_id) ?? { docId: row.target_doc_id, code: row.doc_code, entries: [] };
    byDoc.set(row.target_doc_id, doc);
    if (row.is_hidden) continue;
    if (isTextTarget(row.kind)) doc.entries.push({ targetId: row.target_id, needle: toNeedle(row.text) });
    // 칸은 행 → 열 차례(같은 칸의 번역은 받은 차례)
    const cells = [...(row.table?.cells ?? [])].sort((a, b) => a.row - b.row || a.col - b.col);
    for (const cell of cells) doc.entries.push({ targetId: cell.target_id, needle: toNeedle(cell.text) });
  }
  return [...byDoc.values()];
}

/** New 문서들에서 글을 찾는다(정규화 + 부분 일치). hidden은 숨긴 구역의 새 문장 id(classify-model collectHiddenTargetIds) - 숨긴 줄의 칸까지 빠진다 */
export function findInNewDocs(query: string, docs: readonly NewDocView[], hidden: ReadonlySet<number>): FindResult {
  const needle = toNeedle(query);
  if (needle === "") return { needle, docs: [], hits: [] };
  const found: FindDocHits[] = [];
  for (const doc of docs) {
    const targetIds = doc.entries.filter((entry) => !hidden.has(entry.targetId) && entry.needle.includes(needle)).map((entry) => entry.targetId);
    if (targetIds.length > 0) found.push({ docId: doc.docId, code: doc.code, targetIds });
  }
  return { needle, docs: found, hits: found.flatMap((doc) => doc.targetIds.map((targetId) => ({ docId: doc.docId, targetId }))) };
}

/**
 * Enter(1) · Shift+Enter(-1)로 갈 걸림의 차례 - 끝에서 처음으로 돈다. at이 없으면(아직 밟지 않음) 지금 연 문서의 첫 걸림부터, 그 문서에 없으면 첫 걸림.
 * 걸림이 없으면 null
 */
export function stepFindHit(result: FindResult, at: number | null, step: 1 | -1, openDocId: number | null): number | null {
  const count = result.hits.length;
  if (count === 0) return null;
  if (at === null || at >= count) {
    const inDoc = result.hits.findIndex((hit) => hit.docId === openDocId);
    if (inDoc < 0) return step === 1 ? 0 : count - 1;
    return step === 1 ? inDoc : result.hits.findLastIndex((hit) => hit.docId === openDocId);
  }
  return (at + step + count) % count;
}

/** 그 문서의 걸린 문장 id - New 용지 접기(paper-fold-model mapFindMatches)에 넘긴다 */
export function listDocHits(result: FindResult, docId: number | null): number[] {
  return result.docs.find((doc) => doc.docId === docId)?.targetIds.slice() ?? [];
}
