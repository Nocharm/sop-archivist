// New 문장 자리 미리보기(F6 같은 글 판의 줄 · F5 고른 추천 카드 아래) - 그 문장을 앞뒤 줄 사이에, 표 칸이면 머리 행 아래 제 행으로 보인다.
// 재료는 화면이 이미 받은 New 문장 목록(written-sentences)뿐이다 - 새 읽기 경로를 만들지 않는다. 그리기는 components/assign/place-preview.tsx.
import type { BundleCell, BundleTable, WrittenSentence } from "./api-sop";
import { isTextTarget } from "./target-kind";

export const PREVIEW_MAX_COLS = 5; // 미리보기 표의 열 수 상한 - 오른쪽 칸 폭(280~420px)에 넘으면 글이 한 글자씩 꺾인다

/** lines = 문장과 앞뒤 줄(없으면 null), table = 칸이 든 행과 머리 행(첫 행의 칸이면 null), hit = row에서 그 칸의 자리, isClipped = 열을 덜어 냈다 */
export type PlacePreview =
  | { kind: "lines"; before: string | null; text: string; after: string | null }
  | { kind: "table"; head: string[] | null; row: string[]; hit: number; isClipped: boolean };

/** 보일 열 - 넓은 표는 첫 열(행 이름)과 그 칸 둘레만 */
function pickColumns(cols: number, hitCol: number): number[] {
  const all = Array.from({ length: cols }, (_, col) => col);
  if (cols <= PREVIEW_MAX_COLS) return all;
  const width = PREVIEW_MAX_COLS - 1;
  const start = Math.min(Math.max(hitCol - Math.floor(width / 2), 1), cols - width);
  return [0, ...all.slice(start, start + width)];
}

/** 그 행의 칸 글 - 한 칸에 번역 문장이 함께 있으면 고른 칸과 같은 언어의 것, 합쳐져 없는 칸은 빈 글 */
function readRow(table: BundleTable, row: number, columns: readonly number[], lang: BundleCell["lang"]): string[] {
  return columns.map((col) => {
    const cells = table.cells.filter((cell) => cell.row === row && cell.col === col);
    return (cells.find((cell) => cell.lang === lang) ?? cells[0])?.text ?? "";
  });
}

/** 그 New 문장(또는 표 칸 새 문장)의 자리 미리보기 - 목록에 없으면 null */
export function buildPlacePreview(targetId: number, written: readonly WrittenSentence[]): PlacePreview | null {
  const line = written.find((row) => row.target_id === targetId);
  if (line) {
    const doc = written.filter((row) => row.target_doc_id === line.target_doc_id).sort((a, b) => a.order_index - b.order_index);
    const at = doc.indexOf(line);
    const textOf = (row: WrittenSentence | undefined) => (row !== undefined && isTextTarget(row.kind) && row.text !== "" ? row.text : null);
    return { kind: "lines", before: textOf(doc[at - 1]), text: line.text, after: textOf(doc[at + 1]) };
  }
  for (const owner of written) {
    const cell = owner.table?.cells.find((item) => item.target_id === targetId);
    if (!owner.table || !cell) continue;
    const columns = pickColumns(owner.table.cols, cell.col);
    return {
      kind: "table",
      head: cell.row === 0 ? null : readRow(owner.table, 0, columns, cell.lang),
      row: readRow(owner.table, cell.row, columns, cell.lang),
      hit: columns.indexOf(cell.col),
      isClipped: columns.length < owner.table.cols,
    };
  }
  return null;
}
