// 문단 API(한 문단 모델 - docs/architecture/api-contract.md 2.2 · 3.3절, 문단 조작은 스텝 4) - 두 쪽(As-is · To-be)이 같은 꼴로 읽고 같은 조작으로 고친다.
// 대표 줄 · 제목 · 숨은 문단 · 번호 튐 · 조작 켜짐(can_*)은 서버가 정해 보낸다 - 화면은 그 값을 그리고 다시 셈하지 않는다(G15).

import { apiFetch, apiFetchBlobWithName } from "./api";
import type { PreviewSheet } from "./api-export";
import type { IconToken } from "./api-icons";

export type Side = "asis" | "tobe";

export type LabelKind =
  | "clause" | "chapter" | "step" | "letter" | "front_number" | "appendix" | "title" | "none" | "table" | "figure";

export type TableReadAs = "paragraphs" | "rows" | "heading";

/** 문단 하나 - 문서 안에서 이어진 줄 구간(비지 않는다) */
export interface Paragraph {
  id: number;
  order_index: number;
  /** 1부터 - 들여쓰기와 Step No. 꼴 */
  level: number;
  /** "6.1.2" · "Chapter 3" · "2.1" · "B" · "Appendix 1" · "Document Information" · 번호 없는 문단은 "" */
  label: string;
  label_kind: LabelKind;
  /** 대표 줄 글에서 번호를 뺀 것 */
  title: string;
  head_line_id: number | null;
  /** 줄이 모두 숨었다 - 숨은 줄 보기에서만 흐리게 보인다 */
  hidden: boolean;
  /** 번호 튐 ⚠ - 툴팁만(창 · 끄기 없음) */
  order_break: boolean;
  /** 번호 튐이면 바로 앞에 나온 번호(서버가 견준 것 - ⚠ 툴팁 "2.2 → 1.4"), 아니면 "" */
  order_break_from: string;
  /** 아래 문단 때문에 남은 다른 언어 제목(영어 묶음의 한국어 제목만 - 서버 paragraphs.find_kept_titles) - 줄 끝 표시 · 툴팁만. 오지 않거나 null이면 아님 */
  kept_by_below?: { labels: string[]; more: boolean } | null;
  /** 보이는 줄(대표 줄 포함) · 숨은 줄 수 */
  counts: { lines: number; hidden_lines: number };
  /** 문단 행 메뉴(L = 대표 줄)의 켜짐 - 서버 판정(paragraph_edit.can_attach_up · can_send_down · can_start_paragraph) */
  can_attach_up: boolean;
  can_send_down: boolean;
  can_start: boolean;
  /** 표 · 그림 오브젝트(label_kind table · figure)의 이름 "Table 1", 번호 없는 문단에 사람이 넣은 이름 "Sample prep"(줄 단위 매핑 설계 L-name) - 그 밖은 "" · 없음 */
  name?: string;
  /** Back into the paragraph · Rename… - 오브젝트 문단만(서버 판정). 오지 않으면 꺼짐 */
  can_release?: boolean;
  can_rename?: boolean;
  /** 이름을 넣을 수 있다 - 오브젝트 · 번호 없는 문단(서버 판정 paragraph_edit.can_name_paragraph). 오지 않으면 꺼짐 */
  can_name?: boolean;
}

/** 줄 하나 - paragraph_id로 문단에 든다 */
export interface ParagraphLine {
  id: number;
  paragraph_id: number;
  order_index: number;
  part: "body" | "header" | "footer" | "footnote" | "endnote" | "textbox";
  kind: "heading" | "sentence" | "cell" | "figure" | "caption" | "table";
  lang: "ko" | "en" | "neutral";
  text: string;
  number: string | null;
  /** 글 앞에서 번호가 차지한 글자 수 */
  number_hidden_len: number;
  /** 숨김 하나(까닭 없음) */
  hidden: boolean;
  /** 문단의 대표 줄 - 문단 행에 그리고 펼친 줄에서 뺀다(원칙 1) */
  is_head: boolean;
  is_ref: boolean;
  block_seq: number;
  /** 원본 보기의 칠할 자리 */
  xml_path: string;
  table_index: number | null;
  row_index: number | null;
  col_index: number | null;
  icon_tokens: IconToken[];
  /** 나누거나 붙인 줄 */
  edited: boolean;
  /** 행 줄(Rows로 읽은 표의 한 행)만 칸마다 글(서버가 나눈 것 - 화면은 " | "를 자르지 않는다). 아니면 null · 없음 */
  cells?: readonly RowCell[] | null;
  /** 내용 줄인가 - 서버 판정(paragraphs.is_content_line - 오브젝트 문단이면 캡션 · 그림 · 표 자리 줄도). 고를 수 있는 줄 · 흐리지 않는 줄 */
  is_content: boolean;
  /** 줄 머리 표지("1)" · "(a)" · "①" · "가.") - 서버 판정(paragraphs.read_line_marker), 없으면 "". 줄 대상 칩 · 받은 표시가 이것만 쓴다 */
  marker: string;
  /** 이 줄에서 조작이 되는가 - 서버 판정(스텝 4 paragraph_edit). 오지 않으면 꺼짐 */
  can_attach_up?: boolean;
  can_send_down?: boolean;
  can_start?: boolean;
  /** 나누기… · 다음 줄과 붙이기 - 서버 판정(paragraph_edit.read_line_edit_refusal · read_join_refusal). 오지 않으면 꺼짐 */
  can_split?: boolean;
  can_join?: boolean;
  /** 이 줄의 New paragraph here가 오브젝트 만들기가 될 때만(상자 표의 표 자리 줄 · 상자 밖 그림 · 그 캡션) - 서버 판정(find_object_range). null · 없음이면 can_start */
  object?: LineObject | null;
}

export interface LineObject {
  kind: "table" | "figure";
  can_make: boolean;
  /** 못 만드는 사유 - rule.object_not_allowed.<사유> */
  refusal: string | null;
  /** 내용 줄이 아니어도 고를 수 있다(숨지 않은 시작 줄 - 서버 can_pick_line, 줄 단위 매핑 설계 L-objline). 오지 않으면 꺼짐 */
  can_pick?: boolean;
}

/** 행 줄의 칸 하나 - col은 격자 열(두 언어 표의 행 줄은 빈 열이 있다) */
export interface RowCell {
  col: number;
  text: string;
}

/** 표 하나의 읽기(Read table as… - 스텝 4). 오지 않으면 표 읽기 항목이 없다 */
export interface LineTable {
  index: number;
  parent_index: number | null;
  n_rows: number;
  n_cols: number;
  read_as: TableReadAs;
  read_as_auto: TableReadAs;
  /** WI 틀 표 - 표 읽기 메뉴가 없다 */
  is_frame: boolean;
  /** 원본의 그 표 자리 - 모르면 "" */
  xml_path?: string;
  /** 표의 손잡이 줄(서버 - 그 표의 첫 보이는 줄) - Read table as… · 표 짚기가 이 줄에 선다. 보이는 줄이 없으면 null */
  head_line_id: number | null;
  /** 이 표의 줄이 그려질 상자 표(자기 · 바깥 표의 index) - 뼈대 표(문단을 넘거나 여는 표 · WI 틀)면 null, 줄을 보통 줄로 그린다 */
  box_index: number | null;
  /** 칸 격자로 그릴 수 있나(서버 is_grid_table) - 아니면 Tree 표 상자 안에 줄 목록 */
  grid?: boolean;
}

export interface SideDocument {
  id: number;
  side: Side;
  doc_no: string;
  title: string;
  /** 문서 차례 */
  paragraphs: Paragraph[];
  /** 문서 차례 - 숨은 줄 포함 */
  lines: ParagraphLine[];
  /** 표 읽기 - 스텝 4가 싣는다. 없으면 빈 것으로 본다 */
  tables?: LineTable[];
}

export interface SideParagraphs {
  revision: number;
  documents: SideDocument[];
}

export function getSideParagraphs(bundleId: number, side: Side, signal?: AbortSignal): Promise<SideParagraphs> {
  return apiFetch<SideParagraphs>(`/bundles/${bundleId}/paragraphs?side=${side}`, { signal });
}

/** 문장마다 나누기의 자리 - 둘째 문장부터의 시작 자리(서버 값, 화면이 문장을 셈하지 않는다). 나누기 창을 열 때만 읽는다 */
export function getSentenceCuts(bundleId: number, lineId: number): Promise<{ cuts: number[] }> {
  return apiFetch<{ cuts: number[] }>(`/bundles/${bundleId}/lines/${lineId}/sentence-cuts`);
}

// --- 문단 조작 (스텝 4) ---

export const PARAGRAPH_EDIT_OPS = ["new_paragraph", "attach_up", "send_down", "hide", "show", "split_line", "join_next", "read_table", "make_object", "release_object", "rename"] as const;
export type ParagraphEditOp = (typeof PARAGRAPH_EDIT_OPS)[number];

/** 조작 한 번 - 줄은 문서 차례가 아니어도 된다(서버가 정렬한다). payload는 줄 손질의 값(split_line {cuts} · read_table {table_index, read_as} · make_object · rename {name} · new_paragraph {each} - 고른 줄마다 하나씩) */
export interface ParagraphEditInput {
  op: ParagraphEditOp;
  document_id: number;
  line_ids: number[];
  /** 문단이 지워져 매핑이 지워지는 조작을 확인하고 보낸다 */
  confirm?: boolean;
  payload?: { cuts?: number[]; table_index?: number; read_as?: TableReadAs; name?: string; each?: true };
}

export interface ParagraphEditResult {
  /** false면 확인이 필요해 쓰지 않았다 - mappings_removed를 보이고 confirm을 실어 다시 보낸다 */
  applied: boolean;
  revision: number;
  edit_id: number | null;
  /** 지운(applied: false면 지울) 매핑 수 */
  mappings_removed: number;
  /** 남긴 기록 수(되돌리기 횟수) - 제목 바로 아래의 새 문단은 2(나누기 → 제목 대체, 사용자 결정 2026-12-10) */
  edits: number;
  /** 없어지는 To-be 문단의 줄로 보낸 행 가운데 줄을 따라 남는 수 - 확인 창 한 줄(줄 단위 매핑 설계 §5.4) */
  mappings_following?: number;
}

/** 그 줄에서 오브젝트를 만들면 - 이름 창이 미리 채울 이름과 범위 · 물려받기 줄(서버가 쓰기와 같은 범위 고르기로 센다). 못 만들면 422 object_not_allowed */
export interface ObjectPreview {
  kind: "table" | "figure";
  /** 미리 채울 이름 - 접두어는 그 쪽 문서 언어(표 · 그림 · Table · Figure), 번호는 캡션 번호(없으면 접두어만) */
  name: string;
  /** 이 묶음의 같은 종류 오브젝트 이름 최근 둘(새것부터, 미리 채운 이름 빼고) - 칩을 누르면 이름 칸을 채운다 */
  recent: string[];
  n_lines: number;
  n_captions: number;
  /** 원래 문단의 번호 - "6.1.1이 보낸 곳을 더는 물려받지 않습니다" */
  host_label: string;
  /** 원래 문단의 매핑을 물려받다 잃을 내용 줄 수 - 0이면 물려받기 줄을 그리지 않는다 */
  n_uninherited: number;
}

export function getObjectPreview(bundleId: number, lineId: number): Promise<ObjectPreview> {
  return apiFetch<ObjectPreview>(`/bundles/${bundleId}/paragraphs/object-preview?line_id=${lineId}`);
}

// --- 표 · 그림 게이트 (설계 2026-12-10 table-figure-gate) ---

/** 한 쪽의 게이트 - object면 이름 창 값, refused면 사유만(화면은 줄로 보내고 알림 한 줄). 판정은 서버 하나(paragraph_edit.read_object_pick) */
export interface ObjectGate extends ObjectPreview {
  state: "object" | "refused";
  start_line_id: number;
  /** refused일 때 사유 - rule.object_not_allowed.<사유> 문구 */
  refusal: string | null;
}

export interface ObjectGates {
  asis: ObjectGate | null;
  tobe: ObjectGate | null;
}

/** 보낼 때 두 쪽에서 고른 줄이 표 · 그림 게이트인가 - 쓰지 않는다 */
export function postObjectGate(bundleId: number, body: { asis_line_ids: readonly number[]; tobe_line_ids: readonly number[] }): Promise<ObjectGates> {
  return apiFetch<ObjectGates>(`/bundles/${bundleId}/object-gate`, { method: "POST", body: JSON.stringify(body) });
}

/** 게이트로 올릴 한 쪽 - 고른 줄 그대로(서버가 다시 판정한다) */
export interface ObjectSendItem {
  side: Side;
  line_ids: readonly number[];
  name: string;
}

export interface ObjectSendResult {
  revision: number;
  /** 만든(되돌리기면 사라진) 오브젝트 - 화면은 이 쪽들의 문단과 매핑을 다시 읽는다 */
  objects: { side: Side; document_id: number; paragraph_id: number | null }[];
  /** 이 보내기가 푼 "새로 더함" 행 수(되돌리기는 0) */
  marks_removed: number;
}

export function postObjectSend(bundleId: number, body: { revision: number; objects: readonly ObjectSendItem[]; ops: readonly unknown[] }): Promise<ObjectSendResult> {
  return apiFetch<ObjectSendResult>(`/bundles/${bundleId}/object-sends`, { method: "POST", body: JSON.stringify(body) });
}

/** 내 마지막 게이트 보내기를 거꾸로 - 매핑과 오브젝트를 함께. 뒤에 다른 쓰기가 있으면 409 undo_conflict(later_edits) */
export function undoObjectSend(bundleId: number, revision: number): Promise<ObjectSendResult> {
  return apiFetch<ObjectSendResult>(`/bundles/${bundleId}/object-sends/undo`, { method: "POST", body: JSON.stringify({ revision }) });
}

export function postParagraphEdit(bundleId: number, body: ParagraphEditInput & { base_revision: number }): Promise<ParagraphEditResult> {
  return apiFetch<ParagraphEditResult>(`/bundles/${bundleId}/paragraph-edits`, { method: "POST", body: JSON.stringify(body) });
}

/** 그 문서의 내 마지막 조작을 되돌린다 - 남의 조작 뒤면 409 undo_conflict, 없으면 409 nothing_to_undo */
export function undoParagraphEdit(bundleId: number, body: { document_id: number; base_revision: number }): Promise<ParagraphEditResult> {
  return apiFetch<ParagraphEditResult>(`/bundles/${bundleId}/paragraph-edits/undo`, { method: "POST", body: JSON.stringify(body) });
}

// --- 문단 Excel (3.3절) ---

/** 문단 Excel을 받는다 - documentId가 없으면 그 쪽의 읽은 문서 전부(문서마다 시트 하나). 이름은 서버가 짓는다 */
export async function downloadParagraphExcel(bundleId: number, side: Side, documentId: number | null, fallbackName: string): Promise<{ blob: Blob; fileName: string }> {
  const query = documentId === null ? "" : `&document_id=${documentId}`;
  const { blob, fileName } = await apiFetchBlobWithName(`/bundles/${bundleId}/paragraph-excel?side=${side}${query}`);
  return { blob, fileName: fileName ?? fallbackName };
}

/** 배정 바닥 시트의 문단 탭 - 문서 하나의 문단 시트(Export 미리보기 꼴, 숨은 줄 없음). aroundParagraph면 그 문단 둘레 창 */
export function getParagraphSheet(bundleId: number, side: Side, documentId: number, signal?: AbortSignal, aroundParagraph?: number): Promise<PreviewSheet> {
  const around = aroundParagraph === undefined ? "" : `&around_paragraph_id=${aroundParagraph}`;
  return apiFetch<PreviewSheet>(`/bundles/${bundleId}/paragraph-sheet?side=${side}&document_id=${documentId}${around}`, { signal });
}
