// 화면 폭 단계 - 창 폭(CSS px)이 어느 단계인지 정하는 한 곳(사용자 결정 2026-12-05 D1 · D2, 시안 docs/design/2026-12-05-v2-ui-base.html 층 0 · 층 4).
// 좁은 모드(1280 아래, 최소 1080)는 레일 48 · 칸 최소 폭을 줄이고, 2240부터 글자를 한 단계 키우고 Preview가 옆 칸으로 설 수 있다. 2560보다 넓으면 본문이 멈추고 가운데에 선다.
// CSS는 같은 수를 @media로 쓴다(styles/tokens.css · components.css · assign.css) - 어긋나면 width-stage.test.ts가 잡는다.

export const WIDTH_MIN = 1080; // px - 이 아래는 지원하지 않는다: 칸을 접지 않고 가로로 굴린다(.app min-width)
export const WIDTH_NARROW_BELOW = 1280; // px - 이 아래가 좁은 모드. 올리면 작은 노트북(1280)도 레일 48 · Trees 560이 된다
export const WIDTH_LARGE_FROM = 2240; // px - 여기부터 글자 한 단계(13 → 14px, 줄 +2px)와 Preview 옆 칸. 내리면 1920 모니터의 글자가 커진다
export const WIDTH_MAX = 2560; // px - Assign 본문이 멈추는 폭(--page-max-desk). 더 넓은 창에서는 가운데

export type WidthStage = "narrow" | "base" | "large";

/** 창 폭의 단계 - narrow(1280 아래) · base · large(2240부터) */
export function getWidthStage(width: number): WidthStage {
  if (width < WIDTH_NARROW_BELOW) return "narrow";
  return width >= WIDTH_LARGE_FROM ? "large" : "base";
}

/** 본문이 실제로 쓰는 폭 - 1080 아래로 줄지 않고(그 아래는 가로 스크롤) 2560에서 멈춘다 */
export function clampContentWidth(width: number): number {
  return Math.min(Math.max(width, WIDTH_MIN), WIDTH_MAX);
}
