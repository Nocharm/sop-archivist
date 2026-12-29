// To-be만 고른 때의 오른쪽 칸(사용자 결정 2026-12-29) - 그 문단으로 보낸 As-is 문서와 그 안의 자리를 문서 용지 모양으로. 용지 속 회색 줄은 그 문서의 실제 문단(보이는 것)이고
// 매핑된 문단만 글이 읽힌다. 높이가 모두 정해져 있어 두 쪽을 잇는 선의 자리를 재지 않고 셈한다(줄 높이를 바꾸면 styles/assign.css .asg-rcv와 함께).
// 보낸 곳은 서버가 푼 값(link-lines listSentTargetIds)만 읽는다(G15).
import type { ParagraphState } from "@/lib/api-assign";
import type { Paragraph, SideDocument } from "@/lib/api-paragraphs";
import { listSentTargetIds } from "@/lib/link-lines";

/** 용지의 높이(px) - CSS가 같은 값을 쓰게 화면이 --변수로 내려보낸다 */
export const SHEET_PX = { caption: 22, head: 46, pad: 7, bar: 6, mark: 26, foot: 22, gap: 14 } as const;
/** 용지 한 장의 회색 줄 수 - 문단이 더 많으면 고르게 솎아 높이를 지킨다(매핑된 줄의 상대 자리는 그대로) */
const MAX_BARS = 24;
/** 이 장수부터는 머리와 매핑된 줄만 */
const FULL_SHEETS = 3;

export interface SheetMark {
  kind: "mark";
  id: number;
  label: string;
  title: string;
  /** 고른 To-be 문단과 같은 용지에 든, 함께 간 다른 문단(점선) - 고른 문단과 구분한다 */
  isAlso: boolean;
}
export interface SheetBar {
  kind: "bar";
  level: number;
  /** 제목 길이에서 온 폭(%) */
  width: number;
}
export interface DocSheet {
  key: string;
  side: "asis" | "tobe";
  /** also - 받은 As-is가 함께 간 다른 To-be 문서(점선 용지). 고른 문단과 같은 문서면 따로 두지 않고 main 용지 안의 제자리에(isAlso) */
  tone: "source" | "main" | "also";
  docNo: string;
  title: string;
  rows: (SheetMark | SheetBar)[];
  /** 매핑된 문단의 문서 안 차례(1부터)와 보이는 문단 수 */
  at: number[];
  total: number;
  /** 기둥 맨 위에서 용지 위까지(px) */
  top: number;
  height: number;
}
export interface SheetLink {
  key: string;
  isMain: boolean;
  y1: number;
  y2: number;
}
export interface ReceivedPlan {
  nReceived: number;
  nDocuments: number;
  asis: DocSheet[];
  tobe: DocSheet[];
  also: DocSheet[];
  /** also 묶음 이름의 자리 - 없으면 null */
  alsoTop: number | null;
  links: SheetLink[];
  height: number;
}

function buildBar(paragraph: Paragraph): SheetBar {
  const level = Math.min(paragraph.level, 5);
  return { kind: "bar", level, width: Math.min(78 - (level - 1) * 6, 22 + paragraph.title.length * 3) };
}

/** 회색 줄을 n개까지 고르게 솎는다 */
function thinOut(run: readonly Paragraph[], n: number): Paragraph[] {
  if (run.length <= n) return [...run];
  return Array.from({ length: n }, (_, at) => run[Math.floor((at * run.length) / n)]);
}

function buildRows(paragraphs: readonly Paragraph[], marked: ReadonlySet<number>, isCompact: boolean, alsoIds: ReadonlySet<number>): DocSheet["rows"] {
  const rows: DocSheet["rows"] = [];
  const nBars = paragraphs.length - marked.size;
  let run: Paragraph[] = [];
  const flush = () => {
    if (run.length > 0 && !isCompact) rows.push(...thinOut(run, nBars <= MAX_BARS ? run.length : Math.max(1, Math.round((run.length / nBars) * MAX_BARS))).map(buildBar));
    run = [];
  };
  for (const paragraph of paragraphs) {
    if (!marked.has(paragraph.id)) {
      run.push(paragraph);
      continue;
    }
    flush();
    rows.push({ kind: "mark", id: paragraph.id, label: paragraph.label || (paragraph.name ?? ""), title: paragraph.title, isAlso: alsoIds.has(paragraph.id) });
  }
  flush();
  return rows;
}

const heightOf = (row: SheetMark | SheetBar) => (row.kind === "mark" ? SHEET_PX.mark : SHEET_PX.bar);

const NO_IDS: ReadonlySet<number> = new Set();

/** 문서마다 용지 한 장, 위에서부터 쌓는다. 표시할 문단이 없는 문서는 뺀다. alsoIds는 그 용지에 함께 표시할 문단(이것만 있는 문서는 뺀다) */
function stackSheets(documents: readonly SideDocument[], ids: ReadonlySet<number>, tone: DocSheet["tone"], from: number, alsoIds = NO_IDS): { sheets: DocSheet[]; end: number } {
  const sheets: DocSheet[] = [];
  let top = from;
  for (const document of documents) {
    if (!document.paragraphs.some((paragraph) => ids.has(paragraph.id))) continue;
    const marked = new Set(document.paragraphs.filter((paragraph) => ids.has(paragraph.id) || alsoIds.has(paragraph.id)).map((paragraph) => paragraph.id));
    // 숨은 문단은 세지 않는다(Tree와 같다) - 매핑된 것은 숨었어도 보인다
    const shown = document.paragraphs.filter((paragraph) => !paragraph.hidden || marked.has(paragraph.id));
    const rows = buildRows(shown, marked, tone === "also" || sheets.length >= FULL_SHEETS, alsoIds);
    const height = SHEET_PX.head + SHEET_PX.pad * 2 + rows.reduce((sum, row) => sum + heightOf(row), 0) + SHEET_PX.foot;
    sheets.push({
      key: `${tone}-${document.id}`,
      side: document.side,
      tone,
      docNo: document.doc_no,
      title: document.title,
      rows,
      at: shown.flatMap((paragraph, at) => (marked.has(paragraph.id) ? [at + 1] : [])),
      total: shown.length,
      top,
      height,
    });
    top += height + SHEET_PX.gap;
  }
  return { sheets, end: sheets.length === 0 ? from : top - SHEET_PX.gap };
}

/** 매핑된 줄의 가운데 높이 */
function listMarkMiddles(sheets: readonly DocSheet[]): Map<number, number> {
  const middles = new Map<number, number>();
  for (const sheet of sheets) {
    let y = sheet.top + SHEET_PX.head + SHEET_PX.pad;
    for (const row of sheet.rows) {
      if (row.kind === "mark") middles.set(row.id, y + SHEET_PX.mark / 2);
      y += heightOf(row);
    }
  }
  return middles;
}

/** 고른 To-be 문단(하나 이상)이 받은 것 - 받은 것이 없으면 null */
export function planReceived(targetIds: readonly number[], states: ReadonlyMap<number, ParagraphState>, asis: readonly SideDocument[], tobe: readonly SideDocument[]): ReceivedPlan | null {
  const picked = new Set(targetIds);
  const sentBy = new Map<number, number[]>();
  for (const [paragraphId, state] of states) {
    const sent = listSentTargetIds(state);
    if (sent.some((id) => picked.has(id))) sentBy.set(paragraphId, sent);
  }
  const left = stackSheets(asis, new Set(sentBy.keys()), "source", SHEET_PX.caption);
  if (left.sheets.length === 0) return null;
  // 고른 문단과 같은 문서로 함께 간 곳은 그 용지 안의 제자리에, 다른 문서만 아래 점선 용지로(사용자 요청 2026-12-29 - 같은 문서가 두 장이었다)
  const others = new Set([...sentBy.values()].flat().filter((id) => !picked.has(id)));
  const main = stackSheets(tobe, picked, "main", SHEET_PX.caption, others);
  const alsoTop = main.end + SHEET_PX.gap;
  const mainKeys = new Set(main.sheets.map((sheet) => sheet.key));
  const also = stackSheets(tobe.filter((document) => !mainKeys.has(`main-${document.id}`)), others, "also", alsoTop + SHEET_PX.caption);
  const starts = listMarkMiddles(left.sheets);
  const stops = listMarkMiddles([...main.sheets, ...also.sheets]);
  const links: SheetLink[] = [];
  for (const [from, sent] of sentBy) {
    for (const to of sent) {
      const y1 = starts.get(from);
      const y2 = stops.get(to);
      if (y1 !== undefined && y2 !== undefined) links.push({ key: `${from}>${to}`, isMain: picked.has(to), y1, y2 });
    }
  }
  // 굵은 선이 점선 위에 오게
  links.sort((a, b) => Number(a.isMain) - Number(b.isMain));
  return {
    nReceived: starts.size,
    nDocuments: left.sheets.length,
    asis: left.sheets,
    tobe: main.sheets,
    also: also.sheets,
    alsoTop: also.sheets.length === 0 ? null : alsoTop,
    links,
    height: Math.max(left.end, also.sheets.length === 0 ? main.end : also.end),
  };
}
