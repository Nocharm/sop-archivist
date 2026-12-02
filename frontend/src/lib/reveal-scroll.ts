// 상자를 스크롤 칸 안에 보이게 하는 순수 계산 - scrollIntoView({ block: "nearest" })와 같은 규칙이되, 미끄러지는 중(useFlip의 translateY)인 상자도 제자리로 잰다.
// scrollIntoView는 옮겨 그린 상자(옛 자리)를 보고 스크롤해 버린다 - 끌어 옮긴 줄이 새 자리 대신 옛 자리로 화면을 끌고 갔다.

export interface VerticalBox {
  top: number;
  bottom: number;
}

/** 지금 보이는 상자(getBoundingClientRect)에서 미끄러짐(translateY px)을 되돌린 제자리 */
export function readUntransformedBox(box: VerticalBox, shiftY: number): VerticalBox {
  return { top: box.top - shiftY, bottom: box.bottom - shiftY };
}

/** 상자가 칸(view) 안이면 null, 위로 나갔거나 칸보다 크면 위 끝에, 아래로 나갔으면 아래 끝에 맞춘 scrollTop. 좌표는 모두 창 기준 */
export function getRevealScrollTop(view: VerticalBox, box: VerticalBox, scrollTop: number): number | null {
  if (box.top >= view.top && box.bottom <= view.bottom) return null;
  if (box.top < view.top || box.bottom - box.top > view.bottom - view.top) return scrollTop + (box.top - view.top);
  return scrollTop + (box.bottom - view.bottom);
}

/** 고른 박스 아래에 펼쳐질 단추 줄 자리(px) - .pick-bar 최소 높이 30 + 위 여백 4 + 칸 끝과 띄울 8. 누른 직후에는 줄이 펼치는 중(0px)이라 잴 수 없어 미리 잡는다 */
export const PICK_BAR_ROOM = 42;

/** 누른 박스 아래 끝(+ room)이 칸 아래로 나가면 모자란 만큼만 올린 scrollTop - 박스 위끝이 칸 위로 나가지 않는 데까지만. 이미 들어 있거나 올릴 수 없으면 null */
export function getRoomScrollTop(view: VerticalBox, box: VerticalBox, scrollTop: number, room: number): number | null {
  const short = box.bottom + room - view.bottom;
  if (short <= 0) return null;
  const shift = Math.min(short, box.top - view.top);
  return shift > 0 ? scrollTop + shift : null;
}

/** 단위 상자의 testid - 글 조각(unit)이 먼저, 표로 그려진 줄은 조각 상자(piece)뿐이다. has는 그 testid가 화면에 있는지 */
export function findUnitElementId(unitId: number, has: (id: string) => boolean): string | null {
  for (const id of [`assign-paper-unit-${unitId}`, `assign-paper-piece-${unitId}`]) if (has(id)) return id;
  return null;
}

/** 이동해 간 상자를 칸에 맞추는 자리 - 칸보다 큰 상자(큰 표)는 가운데로 맞추면 위끝이 잘리니 위끝(start), 아니면 fitBlock(기본 가운데, New 칸은 지금처럼 nearest) */
export function pickRevealBlock(boxHeight: number, frameHeight: number, fitBlock: "center" | "nearest" = "center"): "start" | "center" | "nearest" {
  return boxHeight > frameHeight ? "start" : fitBlock;
}
