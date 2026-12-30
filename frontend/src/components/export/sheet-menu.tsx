// 결과 표의 오른쪽 단추 메뉴(사용자 요청 2026-12-30) - 누르고 끄는 것은 표 옮기기라, 가는 일은 여기에 모은다: 그 행의 As-is · To-be를 Assign에서 보기, 같은 To-be 문서로 간 다른 행으로 가기.
// 행 목록은 문서마다 옆으로 펼치는 하위 메뉴이고, 갈 곳이 없는 자리는 빼지 않고 꺼 둔다 - 어느 행에서 열어도 메뉴의 꼴이 같다(사용자 결정 2026-12-30).
// 결과 표 · Match · 문단 탭이 같은 것을 쓴다(useSheetMenu). 여닫는 상태를 표 밖에 둔다 - 여닫을 때마다 500행을 다시 그리지 않게. 갈 곳은 표마다 센다(lib/sheet-nav.ts · lib/match-model.ts).
"use client";

import { ChevronRight } from "lucide-react";
import { useImperativeHandle, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from "react";

import { holdPointer, markPointer, showRow } from "@/components/export/sheet-pointer";
import { Menu, MenuRadio } from "@/components/ui/menu";
import { pickFlyoutSide } from "@/lib/flyout";
import { useI18n } from "@/lib/i18n";
import type { SheetNav, SheetNavDoc, SheetPlace, SheetSpot } from "@/lib/sheet-nav";

const FLYOUT_WIDTH = 392; // px - sheet.css .sv-menu-fly의 폭과 같은 값
const FLYOUT_HEIGHT = 250; // px - 하위 메뉴의 가장 긴 높이(.sv-menu-rows 232 + 여백). 아래에 이만큼 없으면 위로 자란다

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
  const [fly, setFly] = useState<Fly | null>(null);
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
      setFly(null);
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
    setFly(null);
    setOpened(null);
    run?.();
  }

  const renderPlaces = (side: "asis" | "tobe", places: readonly SheetPlace[], onGo: (id: number) => void) => places.length === 0 ? (
    <button type="button" role="menuitem" disabled className="menu-item sv-menu-place" data-testid={`${testId}-menu-${side}-none`}>
      <small>{t(`documents.side.${side}`)}</small>
      <span>-</span>
    </button>
  ) : places.map((place) => (
    <button key={`${side}-${place.paragraphId}`} type="button" role="menuitem" className="menu-item sv-menu-place" data-testid={`${testId}-menu-${side}-${place.paragraphId}`} onClick={() => close(() => onGo(place.paragraphId))}>
      <small>{t(`documents.side.${side}`)}</small>
      <b>{place.doc}</b>
      <span>{place.step}</span>
    </button>
  ));
  return (
    <>
      <span ref={anchor} className="sv-menu-at" style={{ left: opened.x, top: opened.y }} aria-hidden />
      <Menu key={opened.key} anchorRef={anchor} onClose={() => close()} testId={`${testId}-menu`} label={t("export.menu.label")} scroll={nav.docs === null}>
        <div className="menu-label">{t("export.menu.assign")}</div>
        <div className={nav.docs === null ? undefined : "sv-menu-places"}>
          {renderPlaces("asis", nav.asis, go.onAsis)}
          {renderPlaces("tobe", nav.tobe, go.onTobe)}
        </div>
        {nav.docs !== null && <div className="menu-sep" />}
        {nav.docs?.length === 0 && (
          <button type="button" role="menuitem" disabled className="menu-item" data-testid={`${testId}-menu-doc-none`}>
            {t("export.menu.rowsNone")}
            <ChevronRight size={14} strokeWidth={1.5} className="ml-auto" aria-hidden />
          </button>
        )}
        {nav.docs?.map((doc) => (
          <DocRows key={doc.documentId} doc={doc} fly={fly?.documentId === doc.documentId ? fly : null} onFly={setFly} onGo={(index) => close(() => showRow(table, index))} testId={testId} />
        ))}
      </Menu>
    </>
  );
}

interface Fly {
  documentId: number;
  side: "right" | "left";
  /** 아래에 자리가 없어 위로 자란다 - 바닥 시트의 표는 화면 아래 끝에 있다 */
  isRising: boolean;
}

/** 한 To-be 문서로 간 행들 - 올리거나 → · Enter로 옆에 펼친다. 이 행뿐이면 꺼 둔다 */
function DocRows({ doc, fly, onFly, onGo, testId }: { doc: SheetNavDoc; fly: Fly | null; onFly: (fly: Fly | null) => void; onGo: (index: number) => void; testId: string }) {
  const { t } = useI18n();
  const item = useRef<HTMLButtonElement>(null);
  // 글쇠로 열었으면 목록이 그려지는 순간 첫 줄로 포커스(그리기 전에는 줄이 없다)
  const focusOnOpen = useRef(false);
  const label = t("export.menu.rows", { doc: doc.docNo, n: doc.rows.length });
  const isAlone = doc.rows.length < 2;

  function openFly(focusFirst: boolean) {
    const at = item.current?.getBoundingClientRect();
    if (at === undefined || isAlone) return;
    focusOnOpen.current = focusFirst;
    onFly({ documentId: doc.documentId, side: pickFlyoutSide(at, FLYOUT_WIDTH, window.innerWidth), isRising: at.top + FLYOUT_HEIGHT > window.innerHeight });
  }

  function handleItemKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowRight" && event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    openFly(true);
  }

  // 하위 메뉴 안의 Esc · ←는 하위 메뉴만 닫고 항목으로 돌아간다
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (fly === null || (event.key !== "Escape" && event.key !== "ArrowLeft")) return;
    event.preventDefault();
    event.stopPropagation();
    onFly(null);
    item.current?.focus();
  }

  return (
    <div className="relative" onMouseEnter={() => openFly(false)} onMouseLeave={() => onFly(null)} onKeyDown={handleKeyDown}>
      <button
        ref={item}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={fly !== null}
        disabled={isAlone}
        className="menu-item"
        data-testid={`${testId}-menu-doc-${doc.documentId}`}
        data-flyout-open={fly !== null ? "" : undefined}
        onClick={() => openFly(false)}
        onKeyDown={handleItemKeyDown}
      >
        {label}
        <ChevronRight size={14} strokeWidth={1.5} className="ml-auto" aria-hidden />
      </button>
      {fly !== null && (
        <div
          ref={(element) => {
            if (element === null || !focusOnOpen.current) return;
            focusOnOpen.current = false;
            element.querySelector<HTMLElement>("[role=menuitemradio]")?.focus();
          }}
          className="menu flyout sv-menu-fly"
          data-side={fly.side}
          data-rising={fly.isRising ? "" : undefined}
          role="menu"
          aria-label={label}
          data-testid={`${testId}-menu-doc-${doc.documentId}-list`}
        >
          <div className="sv-menu-rows">
            {doc.rows.map((row) => (
              <MenuRadio key={row.index} checked={row.isHere} testId={`${testId}-menu-row-${row.index}`} onSelect={() => onGo(row.index)}>
                <b>{row.step || "-"}</b>
                <span>{row.text}</span>
                <small>{row.doc}</small>
              </MenuRadio>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
