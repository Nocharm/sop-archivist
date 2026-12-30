// To-be에만 있는 내용(New 탭)의 API 읽기 - 남은 것 · Excel에 실을 카드 · 뺀 것을 서버가 To-be 차례로 지어 보낸다(backend app/sop/tobe_only.py).
// 싣기 · 빼기 · 되돌리기는 따로 길이 없다 - 매핑 저장의 op `mark` · `remove` · `edit_row`다(lib/api-assign.ts).
import { apiFetch } from "./api";
import type { RowCard } from "./api-assign";

export interface ToBeOnlyLine {
  id: number;
  text: string;
}

interface ToBeOnlyParagraph {
  paragraph_id: number;
  document_id: number;
  label: string;
  title: string;
}

/** 남은 것 한 칸 - 문단째(paragraph)면 첫 본문 줄 하나, 받은 문단이면 새 줄(lines) 앞의 둘 */
export interface RemainingItem extends ToBeOnlyParagraph {
  kind: "paragraph" | "lines";
  lines: ToBeOnlyLine[];
  /** 보이지 않은 나머지 줄 수 */
  n_more: number;
  /** lines일 때 새 줄 수, paragraph면 0 */
  n_new: number;
  /** lines일 때 새 줄 전부(문서 차례), paragraph면 빈 목록 */
  new_line_ids: number[];
}

/** Excel에 실을 행 하나 */
export interface AddedItem extends ToBeOnlyParagraph {
  /** 실은 새 줄 수, 문단째면 0 */
  n_lines: number;
  text: string;
  card: RowCard;
}

export interface DroppedItem extends ToBeOnlyParagraph {
  n_lines: number;
  /** 되돌리기(op remove)에 보낼 행 */
  mapping_ids: number[];
}

export interface ToBeOnly {
  revision: number;
  /** 아직 정하지 않은 As-is 문단(미배정 · 일부) */
  undecided_asis: number;
  scanned: number;
  remaining: RemainingItem[];
  added: AddedItem[];
  dropped: DroppedItem[];
}

/** 남은 것 하나에 맞는 As-is - 차례가 순위, basis는 글자와 저장된 벡터의 뜻 가운데 더 앞선 쪽 */
export interface AsisCandidates {
  items: { paragraph_id: number; basis: "text" | "meaning" }[];
  /** 거짓이면 글자로만 찾았다(임베딩이 꺼졌거나 벡터가 아직 없다) */
  used_meaning: boolean;
}

/** owner · editor만. 그새 남은 것이 아니게 됐으면 422 mark_nothing */
export function getAsisCandidates(bundleId: number, paragraphId: number, signal?: AbortSignal): Promise<AsisCandidates> {
  return apiFetch<AsisCandidates>(`/bundles/${bundleId}/to-be-only/${paragraphId}/asis`, { signal });
}

export function getToBeOnly(bundleId: number, signal?: AbortSignal): Promise<ToBeOnly> {
  return apiFetch<ToBeOnly>(`/bundles/${bundleId}/to-be-only`, { signal });
}
