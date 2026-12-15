// 여럿 고름 띠의 내용(설계 docs/superpowers/specs/2026-12-15-pair-send-design.md 4.2) - 두 쪽에서 고른 것을 문서별로 묶고, 꼴(1:N · N:1 · N:N)과 이미 보낸 수를 센다.
// 보냈는지는 서버가 푼 값(ParagraphState · line_targets)을 부르는 쪽이 넘긴다 - 여기서 다시 풀지 않는다.
import type { ParagraphInfo, ParagraphIndex } from "./paragraph-model";

/** 띠 목록에 그리는 줄 수의 상한(쪽마다) - 최악 묶음 1,300 문단을 한 번에 골라도 고름이 바뀔 때마다 수천 줄을 그리지 않게. 나머지는 "+ n more" */
export const MAX_MULTI_ITEMS = 200;

export type MultiPickUnit = "paragraph" | "line";

export interface MultiPickItem {
  id: number;
  /** 번호 · 줄 표지(없으면 "") */
  label: string;
  title: string;
  isSent: boolean;
}

export interface MultiPickGroup {
  documentId: number;
  documentName: string;
  items: MultiPickItem[];
}

export interface MultiPickSide {
  unit: MultiPickUnit;
  n: number;
  groups: MultiPickGroup[];
  /** 상한을 넘어 그리지 않은 수 */
  nMore: number;
}

/** 서버가 저장 한 번에 받는 상한(backend app/sop/mappings.py MAX_SOURCES · MAX_TARGETS · MAX_PAIR_ROWS) - 고르기는 막지 않고 보내기 · 표시 · 풀기를 미리 끈다.
 * 값이 서버와 같은지는 send-limits 시험이 본다 */
export const SEND_LIMITS = {
  /** 출발(As-is 문단 · 줄) 수 - Send · Also · Deleted · Unassign 모두 */
  sources: 2000,
  /** 1:N · 모두에게의 To-be 수(짝 보내기는 짝마다 하나라 걸리지 않는다) */
  targets: 20,
  /** 짝 보내기 한 번이 쓰는 행 */
  pairRows: 4000,
} as const;

/** 이 고름으로 못 하는 것 - asis_over는 모든 보내기 · 표시 · 풀기, tobe_over는 Send · Also만 */
export interface SendBlock {
  kind: "asis_over" | "tobe_over";
  limit: number;
}

/** 출발 · 대상 수로 막을지(사용자 결정 2026-12-15 - 고르기는 두고 하는 일마다 그 상한으로). 두 쪽 다 둘 이상이면 짝 보내기 창이 맡는다 */
export function readSendBlock(nSources: number, nTargets: number): SendBlock | null {
  if (nSources > SEND_LIMITS.sources) return { kind: "asis_over", limit: SEND_LIMITS.sources };
  if (nTargets > SEND_LIMITS.targets && nSources < 2) return { kind: "tobe_over", limit: SEND_LIMITS.targets };
  return null;
}

/** 1:N(As-is 하나 → To-be 여럿) · N:1 · N:N · N:0(To-be를 아직 고르지 않음) */
export type MultiPickShape = "one_many" | "many_one" | "many_many" | "many_none";

export interface MultiPick {
  shape: MultiPickShape;
  asis: MultiPickSide;
  tobe: MultiPickSide;
  /** 이미 보낸 As-is 수 */
  nSent: number;
  /** 서버 상한을 넘은 고름 - 띠가 Enter 안내 대신 빨간 줄로 알린다 */
  block: SendBlock | null;
}

/** 여럿 고름인가 - 한쪽이라도 둘 이상이고 As-is가 있으면. 아니면(1:1 · 1:0) null */
export function readMultiPickShape(nAsis: number, nTobe: number): MultiPickShape | null {
  if (nAsis === 0 || (nAsis < 2 && nTobe < 2)) return null;
  if (nAsis === 1) return "one_many";
  if (nTobe === 0) return "many_none";
  return nTobe === 1 ? "many_one" : "many_many";
}

function formatDocumentName(info: ParagraphInfo): string {
  return info.document.doc_no || info.document.title;
}

/** 고른 문단 → 문서별 묶음(고른 차례 - 나무 차례로 넘긴다). 색인에 없는 id는 건너뛴다 */
export function listParagraphGroups(ids: readonly number[], index: ParagraphIndex, isSent: (paragraphId: number) => boolean): MultiPickGroup[] {
  const groups: MultiPickGroup[] = [];
  for (const id of ids) {
    const info = index.get(id);
    if (info === undefined) continue;
    const item = { id, label: info.paragraph.label, title: info.paragraph.title, isSent: isSent(id) };
    const last = groups[groups.length - 1];
    if (last !== undefined && last.documentId === info.document.id) last.items.push(item);
    else groups.push({ documentId: info.document.id, documentName: formatDocumentName(info), items: [item] });
  }
  return groups;
}

/** 한 문단 안에서 고른 줄 → 묶음 하나(줄 차례). 줄 표지가 없으면 번호, 둘 다 없으면 "" */
export function listLineGroups(info: ParagraphInfo | undefined, lineIds: readonly number[], isSent: (lineId: number) => boolean): MultiPickGroup[] {
  if (info === undefined) return [];
  const picked = new Set(lineIds);
  const items = info.lines.filter((line) => picked.has(line.id)).map((line) => ({ id: line.id, label: line.marker || (line.number ?? ""), title: line.text, isSent: isSent(line.id) }));
  return items.length === 0 ? [] : [{ documentId: info.document.id, documentName: formatDocumentName(info), items }];
}

/** 그릴 몫만 남긴다 - 앞에서부터 max개, 넘은 수는 nMore */
export function buildMultiPickSide(unit: MultiPickUnit, groups: readonly MultiPickGroup[], max = MAX_MULTI_ITEMS): MultiPickSide {
  const n = groups.reduce((sum, group) => sum + group.items.length, 0);
  const kept: MultiPickGroup[] = [];
  let left = max;
  for (const group of groups) {
    if (left <= 0) break;
    const items = group.items.slice(0, left);
    kept.push({ ...group, items });
    left -= items.length;
  }
  return { unit, n, groups: kept, nMore: Math.max(0, n - max) };
}

/** 띠 하나 - 여럿 고름이 아니면 null. 이미 보낸 수는 자르기 전의 As-is 전부에서 센다 */
export function buildMultiPick(asisUnit: MultiPickUnit, asisGroups: readonly MultiPickGroup[], tobeUnit: MultiPickUnit, tobeGroups: readonly MultiPickGroup[]): MultiPick | null {
  const asis = buildMultiPickSide(asisUnit, asisGroups);
  const tobe = buildMultiPickSide(tobeUnit, tobeGroups);
  const shape = readMultiPickShape(asis.n, tobe.n);
  if (shape === null) return null;
  const nSent = asisGroups.reduce((sum, group) => sum + group.items.filter((item) => item.isSent).length, 0);
  return { shape, asis, tobe, nSent, block: readSendBlock(asis.n, tobe.n) };
}
