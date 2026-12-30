// 두 기둥(As-is · To-be)이 함께 쓰는 문단 나무의 순수 모델 - 받은 문단 · 줄을 문단마다 모으고(깊이는 서버 level), 펼칠 줄 · 고를 줄 · 라벨 · 찾기 글을 짓고,
// 문단 메뉴 한 벌(여기서 새 문단 · 위 문단에 붙이기 · 다음 문단으로 보내기 · 숨기기/보이기 · 나누기 · 붙이기 · 표 읽기)의 항목과 보낼 조작을 정한다.
// 조작이 되는지는 서버가 보낸 can_* 값만 읽는다(G15 - 화면은 줄을 세어 판정하지 않는다). 두 쪽이 같은 함수를 쓴다(한 문단 모델 §6).

import type { LineTable, ObjectGate, ObjectGates, ObjectPreview, ObjectSendItem, Paragraph, ParagraphEditInput, ParagraphEditOp, ParagraphEditResult, ParagraphLine, Side, SideDocument } from "./api-paragraphs";
import { buildSearchHaystack, normalizeSearchText, type SearchItem } from "./tree-search";

// --- 문단 색인 ---

/** 문단 하나와 그 둘레 - 두 기둥이 같은 꼴로 쓴다 */
export interface ParagraphInfo {
  paragraph: Paragraph;
  document: SideDocument;
  /** 이 문단의 줄 전부(문서 차례, 숨은 줄 · 대표 줄 포함) */
  lines: readonly ParagraphLine[];
  /** 대표 줄(서버 head_line_id) - 없으면 undefined */
  head: ParagraphLine | undefined;
  /** 문서 안 깊이(0부터) - 앞 문단 가운데 level이 더 낮은 가장 가까운 것 아래 */
  depth: number;
  /** 바로 위 문단(같은 문서, level이 더 낮은 가장 가까운 앞 문단) */
  parentId: number | null;
  /** 아래 문단이 있다 - Tree 줄의 쉐브론 */
  hasChildren: boolean;
  /** 찾기 글(라벨 · 제목 · 보이는 줄 글) */
  haystack: string;
  /** Similar를 줄 단위로 볼 조각 - 라벨 · 제목 하나, 보이는 줄마다 하나 */
  pieces: readonly string[];
  /** 줄 찾기의 재료 - 보이는 글 줄(대표 줄 포함) */
  searchLines: readonly SearchLineItem[];
  /** searchLines의 줄 id - 뜻으로 찾기(Meaning)가 본다 */
  lineIds: readonly number[];
}

export interface SearchLineItem extends SearchItem {
  text: string;
}

export type ParagraphIndex = ReadonlyMap<number, ParagraphInfo>;

/** 문서 → 문단마다의 줄. 서버가 문단 차례 · 줄 차례로 보낸다 */
function groupLines(document: SideDocument): Map<number, ParagraphLine[]> {
  const byParagraph = new Map<number, ParagraphLine[]>(document.paragraphs.map((paragraph) => [paragraph.id, []]));
  for (const line of document.lines) byParagraph.get(line.paragraph_id)?.push(line);
  return byParagraph;
}

/**
 * 받은 문서들 → 문단 색인(문서 · 문단 차례). 깊이는 level로만 - 번호 글을 다시 읽지 않는다.
 * 번호 없는 문단(label_kind none - 앞쪽 글 · 이어진 글)은 아래 문단을 품지 않는다: 문서 머리의 L1 앞쪽 글 아래로 7.1 · 7.2가 한 칸씩
 * 밀려 들어가면 나무가 그 글을 제목처럼 보인다(스모크 "7.2.1 is indented one step under 7.2")
 */
export function buildParagraphIndex(documents: readonly SideDocument[]): Map<number, ParagraphInfo> {
  const index = new Map<number, ParagraphInfo>();
  for (const document of documents) {
    const lines = groupLines(document);
    const stack: ParagraphInfo[] = [];
    for (const paragraph of document.paragraphs) {
      while (stack.length > 0 && stack[stack.length - 1].paragraph.level >= paragraph.level) stack.pop();
      const parent = stack.at(-1);
      if (parent !== undefined) parent.hasChildren = true;
      const own = lines.get(paragraph.id) ?? [];
      const shown = own.filter((line) => !line.hidden && line.text !== "");
      const searchLines = shown.map((line) => ({ id: line.id, haystack: normalizeSearchText(line.text), text: line.text, lineIds: [line.id] }));
      const info: ParagraphInfo = {
        paragraph,
        document,
        lines: own,
        head: own.find((line) => line.id === paragraph.head_line_id),
        depth: stack.length,
        parentId: parent?.paragraph.id ?? null,
        hasChildren: false,
        haystack: buildSearchHaystack([paragraph.label, paragraph.title, ...shown.map((line) => line.text)]),
        pieces: [buildSearchHaystack([paragraph.label, paragraph.title]), ...searchLines.map((line) => line.haystack)],
        searchLines,
        lineIds: searchLines.map((line) => line.id),
      };
      index.set(paragraph.id, info);
      // 번호 없는 문단 · 표 · 그림 오브젝트는 아래 문단의 부모가 되지 않는다(오브젝트는 원래 문단 아래 한 단이고, 그 뒤 문단은 원래 문단의 자식)
      if (paragraph.label_kind !== "none" && !isObjectParagraph(paragraph)) stack.push(info);
    }
  }
  return index;
}

/** 문서 · 문단 차례로 편 문단들 - 이동(J/K) · 범위 고르기 · 다음 미배정이 이 차례를 쓴다 */
export function listParagraphInfos(documents: readonly SideDocument[], index: ParagraphIndex): ParagraphInfo[] {
  return documents.flatMap((document) => document.paragraphs.flatMap((paragraph) => index.get(paragraph.id) ?? []));
}

// --- 줄 ---

/** 표 · 그림 오브젝트 문단인가 - 문단 종류(서버가 정한 label_kind)를 읽기만 한다 */
/** 번호 자리에서 이름을 넣는 문단인가(줄 단위 매핑 설계 L-name) - 서버 can_name, 오브젝트는 이름 창(Rename…)이라 뺀다 */
export function canNameInPlace(paragraph: Pick<Paragraph, "label_kind" | "can_name">): boolean {
  return paragraph.can_name === true && !isObjectParagraph(paragraph);
}

/** 이름 넣기 요청 - 그 문단의 대표 줄 하나(서버는 한 문단의 줄이면 받는다). 앞뒤 빈칸은 떼고, 빈 이름은 이름 지우기 */
export function buildNameInput(info: ParagraphInfo, name: string): ParagraphEditInput {
  const lineId = info.paragraph.head_line_id ?? info.lines[0]?.id;
  return { op: "rename", document_id: info.document.id, line_ids: lineId === undefined ? [] : [lineId], payload: { name: name.trim() } };
}

export function isObjectParagraph(paragraph: Pick<Paragraph, "label_kind">): boolean {
  return paragraph.label_kind === "table" || paragraph.label_kind === "figure";
}

/** 오브젝트 행의 글 - `Table 1 · 캡션`, 캡션이 없으면(제목이 이름) 이름만. 제목은 서버가 고른 캡션이다(paragraph_store._read_title) */
export function formatObjectRow(paragraph: Pick<Paragraph, "name" | "title">): string {
  const name = paragraph.name ?? "";
  return paragraph.title === "" || paragraph.title === name ? name : `${name} · ${paragraph.title}`;
}

/** 이름 창의 만들기 · 바꾸기 단추 - 앞뒤 빈 글자를 뺀 이름이 있을 때(서버도 같은 꼴로 거른다 - 1~80자) */
export function canSubmitObjectName(name: string): boolean {
  return name.trim() !== "";
}

export type ObjectDialogMode = "create" | "rename";

/** 이름 창에 그릴 것 - 만들기는 범위 줄(캡션 수)과 물려받기를 잃는 줄(서버 n_uninherited가 있을 때만), 바꾸기는 이름만 */
export interface ObjectDialogPlan {
  titleKey: string;
  submitKey: string;
  range: { key: string; n: number } | null;
  uninherited: { label: string; n: number } | null;
}

export function planObjectDialog(kind: "table" | "figure", mode: ObjectDialogMode, preview: ObjectPreview | null): ObjectDialogPlan {
  if (mode === "rename" || preview === null) return { titleKey: "assign.para.rename", submitKey: "assign.object.renameOk", range: null, uninherited: null };
  return {
    titleKey: `assign.object.title.${kind}`,
    submitKey: "assign.object.create",
    range: { key: `assign.object.range.${kind}`, n: preview.n_captions },
    uninherited: preview.n_uninherited > 0 ? { label: preview.host_label, n: preview.n_uninherited } : null,
  };
}

// --- 표 · 그림 게이트 (설계 2026-12-10 table-figure-gate) - 판정은 서버(read_object_pick), 여기는 서버 값을 나눠 그릴 것만 ---

/** 그 id의 줄들(어느 문단이든) - 보낼 때 고른 줄의 서버 표시(object)를 읽으려고. 고른 줄이 없으면 훑지 않는다 */
export function listLinesById(index: ParagraphIndex, ids: readonly number[]): ParagraphLine[] {
  if (ids.length === 0) return [];
  const wanted = new Set(ids);
  return [...index.values()].flatMap((info) => info.lines.filter((line) => wanted.has(line.id)));
}

/** 보낼 때 게이트를 서버에 물을까 - 고른 줄 가운데 표 줄(table_index - 표 머리 고르기는 칸 줄만 고른다)이나 서버가 오브젝트 시작 표시(line.object)를
 * 실은 줄(그림)이 있을 때만. 묻기 거름일 뿐 판정(표 전체인가 · 올릴 수 있나)은 서버 - 표 행 일부면 서버가 게이트 아님으로 답하고 지금처럼 줄로 간다 */
export function shouldAskObjectGate(lines: readonly Pick<ParagraphLine, "object" | "table_index">[]): boolean {
  return lines.some((line) => line.object != null || line.table_index != null);
}

/** 서버 게이트 → 할 일: 한쪽이라도 object면 이름 창(refused 쪽은 줄로 함께 간다), refused만이면 줄로 보내고 알림, 아니면 지금 보내기 */
export type GatePlan =
  | { kind: "dialog"; asis: ObjectGate | null; tobe: ObjectGate | null; refusals: string[] }
  | { kind: "refused"; refusals: string[] }
  | { kind: "none" };

export function planObjectGate(gates: ObjectGates): GatePlan {
  const pickObject = (gate: ObjectGate | null) => (gate?.state === "object" ? gate : null);
  const refusals = [gates.asis, gates.tobe].flatMap((gate) => (gate?.state === "refused" && gate.refusal !== null ? [gate.refusal] : []));
  const asis = pickObject(gates.asis);
  const tobe = pickObject(gates.tobe);
  if (asis !== null || tobe !== null) return { kind: "dialog", asis, tobe, refusals };
  return refusals.length > 0 ? { kind: "refused", refusals } : { kind: "none" };
}

/** 게이트 창의 이름 칸 - 두 쪽 다 오브젝트면 "같은 이름"(기본 켬, 칸 하나 - 미리 채움은 To-be 쪽), 끄면 쪽마다 제 미리 채움 */
export interface GateNames {
  same: boolean;
  shared: string;
  asis: string;
  tobe: string;
}

export function startGateNames(asis: ObjectGate | null, tobe: ObjectGate | null): GateNames {
  return { same: asis !== null && tobe !== null, shared: tobe?.name ?? asis?.name ?? "", asis: asis?.name ?? "", tobe: tobe?.name ?? "" };
}

/** 그릴 이름 칸 - 같은 이름이면 하나("shared"), 아니면 오브젝트인 쪽마다 */
export function listGateFields(asis: ObjectGate | null, tobe: ObjectGate | null, names: GateNames): ("shared" | Side)[] {
  if (names.same && asis !== null && tobe !== null) return ["shared"];
  return [...(asis !== null ? (["asis"] as const) : []), ...(tobe !== null ? (["tobe"] as const) : [])];
}

/** 칸 아래 최근 이름 칩 - 서버가 쪽마다 보낸 최근 둘(같은 이름 칸은 두 쪽 것을 To-be부터 겹치지 않게 둘) */
export function listGateRecent(field: "shared" | Side, asis: ObjectGate | null, tobe: ObjectGate | null): string[] {
  if (field === "asis") return asis?.recent ?? [];
  if (field === "tobe") return tobe?.recent ?? [];
  return [...new Set([...(tobe?.recent ?? []), ...(asis?.recent ?? [])])].slice(0, 2);
}

/** 보낼 오브젝트 - 오브젝트인 쪽마다 고른 줄 그대로와 이름(앞뒤 빈칸 뗌). 빈 이름이 있으면 null(단추가 꺼진다 - 서버도 거른다) */
export function buildGateObjects(
  asis: ObjectGate | null, tobe: ObjectGate | null, names: GateNames, picked: { asis: readonly number[]; tobe: readonly number[] },
): ObjectSendItem[] | null {
  const items: ObjectSendItem[] = [];
  for (const [side, gate] of [["asis", asis], ["tobe", tobe]] as const) {
    if (gate === null) continue;
    const name = (names.same && asis !== null && tobe !== null ? names.shared : names[side]).trim();
    if (name === "") return null;
    items.push({ side, line_ids: picked[side], name });
  }
  return items.length > 0 ? items : null;
}

/** 펼친 문단에 그릴 줄 - 대표 줄은 문단 행이 보이므로 빼고(원칙 1 "한 번만"), 숨은 줄은 숨은 줄 보기일 때만 */
export function listBodyLines(info: Pick<ParagraphInfo, "lines" | "paragraph">, showHidden: boolean): ParagraphLine[] {
  return info.lines.filter((line) => line.id !== info.paragraph.head_line_id && (showHidden || !line.hidden));
}

/** 그 문단에 펼칠 줄이 있는가 - 없으면 펼침 점 대신 그림자로 띄운다(data-leaf) */
export function hasLinesBelow(info: Pick<ParagraphInfo, "lines" | "paragraph">, showHidden = false): boolean {
  return listBodyLines(info, showHidden).length > 0;
}

/** 숨은 줄 보기 동안 펼쳐 둘 문단 - 고른 문단(paragraphId)에 숨은 줄이 있으면 열린 문단에 더한다(사용자 요청 2026-12-10). 더할 것이 없으면 받은 집합 그대로 */
export function addHiddenLinesOpen(open: ReadonlySet<number>, paragraphId: number | null, index: ParagraphIndex): ReadonlySet<number> {
  if (paragraphId === null || open.has(paragraphId)) return open;
  const info = index.get(paragraphId);
  if (info === undefined || !info.lines.some((line) => line.hidden) || !hasLinesBelow(info, true)) return open;
  return new Set([...open, paragraphId]);
}

/** 그 문단에서 따로 고를 수 있는 줄의 차례 - 펼친 줄 가운데 숨지 않은 내용 줄 */
/**
 * 고를 수 있는 줄인가 - 내용 줄 또는 서버가 고를 수 있다고 한 오브젝트 시작 줄(캡션 · 상자 밖 그림 · 표 자리, 줄 단위 매핑 설계 L-objline).
 * 두 값 모두 서버 판정이다(can_pick은 응답 예산 때문에 시작 줄의 object에만 싣는다 - paragraph_store.LineObjectOut)
 */
export function isPickableLine(line: Pick<ParagraphLine, "is_content" | "object">): boolean {
  return line.is_content || line.object?.can_pick === true;
}

export function listPickableLines(info: Pick<ParagraphInfo, "lines" | "paragraph">): number[] {
  return listBodyLines(info, false).filter(isPickableLine).map((line) => line.id);
}

/** 그 줄이 손잡이인 표 - 손잡이 줄은 서버가 정해 보낸다(tables[].head_line_id - 표의 첫 보이는 줄, G15). WI 틀 표는 문서 뼈대라 없다 */
function findHandleTable(document: Pick<SideDocument, "tables">, lineId: number): LineTable | null {
  const table = document.tables?.find((item) => item.head_line_id === lineId);
  return table === undefined || table.is_frame ? null : table;
}

/** 표 읽기 항목을 둘 표 - 그 줄이 서버가 정한 표 손잡이 줄이다 */
export function readLineTable(document: Pick<SideDocument, "tables">, lineId: number): LineTable | null {
  return findHandleTable(document, lineId);
}

/** 표 짚기(Preview가 원본의 그 표로) - 손잡이 줄이고 서버가 원본 자리(tables[].xml_path)를 보낸 표 */
export function readJumpTable(document: Pick<SideDocument, "tables">, lineId: number): LineTable | null {
  const table = findHandleTable(document, lineId);
  return table === null || !table.xml_path ? null : table;
}

/** 표를 다르게 읽을 수 있는 방식 - 띠 표는 제목 줄 ↔ 칸 줄, 그 밖의 표는 칸 줄 ↔ 행 줄(서버가 같은 규칙으로 다시 본다) */
export function listReadChoices(table: Pick<LineTable, "read_as" | "read_as_auto">): LineTable["read_as"][] {
  const all: LineTable["read_as"][] = table.read_as_auto === "heading" ? ["heading", "paragraphs"] : ["paragraphs", "rows"];
  return all.filter((mode) => mode !== table.read_as);
}

// --- 표 상자(Tree 표 범위 - 설계 2026-12-10 표 · 그림 오브젝트 T-range) ---

/** 격자의 한 행 - 칸 줄 행(열마다 그 칸의 줄 id, 한 칸에 줄 여럿이면 세로로) · 행 줄 하나(Rows로 읽은 표 - 칸 글은 서버 cells) */
export type TableGridRow = { kind: "cells"; row: number; cells: number[][] } | { kind: "line"; row: number; lineId: number };

/** 문단 안 이어진 표 줄 조각 하나 - 상자 표(서버 box_index) 기준. 격자가 아니면 줄 목록으로 그린다 */
export interface TableBox {
  /** 상자 표 순번 */
  tableIndex: number;
  lineIds: number[];
  /** 서버 grid - 칸 격자로 그린다 */
  grid: boolean;
  /** 머리 "Table · n rows" - 서버 n_rows */
  rows: number;
  cols: number;
  /** 열 폭 비율(칸 글 길이) - grid-template-columns의 fr */
  colWeights: number[];
  /** 격자 자리가 없는 줄(표 자리 줄 등) - 격자 위에 줄로 */
  loose: number[];
  gridRows: TableGridRow[];
}

/** 펼친 줄 차례의 덩이 - 줄 하나이거나 표 상자 하나 */
export type LineChunk = { type: "line"; line: ParagraphLine } | { type: "box"; box: TableBox; lines: ParagraphLine[] };

const MIN_COL_WEIGHT = 4; // 글자 - 짧은 칸(번호 · 값)도 이만큼은 넓다
const MAX_COL_WEIGHT = 32; // 글자 - 긴 글 칸이 다른 칸을 밀어내지 않게(넘치면 칸 안에서 줄바꿈)

function buildTableBox(tableIndex: number, table: LineTable | undefined, lines: readonly ParagraphLine[]): TableBox {
  const grid = table?.grid === true;
  const cols = table?.n_cols ?? 0;
  const loose: number[] = [];
  const gridRows: TableGridRow[] = [];
  const weights = Array.from({ length: cols }, () => MIN_COL_WEIGHT);
  const cellRows = new Map<number, Extract<TableGridRow, { kind: "cells" }>>();
  const weigh = (col: number, text: string) => {
    if (col >= 0 && col < cols) weights[col] = Math.min(MAX_COL_WEIGHT, Math.max(weights[col], text.trim().length));
  };
  for (const line of lines) {
    if (!grid) continue;
    if (line.cells != null && line.row_index !== null) {
      gridRows.push({ kind: "line", row: line.row_index, lineId: line.id });
      for (const cell of line.cells) weigh(cell.col, cell.text);
    } else if (line.row_index !== null && line.col_index !== null && line.col_index < cols && line.table_index === tableIndex) {
      let row = cellRows.get(line.row_index);
      if (row === undefined) {
        row = { kind: "cells", row: line.row_index, cells: Array.from({ length: cols }, () => []) };
        cellRows.set(line.row_index, row);
        gridRows.push(row);
      }
      row.cells[line.col_index].push(line.id);
      weigh(line.col_index, line.text);
    } else {
      loose.push(line.id);
    }
  }
  return { tableIndex, lineIds: lines.map((line) => line.id), grid, rows: table?.n_rows ?? 0, cols, colWeights: weights, loose, gridRows };
}

/**
 * 펼친 줄 → 줄 · 표 상자 덩이(문서 차례 그대로). 같은 상자 표(서버 tables[].box_index)의 이어진 줄이 상자 하나 - 보통 줄이 끼면 조각마다
 * 상자. box_index가 null인 줄(뼈대 표 - 문단을 넘거나 여는 표 · WI 틀)은 보통 줄이다. 어느 표가 상자인지 · 격자 여부 · 행 수는 서버 값만 읽는다(G15)
 */
export function planLineChunks(lines: readonly ParagraphLine[], tables: readonly LineTable[] | undefined): LineChunk[] {
  const byIndex = new Map((tables ?? []).map((table) => [table.index, table]));
  const chunks: LineChunk[] = [];
  for (const line of lines) {
    const box = line.table_index === null ? null : (byIndex.get(line.table_index)?.box_index ?? null);
    if (box === null) {
      chunks.push({ type: "line", line });
      continue;
    }
    const last = chunks.at(-1);
    if (last?.type === "box" && last.box.tableIndex === box) last.lines.push(line);
    else chunks.push({ type: "box", box: buildTableBox(box, byIndex.get(box), []), lines: [line] });
  }
  return chunks.map((chunk) => (chunk.type === "box" ? { ...chunk, box: buildTableBox(chunk.box.tableIndex, byIndex.get(chunk.box.tableIndex), chunk.lines) } : chunk));
}

/** 그 줄이 든 상자 표의 순번(서버 box_index) - 표 줄이 아니거나 뼈대 표(WI 틀 등)의 줄이면 null */
export function readTableBox(document: Pick<SideDocument, "tables">, line: Pick<ParagraphLine, "table_index">): number | null {
  if (line.table_index === null || line.table_index === undefined) return null;
  return document.tables?.find((table) => table.index === line.table_index)?.box_index ?? null;
}

/** 표 상자 - planLineChunks의 상자만(문서 차례) */
export function planTableBoxes(lines: readonly ParagraphLine[], tables: readonly LineTable[] | undefined): TableBox[] {
  return planLineChunks(lines, tables).flatMap((chunk) => (chunk.type === "box" ? [chunk.box] : []));
}

const GRID_COLUMN_MIN = "7em"; // 격자 표 한 열의 최소 폭 - 열이 많아 Tree 폭을 넘으면 표 상자 안에서만 옆으로 굴린다(사용자 2026-12-13 F5). 0이면 14열 표의 글이 한 줄에 한 자씩 내려간다

/** 격자 열 틀(grid-template-columns) - 칸 글 길이 비례, 열마다 GRID_COLUMN_MIN은 지키고 넘치면 표 상자가 옆으로 굴린다(styles/assign.css .asg-tbox-body) */
export function formatGridColumns(box: Pick<TableBox, "colWeights">): string {
  return box.colWeights.map((weight) => `minmax(${GRID_COLUMN_MIN}, ${weight}fr)`).join(" ");
}

/** 서버가 준 자리들(문장마다 나누기)에서 자른 조각 글 - 미리보기만 한다 */
export function listSplitPieces(text: string, cuts: readonly number[]): string[] {
  const edges = [0, ...cuts, text.length];
  return edges.slice(1).map((end, index) => text.slice(edges[index], end).trim());
}

/** 나눌 자리가 쓸 만한가 - 양쪽에 글자가 남아야 한다(보내기 전에 빈 조각만 가린다 - 서버가 다시 본다) */
export function canSplitAt(text: string, at: number): boolean {
  return at > 0 && at < text.length && text.slice(0, at).trim() !== "" && text.slice(at).trim() !== "";
}

// --- 라벨 ---

const CHAINED_KINDS: ReadonlySet<string> = new Set(["step", "letter", "front_number"]);

/** 문단의 화면 라벨 - 단계 · 글자 · 줄 앞 번호는 윗 문단과 이어 `Chapter 2 › 2.1 › B`, 그 밖에는 제 라벨(번호 없는 문단은 제목). 서버 라벨을 잇기만 한다 */
export function formatParagraphLabel(paragraphId: number, index: ParagraphIndex): string {
  const info = index.get(paragraphId);
  if (info === undefined) return `#${paragraphId}`;
  // 오브젝트는 이름("Table 1"), 번호 없는 문단은 제목
  const own = info.paragraph.label || (isObjectParagraph(info.paragraph) ? (info.paragraph.name ?? "") || info.paragraph.title : info.paragraph.title);
  if (!CHAINED_KINDS.has(info.paragraph.label_kind) || info.parentId === null) return own;
  return `${formatParagraphLabel(info.parentId, index)} › ${own}`;
}

const LINE_OWNERS = new WeakMap<ParagraphIndex, Map<number, { info: ParagraphInfo; line: ParagraphLine }>>();

/** 줄 id → 그 줄과 문단(색인 하나에 한 번 짓는다) - 보낼 줄 대상(TargetInput)처럼 문단 id가 없는 줄을 칩 · 카드가 찾는다 */
export function findLineOwner(index: ParagraphIndex, lineId: number): { info: ParagraphInfo; line: ParagraphLine } | undefined {
  let owners = LINE_OWNERS.get(index);
  if (owners === undefined) {
    owners = new Map();
    for (const info of index.values()) for (const line of info.lines) owners.set(line.id, { info, line });
    LINE_OWNERS.set(index, owners);
  }
  return owners.get(lineId);
}

/** 문서 번호까지 붙인 라벨 - `WI-QA-0201 › Chapter 2 › 2.1`(Send 탭의 대상 목록) */
export function formatParagraphLabelWithDoc(paragraphId: number, index: ParagraphIndex): string {
  const info = index.get(paragraphId);
  if (info === undefined) return `#${paragraphId}`;
  const head = info.document.doc_no || info.document.title;
  return head ? `${head} › ${formatParagraphLabel(paragraphId, index)}` : formatParagraphLabel(paragraphId, index);
}

/** 문단 행의 번호 칸 - 번호 없는 문단은 빈 칸(제목만) */
export function readRowNumber(paragraph: Pick<Paragraph, "label">): string {
  return paragraph.label;
}

// --- 문단 메뉴 ---

/** 메뉴를 연 대상 - 문단 행(L = 대표 줄)이거나 펼친 줄 하나(고른 줄 위에서 열었으면 lines는 고른 줄 전부, 문서 차례) */
export type MenuSubject = (
  /** selection - 고른 문단 여럿 위에서 열었으면 그 문단들(목록 차례, 연 문단 포함). 하나면 없다 */
  | { kind: "paragraph"; info: ParagraphInfo; selection?: readonly ParagraphInfo[] }
  /** tableBox - 표 상자 머리 ⋯에서 연 숨은 표 자리 줄: 그 줄의 손질(보이기 · 붙이기)이 아니라 표 오브젝트 만들기만 뜻한다 */
  | { kind: "line"; info: ParagraphInfo; line: ParagraphLine; lines: readonly ParagraphLine[]; tableBox?: true }
) & {
  /** 숨기기 · 보이기만 이것에 쓴다 - 고른 것이 연 문단(줄)을 넘을 때만(readHideScope) */
  hides?: HideScope;
};

/** 숨기기 · 보이기가 닿는 것(사용자 결정 2026-12-30) - 그 Tree에서 고른 문단과 줄 전부. 나머지 조작은 문단 하나에만 쓴다 */
export interface HideScope {
  /** 고른 문단의 줄 전부와 따로 고른 줄(문서 차례) */
  lines: readonly ParagraphLine[];
  unit: "Line" | "Paragraph" | "Picked";
  /** 고른 문단 수 + 그 문단 밖에서 고른 줄 수 - 라벨에 붙여 닿는 곳을 누르기 전에 보인다 */
  count: number;
  /** 조작 하나 = 문서 하나(되돌리기 한 번) - 두 문서에 걸치면 숨기지 않는다 */
  isOneDocument: boolean;
  isHidden: boolean;
}

/** 고른 문단(titles) · 줄 위에서 연 subject의 숨기기 범위 - subject 하나를 넘지 않으면 undefined(지금 그대로) */
export function readHideScope(subject: MenuSubject, titles: ReadonlySet<number>, lineIds: ReadonlySet<number>, infos: readonly ParagraphInfo[]): HideScope | undefined {
  const paragraphs = infos.filter((info) => titles.has(info.paragraph.id));
  const loose = infos.flatMap((info) => (titles.has(info.paragraph.id) ? [] : info.lines.filter((line) => lineIds.has(line.id))));
  const wanted = new Set(loose);
  const touched = infos.filter((info) => titles.has(info.paragraph.id) || info.lines.some((line) => wanted.has(line)));
  const lines = touched.flatMap((info) => (titles.has(info.paragraph.id) ? info.lines : info.lines.filter((line) => wanted.has(line))));
  if (lines.length <= (subject.kind === "line" ? subject.lines : subject.info.lines).length) return undefined;
  return {
    lines,
    unit: loose.length === 0 ? "Paragraph" : paragraphs.length === 0 ? "Line" : "Picked",
    count: paragraphs.length + loose.length,
    isOneDocument: touched.every((info) => info.document.id === subject.info.document.id),
    isHidden: paragraphs.every((info) => info.paragraph.hidden) && loose.every((line) => line.hidden),
  };
}

/** 고른 문단 여럿 위에서 연 메뉴의 문단들 - 연 문단이 고름 안이고 고름이 둘 이상일 때만(차례는 받은 infos 차례), 아니면 undefined */
export function readMenuSelection(info: ParagraphInfo, selected: ReadonlySet<number>, infos: readonly ParagraphInfo[]): ParagraphInfo[] | undefined {
  if (selected.size < 2 || !selected.has(info.paragraph.id)) return undefined;
  const picked = infos.filter((item) => selected.has(item.paragraph.id));
  return picked.length < 2 ? undefined : picked;
}

/** 여러 문단 고름이면 그 문단들 - 문단 조작(새 문단 · 붙이기 · 보내기) · 줄 손질은 꺼지고 숨기기 · 보이기만 그 문단들의 줄 전부에 닿는다(§6.1) */
function readGroup(subject: MenuSubject): readonly ParagraphInfo[] | null {
  return subject.kind === "paragraph" && subject.selection !== undefined && subject.selection.length > 1 ? subject.selection : null;
}

/** new_each는 서버 조작 new_paragraph의 payload.each다 - 메뉴에서만 따로 선 항목 */
export type MenuItemId = ParagraphEditOp | "new_each";

export interface ParagraphMenuItem {
  id: MenuItemId;
  /** i18n 열쇠 */
  labelKey: string;
  /** 이름의 {n} - 고른 줄마다 새 문단이 여는 수, 이 문단을 넘는 숨기기 · 보이기가 닿는 수 */
  count?: number;
  enabled: boolean;
  /** 위 칸(문단 조작) · 아래 칸(줄 손질) - 사이에 가름줄 */
  section: "paragraph" | "line";
  /** 꺼진 까닭(i18n 열쇠) - 서버가 보낸 거절 사유가 있을 때만(툴팁) */
  disabledReasonKey?: string;
}

/** 메뉴를 연 대상의 줄 - 문단 행은 대표 줄(없으면 첫 줄) 하나(행의 줄 손질 대상 - 문단 조작은 buildEditInput이 문단 줄 전부로 보낸다) */
function readSubjectLines(subject: MenuSubject): readonly ParagraphLine[] {
  if (subject.kind === "line") return subject.lines.length > 0 ? subject.lines : [subject.line];
  const head = subject.info.head ?? subject.info.lines[0];
  return head === undefined ? [] : [head];
}

/** 고른 줄마다 새 문단(사용자 결정 2026-12-29)이 여는 줄 - 고른 줄 가운데 서버가 열 수 있다고 한 보이는 줄(can_start) */
export function listNewStarts(subject: MenuSubject): ParagraphLine[] {
  return subject.kind === "line" ? readSubjectLines(subject).filter((line) => line.can_start === true && !line.hidden) : [];
}

/**
 * 메뉴 항목(두 쪽 같다) - 켜짐은 서버 can_* 값만 읽는다. 문단 행은 문단 통째로 옮기니(서버가 같은 범위로 셈한 행 can_*) 새 문단은 꺼진다.
 * 여러 줄: 위에 붙이기는 범위 끝 줄, 다음으로 보내기 · 여기서 새 문단은 범위 첫 줄의 값을 읽는다(서버가 같은 줄로 다시 본다).
 * 숨기기 · 보이기는 늘 켜진다(다 숨으면 문단이 숨는다 - §6.1). 나누기 · 붙이기는 줄 하나일 때, 표 읽기는 표 첫 줄에서 서버가 표 값을 보냈을 때만(틀 표 제외)
 */
export function menuItemsFor(subject: MenuSubject): ParagraphMenuItem[] {
  const items = listOwnItems(subject);
  const { hides } = subject;
  if (hides === undefined) return items;
  const id = hides.isHidden ? "show" : "hide";
  const hideItem: ParagraphMenuItem = {
    id, labelKey: `assign.para.${id}${hides.unit}N`, count: hides.count, enabled: hides.isOneDocument, section: "paragraph",
    ...(hides.isOneDocument ? {} : { disabledReasonKey: "assign.key.hideOff" }),
  };
  return items.map((item) => (item.id === "hide" || item.id === "show" ? hideItem : item));
}

/** 메뉴를 연 것 하나(또는 고른 문단들)의 항목 - 숨기기 범위(hides)는 menuItemsFor가 얹는다 */
function listOwnItems(subject: MenuSubject): ParagraphMenuItem[] {
  const group = readGroup(subject);
  if (group !== null) {
    // 숨기기 · 보이기는 한 문서 안에서만 보낸다(조작 하나 = 문서 하나 - 되돌리기도 문서마다)
    const isOneDocument = group.every((item) => item.document.id === subject.info.document.id);
    const isHidden = group.every((item) => item.paragraph.hidden);
    return [
      { id: "new_paragraph", labelKey: "assign.para.newHere", enabled: false, section: "paragraph" },
      { id: "attach_up", labelKey: "assign.para.attachUp", enabled: false, section: "paragraph" },
      { id: "send_down", labelKey: "assign.para.sendDown", enabled: false, section: "paragraph" },
      isHidden
        ? { id: "show", labelKey: "assign.para.showParagraph", enabled: isOneDocument, section: "paragraph" }
        : { id: "hide", labelKey: "assign.para.hideParagraph", enabled: isOneDocument, section: "paragraph" },
      { id: "split_line", labelKey: "assign.para.split", enabled: false, section: "line" },
      { id: "join_next", labelKey: "assign.para.join", enabled: false, section: "line" },
    ];
  }
  const lines = readSubjectLines(subject);
  const first = lines[0];
  const last = lines[lines.length - 1];
  const isRow = subject.kind === "paragraph";
  const paragraph = subject.info.paragraph;
  const isHidden = isRow ? paragraph.hidden : lines.every((line) => line.hidden);
  const unit = isRow ? "Paragraph" : "Line";
  const hideItem: ParagraphMenuItem = isHidden
    ? { id: "show", labelKey: `assign.para.show${unit}`, enabled: true, section: "paragraph" }
    : { id: "hide", labelKey: `assign.para.hide${unit}`, enabled: true, section: "paragraph" };
  // 오브젝트 행 - 이름 바꾸기 · 문단으로 되돌리기 · 숨기기(서버 can_rename · can_release). 붙이기 · 보내기 · 줄 손질은 오브젝트에 없다
  if (isRow && isObjectParagraph(paragraph)) {
    return [
      { id: "rename", labelKey: "assign.para.rename", enabled: paragraph.can_rename === true, section: "paragraph" },
      { id: "release_object", labelKey: "assign.para.release", enabled: paragraph.can_release === true, section: "paragraph" },
      hideItem,
    ];
  }
  // 상자 머리(표 자리 줄) · 상자 밖 그림 · 그 캡션에서는 New paragraph here가 오브젝트 만들기다(같은 라벨 · 같은 글쇠, 서버 find_object_range 판정)
  const object = isRow ? null : (first?.object ?? null);
  if (subject.kind === "line" && subject.tableBox === true) {
    return object === null ? [] : [{
      id: "make_object", labelKey: "assign.para.newHere", enabled: object.can_make, section: "paragraph",
      ...(object.refusal === null ? {} : { disabledReasonKey: `rule.object_not_allowed.${object.refusal}` }),
    }];
  }
  const items: ParagraphMenuItem[] = [
    object !== null
      ? {
          id: "make_object", labelKey: "assign.para.newHere", enabled: object.can_make, section: "paragraph",
          ...(object.refusal === null ? {} : { disabledReasonKey: `rule.object_not_allowed.${object.refusal}` }),
        }
      : { id: "new_paragraph", labelKey: "assign.para.newHere", enabled: !isRow && first?.can_start === true, section: "paragraph" },
    { id: "attach_up", labelKey: "assign.para.attachUp", enabled: isRow ? paragraph.can_attach_up : last?.can_attach_up === true, section: "paragraph" },
    { id: "send_down", labelKey: "assign.para.sendDown", enabled: isRow ? paragraph.can_send_down : first?.can_send_down === true, section: "paragraph" },
    hideItem,
  ];
  if (!isRow && lines.length > 1) {
    const count = listNewStarts(subject).length;
    items.splice(1, 0, { id: "new_each", labelKey: "assign.para.newEach", count, enabled: count > 1, section: "paragraph" });
  }
  const single = lines.length === 1 ? first : undefined;
  items.push(
    { id: "split_line", labelKey: "assign.para.split", enabled: single?.can_split === true && single.text.trim() !== "", section: "line" },
    { id: "join_next", labelKey: "assign.para.join", enabled: single?.can_join === true, section: "line" },
  );
  if (single !== undefined && readLineTable(subject.info.document, single.id) !== null) items.push({ id: "read_table", labelKey: "assign.para.readTable", enabled: true, section: "line" });
  return items;
}

/** 문단 행에서 문단의 줄 전부를 보내는 조작 - 위에 붙이기는 범위 끝(= 끝 줄)까지라 문단 통째로 위, 다음으로 보내기는 범위 첫 줄(= 첫 줄)부터라 통째로 아래(§6.1) */
const WHOLE_PARAGRAPH_OPS: ReadonlySet<ParagraphEditOp> = new Set(["attach_up", "send_down", "hide", "show"]);

/**
 * 조작이 닿을 줄 - 문단 행의 붙이기 · 보내기 · 숨기기 · 보이기는 문단의 줄 전부(서버의 행 can_*도 같은 범위로 셈한다), 행의 줄 손질은 대표 줄,
 * 줄은 메뉴를 연 줄(고른 줄 위면 고른 줄 전부). 숨기기 · 보이기는 고름이 그 문단을 넘으면 고른 것 전부(hides)
 */
export function buildEditInput(op: ParagraphEditOp, subject: MenuSubject, payload?: ParagraphEditInput["payload"]): ParagraphEditInput {
  const isWhole = subject.kind === "paragraph" && WHOLE_PARAGRAPH_OPS.has(op);
  const group = readGroup(subject);
  // 표 읽기는 표 하나(payload.table_index)에 닿고 줄을 싣지 않는다(api-contract 2.3 "read_table은 비워 둔다")
  // 오브젝트 만들기는 줄 하나(범위는 서버가 그 줄에서 고른다 - api-contract make_object)
  const lines = op === "read_table" ? [] : subject.hides !== undefined && (op === "hide" || op === "show") ? subject.hides.lines : payload?.each === true ? listNewStarts(subject) : isWhole ? (group ?? [subject.info]).flatMap((item) => item.lines) : op === "make_object" ? readSubjectLines(subject).slice(0, 1) : readSubjectLines(subject);
  return { op, document_id: subject.info.document.id, line_ids: lines.map((line) => line.id), ...(payload === undefined ? {} : { payload }) };
}

/**
 * 글쇠로 하는 문단 조작의 대상(사용자 요청 2026-12-10 - N 새 문단 · Shift+H 숨기기/보이기) - 메뉴를 연 것과 같은 꼴: 고른 줄이 있으면 그 줄들(문서 차례),
 * 없으면 그 문단(고른 문단 여럿이면 그 문단들). 문단을 모르면 null
 */
export function buildKeySubject(info: ParagraphInfo | undefined, pickedLineIds: readonly number[], selected: ReadonlySet<number>, infos: readonly ParagraphInfo[]): MenuSubject | null {
  if (info === undefined) return null;
  const picked = new Set(pickedLineIds);
  const lines = info.lines.filter((line) => picked.has(line.id));
  if (lines.length > 0) return { kind: "line", info, line: lines[0], lines };
  return { kind: "paragraph", info, selection: readMenuSelection(info, selected, infos) };
}

/** 글쇠의 조작 - 그 대상의 메뉴에서 켜진 항목만(메뉴와 같은 판정). ops 중 메뉴에 있고 켜진 것, 없으면 null */
export function pickKeyEdit(subject: MenuSubject, ops: readonly ParagraphEditOp[]): ParagraphEditOp | null {
  const enabled = new Set(menuItemsFor(subject).filter((item) => item.enabled).map((item) => item.id));
  return ops.find((op) => enabled.has(op)) ?? null;
}

/** 메뉴를 연 줄의 대상 줄들 - 고른 줄 위에서 열었으면(같은 문단) 고른 줄 전부(문서 차례), 아니면 그 줄 하나 */
export function readMenuLines(info: ParagraphInfo, line: ParagraphLine, pickedLineIds: readonly number[]): ParagraphLine[] {
  if (!pickedLineIds.includes(line.id)) return [line];
  const picked = new Set(pickedLineIds);
  return info.lines.filter((candidate) => picked.has(candidate.id));
}

/**
 * 조작이 지운 문단과 그 줄을 받은 문단 - 커서가 지워진 문단에 있었으면 받은 문단으로 옮긴다(맨 위로 튀지 않게). 조작 전의 차례로 센다:
 * 위에 붙이기는 문단 첫 줄부터 고른 끝 줄까지가 앞 문단으로 가니 끝 줄이 문단의 마지막 줄이면 지워지고 받은 곳은 앞 문단, 다음으로 보내기는
 * 고른 첫 줄부터 문단 끝이 다음 문단으로 가니 첫 줄이 문단의 첫 줄이면 지워지고 받은 곳은 다음 문단(api-contract 2.3). 지워지지 않으면 null
 */
export function planCursorAfterEdit(input: Pick<ParagraphEditInput, "op" | "document_id" | "line_ids">, index: ParagraphIndex): { removedId: number; receiverId: number } | null {
  if (input.op === "release_object") return planCursorAfterRelease(input, index);
  if ((input.op !== "attach_up" && input.op !== "send_down") || input.line_ids.length === 0) return null;
  const lineId = input.op === "attach_up" ? input.line_ids[input.line_ids.length - 1] : input.line_ids[0];
  let owner: ParagraphInfo | undefined;
  for (const info of index.values()) {
    if (info.document.id === input.document_id && info.lines.some((line) => line.id === lineId)) {
      owner = info;
      break;
    }
  }
  if (owner === undefined) return null;
  const edge = input.op === "attach_up" ? owner.lines[owner.lines.length - 1] : owner.lines[0];
  if (edge?.id !== lineId) return null;
  const order = owner.document.paragraphs;
  const at = order.findIndex((paragraph) => paragraph.id === owner.paragraph.id);
  const receiver = order[input.op === "attach_up" ? at - 1 : at + 1];
  return receiver === undefined ? null : { removedId: owner.paragraph.id, receiverId: receiver.id };
}

/** 오브젝트를 문단으로 되돌리면 오브젝트가 사라진다 - 커서는 원래 문단(바로 앞의 보통 문단, 오브젝트는 원래 문단 바로 뒤에 선다)으로 */
function planCursorAfterRelease(input: Pick<ParagraphEditInput, "document_id" | "line_ids">, index: ParagraphIndex): { removedId: number; receiverId: number } | null {
  const lineId = input.line_ids[0];
  let owner: ParagraphInfo | undefined;
  for (const info of index.values()) {
    if (info.document.id === input.document_id && info.lines.some((line) => line.id === lineId)) {
      owner = info;
      break;
    }
  }
  if (owner === undefined || !isObjectParagraph(owner.paragraph)) return null;
  const order = owner.document.paragraphs;
  const at = order.findIndex((paragraph) => paragraph.id === owner.paragraph.id);
  for (let before = at - 1; before >= 0; before -= 1) {
    if (!isObjectParagraph(order[before])) return { removedId: owner.paragraph.id, receiverId: order[before].id };
  }
  return null;
}

/**
 * 숨은 줄 보기에서 숨긴 뒤 펼칠 문단 - 대표 줄을 숨긴 문단(줄이 둘 이상). 대표 줄이 숨으면 제목이 다음 보이는 줄이나 숨은 번역 짝(영어) 줄로 바뀌고
 * 숨긴 줄은 그 문단의 줄 안으로 들어간다 - 펼쳐 어디로 갔는지 보인다(사용자 요청 2026-12-10). 새 대표 줄은 서버가 다시 정한다(여기서 셈하지 않는다)
 */
export function listParagraphsToRevealAfterHide(lineIds: readonly number[], index: ParagraphIndex): number[] {
  const hidden = new Set(lineIds);
  const found: number[] = [];
  for (const info of index.values()) {
    if (info.lines.length > 1 && info.lines.some((line) => line.is_head && hidden.has(line.id))) found.push(info.paragraph.id);
  }
  return found;
}

/** 확인할 매핑 수 - 서버가 쓰지 않고(applied: false) 지울 매핑 수를 보냈을 때만, 아니면 null */
export function readConfirmCount(result: Pick<ParagraphEditResult, "applied" | "mappings_removed">): number | null {
  return !result.applied && result.mappings_removed > 0 ? result.mappings_removed : null;
}

/**
 * 묻지 않고 지운 매핑 수 - 알림("Hidden · n mappings removed" + Undo)에 쓴다. 받아들여진 숨기기(화면이 늘 confirm을 실어 보낸다 - 사용자 결정 2026-12-10),
 * 또는 확인 창을 거치지 않은 조작이 지웠을 때(제목 대체가 숨긴 제목 줄의 것)만. 확인 창에서 고른 조작 · 지운 것이 없으면 null
 */
export function readHiddenRemoved(input: Pick<ParagraphEditInput, "op" | "confirm"> | null, result: Pick<ParagraphEditResult, "applied" | "mappings_removed">): number | null {
  if (input === null || !result.applied || result.mappings_removed === 0) return null;
  return input.op === "hide" || input.confirm !== true ? result.mappings_removed : null;
}

// --- 되돌리기 차례 ---

/** 이 화면에서 받아들여진 쓰기 하나 - 매핑 저장이거나 어느 문서의 문단 조작 */
export type UndoEntry = { kind: "mapping" } | { kind: "paragraph"; documentId: number; side: Side } | { kind: "object_send"; sides: readonly Side[] };

/** 기억해 두는 쓰기 수 - 넘으면 오래된 것부터 잊는다(잊은 뒤의 Ctrl+Z는 매핑 되돌리기로 간다) */
export const MAX_UNDO_ENTRIES = 200;

export function pushUndo(stack: readonly UndoEntry[], entry: UndoEntry): UndoEntry[] {
  return [...stack, entry].slice(-MAX_UNDO_ENTRIES);
}

/** Ctrl+Z가 되돌릴 것 - 마지막 쓰기가 문단 조작이면 그 문서의 마지막 조작, 아니면 매핑 저장. 기억이 비었으면 매핑(서버가 내 마지막 저장을 안다) */
export function peekUndo(stack: readonly UndoEntry[]): UndoEntry {
  return stack[stack.length - 1] ?? { kind: "mapping" };
}

export function popUndo(stack: readonly UndoEntry[]): UndoEntry[] {
  return stack.slice(0, -1);
}
