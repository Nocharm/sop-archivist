// 결과 표의 오른쪽 단추 메뉴가 갈 곳(사용자 요청 2026-12-30) - 그 행의 As-is · To-be 문단과 같은 To-be 문서로 간 행 목록. 순수 셈이고 화면은 components/export/sheet-menu.tsx.
import type { PreviewSheet } from "./api-export";
import { listTargetLines, TARGET_COLUMN_KEYS } from "./export-model";

export interface SheetPlace {
  paragraphId: number;
  /** 문서 번호 */
  doc: string;
  /** 표에서 줄여 썼어도 전체 Step No. */
  step: string;
}

export interface SheetDocRow {
  /** sheet.rows 자리 */
  index: number;
  /** As-is 문서 번호 - 번호가 같은 다른 문서의 행과 가린다 */
  doc: string;
  step: string;
  text: string;
  isHere: boolean;
}

/** 한 To-be 문서로 간 행들 - 짚은 행도 든다. 하나뿐이면 갈 다른 행이 없다 */
export interface SheetNavDoc {
  documentId: number;
  docNo: string;
  rows: SheetDocRow[];
}

export interface SheetNav {
  /** 결과 표 · Match는 그 행의 문단 하나까지, 문단 탭의 To-be 쪽은 거기로 온 것 전부 */
  asis: SheetPlace[];
  tobe: SheetPlace[];
  /** 짚은 To-be 문서마다 - 아직 보내지 않은 행은 빈 목록(메뉴에 꺼진 자리로 선다), 행으로 세지 않는 문단 탭은 null */
  docs: SheetNavDoc[] | null;
}

/** 짚은 자리 - line은 행 안의 문서 줄, column은 cells 자리 */
export interface SheetSpot {
  row: number;
  line: number;
  column: number;
}

const readCell = (sheet: PreviewSheet, row: number, key: string) => sheet.rows[row]?.cells[sheet.column_keys?.indexOf(key) ?? -1] ?? "";

export function buildSheetNav(sheet: PreviewSheet, spot: SheetSpot): SheetNav | null {
  const row = sheet.rows[spot.row];
  if (row === undefined || row.meta === null) return null;
  const asisId = row.meta.paragraph_id;
  const lines = listTargetLines(row);
  // To-be 칸을 짚었으면 그 칸이 덮은 줄만(글이 나뉜 행은 한 문서의 여러 섹션을 문서 번호 · 제목 칸 하나가 덮는다), 다른 칸이면 이 행의 문서 전부
  const key = sheet.column_keys?.[spot.column] ?? "";
  const at = lines[spot.line];
  const pointed = TARGET_COLUMN_KEYS.has(key) && at !== undefined ? lines.slice(spot.line, spot.line + (key === "to_step_no" ? 1 : Math.max(at.docSpan, 1))) : lines;
  const tobe = pointed.flatMap(({ doc, group }) =>
    doc === null ? [] : group.steps.flatMap((step) => {
      const ids = step.paragraph_ids.filter((id) => doc.paragraph_ids.includes(id));
      const places = step.places.filter((place) => place.document_id === doc.document_id);
      return ids.map((paragraphId, at) => ({ paragraphId, doc: doc.doc_no, step: places.length === ids.length ? (places[at].levels[0] ?? step.text) : step.text }));
    }),
  );
  const addedId = row.meta.tobe_paragraph_id ?? null;
  if (tobe.length === 0 && addedId !== null) tobe.push({ paragraphId: addedId, doc: readCell(sheet, spot.row, "doc_no"), step: readCell(sheet, spot.row, "to_step_no") });
  const asis = asisId === null ? [] : [{ paragraphId: asisId, doc: readCell(sheet, spot.row, "sop_no"), step: readCell(sheet, spot.row, "step_no") }];
  if (asis.length === 0 && tobe.length === 0) return null;

  const docs = [...new Map(pointed.flatMap(({ doc }) => (doc === null ? [] : [[doc.document_id, doc.doc_no] as const])))].map(([documentId, docNo]) => ({
    documentId,
    docNo,
    rows: sheet.rows.flatMap((item, index) => {
      if (item.meta?.groups?.some((group) => group.docs.some((one) => one.document_id === documentId)) !== true) return [];
      return [{ index, doc: readCell(sheet, index, "sop_no"), step: readCell(sheet, index, "step_no"), text: readCell(sheet, index, "description"), isHere: index === spot.row }];
    }),
  }));
  return { asis, tobe, docs };
}
