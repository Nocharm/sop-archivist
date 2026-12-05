// Tree 펼치기 · 접기 움직임의 계획(P3, 아코디언) - 평평한 줄 목록에서 접는 줄과 함께 닫힐 형제, 화면에서 움직일 줄(상한)을 정한다.
// DOM을 읽고 움직이는 것은 lib/use-tree-fold-motion.ts 하나 - 여기는 순수 계산이라 두 Tree의 규칙을 시험으로 잡는다.

/** 한 번에 움직이는 줄 수 상한 - 긴 문서(최악 시드)에서 수백 줄을 한 번에 펼쳐도 처음 이만큼만 열리고 나머지는 바로 선다. 늘리면 프레임마다 배치가 무거워진다 */
export const MAX_MOVING_ROWS = 48;

/**
 * 줄 목록의 형제 하나 - row: Tree 줄(깊이, isKept면 접힌 곳 안이어도 남는 줄 - As-is 커서 묶음), block: 줄에 딸린 글 덩이(As-is 줄 · To-be 글),
 * stop: 문서 머리 · 문서 사이 띠 · 그 밖(넘지 않는다)
 */
export type FoldSibling = { kind: "row"; depth: number; isKept?: boolean } | { kind: "block" } | { kind: "stop" };

/**
 * 접는 줄(깊이 depth, 문서 머리면 -1) 다음 형제 가운데 함께 닫힐 것의 차례.
 * subtree: 더 깊은 줄과 그 줄들의 글 덩이 - 같거나 얕은 줄 · stop에서 멈추고, 접는 줄 자신의 글 덩이(바로 뒤 block)는 남는다(접기는 아래 줄만 숨긴다).
 * 남는 줄(isKept)과 그 글 덩이는 닫지 않는다 - 닫혔다가 상태가 바뀐 뒤 다시 튀어나오지 않게.
 * block: 바로 뒤 글 덩이 하나(줄 · 글 닫기). siblings는 앞에서부터 필요한 만큼만 읽는다 - 문서 하나를 접어도 그 문서 끝까지만 본다
 */
export function planClosingRun(siblings: Iterable<FoldSibling>, depth: number, scope: "subtree" | "block"): number[] {
  const leaving: number[] = [];
  let at = 0;
  // 지금 읽는 글 덩이의 주인 - 접는 줄 자신(문서 머리는 주인 없이 모두 닫힌다) · 닫히는 줄 · 남는 줄
  let owner: "self" | "leaving" | "kept" = depth < 0 ? "leaving" : "self";
  for (const sibling of siblings) {
    if (scope === "block") {
      if (sibling.kind === "block") leaving.push(at);
      break;
    }
    if (sibling.kind === "stop" || (sibling.kind === "row" && sibling.depth <= depth)) break;
    if (sibling.kind === "row") owner = sibling.isKept === true ? "kept" : "leaving";
    if (owner === "leaving") leaving.push(at);
    at += 1;
  }
  return leaving;
}

export interface MotionBand {
  top: number;
  bottom: number;
}

/** 움직일 줄 - 칸에 보이는 것만, 앞에서부터 max까지. 칸 아래로 내려가면 읽기를 멈춘다(줄마다 재지 않는다) */
export function pickMovingRows(count: number, readBox: (at: number) => MotionBand, view: MotionBand, max: number = MAX_MOVING_ROWS): number[] {
  const moving: number[] = [];
  for (let at = 0; at < count && moving.length < max; at += 1) {
    const box = readBox(at);
    if (box.top >= view.bottom) break;
    if (box.bottom > view.top) moving.push(at);
  }
  return moving;
}
