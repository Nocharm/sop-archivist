// 원본 종이의 호버 연결(hv1 · hv5 · hv6) - 그린 원본(그림자 뿌리 안)의 줄 자리 문단에 `data-hv="l:<줄 id>"`를 달아 배정 화면의 짚기(lib/use-hover-links.ts)가
// 종이 문단을 그 줄의 묶음으로 읽게 하고, 다른 판에서 짚은 묶음의 문단은 .is-ov-linked(점선 테 + 옅은 칠)로 칠한다. 굴리지 않는다(3-8 - 칠만).
// 자리는 그리기 훅이 짝지은 표지(marks - 서버가 줄마다 보낸 xml_path)다. 고른 줄 칠 · 따라가기(use-original-follow)와 따로 둔다 - 그 칠을 건드리지 않는다.
"use client";

import { useEffect, type RefObject } from "react";

import type { PlaceMark } from "@/lib/original-place-model";
import { findMarkTarget, readRoot } from "@/lib/original-target";

const LINKED_CLASS = "is-ov-linked";
const HIDDEN_CLASS = "is-ov-hidden";
const HIDDEN_TAG_CLASS = "sopa-ov-hidden-tag";
const SHOW_HIDDEN_ATTR = "data-ov-show-hidden";

/** 누른 숨은 줄 - 그 문단에 점선 상자와 "Hidden · Show" 꼬리표를 세운다 */
export interface HiddenMark {
  lineId: number;
  label: string;
  showLabel: string;
}

/** 누른 곳이 꼬리표의 Show인가 - 그림자 뿌리 밖에서는 target이 host로 바뀌어 composedPath로 본다 */
export function isShowHiddenClick(event: Event): boolean {
  return event.composedPath().some((node) => node instanceof Element && node.hasAttribute(SHOW_HIDDEN_ATTR));
}

// DOM 바꾸기는 훅 밖 함수로 - 훅 인자(ref)에서 온 값을 훅 안에서 바로 고치면 React 컴파일러 규칙에 걸린다
/** 줄 자리 문단마다 그 줄 id - 문단 하나에 줄이 여럿이면 앞 줄(같은 묶음 안이 대부분이다) */
function stampLines(root: ShadowRoot | HTMLElement, marks: ReadonlyMap<number, readonly PlaceMark[]>): void {
  for (const old of root.querySelectorAll<HTMLElement>("[data-hv]")) delete old.dataset.hv;
  for (const [lineId, list] of marks) {
    for (const mark of list) {
      const el = findMarkTarget(root, mark);
      if (el !== null) el.dataset.hv ??= `l:${lineId}`;
    }
  }
}

function paintLinked(root: ShadowRoot | HTMLElement, marks: ReadonlyMap<number, readonly PlaceMark[]>, lineIds: readonly number[]): void {
  for (const old of root.querySelectorAll(`.${LINKED_CLASS}`)) old.classList.remove(LINKED_CLASS);
  for (const lineId of lineIds) for (const mark of marks.get(lineId) ?? []) findMarkTarget(root, mark)?.classList.add(LINKED_CLASS);
}

function clearHidden(root: ShadowRoot | HTMLElement): void {
  for (const old of root.querySelectorAll(`.${HIDDEN_CLASS}`)) old.classList.remove(HIDDEN_CLASS);
  for (const old of root.querySelectorAll(`.${HIDDEN_TAG_CLASS}`)) old.remove();
}

function paintHidden(root: ShadowRoot | HTMLElement, marks: ReadonlyMap<number, readonly PlaceMark[]>, hidden: HiddenMark): void {
  const targets = new Set((marks.get(hidden.lineId) ?? []).flatMap((mark) => findMarkTarget(root, mark) ?? []));
  for (const el of targets) el.classList.add(HIDDEN_CLASS);
  const [first] = targets;
  if (first === undefined) return;
  const tag = buildHiddenTag(hidden);
  first.append(tag);
  keepTagInView(root, first, tag);
}

/** 화면보다 긴 문단 · 칸은 가운데나 아래에 건 꼬리표가 화면 밖이다 - 지금 보이는 부분의 가운데에 */
function keepTagInView(root: ShadowRoot | HTMLElement, el: HTMLElement, tag: HTMLElement): void {
  const scroller = (root instanceof ShadowRoot ? root.host : root).closest(".ov-scroll");
  if (scroller === null) return;
  const [box, port] = [el.getBoundingClientRect(), scroller.getBoundingClientRect()];
  if (box.height <= port.height) return;
  tag.style.top = `${(Math.max(box.top, port.top) + Math.min(box.bottom, port.bottom)) / 2 - box.top}px`;
  tag.style.transform = "translateY(-50%)";
}

function buildHiddenTag(hidden: HiddenMark): HTMLElement {
  // span이면 문서 스타일(p.Title span 등)의 글꼴 · 색 · 높이를 물려받아 글이 묻힌다 - 그리개 규칙이 모르는 이름으로
  const tag = document.createElement("sopa-hidden-tag");
  tag.className = HIDDEN_TAG_CLASS;
  const button = document.createElement("button");
  button.type = "button";
  button.tabIndex = -1; // 누른 마우스를 위한 것 - 글쇠로는 H가 같은 일을 하고, 초점을 잡으면 Enter(보내기)와 다툰다
  button.setAttribute(SHOW_HIDDEN_ATTR, "");
  button.textContent = hidden.showLabel;
  tag.append(hidden.label, button);
  return tag;
}

export function useOriginalLinks(input: {
  host: RefObject<HTMLElement | null>;
  marks: ReadonlyMap<number, readonly PlaceMark[]>;
  renderedDocId: number | null;
  /** 그린 횟수 - 같은 문서를 다시 그리면(새 DOM) 다시 단다 */
  drawn: number;
  /** 칠할 줄들 - 다른 판에서 짚은 묶음의 줄. undefined면 이 훅은 아무것도 하지 않는다(Documents의 원본 창) */
  linkedIds: readonly number[] | undefined;
  /** 누른 숨은 줄 - 없으면 상자를 걷는다 */
  hidden?: HiddenMark | null;
}): void {
  const { host, marks, renderedDocId, drawn, linkedIds, hidden = null } = input;
  const isOn = linkedIds !== undefined;
  const linkedKey = linkedIds?.join(",") ?? "";

  useEffect(() => {
    const hostEl = host.current;
    if (!isOn || hostEl === null || renderedDocId === null) return;
    stampLines(readRoot(hostEl), marks);
  }, [host, marks, renderedDocId, drawn, isOn]);

  useEffect(() => {
    const hostEl = host.current;
    if (!isOn || hostEl === null || renderedDocId === null) return;
    paintLinked(readRoot(hostEl), marks, linkedKey === "" ? [] : linkedKey.split(",").map(Number));
  }, [host, marks, renderedDocId, drawn, isOn, linkedKey]);

  const { lineId: hiddenLineId, label, showLabel } = hidden ?? { lineId: null, label: "", showLabel: "" };
  useEffect(() => {
    const hostEl = host.current;
    if (hiddenLineId === null || hostEl === null || renderedDocId === null) return;
    const root = readRoot(hostEl);
    paintHidden(root, marks, { lineId: hiddenLineId, label, showLabel });
    // 그린 원본은 판을 닫아도 남아 다른 창이 다시 붙인다 - 상자를 두고 가지 않는다
    return () => clearHidden(root);
  }, [host, marks, renderedDocId, drawn, hiddenLineId, label, showLabel]);
}
