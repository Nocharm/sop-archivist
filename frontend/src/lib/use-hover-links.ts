// 호버 연결(D24, 시안 3-8)의 이벤트 - 배정 화면 하나에 듣는 곳 하나(위임)로, 마우스가 0.12초 머문(또는 키보드 초점이 간) `data-hv` 요소를 짚은 것으로 삼는다.
// 무엇을 칠할지는 lib/hover-links.ts(순수), 판마다는 짚힌 id 집합만 받아 줄(memo)의 data-linked 하나를 바꾼다 - 긴 문서에서도 짚힌 줄만 다시 그린다.
// 원본 종이(그림자 뿌리 안)의 문단도 composedPath로 같은 길을 탄다. 화면 밖으로 간 짚힌 줄은 굴리지 않고 판 가장자리에 수만(useHoverEdge).
"use client";

import { useEffect, useMemo, useState } from "react";

import type { ParagraphState } from "@/lib/api-assign";
import { hasKeyboardFocus } from "@/lib/assign-keys";
import {
  buildFromKeys,
  buildHoverIndex,
  countOffscreen,
  isSameHoverSource,
  parseHoverSource,
  planHoverLinks,
  resolveLinkedAnchors,
  type HoverLinks,
  type HoverPane,
  type HoverSource,
} from "@/lib/hover-links";
import type { Band, TobeShown } from "@/lib/link-lines";
import type { ParagraphIndex, ParagraphInfo } from "@/lib/paragraph-model";
import { useLatestCallback } from "@/lib/use-latest-callback";
import { HOVER_DWELL_MS } from "@/lib/use-link-lines";
import { PART_ATTR } from "@/lib/original-target";

/** 이벤트 길(그림자 뿌리 안까지)에서 가장 안쪽의 data-hv와 그것을 품은 판(data-hv-pane) - 판 밖이거나 짚을 것이 없으면 null.
 * 가장 안쪽이 To-be 문단(`n:` - 보낸 곳 칩)이면 그것을 품은 As-is 문단 줄(`g:`)도 함께 읽는다 - 칩 위에서도 선 띠의 회색 점선은 그 문단 것이다(U3 그대로) */
function readHoverTarget(path: readonly EventTarget[]): HoverSource | null {
  let raw: string | undefined;
  let around: string | undefined;
  for (const item of path) {
    if (!(item instanceof HTMLElement)) continue;
    const hv = item.dataset.hv;
    if (hv !== undefined) {
      if (raw === undefined) raw = hv;
      else if (around === undefined && hv.startsWith("g:")) around = hv;
    }
    if (item.dataset.hvPane === undefined) continue;
    const source = parseHoverSource(item.dataset.hvPane, raw);
    if (source === null || source.kind !== "n" || around === undefined) return source;
    const paragraph = Number(around.slice(2));
    return Number.isInteger(paragraph) ? { ...source, paragraph } : source;
  }
  return null;
}

/** 원본 종이 판 - As-is(paper) · To-be(tobepaper). 두 판의 누르기가 같은 길을 탄다 */
export type PaperPane = "paper" | "tobepaper";

function isPaperPane(pane: HoverPane): pane is PaperPane {
  return pane === "paper" || pane === "tobepaper";
}

/** 글자를 끌어 고른 뒤의 누르기인가 - 그때는 커서를 옮기지 않는다(원본 종이는 그림자 뿌리 안이라 그 뿌리의 고름도 본다) */
function hasTextSelection(path: readonly EventTarget[]): boolean {
  const first = path[0];
  const root = first instanceof Node ? first.getRootNode() : null;
  const shadowSelection = root instanceof ShadowRoot && "getSelection" in root && typeof root.getSelection === "function" ? (root.getSelection as () => Selection | null)() : null;
  return [shadowSelection, window.getSelection()].some((selection) => selection !== null && selection.rangeCount > 0 && !selection.isCollapsed);
}

/**
 * 짚은 것 - 마우스가 data-hv 요소에 HOVER_DWELL_MS 머물거나 키보드 초점이 가면(마우스가 먼저), 떠나면 같은 시간 뒤에 null.
 * 원본 종이의 문단(`l:`)을 누르면 onPaperPick(판, 그 줄 id) - As-is 종이면 커서가 그 As-is 문단으로(hv6), To-be 종이면 To-be Tree의 그 문단으로
 */
export function useHoverSource(root: HTMLElement | null, onPaperPick?: (pane: PaperPane, lineId: number) => void): HoverSource | null {
  const [source, setSource] = useState<HoverSource | null>(null);
  const pickPaper = useLatestCallback((pane: PaperPane, lineId: number) => onPaperPick?.(pane, lineId));
  useEffect(() => {
    if (root === null) return;
    let timer: number | null = null;
    let pointed: HoverSource | null = null;
    let focused: HoverSource | null = null;
    // 키보드 초점이 간 요소 - 그 요소가 지워지면(보낸 뒤 사라진 카드) focusout이 오지 않으니 바뀐 DOM에서 직접 확인한다
    let focusedEl: Element | null = null;
    let pending: HoverSource | null = null;
    const lost = new MutationObserver(() => {
      if (focusedEl !== null && focusedEl.isConnected && document.activeElement === focusedEl) return;
      dropFocus();
      settle();
    });
    const dropFocus = () => {
      focused = null;
      focusedEl = null;
      lost.disconnect();
    };
    const settle = () => {
      const next = pointed ?? focused;
      // 같은 줄 안에서 칸 · 칩 사이를 움직이면 재던 시간을 다시 시작하지 않는다
      if (isSameHoverSource(next, pending)) return;
      pending = next;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        setSource((prev) => (isSameHoverSource(prev, next) ? prev : next));
      }, HOVER_DWELL_MS);
    };
    const read = (event: Event) => readHoverTarget(event.composedPath());
    const over = (event: MouseEvent) => {
      pointed = read(event);
      settle();
    };
    const leave = () => {
      pointed = null;
      settle();
    };
    // 마우스로 누른 단추의 초점은 짚기가 아니다 - 키보드로 간 초점(:focus-visible)만
    const focusIn = (event: FocusEvent) => {
      dropFocus();
      const target = event.target;
      focused = target instanceof Element && hasKeyboardFocus(target) ? read(event) : null;
      if (focused !== null && target instanceof Element) {
        focusedEl = target;
        lost.observe(root, { childList: true, subtree: true });
      }
      settle();
    };
    const focusOut = () => {
      dropFocus();
      settle();
    };
    const click = (event: MouseEvent) => {
      const path = event.composedPath();
      const found = readHoverTarget(path);
      // 종이 안 단추(도형 그림 실패 상자의 원본 받기)는 문단 고르기가 아니다
      const isButton = path.some((node) => node instanceof Element && node.localName === "button");
      if (found !== null && isPaperPane(found.pane) && found.kind === "l" && !isButton && !hasTextSelection(path)) pickPaper(found.pane, found.ids[0]);
    };
    root.addEventListener("mouseover", over);
    root.addEventListener("mouseleave", leave);
    root.addEventListener("focusin", focusIn);
    root.addEventListener("focusout", focusOut);
    root.addEventListener("click", click);
    return () => {
      root.removeEventListener("mouseover", over);
      root.removeEventListener("mouseleave", leave);
      root.removeEventListener("focusin", focusIn);
      root.removeEventListener("focusout", focusOut);
      root.removeEventListener("click", click);
      lost.disconnect();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [root, pickPaper]);
  return source;
}

export interface HoverLinksInput {
  /** 듣는 곳 - 배정 화면 판 전체(.asg-board) */
  root: HTMLElement | null;
  /** 서버가 푼 As-is 문단 상태(/mappings · 저장 응답) */
  states: ReadonlyMap<number, ParagraphState>;
  /** As-is 문단(문서 · 문단 차례 - listParagraphInfos) */
  asisInfos: readonly ParagraphInfo[];
  asisIndex: ParagraphIndex;
  tobeIndex: ParagraphIndex;
  /** 지금 그린 To-be 줄 - 짚을 To-be 문단이 그려진 줄로 옮긴다(선 끝과 같은 규칙) */
  tobeShown: TobeShown;
  /** 원본 종이의 문단을 눌렀다 - 그 As-is 문단과 누른 줄(숨은 줄인지는 화면이 서버 값으로 본다) */
  onPaperPick?: (paragraphId: number, lineId: number) => void;
  /** To-be 원본 종이의 문단을 눌렀다 - 그 To-be 문단과 누른 줄 */
  onTobePaperPick?: (paragraphId: number, lineId: number) => void;
}

export interface HoverLinksView {
  links: HoverLinks;
  /** To-be Tree에서 칠할 줄의 열쇠(n · g · d) */
  anchors: ReadonlySet<string>;
  /** To-be 문단 → 거기로 간 As-is 번호(받은 수 배지 툴팁, hv2) */
  fromKeys: ReadonlyMap<number, string>;
}

const NO_ANCHORS: ReadonlySet<string> = new Set();

/** 배정 화면의 호버 연결 - 짚은 것과 판마다 칠할 것. 값이 그대로면 같은 객체(짚힌 판만 다시 그린다) */
export function useHoverLinks({ root, states, asisInfos, asisIndex, tobeIndex, tobeShown, onPaperPick, onTobePaperPick }: HoverLinksInput): HoverLinksView {
  const index = useMemo(() => buildHoverIndex(states, asisInfos, tobeIndex), [states, asisInfos, tobeIndex]);
  const source = useHoverSource(root, (pane, lineId) => {
    const paragraphId = (pane === "paper" ? index.paragraphByLine : index.tobeParagraphByLine).get(lineId);
    if (paragraphId === undefined) return;
    if (pane === "paper") onPaperPick?.(paragraphId, lineId);
    else onTobePaperPick?.(paragraphId, lineId);
  });
  const links = useMemo(() => planHoverLinks(source, index), [source, index]);
  const anchors = useMemo(() => (links.targets.size === 0 ? NO_ANCHORS : resolveLinkedAnchors(links.targets, tobeIndex, tobeShown)), [links.targets, tobeIndex, tobeShown]);
  const fromKeys = useMemo(() => buildFromKeys(index, asisIndex), [index, asisIndex]);
  return { links, anchors, fromKeys };
}

export interface HoverEdgeState {
  up: number;
  down: number;
  /** 판(위치를 가진 부모) 기준 - 위 표시의 top, 아래 표시의 bottom(px) */
  top: number;
  bottom: number;
}

const NO_EDGE: HoverEdgeState = { up: 0, down: 0, top: 0, bottom: 0 };
const LINKED_SELECTOR = "[data-linked]";
const PAPER_HOST = ".ov-host";
const PAPER_LINKED = ".is-ov-linked";
const EDGE_GAP_PX = 6; // 판 가장자리에서 표시까지
const SHEET_HOST = ".asg-board"; // 바닥 시트가 붙는 자리 - 시트를 열면 여기 style에 --bsh-h가 선다(lib/use-bottom-sheet.ts useSheetInset)
const SHEET = ".bsh";

function isSameEdge(a: HoverEdgeState, b: HoverEdgeState): boolean {
  return a.up === b.up && a.down === b.down && a.top === b.top && a.bottom === b.bottom;
}

/** 굴리는 칸 안의 짚힌 요소 - 원본 종이(그림자 뿌리 안)의 칠한 문단까지 */
function listLinked(scroller: HTMLElement): Element[] {
  const found = [...scroller.querySelectorAll(LINKED_SELECTOR)];
  for (const host of scroller.querySelectorAll(PAPER_HOST)) if (host.shadowRoot !== null) found.push(...host.shadowRoot.querySelectorAll(PAPER_LINKED));
  return found;
}

/**
 * 판 가장자리 표시의 수와 자리 - anchor(판 안에 둔 표시 자리)의 부모가 판이고, 굴리는 칸은 그 안의 scrollerSelector.
 * links가 바뀌거나 굴리거나 크기가 바뀌거나 바닥 시트가 열리고 닫히고 높이가 바뀔 때 rAF 한 번에 짚힌 요소만 잰다.
 * 바닥 시트(.bsh - 배정 화면 전체 폭 바닥에 뜬다)가 덮은 아래는 보이는 띠에서 뺀다 - 시트 밑의 줄은 판 밖으로 세고, 아래 표시는 시트 위에 선다(시트 안의 판은 빼지 않는다)
 */
export function useHoverEdge(anchor: HTMLElement | null, scrollerSelector: string, links: ReadonlySet<unknown>, expected?: number): HoverEdgeState {
  const [edge, setEdge] = useState<HoverEdgeState>(NO_EDGE);
  const isActive = links.size > 0;
  useEffect(() => {
    const pane = anchor?.parentElement ?? null;
    if (pane === null || !isActive) {
      const frame = requestAnimationFrame(() => setEdge(NO_EDGE));
      return () => cancelAnimationFrame(frame);
    }
    let frame = 0;
    const board = pane.closest<HTMLElement>(SHEET_HOST);
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => schedule());
    let watchedSheet: Element | null = null;
    const measure = () => {
      frame = 0;
      const sheet = board?.querySelector(SHEET) ?? null;
      // 시트는 열 때 새로 붙는다 - 붙은 시트의 높이(끌기)를 듣는다
      if (sheet !== watchedSheet) {
        if (watchedSheet !== null) resize?.unobserve(watchedSheet);
        if (sheet !== null) resize?.observe(sheet);
        watchedSheet = sheet;
      }
      const scroller = pane.querySelector<HTMLElement>(scrollerSelector);
      if (scroller === null) {
        setEdge(NO_EDGE);
        return;
      }
      const paneBox = pane.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      const sheetTop = sheet === null || sheet.contains(scroller) ? Number.POSITIVE_INFINITY : sheet.getBoundingClientRect().top;
      const band: Band = { top: box.top, bottom: Math.max(box.top, Math.min(box.bottom, sheetTop)) };
      // 두 쪽에 나뉜 문단은 하나로 센다
      const bands = new Map<unknown, { top: number; bottom: number }>();
      for (const el of listLinked(scroller)) {
        const { top, bottom } = el.getBoundingClientRect();
        const key = el.getAttribute(PART_ATTR) ?? el;
        const known = bands.get(key);
        bands.set(key, { top: Math.min(top, known?.top ?? top), bottom: Math.max(bottom, known?.bottom ?? bottom) });
      }
      const rows = [...bands.values()];
      const { up, down } = countOffscreen(rows, band, Math.max(expected ?? rows.length, rows.length));
      const next: HoverEdgeState = { up, down, top: Math.round(box.top - paneBox.top + EDGE_GAP_PX), bottom: Math.round(paneBox.bottom - band.bottom + EDGE_GAP_PX) };
      setEdge((prev) => (isSameEdge(prev, next) ? prev : next));
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    schedule();
    // 굴리는 칸은 첫 재기에서 찾는다 - 굴림(capture: 칸이 판 안 어디든)과 크기, 시트의 열고 닫기(배정 화면의 --bsh-h · 시트가 붙고 떨어짐)를 듣는다
    pane.addEventListener("scroll", schedule, { capture: true, passive: true });
    resize?.observe(pane);
    const sheetChange = new MutationObserver(schedule);
    if (board !== null) sheetChange.observe(board, { attributes: true, attributeFilter: ["style"], childList: true });
    return () => {
      pane.removeEventListener("scroll", schedule, { capture: true });
      resize?.disconnect();
      sheetChange.disconnect();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [anchor, scrollerSelector, links, isActive, expected]);
  return edge;
}
