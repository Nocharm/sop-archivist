// Preview(사용자 결정 2026-12-05 D21, 시안 3-4 · 3-5 · 3-6)의 순수 셈 - 보기(위아래 · As-is만 · To-be만)와 O의 차례, 어디에 서는지(오른쪽 칸 탭 · 떠 있는 창 · 2240px부터 다섯째 칸),
// 위아래 손잡이의 몫과 떠 있는 창의 자리 · 크기(기억할 글과 창 안 한계), To-be 판 머리가 짚을 To-be 문단. 기억(localStorage)은 lib/preview-layout.ts, 화면 상태는 lib/use-assign-preview.ts.
import type { ParagraphState } from "./api-assign";
import { listSentTargetIds } from "./link-lines";
import type { ParagraphIndex } from "./paragraph-model";
import { WIDTH_LARGE_FROM } from "./width-stage";

export type PreviewMode = "split" | "asis" | "tobe";
/** 사람이 고른 자리 - side는 창이 2240px 아래면 저절로 탭으로 선다(readShownDock) */
export type PreviewDock = "tab" | "float" | "side";
/** 오른쪽 칸의 탭 - Batch(사용자 결정 2026-12-06)는 섹션 하나 안에 글이 그대로 있는 문단을 한꺼번에 보내는 판이다(components/assign/batch-panel.tsx) */
export type RightTab = "send" | "preview" | "batch" | "new";

export const PREVIEW_MODES: readonly PreviewMode[] = ["split", "asis", "tobe"];

export const SPLIT_MIN = 0.2; // As-is 판이 차지하는 몫의 아래 한계 - 더 낮으면 판 머리와 종이 한 줄만 남는다
export const SPLIT_MAX = 0.8; // 위 한계 - To-be 판도 머리와 한두 줄은 보이게
export const SPLIT_DEFAULT = 0.5; // 처음 몫(시안 3-4 위아래 반반) · 손잡이 두 번 누르기
export const SPLIT_STEP = 0.05; // 손잡이에서 ↑ · ↓ 한 번

export const FLOAT_W = 560; // px - 떠 있는 창의 처음 폭(시안 3-5)
export const FLOAT_H_RATIO = 0.74; // 처음 높이 = 배정 화면 높이의 74%(시안 3-5)
export const FLOAT_MIN_W = 360; // px - 모서리로 줄일 수 있는 폭. 더 좁으면 판 머리(문서 이름 · 번호 · ⤢)가 눌린다
export const FLOAT_MIN_H = 240; // px - 머리 막대 32 + 판 둘(머리 30씩)과 종이 몇 줄
const FLOAT_GAP = 8; // px - 처음 자리에서 오른쪽 칸 경계 · 배정 화면 위와 띄우는 틈

/** O 다시 - 위아래 → As-is만 → To-be만 → 위아래 */
export function cyclePreviewMode(mode: PreviewMode): PreviewMode {
  return PREVIEW_MODES[(PREVIEW_MODES.indexOf(mode) + 1) % PREVIEW_MODES.length];
}

/** 다섯째 칸으로 설 수 있는 창 폭인가(2240px부터 - lib/width-stage.ts) */
export function canDockSide(width: number): boolean {
  return width >= WIDTH_LARGE_FROM;
}

/** 지금 서는 자리 - 옆 칸을 골랐어도 창이 2240px 아래면 탭(넓히면 다시 옆 칸) */
export function readShownDock(dock: PreviewDock, width: number): PreviewDock {
  return dock === "side" && !canDockSide(width) ? "tab" : dock;
}

/** 오른쪽 칸이 보일 탭 - Preview가 떠 있거나 옆 칸이면 칸은 Send다(Preview 탭이 빠진다) */
export function readShownTab(tab: RightTab, dock: PreviewDock): RightTab {
  return dock !== "tab" && tab === "preview" ? "send" : tab;
}

/** Preview가 화면에 보이는가 - 떠 있거나 옆 칸이면 늘, 탭이면 펼친 칸의 Preview 탭일 때만 */
export function isPreviewShown(dock: PreviewDock, tab: RightTab, isRightFolded: boolean): boolean {
  return dock !== "tab" || (tab === "preview" && !isRightFolded);
}

export function parsePreviewDock(value: string | null): PreviewDock {
  return value === "float" || value === "side" ? value : "tab";
}

/** As-is 판의 몫을 한계 안으로 - 수가 아니면 기본 */
export function clampSplit(ratio: number): number {
  if (!Number.isFinite(ratio)) return SPLIT_DEFAULT;
  return Math.min(Math.max(ratio, SPLIT_MIN), SPLIT_MAX);
}

export function parseSplit(value: string | null): number {
  return value === null || value.trim() === "" ? SPLIT_DEFAULT : clampSplit(Number(value));
}

/** 손잡이를 끈 자리(clientY)에서 As-is 판의 몫 - 판 묶음의 위(top)부터 높이(height) 가운데 */
export function readSplitDrag(clientY: number, top: number, height: number): number {
  if (!(height > 0)) return SPLIT_DEFAULT;
  return clampSplit((clientY - top) / height);
}

/** 떠 있는 창의 자리 · 크기(px, 창 기준 - position: fixed) */
export interface FloatRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ViewSize {
  w: number;
  h: number;
}

/** 창 안에 들게 - 크기는 최소 크기 이상 창 크기 이하(창이 최소보다 작으면 창 크기), 자리는 창 밖으로 나가지 않게 */
export function clampFloatRect(rect: FloatRect, view: ViewSize): FloatRect {
  const w = Math.round(Math.min(Math.max(rect.w, FLOAT_MIN_W), Math.max(view.w, 0)));
  const h = Math.round(Math.min(Math.max(rect.h, FLOAT_MIN_H), Math.max(view.h, 0)));
  const x = Math.round(Math.min(Math.max(rect.x, 0), Math.max(view.w - w, 0)));
  const y = Math.round(Math.min(Math.max(rect.y, 0), Math.max(view.h - h, 0)));
  return { x, y, w, h };
}

/**
 * 처음 자리 - To-be Tree 위(오른쪽 칸 경계 바로 왼쪽), 폭 560 · 높이는 배정 화면의 74%(시안 3-5). board는 배정 화면의 자리, rightLeft는 오른쪽 칸의 왼쪽 끝.
 * 재지 못했으면(0) 창을 기준으로 둔다
 */
export function placeFloatStart(board: { left: number; top: number; width: number; height: number }, rightLeft: number, view: ViewSize): FloatRect {
  const height = board.height > 0 ? board.height : view.h;
  const right = rightLeft > 0 ? rightLeft - FLOAT_GAP : view.w - FLOAT_GAP;
  const h = Math.round(height * FLOAT_H_RATIO);
  return clampFloatRect({ x: right - FLOAT_W, y: board.top + FLOAT_GAP, w: FLOAT_W, h }, view);
}

/** 머리 막대를 (dx, dy)만큼 끌었다 - 크기는 그대로, 창 밖으로 나가지 않게 */
export function moveFloatRect(rect: FloatRect, dx: number, dy: number, view: ViewSize): FloatRect {
  return clampFloatRect({ ...rect, x: rect.x + dx, y: rect.y + dy }, view);
}

/** 오른쪽 아래 모서리를 (dx, dy)만큼 끌었다 - 왼쪽 위는 그대로, 최소 크기와 창 끝에서 멈춘다 */
export function resizeFloatRect(rect: FloatRect, dx: number, dy: number, view: ViewSize): FloatRect {
  const w = Math.min(Math.max(rect.w + dx, FLOAT_MIN_W), Math.max(view.w - rect.x, FLOAT_MIN_W));
  const h = Math.min(Math.max(rect.h + dy, FLOAT_MIN_H), Math.max(view.h - rect.y, FLOAT_MIN_H));
  return clampFloatRect({ ...rect, w, h }, view);
}

export function formatFloatRect(rect: FloatRect): string {
  return [rect.x, rect.y, rect.w, rect.h].map((value) => Math.round(value)).join(",");
}

/** 기억한 글 "x,y,w,h" - 네 수가 아니면 잊는다(처음 자리로) */
export function parseFloatRect(value: string | null): FloatRect | null {
  if (value === null) return null;
  const parts = value.split(",").map((part) => (part.trim() === "" ? Number.NaN : Number(part)));
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const [x, y, w, h] = parts;
  return { x, y, w, h };
}

export interface TobePreviewTarget {
  /** 짚은 To-be 문단 */
  paragraphId: number;
  /** 문서 번호(없으면 제목) */
  documentLabel: string;
  /** 문단 번호(번호 없는 문단은 제목) */
  paragraphLabel: string;
  /** 서버가 푼 보낸 곳이다(아니면 고른 문단 · 가리킨 추천) */
  isSent: boolean;
}

/** To-be 판이 짚을 문단 - 사람이 직접 한 것이 D22 "보낸 곳 먼저"를 이기고, 둘 다면 나중에 한 것이 이긴다(지휘자 결정 2026-12-05, 시안 3-4):
 *  사람이 가리킨 추천(↑↓ · 숫자 첫 누르기 · 카드 누르기 - isPointedByPerson) → 나무에서 고른 To-be 문단(두 번 누르기 포함) → 커서 문단이 보낸 곳(서버가 푼 값의 첫 문단)
 *  → 처음 가리킴(1번 추천, D22). 나무에서 고르면 가리킴이 풀리니(lib/suggest-model) 둘이 함께 있으면 가리킨 쪽이 나중이다. 판정을 새로 하지 않고 받은 값을 고른다.
 *  pickedTargetId는 지금 고름의 것일 때만 넘긴다(assign-board의 pickedForSubject). index는 To-be 문단 색인 */
export function readTobePreviewTarget(
  state: ParagraphState | undefined,
  pointedTargetId: number | null,
  index: ParagraphIndex,
  pickedTargetId: number | null = null,
  isPointedByPerson = false,
): TobePreviewTarget | null {
  const sentIds = listSentTargetIds(state).filter((id) => index.has(id));
  const picked = pickedTargetId !== null && index.has(pickedTargetId) ? pickedTargetId : null;
  const personal = isPointedByPerson && pointedTargetId !== null && index.has(pointedTargetId) ? pointedTargetId : null;
  const paragraphId = personal ?? picked ?? sentIds[0] ?? pointedTargetId;
  const info = paragraphId === null ? undefined : index.get(paragraphId);
  if (paragraphId === null || info === undefined) return null;
  return { paragraphId, documentLabel: info.document.doc_no || info.document.title, paragraphLabel: info.paragraph.label || info.paragraph.title, isSent: sentIds.includes(paragraphId) };
}
