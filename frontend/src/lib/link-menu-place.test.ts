import { describe, expect, it } from "vitest";

import { MENU_EDGE, MENU_GAP, placeCellMenu, placeLinkMenu } from "./link-menu-place";

const MENU = { width: 180, height: 70 };
const VIEW = { width: 1000, height: 700 };
const row = (top: number, bottom: number, left = 100) => ({ top, bottom, left });

describe("placeLinkMenu", () => {
  it("줄 상자 아래(bottom + 간격)에 놓고 가로는 누른 x를 따른다", () => {
    expect(placeLinkMenu(row(200, 260), 300, MENU, VIEW)).toEqual({ top: 270, left: 284 });
  });

  it("아래가 모자라면 줄 상자 위로 뒤집는다(top - 간격 - 메뉴 높이)", () => {
    expect(placeLinkMenu(row(600, 660), 300, MENU, VIEW)).toEqual({ top: 520, left: 284 });
  });

  it("좌우 끝은 가장자리 간격만큼 안으로 맞춘다", () => {
    expect(placeLinkMenu(row(200, 260), 4, MENU, VIEW).left).toBe(8);
    expect(placeLinkMenu(row(200, 260), 990, MENU, VIEW).left).toBe(1000 - 180 - 8);
  });

  it("누른 x가 없으면 줄 왼쪽에서 들여 놓는다", () => {
    expect(placeLinkMenu(row(200, 260), null, MENU, VIEW).left).toBe(124);
  });

  it("줄이 화면보다 높아 위·아래 모두 안 맞으면 누른 y 근처에 놓고 화면 안으로 맞춘다", () => {
    const view = { width: 1000, height: 900 };
    const menu = { width: 180, height: 110 };
    expect(placeLinkMenu(row(-200, 1000), 300, menu, view, 400).top).toBe(410);
    expect(placeLinkMenu(row(-200, 1000), 300, menu, view, 890).top).toBe(782);
    expect(placeLinkMenu(row(-200, 1000), 300, menu, view, -50).top).toBe(8);
  });

  it("누른 y가 없어도 메뉴는 화면 밖으로 나가지 않는다", () => {
    const view = { width: 1000, height: 900 };
    const menu = { width: 180, height: 110 };
    for (const r of [row(-200, 1000), row(40, 1300), row(-900, -100)]) {
      const { top } = placeLinkMenu(r, null, menu, view);
      expect(top).toBeGreaterThanOrEqual(8);
      expect(top + menu.height).toBeLessThanOrEqual(view.height - 8);
    }
  });

  it("위·아래 모두 안 맞고 옆이 비어 있으면 줄 옆(오른쪽)에 놓아 줄을 덮지 않는다", () => {
    const tall = { width: 260, height: 571 };
    const view = { width: 1000, height: 720 };
    expect(placeLinkMenu({ top: 163, bottom: 222, left: 135, right: 500 }, 300, tall, view)).toEqual({ top: 141, left: 510 });
  });

  it("오른쪽이 모자라면 왼쪽에, 양옆도 없으면 누른 y 근처에 겹쳐 선다", () => {
    const tall = { width: 260, height: 571 };
    const view = { width: 1000, height: 720 };
    expect(placeLinkMenu({ top: 163, bottom: 222, left: 400, right: 900 }, 300, tall, view)).toEqual({ top: 141, left: 130 });
    expect(placeLinkMenu({ top: 163, bottom: 222, left: 100, right: 950 }, 300, tall, view, 180).top).toBe(141);
  });
});


describe("placeCellMenu", () => {
  const TALL = { width: 215, height: 320 };
  const SCREEN = { width: 1120, height: 720 };
  // 2026-12-03 검토 장면: New 표(258-425) R2C1 칸(365-415) - 아래도 위도 모자라 칸 위로 뒤집혀 1행과 칸 머리를 덮었다
  const table = { top: 258, bottom: 425, left: 507, right: 806 };
  const cell = { top: 365, bottom: 415, left: 525, right: 637 };

  it("puts the menu right of the whole table at the cell's top, so no row of that table is covered", () => {
    const pos = placeCellMenu(cell, table, 600, TALL, SCREEN, 390);
    expect(pos).toEqual({ top: 365, left: 806 + MENU_GAP });
    expect(pos.left >= table.right).toBe(true);
  });

  it("goes left of the table when the right side has no room", () => {
    const wide = { ...table, left: 600, right: 1000 };
    expect(placeCellMenu(cell, wide, null, TALL, SCREEN).left).toBe(600 - MENU_GAP - TALL.width);
  });

  it("keeps the menu inside the screen when the cell is near the bottom", () => {
    const low = { ...cell, top: 600, bottom: 650 };
    expect(placeCellMenu(low, table, null, TALL, SCREEN).top).toBe(SCREEN.height - MENU_EDGE - TALL.height);
  });

  it("falls back to above or below the whole table when neither side fits", () => {
    const full = { top: 100, bottom: 200, left: 10, right: 1110 };
    expect(placeCellMenu(cell, full, null, MENU, SCREEN).top).toBe(200 + MENU_GAP);
  });
});
