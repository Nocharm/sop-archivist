// 떠 있는 층(메뉴·툴팁)의 위치 계산과 Esc 순서. 위치는 잰 뒤에 정하고, 경계에서 뒤집고 화면 안으로 맞춘다(디자인 문서 11절).

const EDGE = 8; // 화면 가장자리와 띄울 최소 간격(px)
const GAP = 4; // 트리거와 층 사이(px)

export interface FloatingPos {
  top: number;
  left: number;
}

/**
 * 트리거 아래(공간이 모자라면 위)에 놓는다. align end는 오른쪽 끝을 맞춘다.
 * 아래에도 위에도 들어가지 않는 긴 층(항목이 많은 메뉴)은 화면 안으로 끌어올린다 - 트리거를 덮더라도 화면 밖으로 나간 항목은 누를 수 없다
 * (떠 있는 층은 position: fixed라 굴려서 꺼낼 수도 없다). 화면보다 긴 층은 위에 붙이고 층이 제 안에서 굴린다(.menu의 max-height)
 */
export function placeBelow(anchor: DOMRect, floating: { width: number; height: number }, align: "start" | "end" | "center"): FloatingPos {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = align === "end" ? anchor.right - floating.width : align === "center" ? anchor.left + (anchor.width - floating.width) / 2 : anchor.left;
  left = Math.min(Math.max(left, EDGE), vw - floating.width - EDGE);
  let top = anchor.bottom + GAP;
  if (top + floating.height > vh - EDGE) {
    const above = anchor.top - GAP - floating.height;
    top = above >= EDGE ? above : Math.max(EDGE, vh - EDGE - floating.height);
  }
  return { top, left };
}

const FLYOUT_SHARE = 0.6; // 플라이아웃 높이 상한(화면 높이에 대한 비) - 늘리면 뒤의 카드를 더 가린다
const FLYOUT_ROOM = 320; // 아래에 이만큼 있으면 위가 더 넓어도 아래로 연다(px)
const FLYOUT_KEEP = 200; // 연 뒤 단추가 화면 끝으로 굴러가도 지키는 높이(px) - 줄이면 단추를 더 따라가지만 납작해져 읽기 어렵다

export interface FlyoutPos {
  side: "below" | "above";
  left: number;
  width: number;
  maxHeight: number;
  /** side가 below면 top, above면 bottom(화면 아래 끝에서) */
  offset: number;
}

/**
 * 플라이아웃 자리 - 단추 바로 아래, 오른쪽 끝 맞춤. 아래가 좁고 위가 더 넓으면 위로 연다. 크기를 재지 않고 그 쪽의 남은 자리를 높이 상한으로 준다 -
 * 내용이 늦게 와 길어져도 자리가 뛰지 않는다. side를 주면(열 때 정한 쪽) 그 쪽을 지킨다. 연 채로 굴려 단추가 화면 끝에 가까워지거나 나가면
 * 따라가지 않고 화면 안에 FLYOUT_KEEP만큼은 남는다(단추를 덮더라도)
 */
export function placeFlyout(anchor: DOMRect, width: number, side?: FlyoutPos["side"]): FlyoutPos {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const fitted = Math.min(width, vw - EDGE * 2);
  const below = vh - anchor.bottom - GAP - EDGE;
  const above = anchor.top - GAP - EDGE;
  const chosen = side ?? (below >= Math.min(FLYOUT_ROOM, vh * FLYOUT_SHARE) || below >= above ? "below" : "above");
  // 연 쪽의 화면 끝에서 잰 자리(below면 위에서, above면 아래에서)
  const wanted = chosen === "below" ? anchor.bottom + GAP : vh - anchor.top + GAP;
  const offset = Math.max(Math.min(wanted, vh - EDGE - FLYOUT_KEEP), EDGE);
  return {
    side: chosen,
    left: Math.min(Math.max(anchor.right - fitted, EDGE), vw - fitted - EDGE),
    width: fitted,
    maxHeight: Math.floor(Math.min(vh * FLYOUT_SHARE, vh - EDGE - offset)),
    offset,
  };
}

/** 트리거 위(공간이 모자라면 아래)에 놓는다 - 아래에 다른 창이 뜨는 자리의 툴팁용 */
export function placeAbove(anchor: DOMRect, floating: { width: number; height: number }, align: "start" | "end" | "center"): FloatingPos {
  const below = placeBelow(anchor, floating, align);
  const top = anchor.top - GAP - floating.height;
  return { top: top >= EDGE ? top : below.top, left: below.left };
}

/**
 * 트리거 옆에 놓는다 - 목록 항목의 설명이 다른 항목을 덮지 않게. 세로는 트리거 맞춤.
 * prefer가 고른 쪽(기본 오른쪽)에 자리가 모자라고 반대쪽에 자리가 있으면 반대쪽에. 화면 오른쪽 끝에 선 레일의 툴팁은 left(안쪽)로 연다
 */
export function placeBeside(anchor: DOMRect, floating: { width: number; height: number }, prefer: "right" | "left" = "right"): FloatingPos {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const right = anchor.right + GAP;
  const leftSide = anchor.left - GAP - floating.width;
  const fitsRight = right + floating.width <= vw - EDGE;
  const fitsLeft = leftSide >= EDGE;
  let left = prefer === "left" ? (fitsLeft || !fitsRight ? leftSide : right) : fitsRight || !fitsLeft ? right : leftSide;
  left = Math.min(Math.max(left, EDGE), vw - floating.width - EDGE);
  const top = Math.min(Math.max(anchor.top + (anchor.height - floating.height) / 2, EDGE), vh - floating.height - EDGE);
  return { top, left };
}

// Esc는 가장 위 층만 닫는다 - 열린 순서대로 쌓아 둔다
const escStack: symbol[] = [];

export function pushEscLayer(): symbol {
  const id = Symbol("layer");
  escStack.push(id);
  return id;
}

export function popEscLayer(id: symbol): void {
  const index = escStack.indexOf(id);
  if (index >= 0) escStack.splice(index, 1);
}

export function isTopEscLayer(id: symbol): boolean {
  return escStack[escStack.length - 1] === id;
}
