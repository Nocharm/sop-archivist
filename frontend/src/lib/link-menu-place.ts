// Assign 그 자리 메뉴의 자리 계산 - 세로는 누른 좌표가 아니라 줄 상자 기준이라 메뉴가 잇고 있는 줄의 글을 덮지 않는다.

export const MENU_EDGE = 8; // 화면 가장자리와 띄울 최소 간격(px)
export const MENU_GAP = 10; // 줄 상자와 메뉴 사이(px)
const NAV_INDENT = 24; // 이동해 온 조각에서 메뉴를 들여 놓는 폭(px) - 조각 앞 KO/EN 태그를 가리지 않게
const CLICK_LEAD = 16; // 누른 x보다 메뉴를 왼쪽으로 당기는 폭(px)

interface RowBox {
  top: number;
  bottom: number;
  left: number;
  /** 줄 상자의 오른쪽 - 있으면 위·아래 모두 안 맞을 때 줄 옆(오른쪽, 아니면 왼쪽)에 놓아 줄을 덮지 않는다 */
  right?: number;
}

/** 줄 아래에 놓고, 아래가 모자라면 줄 위로 뒤집는다. 위·아래 모두 안 맞는 아주 높은 줄은 누른 y(없으면 줄 위쪽) 근처에 놓고 화면 안으로 맞춘다. 가로는 누른 x(없으면 줄 왼쪽 + 들여쓰기)를 화면 안으로 맞춘다 */
export function placeLinkMenu(
  row: RowBox,
  clickX: number | null,
  menu: { width: number; height: number },
  viewport: { width: number; height: number },
  clickY: number | null = null,
): { top: number; left: number } {
  const x = clickX !== null ? clickX - CLICK_LEAD : row.left + NAV_INDENT;
  let left = Math.min(Math.max(x, MENU_EDGE), viewport.width - menu.width - MENU_EDGE);
  let top = row.bottom + MENU_GAP;
  if (top + menu.height > viewport.height - MENU_EDGE) {
    top = row.top - MENU_GAP - menu.height;
    if (top < MENU_EDGE && row.right !== undefined) {
      const rightFits = row.right + MENU_GAP + menu.width <= viewport.width - MENU_EDGE;
      const leftFits = row.left - MENU_GAP - menu.width >= MENU_EDGE;
      if (rightFits || leftFits) {
        left = rightFits ? row.right + MENU_GAP : row.left - MENU_GAP - menu.width;
        top = Math.min(Math.max(row.top, MENU_EDGE), Math.max(MENU_EDGE, viewport.height - MENU_EDGE - menu.height));
        return { top, left };
      }
    }
    if (top < MENU_EDGE) {
      const maxTop = viewport.height - MENU_EDGE - menu.height;
      top = Math.min(Math.max((clickY ?? row.top) + MENU_GAP, MENU_EDGE), maxTop);
    }
  }
  return { top: Math.min(Math.max(top, MENU_EDGE), Math.max(MENU_EDGE, viewport.height - MENU_EDGE - menu.height)), left };
}

/**
 * 표 칸의 메뉴 - 칸 상자 위 · 아래에 두면 같은 표의 다른 행과 칸 머리("0 of 4 cells linked", 칸 머리 탭)를 덮었다(2026-12-03 검토).
 * 표 상자 오른쪽(모자라면 왼쪽)에 칸의 위끝 높이로 붙인다. 양옆 모두 모자라면 표 상자 전체를 줄 상자로 보고 아래 · 위(placeLinkMenu)
 */
export function placeCellMenu(
  cell: RowBox,
  table: Required<RowBox>,
  clickX: number | null,
  menu: { width: number; height: number },
  viewport: { width: number; height: number },
  clickY: number | null = null,
): { top: number; left: number } {
  const rightFits = table.right + MENU_GAP + menu.width <= viewport.width - MENU_EDGE;
  const leftFits = table.left - MENU_GAP - menu.width >= MENU_EDGE;
  if (!rightFits && !leftFits) return placeLinkMenu(table, clickX, menu, viewport, clickY);
  const left = rightFits ? table.right + MENU_GAP : table.left - MENU_GAP - menu.width;
  const top = Math.min(Math.max(cell.top, MENU_EDGE), Math.max(MENU_EDGE, viewport.height - MENU_EDGE - menu.height));
  return { top, left };
}
