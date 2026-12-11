// New 탭의 화면 상태 - 갈래(남은 것 · 정한 것), 남은 것의 커서 · 체크, 정한 것에서 고른 카드. 목록과 띠는 lib/use-tobe-only.ts, 셈은 lib/tobe-only-model.ts.
// 싣거나 뺀 칸 · 정한 것에서 지운 행은 응답을 기다리지 않고 빠진다: 줄 선 명령의 것, 그리고 받아들여졌지만 새 목록이 아직 오지 않은 것. 거절되면 돌아오고, 남은 것의 칸은 다시 체크된다.
"use client";

import { useState } from "react";

import type { AddedItem, DroppedItem, RemainingItem, ToBeOnly } from "./api-tobe-only";
import type { AssignCommand } from "./assign-model";
import { checkRange, keepListCursor, listMarkTargets, listMarkedIds, listRemovedRows, pickCursorAfter, readListCursor, stepListCursor } from "./tobe-only-model";
import { useTobeOnly, type ToBeOnlyScan } from "./use-tobe-only";
import type { ScrollTarget } from "./use-scroll-into-view";

export type NewTabView = "remaining" | "decided";

const NO_IDS: ReadonlySet<number> = new Set();
const NO_ITEMS: readonly RemainingItem[] = [];
const NO_ADDED: readonly AddedItem[] = [];
const NO_DROPPED: readonly DroppedItem[] = [];
const NO_ORDER: readonly number[] = [];

interface Written {
  base: ToBeOnly | null;
  /** 싣거나 뺀 문단 */
  ids: ReadonlySet<number>;
  /** 지운 매핑 행 */
  rows: ReadonlySet<number>;
}

const NOTHING_WRITTEN: Written = { base: null, ids: NO_IDS, rows: NO_IDS };

interface NewTabInput {
  /** 처음 보일 갈래 - 주소 `?tab=decided`면 정한 것 */
  startView: NewTabView;
  bundleId: number;
  revision: number;
  isShown: boolean;
  undecided: number;
  /** 줄 선 명령들 - 싣기 · 빼기의 문단을 바로 뺀다 */
  unsettled: readonly AssignCommand[];
}

export interface NewTab {
  view: NewTabView;
  setView: (view: NewTabView) => void;
  scan: ToBeOnlyScan;
  /** 남은 것(방금 보낸 것을 뺀) · 정한 것 - 받지 않았으면 null */
  items: readonly RemainingItem[];
  nRemaining: number | null;
  nDecided: number | null;
  /** 남은 것의 목록이 보인다 - 이 탭의 글쇠가 듣는 때 */
  isListShown: boolean;
  cursor: number | null;
  checked: ReadonlySet<number>;
  /** "맞는 As-is"를 연 칸 - 그 칸이 목록에서 사라지면 닫힌다 */
  findFor: number | null;
  setFindFor: (paragraphId: number | null) => void;
  /** 지금 싣거나 뺄 문단 */
  targets: readonly number[];
  scrollTo: ScrollTarget | null;
  /** 칸을 눌렀다 - range면 닻부터 그 칸까지 체크한다 */
  pick: (paragraphId: number, range: boolean) => void;
  toggle: (paragraphId: number, range: boolean) => void;
  /** 글쇠로 옮긴다 - 옮긴 자리(없으면 null) */
  step: (delta: number) => number | null;
  /** 보낼 문단을 넘기고 커서를 다음 칸으로 - 새 커서를 함께 */
  take: () => { ids: number[]; cursor: number | null };
  /** 싣기 · 빼기가 받아들여졌다 · 거절됐다 */
  noteWritten: (command: AssignCommand) => void;
  noteRefused: (command: AssignCommand) => void;
  added: readonly AddedItem[];
  dropped: readonly DroppedItem[];
  /** 정한 것에서 고른 카드 - 사유가 함께 들어간다 */
  pickedCards: readonly number[];
  toggleCard: (cardId: number) => void;
}

export function getNewItemSelector(paragraphId: number): string {
  return `[data-testid="assign-new-item-${paragraphId}"]`;
}

export function useNewTab({ startView, bundleId, revision, isShown, undecided, unsettled }: NewTabInput): NewTab {
  const [view, setView] = useState<NewTabView>(startView);
  const [rawCursor, setCursor] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [rawChecked, setChecked] = useState<ReadonlySet<number>>(NO_IDS);
  const [rawCards, setCards] = useState<ReadonlySet<number>>(NO_IDS);
  const [rawFindFor, setFindFor] = useState<number | null>(null);
  const [scrollTo, setScrollTo] = useState<ScrollTarget | null>(null);
  // 받아들여졌지만 목록에 아직 남은 것 - base가 지금 목록일 때만 쓴다(새 목록이 오면 저절로 버려진다)
  const [rawWritten, setWritten] = useState<Written>(NOTHING_WRITTEN);
  const [lastOrder, setLastOrder] = useState<readonly number[]>(NO_ORDER);
  const scan = useTobeOnly(bundleId, revision, { isShown, isDecided: view === "decided", undecided });

  const written = rawWritten.base === scan.data ? rawWritten : NOTHING_WRITTEN;
  const gone = new Set([...unsettled.flatMap(listMarkedIds), ...written.ids]);
  const goneRows = new Set([...unsettled.flatMap(listRemovedRows), ...written.rows]);
  const remaining = scan.data?.remaining ?? NO_ITEMS;
  const items = gone.size === 0 ? remaining : remaining.filter((item) => !gone.has(item.paragraph_id));
  const order = items.map((item) => item.paragraph_id);
  const added = (scan.data?.added ?? NO_ADDED).filter((item) => !item.card.mapping_ids.some((id) => goneRows.has(id)));
  const dropped = (scan.data?.dropped ?? NO_DROPPED).filter((item) => !item.mapping_ids.some((id) => goneRows.has(id)));
  const isListShown = isShown && view === "remaining" && scan.phase === "ready" && items.length > 0;
  // 목록이 바뀌었다(내 저장 · 동료의 저장 · 숨김) - 커서는 가까운 칸으로, 사라진 칸의 체크는 버린다. 렌더 중 상태 맞추기
  if (order.length !== lastOrder.length || order.some((id, at) => id !== lastOrder[at])) {
    setLastOrder(order);
    const kept = keepListCursor(lastOrder, order, rawCursor);
    if (kept !== rawCursor) moveCursor(kept);
    if (rawChecked.size > 0) {
      const left = new Set(order);
      if ([...rawChecked].some((id) => !left.has(id))) setChecked(new Set([...rawChecked].filter((id) => left.has(id))));
    }
  }
  // 탭을 떠나거나 칸이 사라지면 닫는다 - 돌아와도 저절로 열리지 않게
  const findFor = rawFindFor !== null && isListShown && order.includes(rawFindFor) ? rawFindFor : null;
  if (findFor !== rawFindFor) setFindFor(findFor);
  const cursor = readListCursor(order, rawCursor);
  const targets = listMarkTargets(order, rawChecked, cursor);

  function moveCursor(paragraphId: number | null) {
    setCursor(paragraphId);
    setAnchor(paragraphId);
    if (paragraphId !== null) setScrollTo({ selector: getNewItemSelector(paragraphId), block: "nearest" });
  }

  function toggle(paragraphId: number, range: boolean) {
    if (range) setChecked(checkRange(order, rawChecked, anchor ?? cursor, paragraphId));
    else {
      const next = new Set(rawChecked);
      if (!next.delete(paragraphId)) next.add(paragraphId);
      setChecked(next);
    }
    setCursor(paragraphId);
    if (!range) setAnchor(paragraphId);
  }

  return {
    view,
    setView,
    scan,
    items,
    nRemaining: scan.phase === "ready" ? items.length : null,
    nDecided: scan.data === null ? null : added.length + dropped.length,
    isListShown,
    cursor,
    checked: rawChecked,
    findFor,
    setFindFor,
    targets,
    scrollTo,
    pick(paragraphId, range) {
      if (range) toggle(paragraphId, true);
      else moveCursor(paragraphId);
    },
    toggle,
    step(delta) {
      const next = stepListCursor(order, cursor, delta);
      moveCursor(next);
      return next;
    },
    take() {
      const next = pickCursorAfter(order, new Set(targets), cursor);
      setChecked(NO_IDS);
      moveCursor(next);
      return { ids: targets, cursor: next };
    },
    noteWritten(command) {
      const ids = listMarkedIds(command);
      const rows = listRemovedRows(command);
      if (ids.length + rows.length === 0) return;
      setWritten((prev) => {
        const held = prev.base === scan.data ? prev : NOTHING_WRITTEN;
        return { base: scan.data, ids: new Set([...held.ids, ...ids]), rows: new Set([...held.rows, ...rows]) };
      });
    },
    noteRefused(command) {
      const ids = listMarkedIds(command);
      if (ids.length > 0) setChecked((prev) => new Set([...prev, ...ids]));
    },
    added,
    dropped,
    pickedCards: added.flatMap((item) => (rawCards.has(item.card.id) ? [item.card.id] : [])),
    toggleCard(cardId) {
      setCards((prev) => {
        const next = new Set(prev);
        if (!next.delete(cardId)) next.add(cardId);
        return next;
      });
    },
  };
}
