// Assign Space 미리보기의 순수 셈 - 누르고 있기 · 짧게 탁 · 끌기 상태 기계, Space를 화면이 받을 포커스인가, 창 밖 줄 수, 확정 전 덮어 그리기 값,
// 받기 열쇠 · 다시 받을 때 · 받기 전 틀(F12).
// 화면은 components/assign/space-preview.tsx. 설계: MD 2 §3 S2(2026-11-18-2-followups.md)
import type { ChangeType, PreviewRow, PreviewSheet, TargetDocType } from "@/lib/api-sop";
import { getFrozenCount, type SheetDraft } from "@/lib/sheet-view-model";

export const TAP_MS = 250; // 이보다 짧게 누르고 그사이 끌지 않았으면 "짧게 탁" - 열어 두거나(닫힌 데서) 닫는다(열어 둔 데서)
export const DOUBLE_TAP_MS = 300; // 닫힘 움직임 길이 = 두 번 탁 간격(D3) - 시트에 CSS 변수 --space-double-tap으로 넘겨 같은 값을 쓴다
export const SHEET_HEIGHT_MIN = 0.3; // 시트 높이 비율(작업 화면 높이 대비 0~1)의 아래 한계 - 이보다 낮으면 머리 · 바닥만 남는다
export const SHEET_HEIGHT_MAX = 0.9; // 위 한계 - 위쪽 도구 줄이 조금은 보이게
export const SHEET_HEIGHT_DEFAULT = 0.7; // 처음 높이 비율 - 이 값이 시트 높이의 유일한 기본값이다
export const HINT_OPENS = 3; // 닫혀 있을 때의 작은 안내는 이만큼 열어 볼 때까지만 보인다

/** 시트 높이 비율을 한계 안으로 - 숫자가 아니면 기본값 */
export function clampSheetHeight(ratio: number): number {
  if (!Number.isFinite(ratio)) return SHEET_HEIGHT_DEFAULT;
  return Math.min(Math.max(ratio, SHEET_HEIGHT_MIN), SHEET_HEIGHT_MAX);
}

/** 끈 자리(clientY)에서 시트 높이 비율 - 시트는 작업 화면 바닥에 붙어 있어 (바닥 - 끈 자리) / 작업 화면 높이다 */
export function readDragHeight(clientY: number, parentBottom: number, parentHeight: number): number {
  if (!(parentHeight > 0)) return SHEET_HEIGHT_DEFAULT;
  return clampSheetHeight((parentBottom - clientY) / parentHeight);
}

/** closed · held(누르는 동안) · kept(열어 둠) · keptHeld(열어 둔 채 다시 누르는 동안) · closing(열어 둔 시트를 탁 - 닫힘 움직임 중, 그사이 다시 누르면 탭을 바꾼다) */
export type SpacePhase = "closed" | "held" | "kept" | "keptHeld" | "closing";

export interface SpaceState {
  phase: SpacePhase;
  /** 지금 누른 Space의 keydown 시각(ms) */
  downAt: number;
  /** 지금 누르는 동안 시트를 끌었다 */
  dragged: boolean;
}

/** closed = 닫힘 움직임이 끝났다(animationend) */
export type SpaceEvent = { type: "down"; at: number } | { type: "up"; at: number } | { type: "drag" } | { type: "escape" } | { type: "blur" } | { type: "closed" };

export const SPACE_CLOSED: SpaceState = { phase: "closed", downAt: 0, dragged: false };

/** 상태 기계 한 걸음 - 끌었으면 떼는 순간 닫히고(열어 두지 않음), 열어 둔 채 길게 누르고 뗀 것은 닫지 않는다(끌기용). 열어 둔 시트의 탁은 닫힘 움직임(closing)을 거친다 */
export function stepSpace(state: SpaceState, event: SpaceEvent): SpaceState {
  switch (event.type) {
    case "down":
      if (state.phase === "closed") return { phase: "held", downAt: event.at, dragged: false };
      if (state.phase === "kept") return { phase: "keptHeld", downAt: event.at, dragged: false };
      // 닫히는 동안 다시 누르면 닫기를 거두고 탭을 바꾼다(isTabFlip) - 뒤따르는 keyup은 kept에서 아무것도 하지 않는다
      if (state.phase === "closing") return { phase: "kept", downAt: event.at, dragged: false };
      return state;
    case "up": {
      const isTap = event.at - state.downAt < TAP_MS && !state.dragged;
      if (state.phase === "held") return isTap ? { ...state, phase: "kept" } : SPACE_CLOSED;
      if (state.phase === "keptHeld") return isTap ? { ...state, phase: "closing" } : { ...state, phase: "kept", dragged: false };
      return state;
    }
    case "closed":
      return state.phase === "closing" ? SPACE_CLOSED : state;
    case "drag":
      return state.phase === "held" || state.phase === "keptHeld" ? { ...state, dragged: true } : state;
    case "escape":
      return SPACE_CLOSED;
    case "blur":
      // 창 밖으로 포커스가 가면 keyup이 오지 않는다 - 누르는 동안은 닫고, 열어 둔 것은 남긴다. 닫히던 것은 마저 닫는다
      if (state.phase === "held" || state.phase === "closing") return SPACE_CLOSED;
      if (state.phase === "keptHeld") return { ...state, phase: "kept", dragged: false };
      return state;
  }
}

/** 닫히는 동안도 열림이다 - 시트가 흐려지며 내려가는 중이라 그린다 */
export function isSpaceOpen(state: SpaceState): boolean {
  return state.phase !== "closed";
}

/** 닫히던 시트를 다시 눌렀다 - 탭을 바꾼다(D3) */
export function isTabFlip(prev: SpaceState, next: SpaceState): boolean {
  return prev.phase === "closing" && next.phase === "kept";
}

export function isSpaceKept(state: SpaceState): boolean {
  return state.phase === "kept" || state.phase === "keptHeld";
}

/** 고르기만 하는 용지 단추의 표시(접힌 삭제 줄 · 삭제 블록의 머리와 줄) - 마우스로 누른 뒤에도 그 단추에 포커스가 남는다(블록은 그대로 그려진다).
 *  누름이 줄을 고르는 것뿐이라 Space는 그 단추를 다시 누르지 않고 고른 것의 미리보기다 */
export const SPACE_PICK_ATTR = "data-space-pick";
/** 그 단추에 펼쳐 붙이는 속성 - 이름을 SPACE_PICK_ATTR와 따로 적지 않게 */
export const SPACE_PICK_PROPS = { [SPACE_PICK_ATTR]: "" } as const;

/** Space가 그 포커스의 것인가 - 글 입력칸 · 단추 · 링크 · 고르기 항목은 Space를 자기가 쓴다(화면 단축키가 아니다). 고르기만 하는 단추(SPACE_PICK_ATTR)는 아니다 */
export function isOwnSpaceTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return true;
  const control = target.closest("button, a, [role='option'], [role='button'], [role='menuitem'], [role='checkbox'], [role='switch']");
  return control !== null && !control.hasAttribute(SPACE_PICK_ATTR);
}

/** 미리보기 창 밖에 남은 줄 수 - 위로 · 아래로. 창이 시트 전체면 null */
export function getWindowRest(sheet: Pick<PreviewSheet, "truncated" | "offset" | "total_rows" | "rows">): { above: number; below: number } | null {
  if (!sheet.truncated) return null;
  return { above: sheet.offset, below: Math.max(sheet.total_rows - sheet.offset - sheet.rows.length, 0) };
}

/** 머리 줄(고정한 줄 - A는 상태 + 열 머리, 문단 Excel은 열 머리)을 뺀 자료 줄 수 - 이 문서가 시트에서 차지하는 줄 */
export function countDataRows(sheet: Pick<PreviewSheet, "total_rows" | "freeze">): number {
  return Math.max(sheet.total_rows - getFrozenCount(sheet.freeze), 0);
}

/** paragraphs = 그 문서의 문단 Excel, comparison = Old 문서의 Excel A(시안 2 D4) */
export type SpaceSheet = "paragraphs" | "comparison";

/** 한 단 보기(쪼개기를 보는 자리)는 문단 Excel, 양 단 보기는 지금처럼 비교 Excel A */
export function pickSpaceSheet(single: boolean): SpaceSheet {
  return single ? "paragraphs" : "comparison";
}

export interface SpaceEnableInput {
  /** 보는 문서(한 단이면 Old 또는 이미 쓴 New, 양 단이면 Old)가 있다 */
  hasDoc: boolean;
  /** 그 문서 보기의 단위 수 - 빈 템플릿처럼 단위가 없으면 문단 Excel이 없다 */
  unitCount: number;
  /** Assign 줄 수 */
  rowCount: number;
}

/**
 * Space가 켜지는가 - 문단 Excel은 단위가 있는 문서면, 비교 Excel A는 Old 줄이 있으면. 양 단에서 New 박스를 골라도 켜 둔다 -
 * Old 용지와 고른 Old 줄은 그대로 보이고 원본 탭이 New 고름을 따라간다(꺼 버리면 열어 둔 시트가 닫히고 Space가 용지 스크롤로 샌다)
 */
export function isSpaceEnabled(sheet: SpaceSheet, input: SpaceEnableInput): boolean {
  if (!input.hasDoc) return false;
  return sheet === "paragraphs" ? input.unitCount > 0 : input.rowCount > 0;
}

/**
 * Space 미리보기가 가운데 맞출 단위 - 누른 박스(한/영 따로 문서에서 EN 박스를 누르면 EN 행)가 먼저이고, 시트에 없는 단위(문단 Excel은 본문만 -
 * 머리말 · 꼬리말)면 문서 차례(docOrder)로 가장 가까운 위의 시트 단위, 그것도 없으면 null(시트 맨 위). Assign 피드백 2026-11-20 항목 10
 */
export function pickSheetAnchor(unitIds: readonly number[], pickedId: number | null, docOrder: readonly number[], isInSheet: (unitId: number) => boolean): number | null {
  const first = pickedId !== null && unitIds.includes(pickedId) ? pickedId : unitIds[0];
  if (first === undefined) return null;
  if (isInSheet(first)) return first;
  for (let at = docOrder.indexOf(first) - 1; at >= 0; at -= 1) if (isInSheet(docOrder[at])) return docOrder[at];
  return null;
}

export const PREFETCH_DWELL_MS = 300; // 박스를 고르고 이만큼 머물면 닫혀 있어도 그 자리 미리보기를 받아 둔다(F12-R3) - 줄이면 J · K로 지나가는 줄마다 서버가 짓는다
export const SHEET_CACHE_SIZE = 8; // 받아 둔 미리보기 수(문서 · 자리 · 저장 판마다 하나) - 판이 바뀐 것은 열쇠가 달라 다시 쓰지 않는다(R5)
export const FRAME_ROWS = 12; // 받기 전 틀의 빈 줄 수(R2) - 시트 높이를 다 채울 만큼이면 되고, 받으면 시트로 바뀐다

/** 미리보기 한 번 받기 - 문서 · 자리(가운데 맞출 단위) · 저장 판(reloadKey)이 열쇠다 */
export interface SpaceSheetRequest {
  sheet: SpaceSheet;
  docId: number;
  around: number | null;
  reloadKey: string;
}

/** 받은 것을 남기고 찾는 열쇠 - 묶음 · 시트 종류 · 문서 · 자리 · 저장 판 */
export function formatSheetRequestKey(bundleId: number, request: SpaceSheetRequest): string {
  return `${bundleId}:${request.sheet}:${request.docId}:${request.around ?? ""}:${request.reloadKey}`;
}

/**
 * 지금 고름(want)에 맞춰 새로 받을 것 - 그대로 두면 null. 시트 종류 · 문서 · 저장 판이 바뀌면 새로. 같은 시트에서 다른 줄만 골랐으면 받던 것을
 * 끊지 않고(J · K로 지나가며 끊기를 되풀이하지 않게), 다 받은 창(loaded)이 잘렸는데 고른 줄이 그 밖일 때만(pickedInSheet가 거짓) 그 줄을 가운데로 다시.
 */
export function nextSheetRequest(prev: SpaceSheetRequest | null, want: SpaceSheetRequest, loaded: PreviewSheet | null, pickedInSheet: boolean): SpaceSheetRequest | null {
  if (prev === null || prev.sheet !== want.sheet || prev.docId !== want.docId || prev.reloadKey !== want.reloadKey) return want;
  const isOutside = loaded !== null && loaded.truncated && want.around !== null && want.around !== prev.around && !pickedInSheet;
  return isOutside ? want : null;
}

/**
 * 미리보기의 저장 판(SpacePreview reloadKey) - 다시 읽기마다 오르는 수(reloadSeq)까지 넣는다. 편집 뒤 다시 읽기는 unitsKey를 올리지 않고
 * revision은 지금 Old 문서 것뿐이라, 이것이 없으면 다른 문서 · New 문장 편집 뒤에도 받아 둔 낡은 시트가 열쇠에 맞는다(R5)
 */
export function formatSpaceReloadKey(unitsKey: number, reloadSeq: number, revision: number | null): string {
  return `${unitsKey}:${reloadSeq}:${revision ?? ""}`;
}

export interface LoadGate {
  /** Space를 쓸 수 있는 화면인가 */
  enabled: boolean;
  isOpen: boolean;
  /** 이 화면에서 시트를 한 번이라도 열었다 - 안 쓰는 사람의 고름마다 서버가 짓지 않게, 미리 받기는 연 적이 있을 때만 */
  hasOpened: boolean;
  /** 지금 열쇠에 PREFETCH_DWELL_MS 넘게 머물렀다 */
  dwelled: boolean;
}

/** 지금 받을 열쇠 - 열려 있으면 바로, 닫혀 있으면 이 화면에서 연 적이 있고 고른 자리에 머문 뒤에만(R3). null이면 받지 않는다(받던 것도 끊는다) */
export function pickLoadKey(requestKey: string | null, gate: LoadGate): string | null {
  if (requestKey === null || !gate.enabled) return null;
  return gate.isOpen || (gate.hasOpened && gate.dwelled) ? requestKey : null;
}

/** 받은 시트를 보여도 되는가 - 같은 시트 종류 · 문서 · 저장 판일 때만(자리만 다르면 새 창이 올 때까지 둔다). 저장으로 판이 바뀌면 낡은 줄을 보이지 않는다(R5) */
export function isShownSheet(request: SpaceSheetRequest, now: Pick<SpaceSheetRequest, "sheet" | "docId" | "reloadKey">): boolean {
  return request.sheet === now.sheet && request.docId === now.docId && request.reloadKey === now.reloadKey;
}

/**
 * 받기 전에 바로 그리는 틀(R2) - 같은 종류 시트의 머리(열 너비 · 띠 · 열 머리)에 빈 줄 rows개. 열 머리 말고 고정 줄(A의 상태 줄)은 다른 판의 숫자라 글을 비운다.
 * 자료 줄이 없어 고른 줄 칠하기 · 가운데 맞추기가 돌지 않는다.
 */
export function buildSheetFrame(shape: PreviewSheet, rows = FRAME_ROWS): PreviewSheet {
  const head = shape.rows.slice(0, getFrozenCount(shape.freeze)).map((row) => (row.kind === "header" ? row : { ...row, cells: row.cells.map((cell) => ({ ...cell, text: "", tone: null })) }));
  const blankCells = shape.widths.map(() => ({ text: "", faint: false, italic: false, bold: false, head: false, numeric: false, indent: 0, strike: false, tone: null }));
  const blank = Array.from({ length: rows }, (): PreviewRow => ({ kind: "plain", wrap: false, cells: blankCells, unit_id: null, group_id: null, toc: false, deleted: false, unit_ids: [] }));
  return { ...shape, rows: [...head, ...blank], total_rows: head.length + rows, truncated: false, offset: 0, image_png: null, image_row: null };
}

/** 고른 줄의 단위 가운데 시트에 줄이 있는 첫 단위의 줄 대표(unit_id) - 짝 줄은 A에서 한 단위로, 한 줄로 묶은 문단 Excel 줄은 첫 단위로 적힌다 */
export function findSheetUnit(sheet: Pick<PreviewSheet, "rows">, unitIds: readonly number[]): number | null {
  for (const id of unitIds) {
    const row = sheet.rows.find((candidate) => candidate.unit_id === id || candidate.unit_ids.includes(id));
    if (row) return row.unit_id;
  }
  return unitIds[0] ?? null;
}

// Excel A의 칸 글과 같은 영어 값(backend output_labels.py en) - 시트는 늘 영어다
const DEST_LABELS: Record<TargetDocType, string> = { sop: "New SOP", wi: "WI" };
const CHANGE_LABELS: Partial<Record<ChangeType, string>> = { as_is: "=", rewritten: "Modified", split: "Split", merged: "Merged", translated: "Translated", heading: "Slot heading" };
export const NO_NUMBER = "—"; // 아직 번호를 셀 수 없는 확정 전 자리

export interface SheetDraftInput {
  docType: TargetDocType;
  docCode: string;
  docTitle: string;
  place: string;
  /** 새 문장마다 지금 글(사람이 고친 글, 없으면 칸의 지금 글) */
  texts: readonly string[];
  /** 새 문장마다 변경 종류(글자 비교 종류는 화면의 미리 보기) */
  changes: readonly ChangeType[];
}

/** 확정 전에 고른 곳 → 고른 줄에 덮어 그릴 칸 값. 여러 문장은 줄을 바꿔 잇고, 변경 종류는 겹치지 않게 모은다 */
export function buildSheetDraft(input: SheetDraftInput): SheetDraft {
  const changes = [...new Set(input.changes.map((change) => CHANGE_LABELS[change] ?? change))];
  return {
    destination: DEST_LABELS[input.docType],
    new_doc: input.docCode,
    new_doc_title: input.docTitle,
    place: input.place,
    number: NO_NUMBER,
    new_text: input.texts.join("\n"),
    change: changes.join(" · "),
  };
}
