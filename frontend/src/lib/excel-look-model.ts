// "Excel 모양" 창의 셈(사용자 결정 2026-12-31) - 표에 지금 보이는 행 고르기와 파일의 칸 폭(px). 줄이는 배율은 CSS가 창 폭에서 낸다(styles/sheet.css .xl-t).

/** 이만큼은 보여야 보이는 행이다(px) - 글 한 줄 높이. 줄이면 머리 줄 밑에 끄트머리만 남은 행까지 창에 든다 */
export const MIN_ROW_PX = 15;
/** Excel 칸 폭 1(글자 수)의 px - 기본 글꼴 Calibri 11pt, 100% 보기 */
const PX_PER_UNIT = 7;

export interface RowBox {
  row: number;
  top: number;
  bottom: number;
}

/** 보이는 행의 번호(위에서 아래로) - 한 행이 표의 줄 여럿이면 합친 높이로 본다. 하나도 넉넉히 보이지 않으면 가장 많이 보이는 행 하나 */
export function pickRowsInView(boxes: readonly RowBox[], top: number, bottom: number): number[] {
  const rows = new Map<number, RowBox>();
  for (const box of boxes) {
    const known = rows.get(box.row);
    rows.set(box.row, known === undefined ? box : { row: box.row, top: Math.min(known.top, box.top), bottom: Math.max(known.bottom, box.bottom) });
  }
  const seen = [...rows.values()].map((box) => ({ row: box.row, px: Math.min(box.bottom, bottom) - Math.max(box.top, top) }));
  const inView = seen.filter(({ px }) => px >= MIN_ROW_PX);
  if (inView.length > 0) return inView.map(({ row }) => row);
  return seen.length === 0 ? [] : [seen.reduce((best, item) => (item.px > best.px ? item : best)).row];
}

export function readFileWidths(units: readonly number[]): { widths: number[]; total: number } {
  const widths = units.map((unit) => unit * PX_PER_UNIT);
  return { widths, total: widths.reduce((sum, width) => sum + width, 0) };
}

/** Excel의 열 이름 - 결과 시트는 9열이라 A ~ Z로 넉넉하다 */
export function formatColumnLetter(column: number): string {
  return String.fromCharCode(65 + column);
}
