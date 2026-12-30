// 원본 보기의 따라가기 · 배율 · 쪽 칩 - 고른 줄들의 문단(칸)을 칠하고 첫 문단을 거리별 움직임(D8)으로 가운데로 데려간다.
// To-be 판(U7)은 진한 칠(보낸 곳) · 옅은 칠(가리킨 추천 · 고른 마디)을 함께 하고 굴려 갈 자리(lead)를 따로 주며, 그 자리를 못 찾으면 문서 맨 위로 간다.
// 판정은 순수 모델 lib/original-page-model.ts readFollowMotion, 여기는 DOM에 칠하고 굴리는 일만. 흐림의 끝은 animationend로 기다린다.
// 설계 v1 2026-11-27-original-view(`git show v1-final:docs/architecture/decisions.md`) §5.3·§5.4
"use client";

import { useEffect, useEffectEvent, useState, type RefObject } from "react";

import { readCssLength, readFollowMotion, type FollowTarget } from "@/lib/original-page-model";
import type { PlaceMark } from "@/lib/original-place-model";
import { PART_ATTR, findMarkTargets, readRoot } from "@/lib/original-target";

/** 부드럽게 굴리는 시간(D8 0.25초) */
const SMOOTH_MS = 250;
const PICKED_CLASS = "is-ov-picked";
const SOFT_CLASS = "is-ov-soft";
const FLASH_CLASS = "is-ov-flash";
// 굴려 간 자리(lead)에 남기는 표시 - 다음 따라가기가 지운다. 스모크가 그 자리(그림 · 표 줄 짚기)가 판 안에 보이는지 잰다
const LEAD_ATTR = "data-ov-lead";
const PAGE_SELECTOR = "section.sopa-ov";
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

/** 칠할 요소들 - 표지가 고른 것(p · td · table)의 가장 가까운 요소와 쪽 경계에서 나뉜 조각. 그린 DOM에 없는 표지는 건너뛴다 */
function findPaintTargets(root: ShadowRoot | HTMLElement, marks: readonly PlaceMark[]): HTMLElement[] {
  return [...new Set(marks.flatMap((mark) => findMarkTargets(root, mark)))];
}

/** 굴려 갈 조각 - 그림을 짚었으면(nonce) 나뉜 조각 가운데 그림이 있는 것, 아니면 첫 조각 */
function pickLeadPiece(pieces: readonly HTMLElement[], isFigure: boolean): HTMLElement | null {
  const [first = null] = pieces;
  if (!isFigure || pieces.length < 2 || !first?.hasAttribute(PART_ATTR)) return first;
  return pieces.find((piece) => piece.getAttribute(PART_ATTR) === first.getAttribute(PART_ATTR) && piece.querySelector("img, svg, canvas, .sopa-ov-drawing") !== null) ?? first;
}

/** 스크롤 안에서의 위치 - 배율(zoom)이 걸려도 화면 좌표로 잰다 */
function measureIn(scroller: HTMLElement, el: HTMLElement): { top: number; bottom: number } {
  const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
  const rect = el.getBoundingClientRect();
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
  /** 그리기가 끝난 문서 - 바뀌면 배율과 쪽 칩을 다시 건다 */
  renderedDocId: number | null;
  /** 그린 횟수 - 같은 문서를 다시 그리면(새 DOM) 바뀐다. 문서 id만으로는 옛 DOM에 붙은 채 남는다 */
  drawn: number;
  pageCount: number;
}): { page: number } {
  const { host, scroller, target, repeating, renderedDocId, drawn, pageCount } = input;
  const [page, setPage] = useState(1);
  const readKey = (marks: readonly PlaceMark[] | undefined) => (marks ?? []).map((mark) => `${mark.id}/${mark.paint}`).join(",");
  const targetKey = target === null ? "" : `${readKey(target.marks)}|${readKey(target.soft)}|${target.lead === undefined ? "-" : readKey(target.lead)}|${target.nonce ?? "-"}`;
  const readTarget = useEffectEvent(() => target);
  const readRepeating = useEffectEvent(() => repeating);

  // 배율(종이가 칸보다 넓으면 칸 폭에 맞춤, 좁으면 1배)과 굴릴 때의 쪽 번호
  useEffect(() => {
    const scrollEl = scroller.current;
    const hostEl = host.current;
    if (scrollEl === null || hostEl === null || renderedDocId === null) return;
    const root = readRoot(hostEl);
    const wrapper = root.querySelector<HTMLElement>(".sopa-ov-wrapper");
    const pages = [...root.querySelectorAll<HTMLElement>(PAGE_SELECTOR)];
    const paperWidth = Math.max(0, ...pages.map((one) => readCssLength(one.style.width)).filter((width) => width > 0));
    let frame = 0;
    const readPage = () => {
      frame = 0;
      const middle = scrollEl.getBoundingClientRect().top + scrollEl.clientHeight / 2;
      let current = 1;
      pages.forEach((one, index) => {
        if (one.getBoundingClientRect().top <= middle) current = index + 1;
      });
      setPage(current);
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(readPage);
    };
    const fit = () => {
      if (wrapper === null || paperWidth <= 0) return;
      const style = getComputedStyle(wrapper);
      const pad = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
      setZoom(wrapper, Math.min(1, scrollEl.clientWidth / (paperWidth + pad)));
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
  }, [host, scroller, renderedDocId, drawn, pageCount]);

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
    const goal = current.lead === undefined ? (painted[0] ?? null) : pickLeadPiece(findPaintTargets(root, current.lead), current.nonce !== undefined);
    if (goal === null) {
      if (current.lead !== undefined) setScrollTop(scrollEl, 0);
      return;
    }
    if (current.lead !== undefined) goal.setAttribute(LEAD_ATTR, "");

    const reduced = isReducedMotion();
    const { top, bottom } = measureIn(scrollEl, goal);
    const viewHeight = scrollEl.clientHeight;
    const centered = bottom - top > viewHeight ? top - 16 : top - (viewHeight - (bottom - top)) / 2;
    const destination = Math.max(0, Math.min(centered, scrollEl.scrollHeight - viewHeight));
    const motion = readFollowMotion({ scrollTop: scrollEl.scrollTop, viewHeight, targetTop: top, targetBottom: bottom, repeating: readRepeating(), reduced });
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

  return { page: Math.min(page, Math.max(1, pageCount)) };
}
