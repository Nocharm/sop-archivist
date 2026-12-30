// 원본 보기의 따라가기 · 배율 · 지금 자리(쪽 칩 · 머리말 아이콘) - 고른 줄들의 문단(칸)을 칠하고 첫 문단을 거리별 움직임(D8)으로 가운데로 데려간다.
// To-be 판(U7)은 진한 칠(보낸 곳) · 옅은 칠(가리킨 추천 · 고른 마디)을 함께 하고 굴려 갈 자리(lead)를 따로 주며, 그 자리를 못 찾으면 문서 맨 위로 간다.
// 판정은 순수 모델 lib/original-page-model.ts readFollowMotion, 여기는 DOM에 칠하고 굴리는 일만. 흐림의 끝은 animationend로 기다린다.
// 설계 v1 2026-11-27-original-view(`git show v1-final:docs/architecture/decisions.md`) §5.3·§5.4
"use client";

import { useEffect, useEffectEvent, useState, type RefObject } from "react";

import { BANDS_ATTR, PAGE_ATTR, readPinnedCover, readRestRect } from "@/components/original/original-flow";
import { readCssLength, readFollowMotion, type FollowTarget } from "@/lib/original-page-model";
import type { PlaceMark } from "@/lib/original-place-model";
import { findMarkAnchor, findMarkTarget, readRoot } from "@/lib/original-target";

/** 부드럽게 굴리는 시간(D8 0.25초) */
const SMOOTH_MS = 250;
const PICKED_CLASS = "is-ov-picked";
const SOFT_CLASS = "is-ov-soft";
const FLASH_CLASS = "is-ov-flash";
// 굴려 간 자리(lead)에 남기는 표시 - 다음 따라가기가 지운다. 스모크가 그 자리(그림 · 표 줄 짚기)가 판 안에 보이는지 잰다
const LEAD_ATTR = "data-ov-lead";
const PAGE_SELECTOR = "section.sopa-ov";
/** 머리말의 이만큼까지 잘려도 보이는 것으로 친다 */
const BAND_CUT_SHARE = 0.25;
// components.css .ov-host[data-ov-fade]의 키프레임 이름
const FADE_OUT = "ov-dim";
const FADE_IN = "ov-undim";

// DOM 바꾸기는 훅 밖 함수로 - 훅 인자(ref)에서 온 값을 훅 안에서 바로 고치면 React 컴파일러 규칙에 걸린다
function setScrollTop(el: HTMLElement, top: number): void {
  el.scrollTop = top;
}

function setFade(el: HTMLElement, phase: "out" | "in" | null): void {
  if (phase === null) delete el.dataset.ovFade;
  else el.dataset.ovFade = phase;
}

function setZoom(el: HTMLElement, zoom: number): void {
  el.style.zoom = String(zoom);
  // 숨은 자리 꼬리표(use-original-links)가 종이와 함께 작아지지 않게 되돌리는 값
  el.style.setProperty("--ov-zoom", String(zoom));
}

function isReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 칠할 요소들 - 표지가 고른 것(p · td · table)의 가장 가까운 요소. 그린 DOM에 없는 표지는 건너뛴다 */
function findPaintTargets(root: ShadowRoot | HTMLElement, marks: readonly PlaceMark[]): HTMLElement[] {
  return [...new Set(marks.flatMap((mark) => findMarkTarget(root, mark) ?? []))];
}

/** 굴려 가 맞출 요소 - 화면보다 큰 칸 · 표는 표지가 심긴 문단(그림이 든 문단)으로 */
function pickSpot(root: ShadowRoot | HTMLElement, goal: HTMLElement, marks: readonly PlaceMark[], viewHeight: number): HTMLElement {
  if (goal.getBoundingClientRect().height <= viewHeight) return goal;
  const mark = marks.find((one) => findMarkTarget(root, one) === goal);
  return (mark === undefined ? null : findMarkAnchor(root, mark)?.closest<HTMLElement>("p")) ?? goal;
}

/** 보이는 곳의 쪽과 그 구역의 머리말 · 꼬리말 */
export interface OriginalSpot {
  page: number;
  /** 구역의 머리말 · 꼬리말 차례(BANDS_ATTR 값) - 머리말(없는 구역은 꼬리말)이 화면에 보이는 동안은 "" */
  bands: string;
}

const START_SPOT: OriginalSpot = { page: 1, bands: "" };

function readSpot(root: ShadowRoot | HTMLElement, scroller: HTMLElement): OriginalSpot {
  const port = scroller.getBoundingClientRect();
  const middle = port.top + scroller.clientHeight / 2;
  let page = 1;
  for (const mark of root.querySelectorAll(`[${PAGE_ATTR}]`)) if (mark.getBoundingClientRect().top <= middle) page = Number(mark.getAttribute(PAGE_ATTR));
  let bands: string | null = null;
  for (const article of root.querySelectorAll(`article[${BANDS_ATTR}]`)) if (bands === null || article.getBoundingClientRect().top <= middle) bands = article.getAttribute(BANDS_ATTR) ?? "";
  const listShown = (tag: string) => [...root.querySelectorAll(`${PAGE_SELECTOR} > ${tag}`)];
  const headers = listShown("header");
  const isInView = (headers.length > 0 ? headers : listShown("footer")).some((band) => {
    const rect = band.getBoundingClientRect();
    return rect.top + rect.height * BAND_CUT_SHARE >= port.top && rect.top + rect.height * (1 - BAND_CUT_SHARE) <= port.bottom;
  });
  return { page, bands: isInView ? "" : (bands ?? "") };
}

/** 스크롤 안에서의 위치/** 스크롤 안에서의 위치 - 배율(zoom)이 걸려도 화면 좌표로 잰다 */
function measureIn(scroller: HTMLElement, el: HTMLElement): { top: number; bottom: number } {
  const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const rect = readRestRect(el);
  return { top: rect.top - base, bottom: rect.bottom - base };
}

function flash(el: HTMLElement): void {
  el.classList.remove(FLASH_CLASS);
  void el.offsetWidth; // 같은 문단을 다시 골라도 처음부터 번쩍이게 스타일을 한 번 계산시킨다
  el.classList.add(FLASH_CLASS);
  el.addEventListener("animationend", () => el.classList.remove(FLASH_CLASS), { once: true });
}

export function useOriginalFollow(input: {
  host: RefObject<HTMLElement | null>;
  scroller: RefObject<HTMLElement | null>;
  target: FollowTarget | null;
  repeating: boolean;
  /** 그리기가 끝난 문서 - 바뀌면 배율과 지금 자리를 다시 잰다 */
  renderedDocId: number | null;
  /** 그린 횟수 - 같은 문서를 다시 그리면(새 DOM) 바뀐다. 문서 id만으로는 옛 DOM에 붙은 채 남는다 */
  drawn: number;
}): OriginalSpot {
  const { host, scroller, target, repeating, renderedDocId, drawn } = input;
  const [spot, setSpot] = useState(START_SPOT);
  const readKey = (marks: readonly PlaceMark[] | undefined) => (marks ?? []).map((mark) => `${mark.id}/${mark.paint}`).join(",");
  const targetKey = target === null ? "" : `${readKey(target.marks)}|${readKey(target.soft)}|${target.lead === undefined ? "-" : readKey(target.lead)}|${target.nonce ?? "-"}`;
  const readTarget = useEffectEvent(() => target);
  const readRepeating = useEffectEvent(() => repeating);

  // 배율(종이가 칸보다 넓으면 칸 폭에 맞춤, 좁으면 1배 - 가로 쪽이 있어도 세로 종이가 작아지지 않게 종이마다)과 굴릴 때의 지금 자리
  useEffect(() => {
    const scrollEl = scroller.current;
    const hostEl = host.current;
    if (scrollEl === null || hostEl === null || renderedDocId === null) return;
    const root = readRoot(hostEl);
    const wrapper = root.querySelector<HTMLElement>(".sopa-ov-wrapper");
    const papers = [...root.querySelectorAll<HTMLElement>(PAGE_SELECTOR)].flatMap((paper) => {
      const width = readCssLength(paper.style.width);
      return width > 0 ? [{ paper, width }] : [];
    });
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = readSpot(root, scrollEl);
      setSpot((prev) => (prev.page === next.page && prev.bands === next.bands ? prev : next));
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    const fit = () => {
      if (wrapper === null || scrollEl.clientWidth === 0) return;
      const style = getComputedStyle(wrapper);
      const pad = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      for (const { paper, width } of papers) setZoom(paper, Math.min(1, (scrollEl.clientWidth - pad) / width));
      schedule();
    };
    const observer = new ResizeObserver(fit);
    observer.observe(scrollEl);
    scrollEl.addEventListener("scroll", schedule, { passive: true });
    fit();
    schedule();
    return () => {
      observer.disconnect();
      scrollEl.removeEventListener("scroll", schedule);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [host, scroller, renderedDocId, drawn]);

  // 칠하고 데려가기 - 고른 것이 바뀔 때만(같은 고름의 새 객체로는 다시 굴리지 않는다). 고른 줄이 여럿이면 모두 칠하고 첫 문단으로 간다
  useEffect(() => {
    const scrollEl = scroller.current;
    const hostEl = host.current;
    const current = readTarget();
    if (scrollEl === null || hostEl === null) return;
    const root = readRoot(hostEl);
    for (const old of root.querySelectorAll(`.${PICKED_CLASS}, .${SOFT_CLASS}`)) old.classList.remove(PICKED_CLASS, SOFT_CLASS);
    for (const old of root.querySelectorAll(`[${LEAD_ATTR}]`)) old.removeAttribute(LEAD_ATTR);
    if (current === null) return;
    const painted = findPaintTargets(root, current.marks);
    for (const el of painted) el.classList.add(PICKED_CLASS);
    for (const el of findPaintTargets(root, current.soft ?? [])) if (!el.classList.contains(PICKED_CLASS)) el.classList.add(SOFT_CLASS);
    // 표지를 못 찾은 줄은 갈 곳이 없다(서버가 줄에 쪽을 싣지 않는다) - 보던 자리에 둔다. 굴려 갈 자리(lead)를 준 따라가기는 문서 맨 위로
    const goal = current.lead === undefined ? (painted[0] ?? null) : (findPaintTargets(root, current.lead)[0] ?? null);
    if (goal === null) {
      if (current.lead !== undefined) setScrollTop(scrollEl, 0);
      return;
    }
    if (current.lead !== undefined) goal.setAttribute(LEAD_ATTR, "");

    const reduced = isReducedMotion();
    const viewHeight = scrollEl.clientHeight;
    const spotEl = pickSpot(root, goal, current.lead ?? current.marks, viewHeight);
    const { top, bottom } = measureIn(scrollEl, spotEl);
    const cover = readPinnedCover(spotEl);
    const centered = bottom - top > viewHeight ? top - cover - 16 : top - (viewHeight - (bottom - top)) / 2;
    const destination = Math.max(0, Math.min(centered, scrollEl.scrollHeight - viewHeight));
    const motion = readFollowMotion({ scrollTop: scrollEl.scrollTop, viewHeight, targetTop: top - cover, targetBottom: bottom, repeating: readRepeating(), reduced });
    const arrive = () => {
      if (!reduced) flash(goal);
    };

    let frame = 0;
    let onFadeEnd: ((event: AnimationEvent) => void) | null = null;
    if (motion === "none") arrive();
    else if (motion === "instant") {
      setScrollTop(scrollEl, destination);
      arrive();
    } else if (motion === "smooth") {
      const from = scrollEl.scrollTop;
      let startedAt: number | null = null;
      const step = (now: number) => {
        startedAt ??= now;
        const progress = Math.min(1, (now - startedAt) / SMOOTH_MS);
        const eased = progress < 0.5 ? 2 * progress * progress : 1 - (-2 * progress + 2) ** 2 / 2;
        setScrollTop(scrollEl, from + (destination - from) * eased);
        if (progress < 1) frame = requestAnimationFrame(step);
        else {
          frame = 0;
          arrive();
        }
      };
      frame = requestAnimationFrame(step);
    } else {
      // 멀면 흐렸다(0.09초) 그 자리에서 밝힌다(0.14초) - 끝은 CSS 움직임의 animationend
      onFadeEnd = (event: AnimationEvent) => {
        // 그림자 뿌리 안(번쩍임)의 animationend도 host로 올라온다(대상이 host로 바뀐 채) - 이름으로 가린다
        if (event.animationName !== FADE_OUT && event.animationName !== FADE_IN) return;
        if (hostEl.dataset.ovFade === "out") {
          setScrollTop(scrollEl, destination);
          setFade(hostEl, "in");
        } else {
          setFade(hostEl, null);
          arrive();
        }
      };
      hostEl.addEventListener("animationend", onFadeEnd);
      setFade(hostEl, "out");
    }
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      if (onFadeEnd !== null) {
        hostEl.removeEventListener("animationend", onFadeEnd);
        if (hostEl.dataset.ovFade === "out") setScrollTop(scrollEl, destination);
        setFade(hostEl, null);
      }
    };
  }, [host, scroller, targetKey, renderedDocId, drawn]);

  return spot;
}
