// 원본 종이의 호버 연결(hv1 · hv5 · hv6) - 그린 원본(그림자 뿌리 안)의 줄 자리 문단에 `data-hv="l:<줄 id>"`를 달아 배정 화면의 짚기(lib/use-hover-links.ts)가
// 종이 문단을 그 줄의 묶음으로 읽게 하고, 다른 판에서 짚은 묶음의 문단은 .is-ov-linked(점선 테 + 옅은 칠)로 칠한다. 굴리지 않는다(3-8 - 칠만).
// 자리는 그리기 훅이 짝지은 표지(marks - 서버가 줄마다 보낸 xml_path)다. 고른 줄 칠 · 따라가기(use-original-follow)와 따로 둔다 - 그 칠을 건드리지 않는다.
"use client";

import { useEffect, type RefObject } from "react";

import type { PlaceMark } from "@/lib/original-place-model";

const LINKED_CLASS = "is-ov-linked";

/** 그린 원본의 뿌리 - 그리개는 host의 그림자 뿌리 안에 그린다 */
function readRoot(host: HTMLElement): ShadowRoot | HTMLElement {
  return host.shadowRoot ?? host;
}

/** 표지 하나가 칠하는 요소(p · td · table) - 그린 DOM에 없으면 null */
function findMarkTarget(root: ShadowRoot | HTMLElement, mark: PlaceMark): HTMLElement | null {
  if (mark.id === "") return null;
  const anchor = root instanceof HTMLElement ? root.querySelector(`[id="${mark.id}"]`) : root.getElementById(mark.id);
  return anchor?.closest<HTMLElement>(mark.paint) ?? null;
}

// DOM 바꾸기는 훅 밖 함수로 - 훅 인자(ref)에서 온 값을 훅 안에서 바로 고치면 React 컴파일러 규칙에 걸린다
/** 줄 자리 문단마다 그 줄 id - 문단 하나에 줄이 여럿이면 앞 줄(같은 묶음 안이 대부분이다) */
function stampLines(root: ShadowRoot | HTMLElement, marks: ReadonlyMap<number, readonly PlaceMark[]>): void {
  for (const old of root.querySelectorAll<HTMLElement>("[data-hv]")) delete old.dataset.hv;
  for (const [lineId, list] of marks) {
    for (const mark of list) {
      const el = findMarkTarget(root, mark);
      if (el !== null && el.dataset.hv === undefined) el.dataset.hv = `l:${lineId}`;
    }
  }
}

function paintLinked(root: ShadowRoot | HTMLElement, marks: ReadonlyMap<number, readonly PlaceMark[]>, lineIds: readonly number[]): void {
  for (const old of root.querySelectorAll(`.${LINKED_CLASS}`)) old.classList.remove(LINKED_CLASS);
  for (const lineId of lineIds) for (const mark of marks.get(lineId) ?? []) findMarkTarget(root, mark)?.classList.add(LINKED_CLASS);
}

export function useOriginalLinks(input: {
  host: RefObject<HTMLElement | null>;
  marks: ReadonlyMap<number, readonly PlaceMark[]>;
  renderedDocId: number | null;
  /** 그린 횟수 - 같은 문서를 다시 그리면(새 DOM) 다시 단다 */
  drawn: number;
  /** 칠할 줄들 - 다른 판에서 짚은 묶음의 줄. undefined면 이 훅은 아무것도 하지 않는다(Documents의 원본 창) */
  linkedIds: readonly number[] | undefined;
}): void {
  const { host, marks, renderedDocId, drawn, linkedIds } = input;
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
}
