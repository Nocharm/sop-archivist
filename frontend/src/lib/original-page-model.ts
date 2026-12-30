// 원본 보기의 쪽 나누기 셈과 따라가기 판정 - DOM 없이 잰 값만 받는다(옮기기는 components/original/original-render.ts).
// 설계 v1 2026-11-27-original-view(`git show v1-final:docs/architecture/decisions.md`) §5.3·§5.4 (D7·D8)

import type { PlaceMark } from "./original-place-model";

/** 아래 여백을 이만큼(px) 넘는 것은 넘침으로 보지 않는다 - 스파이크에서 문단 아래 여백이 4px 넘쳐 쪽이 하나 더 생겼다 */
export const PAGE_SLACK_PX = 6;

/** 거리가 화면 높이의 이 배수 안이면 부드럽게 굴린다(D8 "한 화면 남짓"), 넘으면 흐렸다 밝힌다 */
const SMOOTH_SCREENS = 1.5;

const CSS_PX: Record<string, number> = { px: 1, pt: 96 / 72, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };

/** 그리개가 인라인으로 적은 길이(대개 pt)를 px로 - 못 읽으면 NaN */
export function readCssLength(value: string): number {
  const match = /^(-?[\d.]+)([a-z]*)$/.exec(value.trim());
  if (match === null) return Number.NaN;
  return Number(match[1]) * (CSS_PX[match[2] || "px"] ?? Number.NaN);
}

/** 본문 아이 하나의 흐름 위치(px). 떠 있는 요소(floating)는 흐름을 차지하지 않아 셈에서 뺀다 */
export type FlowBox = { top: number; bottom: number; floating: boolean };

type Span = { index: number; top: number; bottom: number };

/**
 * 이어진 덩어리들을 장에 나눠 담을 때 새 장을 시작할 번호들. 첫 장의 자리는 firstRoom, 다음 장부터 usable.
 * 장에 혼자인데도 넘치는 덩어리는 그 장에 두고 다음 덩어리부터 새 장(그 장만 길다).
 * 첫 장에 들어갈 덩어리가 하나도 없으면 0을 낸다(통째로 다음 장으로).
 */
function planBreaks(spans: readonly Span[], firstRoom: number, usable: number, start: number, after: (span: Span) => number | null): number[] {
  const breaks: number[] = [];
  let room = firstRoom;
  let pageStart: number | null = start;
  let alone = false; // 이 장의 첫 덩어리인가 - 첫 장은 위에 다른 것이 있을 수 있어 아니다
  for (const span of spans) {
    if (pageStart === null) {
      pageStart = span.top;
      alone = true;
    }
    if (span.bottom - pageStart <= room + PAGE_SLACK_PX) {
      alone = false;
      continue;
    }
    if (!alone) {
      breaks.push(span.index);
      pageStart = span.top;
      room = usable;
      if (span.bottom - pageStart <= room + PAGE_SLACK_PX) continue;
    }
    // 장 하나보다 큰 덩어리 - 혼자 두고 다음부터 새 장
    const next = after(span);
    if (next === null) break;
    breaks.push(next);
    pageStart = null;
    room = usable;
  }
  return breaks;
}

/** 새 장을 시작할 본문 아이 번호들(오름차순) - 장 첫 아이의 top을 0으로 다시 잰다 */
export function planPageBreaks(boxes: readonly FlowBox[], usable: number): number[] {
  const spans = boxes.flatMap((box, index) => (box.floating ? [] : [{ index, top: box.top, bottom: box.bottom }]));
  if (spans.length === 0) return [];
  return planBreaks(spans, usable, usable, spans[0].top, (span) => (span.index + 1 < boxes.length ? span.index + 1 : null)).filter(
    (index) => index > 0,
  );
}

/** 표 줄을 나눌 줄 번호들 - rowBottoms는 표 위에서 잰 각 줄의 아래, 첫 장은 firstRoom만큼 남았다 */
export function planRowBreaks(rowBottoms: readonly number[], firstRoom: number, usable: number): number[] {
  const spans = rowBottoms.map((bottom, index) => ({ index, top: index === 0 ? 0 : rowBottoms[index - 1], bottom }));
  return planBreaks(spans, firstRoom, usable, 0, (span) => (span.index + 1 < rowBottoms.length ? span.index + 1 : null));
}

/**
 * 쪽 끝에 걸친 문단에서 이 쪽에 둘 줄 수 - 0은 통째로 다음 쪽, bottoms의 길이는 모두 이 쪽. bottoms는 줄마다의 아래(각주까지), room은 남은 자리.
 * Word의 규칙: 나누지 않는 문단은 통째로, 외톨이 줄 막기가 켜 있으면 양쪽에 두 줄씩(앞 쪽에서 이어진 조각은 뒤쪽만). 쪽 첫머리에서는 늘 한 줄은 둔다.
 */
export function planLineSplit(input: { bottoms: readonly number[]; room: number; isStart: boolean; isAtTop: boolean; isWidowAllowed: boolean; isKept: boolean }): number {
  const { bottoms, isStart, isAtTop } = input;
  const total = bottoms.length;
  const over = bottoms.findIndex((bottom) => bottom > input.room);
  if (over < 0) return total;
  if (input.isKept && isStart && !isAtTop) return 0;
  if (!input.isWidowAllowed) {
    if (isStart && !isAtTop) {
      const head = total - over === 1 ? over - 1 : over;
      return head >= 2 ? head : 0;
    }
    if (total - over === 1 && over >= (isStart ? 3 : 2)) return over - 1;
  }
  return over > 0 || !isAtTop ? over : 1;
}

/** 격자에 맞춘 한 줄의 높이 - natural은 글꼴의 한 줄. 배수는 격자 간격에 곱하고(글꼴이 격자보다 크면 필요한 칸 수만큼), "최소"는 견준 큰 쪽. Word에서 잰 값의 규칙이다 */
export function readGridLine(natural: number, grid: number, spacing: { multiple: number } | { least: number }): number {
  const rows = Math.max(1, Math.ceil(natural / grid - 1e-6)) * grid;
  if ("multiple" in spacing) return Math.max(spacing.multiple * grid, rows);
  return spacing.least === 0 ? natural : Math.max(spacing.least, rows);
}

export type FollowMotion = "none" | "smooth" | "fade" | "instant";

/** 고른 문단으로 갈 움직임(D8) - 화면 안이면 칠만, 한 화면 남짓이면 부드럽게, 멀면 흐렸다 밝힘, 반복 중·움직임 줄이기는 바로 */
export function readFollowMotion(input: {
  scrollTop: number;
  viewHeight: number;
  targetTop: number;
  targetBottom: number;
  repeating: boolean;
  reduced: boolean;
}): FollowMotion {
  const { scrollTop, viewHeight, targetTop, targetBottom } = input;
  if (input.repeating || input.reduced) return "instant";
  if (targetTop >= scrollTop && targetBottom <= scrollTop + viewHeight) return "none";
  const distance = Math.abs((targetTop + targetBottom) / 2 - (scrollTop + viewHeight / 2));
  return distance <= SMOOTH_SCREENS * viewHeight ? "smooth" : "fade";
}

/** 따라갈 표지 - marks는 진하게 칠한다. soft(옅게 칠함)와 lead(굴려 갈 자리)는 leadId를 준 따라가기(To-be 판)에만 있다 */
export interface FollowTarget {
  marks: readonly PlaceMark[];
  soft?: readonly PlaceMark[];
  lead?: readonly PlaceMark[];
  /** 같은 자리로 다시 가게 하는 수(그림 · 표 줄을 다시 눌렀다 - lib/preview-jump-model) - 바뀌면 같은 표지여도 다시 굴린다 */
  nonce?: number;
}

/** 자리들의 표지를 차례대로(같은 문단은 한 번, seen을 함께 쓰면 앞에서 모은 문단도 건너뛴다). hasPlace = 표지가 하나라도 있었다 */
function gatherMarks(ids: readonly number[], marks: ReadonlyMap<number, readonly PlaceMark[]>, seen: Set<string>): { found: PlaceMark[]; hasPlace: boolean } {
  const found: PlaceMark[] = [];
  let hasPlace = false;
  for (const id of ids) {
    for (const mark of marks.get(id) ?? []) {
      hasPlace = true;
      // 못 찾은 표지("")도 하나는 남긴다 - 모두 못 찾았을 때 "자리를 못 찾았어요"를 알린다
      if (seen.has(mark.id)) continue;
      seen.add(mark.id);
      found.push(mark);
    }
  }
  return { found, hasPlace };
}

/**
 * 따라갈 표지들 - 고른 줄들의 표지를 고른 차례대로 모은다(같은 문단은 한 번). 원본은 첫 표지로 가고 모두 칠한다.
 * 그린 문서가 지금 문서가 아니면 null(낡은 그리기를 쓰지 않는다), 고른 줄 가운데 이 원본에 자리가 있는 줄이 없어도 null.
 * leadId를 주면(To-be 판 - 보낸 곳 진하게 · 가리킨 추천 옅게, 굴려 갈 마디는 따로) softIds를 옅은 칠로 모으고 lead에 그 자리의 표지를 둔다 -
 * 이때는 자리가 없어도 null이 아니다(lead가 비면 "원본에서 못 찾음"을 알린다)
 */
export function pickFollowTarget(input: {
  renderedDocId: number | null;
  docId: number;
  pickedIds: readonly number[];
  marks: ReadonlyMap<number, readonly PlaceMark[]>;
  softIds?: readonly number[];
  leadId?: number;
  nonce?: number;
}): FollowTarget | null {
  if (input.renderedDocId !== input.docId) return null;
  const seen = new Set<string>();
  const strong = gatherMarks(input.pickedIds, input.marks, seen);
  if (input.leadId === undefined) return strong.hasPlace ? { marks: strong.found } : null;
  const soft = gatherMarks(input.softIds ?? [], input.marks, seen).found;
  const lead = gatherMarks([input.leadId], input.marks, new Set()).found;
  return input.nonce === undefined ? { marks: strong.found, soft, lead } : { marks: strong.found, soft, lead, nonce: input.nonce };
}

/** 원본에서 갈 자리를 못 찾았나 - 굴려 갈 표지(lead, 없으면 칠할 표지)가 모두 못 찾은 것("")이거나 하나도 없다 */
export function isFollowMissed(target: FollowTarget | null): boolean {
  return target !== null && (target.lead ?? target.marks).every((mark) => mark.id === "");
}
