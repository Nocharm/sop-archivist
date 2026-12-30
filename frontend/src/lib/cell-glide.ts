// 결과 표의 입력 칸이 다음 칸으로 옮겨 가는 움직임의 셈(사용자 결정 2026-12-30) - 쓴 칸은 상자가 그대로 미끄러지고, 써야 하는 빈 칸은 상자가 점만 하게 접혀 온 뒤
// 점이 오른쪽 위로 가는 대로 펼쳐진다. 표는 같은 시간에 함께 굴러간다. 재기와 프레임은 lib/use-cell-glide.ts.

/** 굴린 안쪽을 기준으로 한 자리(px) - 표가 굴러도 바뀌지 않는다 */
export interface GlideBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GlideInput {
  /** 떠나는 상자 - 연 칸이 없었으면 null */
  from: GlideBox | null;
  /** 새 칸의 상자가 설 자리 */
  to: GlideBox;
  /** 빈 칸이면 표의 점이 있던 자리와 상자 안의 점이 설 자리, 접혔을 때의 높이. 쓴 칸이면 null */
  dot: { from: GlideBox; to: GlideBox; foldedHeight: number } | null;
}

export interface GlideFrame {
  /** 표가 굴러간 몫(0 ~ 1) */
  scroll: number;
  /** 설 자리에서 벗어난 만큼 */
  dx: number;
  dy: number;
  w: number;
  h: number;
  /** 상자 왼쪽 위를 기준으로 한 점의 자리 */
  dot: { x: number; y: number } | null;
  /** 글(안내 글) · 아래 단추 줄이 드러난 정도(0 ~ 1) */
  text: number;
  panel: number;
}

// 길게 하면 이어 쓰는 손보다 늦고, 짧게 하면 건너뛰는 것처럼 보인다
export const SLIDE_MS = 260;
const FOLD_MS = 170;
const UNFOLD_MS = 230;
const DOT_ROOM_PX = 10; // 접힌 상자에서 점의 오른쪽 여백 - 테두리에 붙지 않게

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const easeOut = (value: number) => 1 - (1 - clamp(value)) ** 3;
const mix = (from: number, to: number, at: number) => from + (to - from) * at;

export function readGlideMs({ from, dot }: GlideInput): number {
  if (dot === null) return SLIDE_MS;
  return (from === null ? 0 : FOLD_MS) + UNFOLD_MS;
}

export function planGlideFrame(input: GlideInput, ms: number): GlideFrame {
  const { from, to, dot } = input;
  const scroll = easeOut(ms / readGlideMs(input));
  if (dot === null) {
    const start = from ?? to;
    return { scroll, dx: (start.x - to.x) * (1 - scroll), dy: (start.y - to.y) * (1 - scroll), w: mix(start.w, to.w, scroll), h: mix(start.h, to.h, scroll), dot: null, text: 1, panel: 1 };
  }
  const start = { x: dot.from.x - to.x, y: dot.from.y - to.y };
  const small = { w: Math.min(to.w, start.x + dot.to.w + DOT_ROOM_PX), h: Math.min(to.h, dot.foldedHeight) };
  const foldMs = from === null ? 0 : FOLD_MS;
  if (from !== null && ms < foldMs) {
    const fold = easeOut(ms / foldMs);
    return { scroll, dx: (from.x - to.x) * (1 - fold), dy: (from.y - to.y) * (1 - fold), w: mix(from.w, small.w, fold), h: mix(from.h, small.h, fold), dot: start, text: 0, panel: 0 };
  }
  const run = easeOut((ms - foldMs) / UNFOLD_MS);
  return {
    scroll,
    dx: 0,
    dy: 0,
    w: mix(small.w, to.w, run),
    h: mix(small.h, to.h, run),
    dot: { x: mix(start.x, dot.to.x - to.x, run), y: mix(start.y, dot.to.y - to.y, run) },
    text: clamp((run - 0.5) / 0.5),
    panel: clamp((run - 0.6) / 0.4),
  };
}
