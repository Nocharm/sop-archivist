// 원본 보기의 길이 · 줄 격자 셈과 따라가기 판정 - DOM 없이 잰 값만 받는다.
// 설계 v1 2026-11-27-original-view(`git show v1-final:docs/architecture/decisions.md`) §5.3·§5.4 (D7·D8)

import type { PlaceMark } from "./original-place-model";

/** 거리가 화면 높이의 이 배수 안이면 부드럽게 굴린다(D8 "한 화면 남짓"), 넘으면 흐렸다 밝힌다 */
const SMOOTH_SCREENS = 1.5;

const CSS_PX: Record<string, number> = { px: 1, pt: 96 / 72, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };

/** 그리개가 인라인으로 적은 길이(대개 pt)를 px로 - 못 읽으면 NaN */
export function readCssLength(value: string): number {
  const match = /^(-?[\d.]+)([a-z]*)$/.exec(value.trim());
  if (match === null) return Number.NaN;
  return Number(match[1]) * (CSS_PX[match[2] || "px"] ?? Number.NaN);
}

/** 격자에 맞춘 한 줄의 높이 - natural은 글꼴의 한 줄. 배수는 격자 간격에 곱하고(글꼴이 격자보다 크면 필요한 칸 수만큼), "최소"는 견준 큰 쪽. Word에서 잰 값의 규칙이다 */
export function readGridLine(natural: number, grid: number, spacing: { multiple: number } | { least: number }): number {
  const rows = Math.max(1, Math.ceil(natural / grid - 1e-6)) * grid;
  if ("multiple" in spacing) return Math.max(spacing.multiple * grid, rows);
  return spacing.least === 0 ? natural : Math.max(spacing.least, rows);
}

/** 그린 원본에 정말 있는 표지만 남긴다 - 같은 머리말이 여럿이면 하나만 그려 나머지의 자리는 못 찾은 것("")이 된다 */
export function dropUndrawnMarks(byPath: ReadonlyMap<string, PlaceMark>, drawnIds: ReadonlySet<string>): Map<string, PlaceMark> {
  return new Map([...byPath].map(([path, mark]) => [path, mark.id === "" || drawnIds.has(mark.id) ? mark : { ...mark, id: "" }]));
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
