// 안내 상자의 자리 - 밝힌 자리를 가리지 않는 곳을 차례로 찾는다: 첫 자리의 오른쪽 · 왼쪽 · 아래 · 위, 다 막히면 아래 가운데.

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const GAP = 14; // px - 밝힌 자리와 안내 상자 사이. 줄이면 밝힌 테두리에 붙는다
const EDGE = 12; // px - 화면 끝에서 이만큼은 띄운다

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

/** holes는 밝힌 자리들(첫 것 옆에 선다), view는 안내가 설 수 있는 칸(상단 막대 아래) */
export function placeCoach(holes: readonly Box[], size: { width: number; height: number }, view: Box): { left: number; top: number } {
  const right = view.left + view.width - size.width - EDGE;
  const bottom = view.top + view.height - size.height - EDGE;
  const fallback = { left: view.left + (view.width - size.width) / 2, top: bottom };
  const [first] = holes;
  if (first === undefined) return fallback;
  const alongX = clamp(first.left, view.left + EDGE, right);
  const alongY = clamp(first.top, view.top + EDGE, bottom);
  const spots = [
    { left: first.left + first.width + GAP, top: alongY },
    { left: first.left - size.width - GAP, top: alongY },
    { left: alongX, top: first.top + first.height + GAP },
    { left: alongX, top: first.top - size.height - GAP },
  ];
  const fits = spots.find(
    (spot) =>
      spot.left >= view.left + EDGE && spot.left <= right && spot.top >= view.top + EDGE && spot.top <= bottom &&
      !holes.some((hole) => overlaps({ ...spot, ...size }, hole)),
  );
  return fits ?? fallback;
}
