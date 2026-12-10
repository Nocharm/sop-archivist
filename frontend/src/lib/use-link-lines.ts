// 선 띠의 이펙트 - 두 Tree가 굴러가거나 크기가 바뀌거나 줄이 붙고 빠질 때마다 rAF 한 번에 끝 줄만 잰 뒤(읽기) SVG를 다시 쓴다(쓰기). 펼치기 · 접기가 움직이는 동안은 프레임마다.
// 수천 줄의 As-is에서도 줄마다 재지 않는다 - 커서 · 호버 문단의 줄(자기 대상을 가진 내용 줄 포함 - P8)과 그 끝 줄(많아야 대여섯)만 읽는다. 무엇을 잇는지는 lib/link-lines.ts.
// 마우스를 올린 문단은 0.12초 머문 뒤에야 선을 긋고(시안 hover 120ms - 머묾은 호버 연결 lib/use-hover-links.ts가 함께 잰다), 커서를 옮기면 To-be Tree를 보낸 곳(없으면 Enter가 갈 곳 · 추천 1)으로 굴린다.
"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";

import {
  buildLinkPath,
  getAnchorKey,
  getLineAnchorKey,
  getAsisAnchorKey,
  isLinkFlowing,
  selectAsisAnchor,
  parseAnchorKey,
  placeLinkChips,
  planLinkPaint,
  planRowScroll,
  planTobeLinks,
  readLinkTone,
  selectTobeAnchor,
  selectTobeLine,
  type Band,
  type LinkEnd,
  type LinkPaint,
  type LinkTone,
  type TobeAnchor,
  type TobeLinkInput,
  type TobeLinkView,
  FOLLOW_START,
  stepFollow,
  type FollowState,
} from "@/lib/link-lines";
import { TREE_MOTION_EVENT } from "@/lib/use-tree-fold-motion";

/** 마우스를 올린 뒤 짚기(호버 연결 · 회색 점선)까지(ms) - 지나가는 마우스에 선 · 칠이 번쩍이지 않게. 시안 3-8 호버와 같은 값 */
export const HOVER_DWELL_MS = 120;
const SVG_NS = "http://www.w3.org/2000/svg";
const END_DOT_R = 2.5; // 끝 점 반지름(px) - 시안 circle r

export interface LinkBadges {
  up: number;
  down: number;
  /** 선 띠 기준 ↑ · ↓ 자리(px) */
  upY: number;
  downY: number;
  upKey: string | null;
  downKey: string | null;
  /** ↑ · ↓의 톤 - 선과 같은 규칙(planLinkPaint upTone · downTone) */
  upTone: LinkTone | null;
  downTone: LinkTone | null;
}

const NO_BADGES: LinkBadges = { up: 0, down: 0, upY: 0, downY: 0, upKey: null, downKey: null, upTone: null, downTone: null };

function isSameBadges(a: LinkBadges, b: LinkBadges): boolean {
  return a.up === b.up && a.down === b.down && a.upY === b.upY && a.downY === b.downY && a.upKey === b.upKey && a.downKey === b.downKey && a.upTone === b.upTone && a.downTone === b.downTone;
}

/** 커서 문단에 맞춘 To-be 보이기(planTobeLinks) - 받는 값이 그대로면 같은 것을 돌려준다(To-be Tree가 다시 그리지 않게) */
export function useTobeLinks({ cursorParagraphId, cursorKey, state, candidates, pickedTargetId, enterTargetId, enterLines, index, shown, isSearching, openParagraphs, enterTobeLines }: TobeLinkInput): TobeLinkView {
  return useMemo(
    () => planTobeLinks({ cursorParagraphId, cursorKey, state, candidates, pickedTargetId, enterTargetId, enterLines, index, shown, isSearching, openParagraphs, enterTobeLines }),
    [cursorParagraphId, cursorKey, state, candidates, pickedTargetId, enterTargetId, enterLines, index, shown, isSearching, openParagraphs, enterTobeLines],
  );
}

/** 선 띠 옆의 두 판(굴리는 칸) - Trees 틀 안에서 testid로 찾는다 */
export function findTreeBodies(gutter: HTMLElement | null): { asis: HTMLElement | null; tobe: HTMLElement | null } {
  const trees = gutter?.closest(".asg-trees") ?? null;
  return {
    asis: trees?.querySelector<HTMLElement>('[data-testid="assign-asis-list"]') ?? null,
    tobe: trees?.querySelector<HTMLElement>('[data-testid="assign-tobe-list"]') ?? null,
  };
}

const middleOf = (el: Element | null, top: number): number | null => {
  if (el === null) return null;
  const rect = el.getBoundingClientRect();
  return rect.top + rect.height / 2 - top;
};

function writePaths(svg: SVGSVGElement, paint: LinkPaint, width: number, height: number) {
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const nodes: SVGElement[] = [];
  for (const line of paint.lines) {
    // 톤 · 깊이는 CSS가 칠한다(styles/assign.css .asg-links) - 저장된 선은 실선, Enter 선(next)만 As-is → To-be로 흐르는 점선(data-flow), 하위 항목 끝(sub)은 다른 톤
    const tone = readLinkTone(line.kind);
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", buildLinkPath(line, width));
    path.setAttribute("class", `lnk-${line.kind}`);
    path.setAttribute("data-kind", line.kind);
    path.setAttribute("data-tone", tone);
    path.setAttribute("data-depth", line.depth);
    // 선이 실제로 나간 As-is 줄 · 닿은 To-be 줄(P8 - 문단 줄 g · 자기 대상을 가진 내용 줄 l)
    path.setAttribute("data-from", line.from);
    path.setAttribute("data-to", line.to);
    if (isLinkFlowing(line.kind)) path.setAttribute("data-flow", "");
    if (line.folded) path.setAttribute("data-folded", "");
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("cx", String(width - END_DOT_R));
    dot.setAttribute("cy", line.y2.toFixed(1));
    dot.setAttribute("r", String(END_DOT_R));
    dot.setAttribute("class", `lnk-${line.kind}`);
    dot.setAttribute("data-tone", tone);
    dot.setAttribute("data-depth", line.depth);
    nodes.push(path, dot);
  }
  svg.replaceChildren(...nodes);
}

/**
 * ends를 그린다(found - 찾는 동안 To-be에서 걸린 문단, 그 문단으로 가는 선만 - planLinkPaint) - 두 Tree의 굴림 · 크기 바뀜 · 줄 붙고 빠짐(펼침 · 접힘 · 문단 글 받음) · 2L/1L마다 rAF 한 번으로 모아 다시 잰다.
 * 화면 밖 끝의 수는 상태로 돌려준다(바뀔 때만 다시 그린다)
 */
export function useLinkLines(gutter: HTMLElement | null, svgRef: RefObject<SVGSVGElement | null>, ends: readonly LinkEnd[], found: ReadonlySet<number> | null = null): LinkBadges {
  const [badges, setBadges] = useState<LinkBadges>(NO_BADGES);
  const endsRef = useRef(ends);
  const foundRef = useRef(found);
  const frameRef = useRef<number | null>(null);
  // 펼치기 · 접기 움직임(lib/use-tree-fold-motion.ts)이 끝나는 때(performance.now 기준) - 그때까지는 프레임마다 다시 잰다
  const motionUntilRef = useRef(0);
  const paintRef = useRef<() => void>(() => {});
  // 끝 줄 요소 - 끝이 바뀌거나 줄이 붙고 빠질 때만 다시 찾고, 굴리는 프레임에서는 찾아 둔 요소만 잰다(속성 선택자를 프레임마다 돌리지 않는다)
  const rowsRef = useRef<{ stale: boolean; origins: Map<string, Element | null>; ends: Map<string, Element | null> }>({ stale: true, origins: new Map(), ends: new Map() });

  useEffect(() => {
    if (gutter === null) return;
    const { asis, tobe } = findTreeBodies(gutter);
    const paint = () => {
      frameRef.current = null;
      const svg = svgRef.current;
      if (svg === null || asis === null || tobe === null) return;
      // 읽기 - 끝 줄과 판의 자리만
      const box = gutter.getBoundingClientRect();
      const asisBox = asis.getBoundingClientRect();
      const tobeBox = tobe.getBoundingClientRect();
      const list = endsRef.current;
      const found = rowsRef.current;
      if (found.stale) {
        found.origins = new Map();
        found.ends = new Map();
        for (const end of list) {
          // 줄에서 나가는 끝은 그 문단 줄도 - 줄이 그려지지 않았으면 문단 줄에서 나간다(planLinkPaint)
          for (const origin of end.origin.kind === "line" ? [end.origin, { kind: "paragraph" as const, id: end.paragraphId }] : [end.origin]) {
            const originKey = getAsisAnchorKey(origin);
            if (!found.origins.has(originKey)) found.origins.set(originKey, asis.querySelector(selectAsisAnchor(origin)));
          }
          const key = getAnchorKey(end.anchor);
          if (!found.ends.has(key)) found.ends.set(key, tobe.querySelector(selectTobeAnchor(end.anchor)));
          // 줄 대상은 그 To-be 줄 행도 - 그려지지 않았으면 planLinkPaint가 문단 줄로 옮긴다
          if (end.tobeLine !== undefined) {
            const lineKey = getLineAnchorKey(end.tobeLine);
            if (!found.ends.has(lineKey)) found.ends.set(lineKey, tobe.querySelector(selectTobeLine(end.tobeLine)));
          }
        }
        found.stale = false;
      }
      const origins = new Map<string, number | null>();
      const at = new Map<string, number | null>();
      for (const [originKey, el] of found.origins) origins.set(originKey, middleOf(el?.isConnected ? el : null, box.top));
      for (const [key, el] of found.ends) at.set(key, middleOf(el?.isConnected ? el : null, box.top));
      const tobeBand: Band = { top: tobeBox.top - box.top, bottom: tobeBox.bottom - box.top };
      const asisBand: Band = { top: asisBox.top - box.top, bottom: asisBox.bottom - box.top };
      const plan = planLinkPaint(list, { origins, ends: at, asis: asisBand, tobe: tobeBand }, foundRef.current);
      // 쓰기 - 선 띠 안의 SVG만(두 Tree의 배치는 건드리지 않는다)
      writePaths(svg, plan, gutter.clientWidth, gutter.clientHeight);
      // ↑ · ↓는 선이 나가는 As-is 줄 곁에(사용자 요청 2026-12-06) - 그 줄을 모르면 띠 끝
      const chips = placeLinkChips(plan.originSpan, asisBand, tobeBand, { up: plan.up > 0, down: plan.down > 0 });
      const next: LinkBadges = { up: plan.up, down: plan.down, upY: chips.upY, downY: chips.downY, upKey: plan.upKey, downKey: plan.downKey, upTone: plan.upTone, downTone: plan.downTone };
      setBadges((prev) => (isSameBadges(prev, next) ? prev : next));
      // 줄이 열리고 닫히는 동안은 끝 줄이 프레임마다 움직인다 - 끝날 때까지 이어 잰다(굴림 · 크기 알림은 오지 않는다)
      if (performance.now() < motionUntilRef.current) schedule();
    };
    const schedule = () => {
      if (frameRef.current === null) frameRef.current = requestAnimationFrame(paint);
    };
    const refind = () => {
      rowsRef.current.stale = true;
      schedule();
    };
    paintRef.current = refind;
    const follow = (event: Event) => {
      const ms = event instanceof CustomEvent && typeof event.detail?.ms === "number" ? event.detail.ms : 0;
      // 끝 프레임까지 한 번 더 - 마지막 움직임 프레임 뒤에 제자리를 잰다
      motionUntilRef.current = Math.max(motionUntilRef.current, performance.now() + ms + 34);
      refind();
    };
    const scrollers = [asis, tobe].filter((el): el is HTMLElement => el !== null);
    for (const el of scrollers) el.addEventListener("scroll", schedule, { passive: true });
    for (const el of scrollers) el.addEventListener(TREE_MOTION_EVENT, follow);
    // 시험의 jsdom에는 ResizeObserver가 없다(브라우저는 모두 있다) - 그때는 굴림 · 줄 바뀜으로만 다시 잰다
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(gutter);
    for (const el of scrollers) resize?.observe(el);
    // 줄이 붙고 빠지면(펼침 · 접힘 · 붙여 그리기 · 문단 글 받음) 끝이 움직인다 - 속성(커서 표시)은 보지 않는다
    const rows = new MutationObserver(refind);
    for (const el of scrollers) rows.observe(el, { childList: true, subtree: true });
    // 2L / 1L은 <html data-tree-lines>로 줄 높이를 바꾼다
    const lines = new MutationObserver(schedule);
    lines.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tree-lines"] });
    schedule();
    return () => {
      for (const el of scrollers) el.removeEventListener("scroll", schedule);
      for (const el of scrollers) el.removeEventListener(TREE_MOTION_EVENT, follow);
      resize?.disconnect();
      rows.disconnect();
      lines.disconnect();
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      paintRef.current = () => {};
    };
  }, [gutter, svgRef]);

  // 그릴 끝이 바뀌었다(커서 · 보낸 곳 · 추천 · 호버 · 찾기에 걸린 문단) - 다음 프레임에 한 번
  useEffect(() => {
    endsRef.current = ends;
    foundRef.current = found;
    paintRef.current();
  }, [ends, found]);

  return badges;
}

/**
 * To-be Tree에서 그 줄을 판 가운데로. follow(커서를 옮김)는 이미 보이면 그대로, jump(↑ · ↓)는 늘 가운데로 -
 * jump에서 줄이 아직 붙지 않은 구간이면 끝까지 굴려 다음 문단을 붙이게 한다
 */
export function scrollTobeTo(gutter: HTMLElement | null, key: string | null, mode: "follow" | "jump"): void {
  const { tobe } = findTreeBodies(gutter);
  // 틈 열쇠(g)도 제 줄로 - 예전에는 n이 아니면 모두 문서 머리로 읽어 틈으로 간 끝이 엉뚱한 문서 머리(또는 아무 데도 아닌 곳)로 굴렀다(P5)
  const anchor = key === null ? null : parseAnchorKey(key);
  if (tobe === null || anchor === null) return;
  const row = tobe.querySelector(selectTobeAnchor(anchor));
  if (row === null) {
    if (mode === "jump") tobe.scrollTop = tobe.scrollHeight;
    return;
  }
  const rowBox = row.getBoundingClientRect();
  const viewBox = tobe.getBoundingClientRect();
  const next = planRowScroll({ top: rowBox.top, bottom: rowBox.bottom }, { top: viewBox.top, bottom: viewBox.bottom }, tobe.scrollTop, mode === "jump");
  if (next !== null) tobe.scrollTop = next;
}

/** 사람이 To-be Tree를 굴리는 입력 - 휠 · 터치 · 누르기(스크롤 막대 끌기 · 줄 고르기) · 글쇠. 화면이 scrollTop을 쓴 것은 이 이벤트를 내지 않는다 */
const USER_SCROLL_EVENTS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/**
 * 커서를 옮기면 To-be Tree가 follow 줄로 굴러간다(이미 보이면 그대로). 언제 굴리는지는 lib/link-lines.ts stepFollow -
 * 커서가 바뀐 때만, 그때 따라갈 곳이 없었으면 처음 나타날 때 한 번(그사이 사람이 굴렸으면 굴리지 않는다).
 * humanPointedId - 사람이 추천을 가리키면(D20) 화면이 그 문단으로 굴리니 사람이 굴린 것으로 친다(기다리던 따라 굴리기가 그 자리를 빼앗지 않게)
 */
export function useFollowScroll(gutter: HTMLElement | null, cursorParagraphId: number | null, follow: TobeAnchor | null, humanPointedId: number | null = null): void {
  const stateRef = useRef<FollowState>(FOLLOW_START);
  const userScrolledRef = useRef(false);
  const followKey = follow === null ? null : getAnchorKey(follow);

  useEffect(() => {
    const { tobe } = findTreeBodies(gutter);
    if (tobe === null) return;
    const mark = () => {
      userScrolledRef.current = true;
    };
    for (const name of USER_SCROLL_EVENTS) tobe.addEventListener(name, mark, { passive: true });
    return () => {
      for (const name of USER_SCROLL_EVENTS) tobe.removeEventListener(name, mark);
    };
  }, [gutter]);

  useEffect(() => {
    if (humanPointedId !== null) userScrolledRef.current = true;
  }, [humanPointedId]);

  useEffect(() => {
    const before = stateRef.current.cursor;
    const { next, scroll } = stepFollow(stateRef.current, cursorParagraphId, followKey !== null, userScrolledRef.current);
    stateRef.current = next;
    // 새 커서부터 다시 센다 - 앞 커서에서 굴린 것은 새 커서의 기다림을 막지 않는다
    if (next.cursor !== before) userScrolledRef.current = false;
    if (scroll) scrollTobeTo(gutter, followKey, "follow");
  }, [gutter, cursorParagraphId, followKey]);
}
