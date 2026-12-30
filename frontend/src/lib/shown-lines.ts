// 두 Tree가 문단 안에 지금 그리는 줄 - 문단 행(paragraph-tree.tsx)과 Shift 범위(assign-model listPickRows · extendLines)가 같은 것을 읽는다.
// 따로 두면 화면에 없는 줄(찾기로 접힌 줄 · "+ n more")이 범위에 들어가 보이지 않는 줄까지 보냈다(2026-12-30).
import type { ParagraphLine } from "./api-paragraphs";
import { findParagraphLineHits, type ParagraphLineHits } from "./assign-model";
import { planShownLines, readLineLimit, stretchLineLimit, type ShownLines } from "./lines-open";
import { listBodyLines, type ParagraphInfo } from "./paragraph-model";
import { readReasonReach } from "./suggest-model";
import type { TreeItem } from "./tree-model";
import type { SearchQuery } from "./tree-search";

const NO_LINES: readonly number[] = [];
const NO_IDS: ReadonlySet<number> = new Set();

/** 그 문단이 열렸나 · 앞 몇 줄만인가 · 숨은 줄 보기 · 찾는 글(찾기에 맞지 않은 문단이면 null) */
export interface ParagraphLinesView {
  isOpen: boolean;
  lineLimit: number | null;
  showHidden: boolean;
  search: SearchQuery | null;
}

/** 문단 행 아래에 그릴 줄과 찾기에 걸린 줄(찾지 않으면 null) */
export function planParagraphLines(info: ParagraphInfo, { isOpen, lineLimit, showHidden, search }: ParagraphLinesView): { shown: ShownLines<ParagraphLine>; lineHits: ParagraphLineHits | null } {
  const lineHits = search === null ? null : findParagraphLineHits(info, search);
  const revealed = lineHits?.revealed ?? NO_LINES;
  const body = isOpen || revealed.length > 0 ? listBodyLines(info, showHidden) : [];
  return { shown: planShownLines(body, (line) => line.id, { isOpen, lineLimit, revealed }), lineHits };
}

/** 한 Tree의 줄 보기 상태 - ParagraphTreeProps의 같은 이름 칸들 */
export interface TreeLinesView {
  openLines: ReadonlySet<number>;
  /** 사람이 연 문단 - 앞 줄만이 아니라 모두 */
  fullLines: ReadonlySet<number>;
  showHidden: boolean;
  search: SearchQuery | null;
  /** To-be만 - 근거 줄(pointedLines)까지 늘려 그릴 문단 */
  tobe?: { pointedId: number | null; reasonParagraphs: ReadonlySet<number>; pointedLines: readonly number[] };
}

/** 근거 줄을 칠하는 문단인가 - 가리킨 추천의 문단 · 누른 Batch 행이 갈 곳 */
export function isReasonParagraph(tobe: TreeLinesView["tobe"], paragraphId: number): boolean {
  return tobe !== undefined && (tobe.pointedId === paragraphId || tobe.reasonParagraphs.has(paragraphId));
}

/** 그 문단에 그릴 줄 수 - 저절로 열렸으면 앞 줄만, 근거 줄이 그 밖이면 거기까지 */
export function readTreeLineLimit(info: ParagraphInfo, { fullLines, tobe }: Pick<TreeLinesView, "fullLines" | "tobe">): number | null {
  const id = info.paragraph.id;
  return stretchLineLimit(readLineLimit(fullLines, id), isReasonParagraph(tobe, id) ? readReasonReach(info, tobe?.pointedLines ?? NO_LINES) : 0);
}

/** 문단마다 화면에 그려진 줄 id를 묻는 함수 - items는 그 Tree가 그린 줄 차례(찾기에 맞은 문단은 kind가 있다). 사람이 접은 표 상자의 행은 그려진 것으로 친다(상자 머리가 보인다) */
export function readShownLineIds(items: readonly TreeItem[], view: TreeLinesView): (info: ParagraphInfo) => ReadonlySet<number> {
  const found = new Set(items.flatMap((item) => (item.type === "paragraph" && item.kind !== undefined ? [item.info.paragraph.id] : [])));
  return (info) => {
    const id = info.paragraph.id;
    const isOpen = view.openLines.has(id);
    if (!isOpen && !found.has(id)) return NO_IDS;
    const { shown } = planParagraphLines(info, { isOpen, lineLimit: readTreeLineLimit(info, view), showHidden: view.showHidden, search: found.has(id) ? view.search : null });
    return new Set(shown.rows.map((line) => line.id));
  };
}
