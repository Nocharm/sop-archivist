// 배정 화면 바닥 시트(사용자 결정 2026-12-05 D23)의 순수 셈 - Space 누르고 있기 · 탁 · M · Esc 상태 기계, 시트 높이 한계와 기억,
// 지금 As-is 문서로 거른 결과 행(서버가 지은 Export 미리보기 행을 보이기만 거른다 - 판정을 새로 하지 않는다), Match 행(서버가 보낸 카드 = Excel 행을 문서 차례로 편다).
// 화면은 components/assign/bottom-sheet.tsx, 글쇠를 받는 훅은 lib/use-bottom-sheet.ts.
import type { ParagraphState, RowCard, Recheck, TargetRemoved } from "./api-assign";
import type { PreviewRow, PreviewSheet } from "./api-export";
import { findAssignKey } from "./assign-keys";
import { formatLineTargetLabel, listCardTodos, type TodoTone } from "./assign-model";
import { listBodyLines, type ParagraphIndex, type ParagraphInfo } from "./paragraph-model";
import { describeCardState, type CardStateChip } from "./row-card-model";

export const TAP_MS = 250; // ms - 이보다 짧게 눌렀다 떼면 "탁"(열어 두기 · 닫기), 길면 "누르고 있기"(뗄 때 닫힘). 늘리면 잠깐 보려던 누름이 열어 두기가 된다
export const SHEET_HEIGHT_MIN = 0.3; // 배정 화면 높이 대비 - 이보다 낮으면 표 머리와 한두 행만 남는다
export const SHEET_HEIGHT_MAX = 0.9; // 위 한계 - 진행 띠가 조금은 보이게
export const SHEET_HEIGHT_DEFAULT = 0.46; // 처음 높이 - 시안 3-7 그림의 46%

/** paragraphs = 문단 시트(사용자 요청 2026-12-07, 두 쪽 같은 꼴 - 한 문단 모델 §7) - A로 연다(M과 같은 여닫기) */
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

/**
 * 시트가 보일 문서 - 두 쪽 같은 규칙: 짚은 문단(As-is는 커서, To-be는 고른 보낼 곳)의 문서, 짚은 것이 없거나 받은 문단에 없으면 그 쪽 첫 문서.
 * 문단 탭은 고른 쪽에, Result preview · Match는 As-is에 쓴다
 */
export function pickSheetDocument(focus: number | null, index: ParagraphIndex, infos: readonly ParagraphInfo[]): ParagraphInfo["document"] | null {
  const info = focus === null ? undefined : index.get(focus);
  return info?.document ?? infos[0]?.document ?? null;
}

/** 그 As-is 문서의 문단 id들 - infos는 As-is 문단(문서 · 문단 차례) */
export function listDocumentParagraphIds(infos: readonly ParagraphInfo[], documentId: number | null): Set<number> {
  return new Set(infos.filter((info) => info.document.id === documentId).map((info) => info.paragraph.id));
}

/** 서버가 지은 행의 As-is 문단 - 시트 행을 문단으로 읽는 곳은 이것 하나다(행 meta의 칸 이름은 lib/api-export.ts가 정한다) */
export function readRowParagraphId(row: PreviewRow): number | null {
  return row.meta === null ? null : row.meta.paragraph_id;
}

/**
 * 결과 시트를 그 문단들의 행만으로 - 서버가 지은 행(readRowParagraphId)을 보이기만 거른다. total도 거른 수로 맞춰 미리보기의 잘림 안내가 서지 않게 하고,
 * As-is가 없는 행("-", To-be에만 있는 내용)은 서버가 놓은 자리의 앞 문서 것이다 - 그 문서의 행 다음에 이어진 것을 함께 보인다.
 * 서버가 앞 500행만 실었는지(잘림)는 원래 시트로 따로 본다(isSheetCut)
 */
export function filterSheetToParagraphs(sheet: PreviewSheet, paragraphIds: ReadonlySet<number>): PreviewSheet {
  let isShown = false;
  const rows = sheet.rows.filter((row) => {
    const id = readRowParagraphId(row);
    if (id !== null) isShown = paragraphIds.has(id);
    return isShown;
  });
  return { ...sheet, rows, total: rows.length };
}

/** 서버가 시트의 일부(앞부분 또는 문단 둘레 창)만 실어 보냈다 - 창 밖 문서의 행은 미리보기에 없다 */
export function isSheetCut(sheet: PreviewSheet): boolean {
  return sheet.total > sheet.rows.length;
}

/**
 * 받은 창을 커서 문단 둘레로 다시 받을까 - 창이 잘렸고 그 안에 커서 문단의 행이 없을 때만(창 안에서 움직이면 다시 받지 않는다).
 * around는 지금 창의 가운데 문단 - 커서가 이미 그 문단이면(행이 없는 문단) 다시 받지 않는다
 */
export function shouldMoveWindow(sheet: PreviewSheet, cursor: number | null, around: number | null): boolean {
  if (cursor === null || cursor === around || !isSheetCut(sheet)) return false;
  return !sheet.rows.some((row) => readRowParagraphId(row) === cursor);
}

export interface MatchTarget {
  kind: "paragraph" | "deleted";
  /** To-be 문단 대상만 */
  targetId: number | null;
  /** `WI-QA-0201 › Chapter 1 › 1.2` - 줄 대상이면 끝에 줄 표지(`… › 1.1 · 1), 2)`) */
  path: string;
  title: string;
  /** 문단 대상은 To-be 문단의 첫 내용 줄 글(대표 줄 다음), 줄 대상은 그 줄들의 글 */
  text: string;
}

/** Match 한 행 = 보낸 곳 카드 하나(= Excel 행 하나), 또는 아직 보내지 않은 줄 · 문단 */
export interface MatchRow {
  paragraphId: number;
  /** 문단 안 차례(0부터) - 0이 문단의 첫 행(번호 · 문단 testid) */
  at: number;
  /** 문단의 마지막 행 - 다음 문단과의 경계 */
  isLast: boolean;
  /** 문단 번호(첫 행만, 번호 없는 문단은 빈 칸) */
  label: string;
  /** 이 행이 덮는 As-is 줄의 글 - 대표 줄은 제목으로(`Preparation — Switch off …`) */
  text: string;
  /** 바로 위 행과 덮는 줄이 같다(같은 줄을 여러 곳으로 보냈다) - 글을 되풀이하지 않고 "위와 같은 줄"로 */
  isSameLines: boolean;
  /** 카드(서버 RowCard.id) - 보내지 않은 행은 null */
  cardId: number | null;
  /** 간 곳 - 보내지 않은 행은 null */
  target: MatchTarget | null;
  /** 카드의 바뀜 · 같음(서버 card.state · override) - 문서째 물려받은 카드와 Deleted는 null */
  state: CardStateChip | null;
  /** 카드의 빈 칸(서버 no_change_summary · no_justification) - 나무 칩 안 점과 같은 값(listCardTodos) */
  todos: readonly TodoTone[];
  /** 문서째 보내 물려받은 카드(서버 editable: false) */
  isInherited: boolean;
  /** 내용 줄이 없는 문단(그림뿐)이고 보낸 곳도 없다 */
  isEmpty: boolean;
  /** 보낸 곳의 To-be 문서가 지워진 까닭(D25) - 문단의 첫 행만, 줄의 Target removed 칩과 같은 서버 값 */
  removal: TargetRemoved | null;
  /** 파일이 바뀌어 다시 확인할 문단(ParagraphState.recheck) - 문단의 첫 행만 */
  recheck?: Recheck;
}

/** To-be 문단의 문서 번호부터 그 문단까지의 라벨 - `WI-QA-0201 › Chapter 1 › 1.2`(번호 없는 문단은 제목) */
function formatTargetPath(targetId: number, index: ParagraphIndex): string {
  const labels: string[] = [];
  let info = index.get(targetId);
  const document = info?.document;
  while (info !== undefined) {
    labels.unshift(info.paragraph.label || info.paragraph.title);
    info = info.parentId === null ? undefined : index.get(info.parentId);
  }
  const head = document === undefined ? "" : document.doc_no || document.title;
  return [head, ...labels].filter(Boolean).join(" › ");
}

/** 펼친 줄 가운데 보이는 내용 줄의 글(대표 줄 뺌) */
function listBodyTexts(info: ParagraphInfo): string[] {
  return listBodyLines(info, false)
    .filter((line) => line.is_content)
    .map((line) => line.text.trim());
}

/** 카드의 간 곳 - 서버 카드의 대상 종류 · 문단 · 줄을 To-be 문단 색인으로 읽어 글로 */
function describeCardTarget(card: RowCard, index: ParagraphIndex): MatchTarget {
  if (card.target_kind === "deleted" || card.target_paragraph_id === null) return { kind: "deleted", targetId: null, path: "", title: "", text: "" };
  const info = index.get(card.target_paragraph_id);
  // 문단 표를 다시 읽는 사이 아직 없는 대상 - 빈 경로(Deleted로 읽히지 않게)
  if (info === undefined) return { kind: "paragraph", targetId: card.target_paragraph_id, path: "", title: "", text: "" };
  const id = info.paragraph.id;
  const picked = new Set(card.target_line_ids);
  const lines = card.target_kind === "line" ? info.lines.filter((line) => picked.has(line.id)) : [];
  // 줄 대상 - 경로 끝에 그 줄들의 표지(`… › 2.1 · 1), 2)`), 글은 그 줄들(줄 단위 매핑 설계 §5.7)
  if (lines.length > 0) return { kind: "paragraph", targetId: id, path: formatLineTargetLabel(formatTargetPath(id, index), lines), title: info.paragraph.title, text: lines.map((line) => line.text.trim()).join(" ") };
  return { kind: "paragraph", targetId: id, path: formatTargetPath(id, index), title: info.paragraph.title, text: listBodyTexts(info)[0] ?? "" };
}

/** 문단 글 - 제목(서버가 대표 줄 글에서 번호를 뺀 것) — 내용 줄들 */
function formatParagraphText(info: ParagraphInfo): string {
  return joinHeadAndBody(info.paragraph.title.trim(), listBodyTexts(info).join(" "));
}

function joinHeadAndBody(head: string, body: string): string {
  if (head === "") return body;
  return body === "" ? head : `${head} - ${body}`;
}

/** 줄 몇 개의 글 - 문서 차례로, 대표 줄은 번호 뺀 제목으로 앞에(`Preparation — Switch off …`) */
function formatLinesText(info: ParagraphInfo, lineIds: readonly number[]): string {
  const picked = new Set(lineIds);
  const lines = info.lines.filter((line) => picked.has(line.id));
  const hasHead = lines.some((line) => line.id === info.paragraph.head_line_id);
  const body = lines.filter((line) => line.id !== info.paragraph.head_line_id).map((line) => line.text.trim()).filter(Boolean).join(" ");
  return joinHeadAndBody(hasHead ? info.paragraph.title.trim() : "", body);
}

function hasSameLines(a: MatchPiece, b: MatchPiece): boolean {
  return a.lineIds.length === b.lineIds.length && a.lineIds.every((id) => b.lineIds.includes(id));
}

interface MatchPiece {
  lineIds: readonly number[];
  card: RowCard | null;
}

/**
 * 문단 하나의 행 조각 - 서버 카드마다 하나, 그리고 서버가 대상 없음으로 푼 줄(line_targets의 빈 목록)이 이어진 덩어리마다 하나(Partial).
 * 카드가 없는 문단은 문단째 한 조각. 줄 차례로 늘어놓는다 - 어느 줄이 한 카드인지는 서버가 정했다(G15)
 */
function listMatchPieces(info: ParagraphInfo, state: ParagraphState | undefined): MatchPiece[] {
  const cards = state?.cards ?? [];
  if (cards.length === 0) return [{ lineIds: [], card: null }];
  const pieces: MatchPiece[] = cards.map((card) => ({ lineIds: card.line_ids, card }));
  const lineTargets = state?.line_targets ?? null;
  if (lineTargets !== null) {
    let run: number[] = [];
    for (const line of info.lines) {
      const resolved = lineTargets[String(line.id)];
      if (resolved === undefined) continue;
      if (resolved.length === 0) run.push(line.id);
      else if (run.length > 0) {
        pieces.push({ lineIds: run, card: null });
        run = [];
      }
    }
    if (run.length > 0) pieces.push({ lineIds: run, card: null });
  }
  const order = new Map(info.lines.map((line, at) => [line.id, at]));
  const firstAt = (piece: MatchPiece) => Math.min(...piece.lineIds.map((id) => order.get(id) ?? Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  // 줄 없는 카드(그림뿐 문단의 머리 카드)는 맨 앞 - 정렬은 안정적이라 같은 자리끼리는 서버 차례 그대로
  return pieces.map((piece) => ({ piece, at: piece.lineIds.length === 0 ? -1 : firstAt(piece) })).sort((a, b) => a.at - b.at).map(({ piece }) => piece);
}

/**
 * Match 탭의 행 - 그 As-is 문서의 문단 차례로, 문단마다 서버가 보낸 카드(= Excel 행) 하나에 한 행: 그 카드가 덮는 As-is 줄 → 간 곳 · 바뀜/같음 · 빈 칸 점.
 * 판정을 하지 않고 받은 값을 편다(카드 묶기 · 바뀜 · 빈 칸은 서버 row_cards.py). 숨은 문단은 빼고, tobeIndex는 To-be 문단 색인
 */
export function buildMatchRows(infos: readonly ParagraphInfo[], documentId: number | null, states: ReadonlyMap<number, ParagraphState>, tobeIndex: ParagraphIndex): MatchRow[] {
  return infos
    .filter((info) => info.document.id === documentId && !info.paragraph.hidden)
    .flatMap((info) => {
      const id = info.paragraph.id;
      const state = states.get(id);
      const pieces = listMatchPieces(info, state);
      return pieces.map((piece, at): MatchRow => {
        const card = piece.card;
        const isInherited = card !== null && !card.editable;
        return {
          paragraphId: id,
          at,
          isLast: at === pieces.length - 1,
          label: at === 0 ? info.paragraph.label : "",
          text: piece.lineIds.length === 0 ? formatParagraphText(info) : formatLinesText(info, piece.lineIds),
          isSameLines: at > 0 && hasSameLines(piece, pieces[at - 1]),
          cardId: card?.id ?? null,
          target: card === null ? null : describeCardTarget(card, tobeIndex),
          state: card === null || isInherited ? null : describeCardState(card),
          todos: card === null ? [] : listCardTodos(card),
          isInherited,
          isEmpty: card === null && state?.state === "empty",
          removal: at === 0 ? (state?.target_removed ?? null) : null,
          ...(at === 0 && state?.recheck ? { recheck: state.recheck } : {}),
        };
      });
    });
}
