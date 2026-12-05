// Tree 펼치기 · 접기의 아코디언 움직임(P3) - 줄이 평평한 목록이라 새로 나타나는 줄은 높이가 열리며(위 끝은 제자리, 아래 줄이 밀려 내려간다) 들어오고,
// 닫히는 줄은 높이가 닫힌 뒤에야 상태가 바뀐다. 시간 · 곡선은 토큰(--dur-base · --ease-enter, 약 160ms ease-out), 움직임 줄이기 설정이면 바로 바뀐다.
// 화면은 줄 목록(굴리는 칸)에 `data-fold-motion`, 줄에 딸린 글 덩이에 `data-tree-block`만 단다 - 무엇이 닫히고 몇 줄이 움직이는지는 lib/tree-motion.ts.
// 움직이는 동안 선 띠가 따라오게 칸에 TREE_MOTION_EVENT를 낸다(lib/use-link-lines.ts가 그동안 프레임마다 다시 잰다).
"use client";

import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";

import { pickMovingRows, planClosingRun, type FoldSibling } from "@/lib/tree-motion";
import { parseDurationMs } from "@/lib/unwrap-motion";

/** 줄 목록 칸에 내는 알림 - detail.ms 동안 줄 자리가 움직인다 */
export const TREE_MOTION_EVENT = "sopa-tree-motion";
const BODY_SELECTOR = "[data-fold-motion]";

interface Motion {
  ms: number;
  easing: string;
}

/** 움직일 수 있는가 - 움직임 줄이기 · animate가 없는 곳(시험의 jsdom)이면 null, 토큰이 0이어도 null */
function readMotion(): Motion | null {
  if (typeof Element === "undefined" || typeof Element.prototype.animate !== "function") return null;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return null;
  const style = getComputedStyle(document.documentElement);
  const ms = parseDurationMs(style.getPropertyValue("--dur-base"));
  return ms > 0 ? { ms, easing: style.getPropertyValue("--ease-enter").trim() || "ease-out" } : null;
}

/** 줄 목록의 형제 하나를 계획의 말로 - Tree 줄의 깊이는 줄이 단 --d(문서 머리는 -1) */
function readSibling(el: Element, keep?: string): FoldSibling {
  if (el.matches(".tree-row, .tree-skip")) return { kind: "row", depth: readDepth(el), isKept: keep !== undefined && el.matches(keep) };
  if (el.hasAttribute("data-tree-block")) return { kind: "block" };
  return { kind: "stop" };
}

function readDepth(el: Element): number {
  if (el.matches(".tree-doc")) return -1;
  const value = Number.parseFloat(el instanceof HTMLElement ? el.style.getPropertyValue("--d") : "");
  return Number.isFinite(value) ? value : 0;
}

/** 높이 h의 줄이 열린다 - 아래 여백을 -h에서 0으로(아래 줄이 밀려 내려간다), 위에서부터 드러난다. 닫기는 거꾸로 */
function buildOpenFrames(height: number): Keyframe[] {
  return [
    { marginBottom: `${-height}px`, clipPath: "inset(0 0 100% 0)", opacity: 0 },
    { marginBottom: "0px", clipPath: "inset(0 0 0% 0)", opacity: 1 },
  ];
}

function notifyMotion(body: HTMLElement, ms: number): void {
  body.dispatchEvent(new CustomEvent(TREE_MOTION_EVENT, { detail: { ms } }));
}

/** 줄 목록 칸에 새로 생긴 줄 · 글 덩이를 연다 - 보이는 것만, 상한까지 */
function playOpen(root: HTMLElement, before: ReadonlySet<Element>, motion: Motion): void {
  for (const body of root.querySelectorAll<HTMLElement>(BODY_SELECTOR)) {
    const fresh = [...body.children].filter((el): el is HTMLElement => el instanceof HTMLElement && !before.has(el) && readSibling(el).kind !== "stop");
    if (fresh.length === 0) continue;
    const view = body.getBoundingClientRect();
    const heights = new Map<number, number>();
    const moving = pickMovingRows(fresh.length, (at) => {
      const box = fresh[at].getBoundingClientRect();
      heights.set(at, box.height);
      return box;
    }, view);
    for (const at of moving) fresh[at].animate(buildOpenFrames(heights.get(at) ?? 0), { duration: motion.ms, easing: motion.easing });
    if (moving.length > 0) notifyMotion(body, motion.ms);
  }
}

export interface TreeFoldMotion {
  /** 펼친다 - change(상태 바꿈)를 바로 하고, 그 커밋에서 새로 생긴 줄이 열린다. 바뀌는 것이 없을 때는 부르지 않는다(다음 커밋의 다른 줄이 열리지 않게) */
  open: (change: () => void) => void;
  /**
   * 접는다 - selector 줄 아래(subtree: 더 깊은 줄 · 문서 머리면 그 문서) 또는 그 줄의 글 덩이(block)가 닫힌 뒤 change를 한다.
   * keep - 접힌 곳 안이어도 남는 줄의 선택자(As-is 커서 묶음). 같은 줄이 닫히는 중에 또 부르면 무시한다(두 번 눌러 접힘이 되돌지 않게)
   */
  close: (selector: string, scope: "subtree" | "block", change: () => void, keep?: string) => void;
}

/** root - 두 Tree를 품은 판(.asg-board). 커밋마다 돌지만 열 것이 없으면 바로 끝난다 */
export function useTreeFoldMotion(root: HTMLElement | null): TreeFoldMotion {
  const beforeRef = useRef<{ children: Set<Element>; motion: Motion } | null>(null);
  // 닫히는 중인 줄(누른 줄)과 닫히는 줄들 - 같은 줄을 또 접거나, 윗줄을 이어 접어 이미 닫히는 줄을 다시 열었다 닫지 않게
  const closingRef = useRef(new WeakSet<Element>());
  const leavingRef = useRef(new WeakSet<Element>());

  useLayoutEffect(() => {
    const pending = beforeRef.current;
    beforeRef.current = null;
    if (pending !== null && root !== null) playOpen(root, pending.children, pending.motion);
  });

  function open(change: () => void): void {
    const motion = readMotion();
    if (root !== null && motion !== null) {
      const children = new Set<Element>();
      for (const body of root.querySelectorAll(BODY_SELECTOR)) for (const child of body.children) children.add(child);
      beforeRef.current = { children, motion };
    }
    change();
  }

  function close(selector: string, scope: "subtree" | "block", change: () => void, keep?: string): void {
    const row = root?.querySelector(selector) ?? null;
    if (row !== null && closingRef.current.has(row)) return;
    const body = row?.parentElement ?? null;
    const motion = readMotion();
    if (row === null || body === null || !body.matches(BODY_SELECTOR) || motion === null) {
      change();
      return;
    }
    const siblings: Element[] = [];
    function* readSiblings(): Generator<FoldSibling> {
      for (let el = row?.nextElementSibling ?? null; el !== null; el = el.nextElementSibling) {
        siblings.push(el);
        yield readSibling(el, keep);
      }
    }
    const leaving = planClosingRun(readSiblings(), readDepth(row), scope)
      .map((at) => siblings[at] as HTMLElement)
      .filter((el) => !leavingRef.current.has(el));
    if (leaving.length === 0) {
      change();
      return;
    }
    const view = body.getBoundingClientRect();
    const heights = new Map<number, number>();
    const moving = new Set(
      pickMovingRows(leaving.length, (at) => {
        const box = leaving[at].getBoundingClientRect();
        heights.set(at, box.height);
        return box;
      }, view),
    );
    const animations: Animation[] = [];
    leaving.forEach((el, at) => {
      // 상한 밖(칸 아래 · 많은 줄)은 바로 숨긴다 - 움직이는 줄 뒤로 끌려 올라와 보이지 않게. 상태가 바뀌면 빠지고, 남으면 아래에서 되돌린다
      if (!moving.has(at)) el.style.display = "none";
      // 닫힌 모양으로 붙들어 둔다(fill) - 상태가 바뀌기 전에 다시 나타나지 않게
      else animations.push(el.animate(buildOpenFrames(heights.get(at) ?? 0).reverse(), { duration: motion.ms, easing: motion.easing, fill: "forwards" }));
    });
    closingRef.current.add(row);
    for (const el of leaving) leavingRef.current.add(el);
    notifyMotion(body, motion.ms);
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
      closingRef.current.delete(row);
      for (const el of leaving) leavingRef.current.delete(el);
      flushSync(change);
      // 바뀐 뒤에도 남은 줄(바뀐 것이 없었다)은 원래 모양으로
      for (const el of leaving) if (el.isConnected) el.style.display = "";
      for (const animation of animations) animation.cancel();
    });
  }

  return { open, close };
}
