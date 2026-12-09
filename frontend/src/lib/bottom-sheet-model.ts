// 배정 화면 바닥 시트(사용자 결정 2026-12-05 D23)의 순수 셈 - Space 누르고 있기 · 탁 · M · Esc 상태 기계, 시트 높이 한계와 기억,
// 지금 As-is 문서로 거른 결과 행(서버가 지은 Export 미리보기 행을 보이기만 거른다 - 판정을 새로 하지 않는다), Match 행(서버가 푼 대상을 문서 차례로 편다).
// 화면은 components/assign/bottom-sheet.tsx, 글쇠를 받는 훅은 lib/use-bottom-sheet.ts.
import type { GroupState, ResolvedTarget, TargetRemoved } from "./api-assign";
import type { PreviewSheet } from "./api-export";
import type { GroupEntry, NodeIndex } from "./assign-model";
import { findAssignKey } from "./assign-keys";

export const TAP_MS = 250; // ms - 이보다 짧게 눌렀다 떼면 "탁"(열어 두기 · 닫기), 길면 "누르고 있기"(뗄 때 닫힘). 늘리면 잠깐 보려던 누름이 열어 두기가 된다
export const SHEET_HEIGHT_MIN = 0.3; // 배정 화면 높이 대비 - 이보다 낮으면 표 머리와 한두 행만 남는다
export const SHEET_HEIGHT_MAX = 0.9; // 위 한계 - 진행 띠가 조금은 보이게
export const SHEET_HEIGHT_DEFAULT = 0.46; // 처음 높이 - 시안 3-7 그림의 46%

/** paragraphs = As-is 문단(사용자 요청 2026-12-07) - A로 연다(M과 같은 여닫기) */
export type SheetTab = "result" | "match" | "paragraphs";
/** closed · held(Space를 누르는 동안만) · kept(열어 둠) · keptHeld(열어 둔 채 Space를 다시 누르는 동안) */
export type SheetPhase = "closed" | "held" | "kept" | "keptHeld";

export interface SheetState {
  phase: SheetPhase;
  tab: SheetTab;
  /** 지금 누른 Space의 keydown 시각(ms, event.timeStamp) */
  downAt: number;
}

export type SheetEvent =
  | { type: "space_down"; at: number }
  | { type: "space_up"; at: number }
  | { type: "match" }
  | { type: "paragraphs" }
  | { type: "escape" }
  | { type: "blur" }
  | { type: "tab"; tab: SheetTab };

export const SHEET_CLOSED: SheetState = { phase: "closed", tab: "result", downAt: 0 };

/**
 * 상태 기계 한 걸음. Space = Result preview(닫혀 있으면 열고, Match · As-is 문단을 보다가면 Result preview로), M = Match(닫혀 있으면 Match로 열고, Result preview를
 * 보다가면 Match로). 보던 탭의 글쇠를 탁 하면 닫는다(Space는 짧게 뗄 때, M은 누를 때). 누르는 동안 M이나 탭 누르기로 탭을 바꾸면 열어 둔다 -
 * 고른 것을 뗄 때 닫지 않는다
 */
export function stepSheet(state: SheetState, event: SheetEvent): SheetState {
  switch (event.type) {
    case "space_down":
      if (state.phase === "closed") return { phase: "held", tab: "result", downAt: event.at };
      if (state.phase === "kept") return state.tab !== "result" ? { phase: "kept", tab: "result", downAt: event.at } : { ...state, phase: "keptHeld", downAt: event.at };
      return state;
    case "space_up": {
      const isTap = event.at - state.downAt < TAP_MS;
      if (state.phase === "held") return isTap ? { ...state, phase: "kept" } : { ...state, phase: "closed" };
      if (state.phase === "keptHeld") return isTap ? { ...state, phase: "closed" } : { ...state, phase: "kept" };
      return state;
    }
    case "match":
    case "paragraphs":
      // M · A - 보던 그 탭이면 닫고, 아니면 그 탭으로 열어 둔다
      if (state.phase === "kept" && state.tab === event.type) return { ...state, phase: "closed" };
      return { ...state, phase: "kept", tab: event.type };
    case "escape":
      return state.phase === "closed" ? state : { ...state, phase: "closed" };
    case "blur":
      // 창 밖으로 포커스가 가면 keyup이 오지 않는다 - 누르는 동안만 보던 것은 닫고, 열어 둔 것은 남긴다
      if (state.phase === "held") return { ...state, phase: "closed" };
      if (state.phase === "keptHeld") return { ...state, phase: "kept" };
      return state;
    case "tab":
      return state.phase === "closed" ? state : { ...state, phase: "kept", tab: event.tab };
  }
}

export function isSheetOpen(state: SheetState): boolean {
  return state.phase !== "closed";
}

/** Space를 누르고 있는 중인가 - 그동안의 키 반복은 받지 않고 쪽 내리기만 막는다 */
export function isSpaceHeld(state: SheetState): boolean {
  return state.phase === "held" || state.phase === "keptHeld";
}

type SheetKeyEvent = Pick<KeyboardEvent, "key" | "code" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">;

/** 시트의 글쇠인가 - 배정 글쇠 표(lib/assign-keys.ts)의 sheet_result(Space) · sheet_match(M) · sheet_paragraphs(A) 줄을 읽는다 */
export function findSheetKey(event: SheetKeyEvent): "space" | "match" | "paragraphs" | null {
  const hit = findAssignKey(event);
  if (hit?.id === "sheet_result") return "space";
  if (hit?.id === "sheet_match") return "match";
  if (hit?.id === "sheet_paragraphs") return "paragraphs";
  return null;
}

/** 시트 높이 비율을 한계 안으로 - 수가 아니면 기본값 */
export function clampSheetHeight(ratio: number): number {
  if (!Number.isFinite(ratio)) return SHEET_HEIGHT_DEFAULT;
  return Math.min(Math.max(ratio, SHEET_HEIGHT_MIN), SHEET_HEIGHT_MAX);
}

/** 손잡이를 끈 자리(clientY)에서 높이 비율 - 시트는 배정 화면 바닥에 붙어 있어 (바닥 - 끈 자리) / 화면 높이다 */
export function readDragHeight(clientY: number, hostBottom: number, hostHeight: number): number {
  if (!(hostHeight > 0)) return SHEET_HEIGHT_DEFAULT;
  return clampSheetHeight((hostBottom - clientY) / hostHeight);
}

const HEIGHT_KEY = "sopa.assign.sheetHeight";

/** 기억한 시트 높이 - 없거나 이상하면 기본값, 한계 밖이면 한계로 */
export function readSheetHeight(): number {
  try {
    const stored = window.localStorage.getItem(HEIGHT_KEY);
    return stored === null || stored.trim() === "" ? SHEET_HEIGHT_DEFAULT : clampSheetHeight(Number(stored));
  } catch {
    // 개인 창 · 막힌 사이트 데이터 - 기본 높이로 연다
    return SHEET_HEIGHT_DEFAULT;
  }
}

export function writeSheetHeight(ratio: number): void {
  try {
    window.localStorage.setItem(HEIGHT_KEY, String(clampSheetHeight(ratio)));
  } catch (err) {
    console.warn("sheet height not saved", err);
  }
}

/** 그 As-is 문서의 묶음 id들 */
export function listDocumentGroupIds(entries: readonly GroupEntry[], documentId: number | null): Set<number> {
  return new Set(entries.filter((entry) => entry.document.id === documentId).map((entry) => entry.group.id));
}

/**
 * 결과 시트를 그 묶음들의 행만으로 - 서버가 지은 행(meta.group_id)을 보이기만 거른다. total도 거른 수로 맞춰 미리보기의 잘림 안내가 서지 않게 하고,
 * 서버가 앞 500행만 실었는지(잘림)는 원래 시트로 따로 본다(isSheetCut)
 */
export function filterSheetToGroups(sheet: PreviewSheet, groupIds: ReadonlySet<number>): PreviewSheet {
  const rows = sheet.rows.filter((row) => row.meta !== null && groupIds.has(row.meta.group_id));
  return { ...sheet, rows, total: rows.length };
}

/** 서버가 시트의 일부(앞부분 또는 묶음 둘레 창)만 실어 보냈다 - 창 밖 문서의 행은 미리보기에 없다 */
export function isSheetCut(sheet: PreviewSheet): boolean {
  return sheet.total > sheet.rows.length;
}

/**
 * 받은 창을 커서 묶음 둘레로 다시 받을까 - 창이 잘렸고 그 안에 커서 묶음의 행이 없을 때만(창 안에서 움직이면 다시 받지 않는다).
 * around는 지금 창의 가운데 묶음 - 커서가 이미 그 묶음이면(행이 없는 묶음) 다시 받지 않는다
 */
export function shouldMoveWindow(sheet: PreviewSheet, cursor: number | null, around: number | null): boolean {
  if (cursor === null || cursor === around || !isSheetCut(sheet)) return false;
  return !sheet.rows.some((row) => row.meta?.group_id === cursor);
}

export interface MatchTarget {
  kind: ResolvedTarget["kind"];
  /** 마디 대상만 */
  nodeId: number | null;
  /** `WI-QA-0201 › Chapter 1 › 1.2` - 마디 대상만 */
  path: string;
  title: string;
  /** 섹션 첫 줄 글 */
  text: string;
}

export interface MatchRow {
  groupId: number;
  key: string;
  /** 묶음 글 - 제목 줄 — 내용 줄들 */
  text: string;
  /** 서버가 푼 대상(묶음 머리 · 줄마다)을 받은 차례로, 같은 대상은 한 번 */
  targets: MatchTarget[];
  needsJustification: boolean;
  /** 내용 줄이 없는 묶음(그림뿐) */
  isEmpty: boolean;
  /** 보낸 곳의 To-be 문서가 지워진 까닭(D25) - 줄의 Target removed 칩과 같은 서버 값 */
  removal: TargetRemoved | null;
}

/** 마디의 문서 번호부터 그 마디까지의 라벨 - `WI-QA-0201 › Chapter 1 › 1.2` */
function formatNodePath(nodeId: number, index: NodeIndex): string {
  const labels: string[] = [];
  let info = index.get(nodeId);
  const document = info?.document;
  while (info !== undefined) {
    labels.unshift(info.node.label);
    info = info.node.parent_id === null ? undefined : index.get(info.node.parent_id);
  }
  const head = document === undefined ? "" : document.doc_no || document.title;
  return [head, ...labels].filter(Boolean).join(" › ");
}

function describeTarget(target: ResolvedTarget, index: NodeIndex): MatchTarget {
  const info = target.node_id === null ? undefined : index.get(target.node_id);
  if (target.kind !== "node" || info === undefined) return { kind: target.kind, nodeId: target.node_id, path: "", title: "", text: "" };
  return { kind: "node", nodeId: info.node.id, path: formatNodePath(info.node.id, index), title: info.node.title, text: info.node.head_text };
}

function formatGroupText(entry: GroupEntry): string {
  const { group } = entry;
  const body = group.lines
    .filter((line) => line.is_content !== false && line.hidden !== true && line.kind !== "heading" && line.text.trim() !== "" && line.id !== group.heading_line_id)
    .map((line) => line.text.trim())
    .join(" ");
  if (group.heading_text === "") return body;
  return body === "" ? group.heading_text : `${group.heading_text} — ${body}`;
}

/**
 * Match 탭의 행 - 그 As-is 문서의 묶음 차례로, 묶음마다 간 곳(서버가 푼 GroupState의 대상 - 묶음 머리와 줄마다의 것). 판정을 하지 않고 받은 값을 편다.
 * needsJustification는 줄의 No justification 칩과 같은 서버 값(listNoJustificationGroups)이다
 */
export function buildMatchRows(entries: readonly GroupEntry[], documentId: number | null, groups: ReadonlyMap<number, GroupState>, index: NodeIndex, noJustification: ReadonlySet<number>): MatchRow[] {
  return entries
    .filter((entry) => entry.document.id === documentId)
    .map((entry) => {
      const state = groups.get(entry.group.id);
      const resolved = state === undefined ? [] : [...state.targets, ...Object.values(state.line_targets ?? {}).flat()];
      const seen = new Set<string>();
      const targets: MatchTarget[] = [];
      for (const target of resolved) {
        const key = `${target.kind}:${target.node_id ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        targets.push(describeTarget(target, index));
      }
      return { groupId: entry.group.id, key: entry.group.key, text: formatGroupText(entry), targets, needsJustification: noJustification.has(entry.group.id), isEmpty: state?.state === "empty", removal: state?.target_removed ?? null };
    });
}

/** To-be Tree에서 그 마디가 보이게 - 접어 둔 문서를 열고 접어 둔 윗마디를 편다(바뀐 것이 없으면 같은 집합을 돌려준다) */
export function revealTobeNode(
  nodeId: number,
  index: NodeIndex,
  closedDocuments: ReadonlySet<number>,
  foldedNodes: ReadonlySet<number>,
): { closedDocuments: ReadonlySet<number>; foldedNodes: ReadonlySet<number> } {
  const info = index.get(nodeId);
  if (info === undefined) return { closedDocuments, foldedNodes };
  let nextClosed = closedDocuments;
  if (closedDocuments.has(info.document.id)) {
    const copy = new Set(closedDocuments);
    copy.delete(info.document.id);
    nextClosed = copy;
  }
  let nextFolded = foldedNodes;
  for (let parentId = info.node.parent_id; parentId !== null; parentId = index.get(parentId)?.node.parent_id ?? null) {
    if (!nextFolded.has(parentId)) continue;
    const copy = new Set(nextFolded);
    copy.delete(parentId);
    nextFolded = copy;
  }
  return { closedDocuments: nextClosed, foldedNodes: nextFolded };
}
