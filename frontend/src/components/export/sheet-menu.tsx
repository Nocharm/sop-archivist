// 결과 표의 오른쪽 단추 메뉴(사용자 요청 2026-12-30) - 누르고 끄는 것은 표 옮기기라, 가는 일은 여기에 모은다: 그 행의 As-is · To-be를 Assign에서 보기, 같은 To-be 문서로 간 다른 행으로 가기.
// 결과 표 · Match · 문단 탭이 같은 것을 쓴다(useSheetMenu). 여닫는 상태를 표 밖에 둔다 - 여닫을 때마다 500행을 다시 그리지 않게. 갈 곳은 표마다 센다(lib/sheet-nav.ts · lib/match-model.ts).
"use client";

import { useImperativeHandle, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from "react";

import { holdPointer, markPointer, showRow } from "@/components/export/sheet-pointer";
import { Menu, MenuRadio } from "@/components/ui/menu";
import { useI18n } from "@/lib/i18n";
import type { SheetNav, SheetPlace, SheetSpot } from "@/lib/sheet-nav";

export interface SheetGo {
  onAsis: (paragraphId: number) => void;
  onTobe: (paragraphId: number) => void;
  /** 메뉴를 연다 - 바닥 시트를 열어 둔다 */
  onEnter?: () => void;
}

interface SheetMenuWiring {
  node: ReactNode;
  /** <table>에 펴 넣는다 - 짚은 행 · 열 표시와 오른쪽 단추 */
  tableProps: {
    onPointerOver: (event: PointerEvent<HTMLTableElement>) => void;
    onPointerLeave: (event: PointerEvent<HTMLTableElement>) => void;
    onContextMenu: (event: MouseEvent<HTMLTableElement>) => void;
  };
}

/** 표에 짚은 자리 표시와 이동 메뉴를 단다 - go가 없으면 표시만 하고 브라우저의 메뉴를 그대로 둔다 */
export function useSheetMenu({ go, readNav, testId }: { go: SheetGo | undefined; readNav: (spot: SheetSpot) => SheetNav | null; testId: string }): SheetMenuWiring {
  const menu = useRef<SheetMenuHandle>(null);
  return {
    node: go === undefined ? null : <SheetMenu ref={menu} readNav={readNav} go={go} testId={testId} />,
    tableProps: {
      onPointerOver: (event) => markPointer(event.currentTarget, event.target),
      onPointerLeave: (event) => markPointer(event.currentTarget, null),
      onContextMenu: (event) => {
        // 글을 긁어 두었거나 입력 칸이면 브라우저의 메뉴(복사 · 붙여 넣기)를 쓴다
        if (!(event.target instanceof Element) || event.target.closest("textarea, input") !== null || window.getSelection()?.isCollapsed === false) return;
        if (menu.current?.open(event.currentTarget, event.target, event.clientX, event.clientY) === true) event.preventDefault();
      },
    },
  };
}

interface SheetMenuHandle {
  /** 열었으면 true - 갈 곳이 없으면 브라우저의 메뉴를 그대로 둔다 */
  open: (table: HTMLTableElement, target: Element, x: number, y: number) => boolean;
}

interface Opened {
  nav: SheetNav;
  table: HTMLTableElement;
  x: number;
  y: number;
  /** 같은 자리에서 다시 열어도 새 메뉴 */
  key: number;
}

function SheetMenu({ ref, readNav, go, testId }: { ref: Ref<SheetMenuHandle>; readNav: (spot: SheetSpot) => SheetNav | null; go: SheetGo; testId: string }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState<Opened | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);

  useImperativeHandle(ref, () => ({
    open(table, target, x, y) {
      const cell = target.closest<HTMLElement>("td[data-c]");
      const row = cell?.closest<HTMLElement>("tr[data-r]");
      if (cell == null || row == null) return false;
      const nav = readNav({ row: Number(row.dataset.r), line: Number(row.dataset.line ?? 0), column: Number(cell.dataset.c) });
      if (nav === null) return false;
      go.onEnter?.();
      holdPointer(table, false);
      markPointer(table, cell);
      holdPointer(table, true);
      setOpened((prev) => ({ nav, table, x, y, key: (prev?.key ?? 0) + 1 }));
      return true;
    },
  }));

  if (opened === null) return null;
  const { nav, table } = opened;

  function close(run?: () => void) {
    holdPointer(table, false);
    markPointer(table, null);
    table.parentElement?.focus({ preventScroll: true });
    setOpened(null);
    run?.();
  }

  const renderPlace = (side: "asis" | "tobe", place: SheetPlace, onGo: (id: number) => void) => (
    <button key={`${side}-${place.paragraphId}`} type="button" role="menuitem" className="menu-item sv-menu-place" data-testid={`${testId}-menu-${side}-${place.paragraphId}`} onClick={() => close(() => onGo(place.paragraphId))}>
      <small>{t(`documents.side.${side}`)}</small>
      <b>{place.doc}</b>
      <span>{place.step}</span>
    </button>
  );
  return (
    <>
      <span ref={anchor} className="sv-menu-at" style={{ left: opened.x, top: opened.y }} aria-hidden />
      <Menu key={opened.key} anchorRef={anchor} onClose={() => close()} testId={`${testId}-menu`} label={t("export.menu.label")}>
        <div className="menu-label">{t("export.menu.assign")}</div>
        {nav.asis.map((place) => renderPlace("asis", place, go.onAsis))}
        {nav.tobe.map((place) => renderPlace("tobe", place, go.onTobe))}
        {nav.doc !== null && (
          <>
            <div className="menu-sep" />
            <div className="menu-label">{t("export.menu.rows", { doc: nav.doc.docNo, n: nav.doc.rows.length })}</div>
            <div className="sv-menu-rows">
              {nav.doc.rows.map((row) => (
                <MenuRadio key={row.index} checked={row.isHere} testId={`${testId}-menu-row-${row.index}`} onSelect={() => close(() => showRow(table, row.index))}>
                  <b>{row.step || "-"}</b>
                  <span>{row.text}</span>
                  <small>{row.doc}</small>
                </MenuRadio>
              ))}
            </div>
          </>
        )}
      </Menu>
    </>
  );
}
