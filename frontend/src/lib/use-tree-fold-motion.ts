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

/** 새로 연 것이 다 펼쳐진 뒤 앞서 연 것을 접기까지 쉬는 시간(ms) - 줄이면 펼침과 접힘이 겹쳐 어수선하고, 늘리면 접힘이 누른 것과 상관없는 일처럼 보인다 */
const CLOSE_REST_MS = 120;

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

/** 줄 목록 칸에 새로 생긴 줄 · 글 덩이를 연다 - 보이는 것만, 상한까지. isMarked면 새 Tree 줄에 data-arrived(반짝임 - 문단 조작이 만든 줄로 시선을 끈다) */
function playOpen(root: HTMLElement, before: ReadonlySet<Element>, motion: Motion, isMarked = false): boolean {
  let hasFresh = false;
  for (const body of root.querySelectorAll<HTMLElement>(BODY_SELECTOR)) {
    const fresh = [...body.children].filter((el): el is HTMLElement => el instanceof HTMLElement && !before.has(el) && readSibling(el).kind !== "stop");
    if (fresh.length === 0) continue;
    hasFresh = true;
    if (isMarked) for (const el of fresh) if (el.matches(".tree-row")) markArrived(el);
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
  return hasFresh;
}

/** 문단 줄의 제목 글 - 조작 앞뒤로 견준다 */
function readTitles(root: HTMLElement): Map<Element, string> {
  const titles = new Map<Element, string>();
  for (const row of root.querySelectorAll(".tree-row[data-para-id]")) titles.set(row, row.querySelector(".tree-tx")?.textContent ?? "");
  return titles;
}

/**
 * 제목이 바뀐 문단 줄 - 새 제목이 아래(up: 아래 줄이 올라와 제목이 됐다)나 위(down: 위의 제목이 돌아와 밀어냈다)에서 미끄러져 들어오고 줄이 반짝인다
 * (사용자 요청 2026-12-10 - 제목 대체와 그 되돌리기에서 무슨 일이 일어났는지 보이게). 한 번 움직인 줄은 done에 적는다
 */
function playRetitle(titles: ReadonlyMap<Element, string>, done: Set<Element>, direction: "up" | "down", motion: Motion): boolean {
  let hasMoved = false;
  for (const [row, before] of titles) {
    if (done.has(row) || !row.isConnected) continue;
    const text = row.querySelector(".tree-tx");
    if (text === null || (text.textContent ?? "") === before) continue;
    done.add(row);
    hasMoved = true;
    const from = direction === "up" ? "70%" : "-70%";
    text.animate([{ transform: `translateY(${from})`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: motion.ms * 2, easing: motion.easing });
    markArrived(row);
  }
  return hasMoved;
}

/** 반짝임 한 번 - CSS(.tree-row[data-arrived])가 그리고 끝나면 뗀다 */
function markArrived(el: Element): void {
  el.setAttribute("data-arrived", "");
  el.addEventListener("animationend", () => el.removeAttribute("data-arrived"), { once: true });
}

/** 줄 · 글 덩이를 닫힌 모양으로(높이가 접히며 빠진다) - 끝날 때까지 붙든다(fill). 상한은 칸 안에 보이는 것만 */
function playLeave(elements: readonly HTMLElement[], motion: Motion): Animation[] {
  const animations: Animation[] = [];
  for (const el of elements) {
    const box = el.getBoundingClientRect();
    if (box.height === 0) continue;
    animations.push(el.animate([...buildOpenFrames(box.height)].reverse(), { duration: motion.ms, easing: motion.easing, fill: "forwards" }));
    const body = el.closest<HTMLElement>(BODY_SELECTOR);
    if (body !== null) notifyMotion(body, motion.ms);
  }
  return animations;
}

/**
 * 숨기기로 빠질 Tree 자리 - 줄이 모두 든 문단은 문단 줄과 그 글 덩이, 아니면 줄 하나씩. paragraphLines는 그 쪽 문단 id → 줄 id(조작 전 차례)
 */
export function listHidingElements(root: HTMLElement | null, lineIds: readonly number[], paragraphLines: Iterable<readonly [number, readonly number[]]>, keptId: number | null): HTMLElement[] {
  if (root === null) return [];
  const hiding = new Set(lineIds);
  const covered = new Set<number>();
  const found: HTMLElement[] = [];
  for (const [paragraphId, lines] of paragraphLines) {
    if (lines.length === 0 || !lines.every((id) => hiding.has(id))) continue;
    for (const id of lines) covered.add(id);
    // 줄 계획이 남기는 문단(keptId - As-is 커서, 찾는 동안의 To-be 고름)은 숨어도 Tree에 흐리게 남는다 - 접었다 다시 나타나지 않게 건너뛴다.
    // 고른 To-be 문단은 찾지 않을 때 남지 않으니 접힌다(사용자 보고 2026-12-10 - 고른 채 숨기면 움직임 없이 사라졌다)
    if (paragraphId === keptId) continue;
    const row = root.querySelector<HTMLElement>(`.tree-row[data-para-id="${paragraphId}"]`);
    if (row === null) continue;
    found.push(row);
    const block = row.nextElementSibling;
    if (block instanceof HTMLElement && block.hasAttribute("data-tree-block")) found.push(block);
  }
  for (const id of lineIds) {
    if (covered.has(id)) continue;
    const line = root.querySelector<HTMLElement>(`[data-line-id="${id}"]`);
    if (line !== null) found.push(line);
  }
  return found;
}

export interface TreeFoldMotion {
  /** 펼친다 - change(상태 바꿈)를 바로 하고, 그 커밋에서 새로 생긴 줄이 열린다. 바뀌는 것이 없을 때는 부르지 않는다(다음 커밋의 다른 줄이 열리지 않게) */
  open: (change: () => void) => void;
  /**
   * 접는다 - selector 줄 아래(subtree: 더 깊은 줄 · 문서 머리면 그 문서) 또는 그 줄의 글 덩이(block)가 닫힌 뒤 change를 한다.
   * keep - 접힌 곳 안이어도 남는 줄의 선택자(As-is 커서 묶음). 같은 줄이 닫히는 중에 또 부르면 무시한다(두 번 눌러 접힘이 되돌지 않게)
   */
  close: (selector: string, scope: "subtree" | "block", change: () => void, keep?: string) => void;
  /**
   * 새로 연 줄(selector)이 다 펼쳐지고 한 박자 쉰 뒤 close를 부른다(사용자 요청 2026-12-30 - 누른 줄 위아래가 한꺼번에 움직여 어수선했다). 움직임이 없으면 바로.
   * 기다리는 동안 다른 줄을 눌렀을 수 있으니 아직 닫을 것인지는 부른 쪽이 그때 본다
   */
  closeAfterOpen: (selector: string, close: () => void) => void;
  /** 문단 조작의 응답 뒤(사용자 요청 2026-12-10 - 시선 유도): leaving(숨어 빠질 줄 · 글 덩이)이 접힌 뒤 change(다시 읽기)를 하고, 그 뒤 새로 생긴 Tree 줄은
   *  열리며 반짝이고, 제목이 바뀐 문단 줄은 새 제목이 retitle 쪽(up: 아래에서 올라옴 · down: 위에서 내려옴)에서 들어온다 */
  playEdit: (leaving: readonly HTMLElement[], change: () => Promise<void>, retitle?: "up" | "down") => Promise<void>;
}

/** root - 두 Tree를 품은 판(.asg-board). 커밋마다 돌지만 열 것이 없으면 바로 끝난다 */
export function useTreeFoldMotion(root: HTMLElement | null): TreeFoldMotion {
  // isEdit - 문단 조작의 다시 읽기를 기다린다: 새 줄이 나온 커밋에서 열고, 다시 읽기가 끝난 뒤 첫 커밋까지만 기다린다(isSettled)
  const beforeRef = useRef<{
    children: Set<Element>;
    motion: Motion;
    isEdit?: boolean;
    isSettled?: boolean;
    titles?: Map<Element, string>;
    retitled?: Set<Element>;
    retitle?: "up" | "down";
  } | null>(null);
  // 닫히는 중인 줄(누른 줄)과 닫히는 줄들 - 같은 줄을 또 접거나, 윗줄을 이어 접어 이미 닫히는 줄을 다시 열었다 닫지 않게
  const closingRef = useRef(new WeakSet<Element>());
  const leavingRef = useRef(new WeakSet<Element>());

  useLayoutEffect(() => {
    const pending = beforeRef.current;
    if (pending === null || root === null) return;
    const hasFresh = playOpen(root, pending.children, pending.motion, pending.isEdit === true);
    const hasRetitle = pending.titles !== undefined && pending.retitled !== undefined && playRetitle(pending.titles, pending.retitled, pending.retitle ?? "up", pending.motion);
    if (pending.isEdit === true && !hasFresh && !hasRetitle && pending.isSettled !== true) return;
    if (beforeRef.current === pending) beforeRef.current = null;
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

  function closeAfterOpen(selector: string, runClose: () => void): void {
    const motion = readMotion();
    if (motion === null) {
      runClose();
      return;
    }
    const waitMs = motion.ms + CLOSE_REST_MS;
    // 쉬는 동안도 움직이는 중으로 알린다 - 고른 줄 붙들기(keepRowPlace)가 접기 전에 풀리면 접힐 때 고른 줄이 밀린다
    const body = root?.querySelector(selector)?.closest<HTMLElement>(BODY_SELECTOR) ?? null;
    if (body !== null) notifyMotion(body, waitMs + motion.ms);
    window.setTimeout(runClose, waitMs);
  }

  async function playEdit(leaving: readonly HTMLElement[], change: () => Promise<void>, retitle: "up" | "down" = "up"): Promise<void> {
    const motion = readMotion();
    if (root === null || motion === null) {
      await change();
      return;
    }
    const animations = playLeave(leaving, motion);
    await Promise.allSettled(animations.map((animation) => animation.finished));
    const children = new Set<Element>();
    for (const body of root.querySelectorAll(BODY_SELECTOR)) for (const child of body.children) children.add(child);
    const pending = { children, motion, isEdit: true, isSettled: false, titles: readTitles(root), retitled: new Set<Element>(), retitle };
    beforeRef.current = pending;
    try {
      await change();
    } finally {
      pending.isSettled = true;
      // 다시 읽은 뒤에도 남은 줄(숨은 줄 보기 · 실패)은 원래 모양으로
      for (const animation of animations) animation.cancel();
    }
  }

  return { open, close, closeAfterOpen, playEdit };
}
