// 선 띠의 펼친 보기(사용자 결정 2026-12-29) - As-is를 여럿 골랐거나 To-be만 골랐을 때 저장된 짝마다 선을 긋는다. 한쪽 끝만 화면 안이면 ↑ n · ↓ n 칩 대신
// 보이는 줄에서 나와 그쪽으로 꺾이는 짧은 선 + 점 셋(꼬리)으로 끝나고, 누르면 다른 끝으로 간다. 문단 하나를 고른 보기(칩)는 lib/link-lines.ts planTobeLinks · planLinkPaint 그대로다.
// 보낸 곳은 서버가 푼 값(listSentOrigins)만 읽는다(G15).
import type { ParagraphState } from "@/lib/api-assign";
import {
  addSentEnds,
  findTobeAnchor,
  getAnchorKey,
  isInBand,
  listSentOrigins,
  listSentTargetIds,
  readAnchorDepth,
  resolveLinkEnd,
  type AsisAnchor,
  type LinkDepth,
  type LinkEnd,
  type LinkKind,
  type LinkLine,
  type LinkMeasure,
  type TobeShown,
} from "@/lib/link-lines";
import type { ParagraphIndex } from "@/lib/paragraph-model";

export interface SpreadInput {
  /** 고른 As-is 문단 둘 이상 - To-be만 골랐으면 빈 목록 */
  paragraphIds: readonly number[];
  /** As-is 고름 없이 고른 To-be 문단 */
  targetIds: readonly number[];
  states: ReadonlyMap<number, ParagraphState>;
  asisIndex: ParagraphIndex;
  asisShown: TobeShown;
  index: ParagraphIndex;
  shown: TobeShown;
  openParagraphs: ReadonlySet<number>;
  /** Enter가 고른 As-is 모두를 보낼 To-be 문단 - 고른 As-is마다 흐르는 선. To-be를 고르지 않았거나 둘 이상 골랐으면(짝 창이 정한다) null */
  nextTargetId: number | null;
}

/** As-is 문단이 그려진 줄 - 접혔거나 걸러졌으면 To-be와 같은 규칙(findTobeAnchor)으로 윗문단 · 틈 · 문서 머리. 보이지 않으면 null */
function findAsisOrigin(paragraphId: number, asisIndex: ParagraphIndex, asisShown: TobeShown): AsisAnchor | null {
  return findTobeAnchor(paragraphId, asisIndex, asisShown);
}

/** 펼친 보기의 끝 전부 - 고른 As-is마다 보낸 곳(+ Enter가 보낼 곳), 또는 고른 To-be마다 보낸 As-is */
export function planSpreadEnds({ paragraphIds, targetIds, states, asisIndex, asisShown, index, shown, openParagraphs, nextTargetId }: SpreadInput): LinkEnd[] {
  const ends: LinkEnd[] = [];
  const reached = new Map<string, Set<string>>();
  const picked = targetIds.length === 0 ? null : new Set(targetIds);
  const addSaved = (state: ParagraphState | undefined, paragraphId: number) => {
    const sent = listSentOrigins(state, openParagraphs.has(paragraphId)).filter((item) => picked === null || picked.has(item.targetId));
    if (sent.length === 0) return;
    const at = findAsisOrigin(paragraphId, asisIndex, asisShown);
    if (at === null) return;
    const isDrawn = at.kind === "paragraph" && at.id === paragraphId;
    addSentEnds(ends, reached, "to", paragraphId, isDrawn ? sent : sent.map((item) => ({ ...item, origin: at })), index, shown);
  };
  if (picked !== null) {
    for (const [paragraphId, state] of states) addSaved(state, paragraphId);
    return ends;
  }
  const next = nextTargetId === null ? null : findTobeAnchor(nextTargetId, index, shown);
  for (const paragraphId of paragraphIds) {
    const state = states.get(paragraphId);
    addSaved(state, paragraphId);
    if (next === null || nextTargetId === null || listSentTargetIds(state).includes(nextTargetId)) continue;
    const origin = findAsisOrigin(paragraphId, asisIndex, asisShown);
    if (origin !== null) ends.push({ kind: "next", paragraphId, origin, targetId: nextTargetId, anchor: next, depth: readAnchorDepth(next, index) });
  }
  return ends;
}

/** 끝이 나가는 As-is Tree 줄의 열쇠(link-lines buildRowIndex와 같은 글자) - 그리지 않은 구간의 자리 표지와 꼬리를 눌러 갈 줄 */
export function getOriginRowKey(end: LinkEnd): string {
  return end.origin.kind === "line" ? getAnchorKey({ kind: "paragraph", id: end.paragraphId }) : getAnchorKey({ kind: end.origin.kind, id: end.origin.id });
}

/** 한쪽 끝만 보이는 선 - 보이는 줄(side의 y)에서 나와 dir로 꺾이다 점 셋 */
export interface LinkTail {
  side: "asis" | "tobe";
  y: number;
  dir: "up" | "down";
  kind: LinkKind;
  depth: LinkDepth;
  /** 이 꼬리로 모인 선의 수 - 같은 줄에서 같은 쪽으로 가는 것은 하나로 그린다 */
  n: number;
  /** 누르면 갈 줄(반대쪽 Tree의 열쇠) - 모인 것 가운데 가장 가까운 끝 */
  goKey: string;
}

export interface SpreadPaint {
  lines: LinkLine[];
  tails: LinkTail[];
}

/** 두 끝이 화면 안이면 선, 한쪽만이면 꼬리, 둘 다 밖이면 없음. 호버 선은 두 끝이 보일 때만. found는 planLinkPaint와 같다(찾기에 걸린 To-be로 가는 것만) */
export function planSpreadPaint(ends: readonly LinkEnd[], measure: LinkMeasure, found: ReadonlySet<number> | null = null): SpreadPaint {
  const lines: LinkLine[] = [];
  const tails = new Map<string, { tail: LinkTail; far: number }>();
  const drawn = new Set<string>();
  for (const end of ends) {
    if (found !== null && !found.has(end.targetId)) continue;
    const { from, y1, key, y2, folded } = resolveLinkEnd(end, measure);
    const pair = `${end.kind}:${from}>${key}`;
    if (drawn.has(pair)) continue;
    drawn.add(pair);
    // 재지 못한 줄(아직 붙이지 않은 끝 구간)은 아래에 있다
    const asisAt = y1 === null ? "down" : isInBand(y1, measure.asis);
    const tobeAt = y2 === null ? "down" : isInBand(y2, measure.tobe);
    if (asisAt === "in" && tobeAt === "in" && y1 !== null && y2 !== null) {
      lines.push({ kind: end.kind, depth: end.depth, from, to: key, y1, y2, ...(folded ? { folded: true as const } : {}) });
      continue;
    }
    if (end.kind === "hov") continue;
    const side = asisAt === "in" ? "asis" : "tobe";
    const y = side === "asis" ? y1 : y2;
    const dir = side === "asis" ? tobeAt : asisAt;
    if (y === null || dir === "in" || (side === "tobe" && tobeAt !== "in")) continue;
    const farY = (side === "asis" ? y2 : y1) ?? Infinity;
    const far = Math.abs(farY - y);
    const goKey = side === "asis" ? getAnchorKey(end.anchor) : getOriginRowKey(end);
    const at = `${end.kind}:${side}:${side === "asis" ? from : key}:${dir}`;
    const held = tails.get(at);
    if (held === undefined) {
      tails.set(at, { tail: { side, y, dir, kind: end.kind, depth: end.depth, n: 1, goKey }, far });
      continue;
    }
    held.tail.n += 1;
    if (far >= held.far) continue;
    held.far = far;
    held.tail.goKey = goKey;
  }
  return { lines, tails: [...tails.values()].map(({ tail }) => tail) };
}

/** 꼬리의 모양(px) - 꺾여 내려가는 길이와 점 셋의 자리. 줄 높이(28~30px) 안팎이라 이웃 줄의 꼬리와 겹치지 않는다 */
const TAIL_DROP_PX = 20;
export const TAIL_DOTS_PX = [26, 32, 38] as const;
/** 꺾이는 곳에서 띠 반대쪽 끝까지(px) */
const TAIL_INSET_PX = 10;

/** 꼬리의 가로 자리 - 위로 가는 것은 띠 가운데, 아래로 가는 것은 반대쪽 가까이(이웃 줄의 위 · 아래 꼬리가 한 줄로 겹치지 않게) */
export function readTailX(tail: Pick<LinkTail, "side" | "dir">, width: number): number {
  const reach = tail.dir === "up" ? width * 0.5 : width - TAIL_INSET_PX;
  return tail.side === "asis" ? reach : width - reach;
}

export function buildTailPath(tail: Pick<LinkTail, "side" | "dir" | "y">, width: number): string {
  const x0 = tail.side === "asis" ? 0 : width;
  const x = readTailX(tail, width);
  const sign = tail.dir === "up" ? -1 : 1;
  const y = tail.y.toFixed(1);
  return `M${x0},${y} C${((x0 + x) / 2).toFixed(1)},${y} ${x.toFixed(1)},${(tail.y + sign * 2).toFixed(1)} ${x.toFixed(1)},${(tail.y + sign * TAIL_DROP_PX).toFixed(1)}`;
}
