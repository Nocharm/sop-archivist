// 원본 보기의 쪽 경계 - 긴 문단을 줄에서 나누고, 세로로 합친 칸을 다음 쪽 표에 이어 준다. 어디서 나눌지는 lib/original-page-model.ts planLineSplit.
// 나눈 조각은 PART_ATTR로 한 문단(칸)임을 남긴다 - 표지는 첫 조각에만 있고, 색칠 · 호버는 lib/original-target.ts가 조각까지 찾는다.

import { PAGE_SLACK_PX, planLineSplit } from "@/lib/original-page-model";
import { PART_ATTR } from "@/lib/original-target";

import { readLineBox } from "./original-type";

/** 뒤가 다음 쪽으로 이어지는 조각 / 앞 쪽에서 이어진 조각 */
export const CUT_CLASS = "sopa-ov-cut";
export const REST_CLASS = "sopa-ov-rest";
/** 외톨이 줄을 막지 않는 문단 · 나누지 않는 문단(lib/original-format-model) */
export const WIDOW_ATTR = "data-ov-widow";
export const KEEP_ATTR = "data-ov-keep";

/** 한 글 안에서 줄이 시작하는 자리 - leaf는 글자 노드이거나 통째로 놓이는 것(그림 등). floated = 그 줄에 매달려 옆으로 뜬 그림의 아래 */
type Line = { top: number; bottom: number; floated: number; right: number; leaf: Node; isLeafStart: boolean };

/** 줄이 이만큼 차 있으면 찬 줄로 본다 */
const FULL_LINE_SHARE = 0.9;

let partCount = 0;

/** 나뉜 두 조각을 잇는다 - 뒷조각은 번호 · 들여쓰기 · 위 여백이 없다(SPLIT_CSS) */
export function linkParts(first: HTMLElement, rest: HTMLElement): void {
  const key = first.getAttribute(PART_ATTR) ?? String((partCount += 1));
  first.setAttribute(PART_ATTR, key);
  rest.setAttribute(PART_ATTR, key);
  first.classList.add(CUT_CLASS);
  rest.classList.add(REST_CLASS);
}

/** 쪽 끝에서 나뉜 문단의 끝줄도 양쪽 맞춤이면 꽉 채운다 - Word가 저장해 둔 자리에서 나뉜 것은 이 화면의 줄이 덜 찼을 수 있어, 거의 찬 줄만 */
export function justifyCutLine(p: HTMLElement): void {
  const style = getComputedStyle(p);
  const last = readLines(p).at(-1);
  const width = p.clientWidth - (Number.parseFloat(style.paddingRight) || 0);
  if (last !== undefined && last.right >= width * FULL_LINE_SHARE) fillLastLine(p);
}

/** 끝줄까지 양쪽 맞춤 - 줄바꿈(br)이 든 문단은 그 앞 짧은 줄들도 함께 벌어져 두지 않는다 */
function fillLastLine(p: HTMLElement): void {
  if (p.querySelector("br") === null && getComputedStyle(p).textAlign === "justify") p.style.textAlignLast = "justify";
}

/** 문단 안의 글자 노드와 통째로 놓이는 것(그림 · 도형 상자)을 문서 차례로 */
export function listLeaves(p: HTMLElement): Node[] {
  const leaves: Node[] = [];
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.nodeValue !== "") leaves.push(node);
    } else if (node instanceof Element) {
      const isWhole = /^(?:img|svg|canvas|br)$/i.test(node.tagName) || (node !== p && /^(?:inline-|block|flex|table)/.test(getComputedStyle(node).display));
      if (isWhole) leaves.push(node);
      else for (const child of node.childNodes) visit(child);
    }
  };
  visit(p);
  return leaves;
}

/** 요소의 화면 크기 ÷ 배치 크기 - 창이 커지며 열리는 동안에도 배치 크기로 재게. 배치 크기는 정수로 반올림된 값이라 거의 1이면 1로 본다 */
export function readScale(el: HTMLElement, rect: DOMRect): number {
  const scale = el.offsetWidth > 0 && rect.width > 0 ? rect.width / el.offsetWidth : 1;
  return Math.abs(scale - 1) < 0.01 ? 1 : scale;
}

export function readRects(leaf: Node): DOMRect[] {
  if (leaf instanceof Element) return [leaf.getBoundingClientRect()];
  const range = (leaf.ownerDocument as Document).createRange();
  range.selectNodeContents(leaf);
  // 배치가 없는 환경(jsdom)에는 없다
  return typeof range.getClientRects === "function" ? [...range.getClientRects()] : [];
}

function isFloated(el: Element): boolean {
  const { cssFloat } = getComputedStyle(el);
  return cssFloat !== "" && cssFloat !== "none";
}

/** 문단의 줄들 - top · bottom은 문단 위에서 잰 글자 상자(px) */
function readLines(p: HTMLElement): Line[] {
  const base = p.getBoundingClientRect();
  const scale = readScale(p, base);
  const lines: Line[] = [];
  let pending = 0; // 첫 글 앞에 매달린 그림
  for (const leaf of listLeaves(p)) {
    if (leaf instanceof Element && isFloated(leaf)) {
      const bottom = (leaf.getBoundingClientRect().bottom - base.top) / scale;
      const line = lines.at(-1);
      if (line === undefined) pending = Math.max(pending, bottom);
      else line.floated = Math.max(line.floated, bottom);
      continue;
    }
    for (const [index, rect] of readRects(leaf).entries()) {
      if (rect.width === 0 && rect.height === 0) continue;
      const top = (rect.top - base.top) / scale;
      const bottom = (rect.bottom - base.top) / scale;
      const right = (rect.right - base.left) / scale;
      const line = lines.at(-1);
      if (line === undefined || (top + bottom) / 2 > line.bottom) lines.push({ top, bottom, floated: lines.length === 0 ? pending : 0, right, leaf, isLeafStart: index === 0 });
      else {
        line.top = Math.min(line.top, top);
        line.bottom = Math.max(line.bottom, bottom);
        line.right = Math.max(line.right, right);
      }
    }
  }
  return lines;
}

/** 그 글 바로 앞 - 글로 시작하는 바깥 요소까지 올라가고, 앞에 붙은 표지(각주 참조 등)는 글과 함께 간다 */
export function findNodeStart(p: HTMLElement, leaf: Node): { node: Node; offset: number } {
  const isMark = (node: Node | null) => node instanceof Element && node.tagName === "SPAN" && node.id !== "" && node.childNodes.length === 0;
  let node = leaf;
  for (;;) {
    while (isMark(node.previousSibling)) node = node.previousSibling as Node;
    if (node.previousSibling !== null || node.parentNode === p || node.parentNode === null) break;
    node = node.parentNode;
  }
  const parent = node.parentNode as Node;
  return { node: parent, offset: [...parent.childNodes].indexOf(node as ChildNode) };
}

/** 그 줄이 시작하는 자리 - 글자 노드 가운데면 앞 줄 아래로 내려간 첫 글자를 찾는다 */
function findLineStart(p: HTMLElement, lines: readonly Line[], index: number): { node: Node; offset: number } {
  const { leaf, isLeafStart } = lines[index];
  if (isLeafStart) return findNodeStart(p, leaf);
  const base = p.getBoundingClientRect();
  const scale = readScale(p, base);
  const range = p.ownerDocument.createRange();
  const text = leaf.nodeValue ?? "";
  for (let at = 0; at < text.length; at += 1) {
    range.setStart(leaf, at);
    range.setEnd(leaf, at + 1);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    if (((rect.top + rect.bottom) / 2 - base.top) / scale > lines[index - 1].bottom) return { node: leaf, offset: at };
  }
  return { node: leaf, offset: text.length };
}

/** 그 자리에서 문단을 둘로 - 뒷조각을 돌려준다(붙이지 않는다). 표지 · 번호는 앞조각에만 남는다 */
export function cutParagraph(p: HTMLElement, node: Node, offset: number): HTMLElement {
  const range = p.ownerDocument.createRange();
  range.setStart(node, offset);
  range.setEnd(p, p.childNodes.length);
  const tail = range.extractContents();
  // 나눈 자리에 걸친 요소는 양쪽에 같은 id로 남는다
  for (let el = tail.firstElementChild; el !== null; el = el.firstElementChild) if (el.id !== "" && [...p.querySelectorAll("[id]")].some((kept) => kept.id === el.id)) el.removeAttribute("id");
  const rest = p.cloneNode(false) as HTMLElement;
  rest.removeAttribute("id");
  delete rest.dataset.ovNum;
  rest.append(tail);
  linkParts(p, rest);
  fillLastLine(p);
  return rest;
}

export interface LineRoom {
  /** 문단 위 테두리부터 남은 자리(px) */
  room: number;
  /** 쪽 하나의 자리 */
  usable: number;
  /** 쪽의 첫 문단인가 */
  isAtTop: boolean;
  /** 문단 위에서 잰 자리(px)까지의 각주 높이 */
  readNotes?: (bottom: number) => number;
  /** 외톨이 줄 · 나누지 않음을 따르는가 - 표 칸 안에서는 줄만 센다 */
  isPlain?: boolean;
}

/** over = 이 쪽에 남는 끝줄이 자리를 넘는 만큼(px) - 아래 여백에 걸친다 */
export type ParagraphSplit = { kind: "all"; over: number } | { kind: "move" } | { kind: "cut"; node: Node; offset: number; over: number };

/** 문단을 이 자리에서 어떻게 할지 - 읽기만 한다 */
export function planParagraph(p: HTMLElement, input: LineRoom): ParagraphSplit {
  const lines = readLines(p);
  if (lines.length === 0) return { kind: "move" };
  // 글자 상자가 아니라 줄 상자의 아래로 - 끝줄의 남는 간격(배수 · 격자)은 Word도 아래 여백에 걸친다. 그림 줄은 그림이 줄 높이다
  const { height, hang } = readLineBox(p);
  const slack = Math.max(PAGE_SLACK_PX, hang);
  const bottoms = lines.map((line) => {
    const own = line.bottom - line.top;
    return Math.max(line.bottom + (own > height * 2 ? 0 : (height - own) / 2), line.floated) + (input.readNotes?.(line.bottom) ?? 0);
  });
  const isStart = !p.classList.contains(REST_CLASS);
  const count = planLineSplit({
    bottoms,
    room: input.room + slack,
    isStart,
    isAtTop: input.isAtTop,
    isWidowAllowed: input.isPlain === true || p.hasAttribute(WIDOW_ATTR),
    isKept: input.isPlain !== true && p.hasAttribute(KEEP_ATTR) && p.offsetHeight <= input.usable,
  });
  if (count === 0) return { kind: "move" };
  const past = bottoms[count - 1] - input.room;
  const over = past > 0 && past <= slack ? past : 0;
  return count === lines.length ? { kind: "all", over } : { kind: "cut", ...findLineStart(p, lines, count), over };
}

/** 표 격자에서 이 칸이 시작하는 열 */
function readColumn(cell: HTMLTableCellElement): number {
  let column = 0;
  for (let prev = cell.previousElementSibling; prev !== null; prev = prev.previousElementSibling) column += (prev as HTMLTableCellElement).colSpan;
  return column;
}

/** 머리 줄 사본의 합친 칸이 머리 밖까지 뻗지 않게 */
export function clampRowSpans(rows: readonly HTMLElement[]): void {
  rows.forEach((row, index) => {
    for (const cell of row.children as HTMLCollectionOf<HTMLTableCellElement>) if (cell.rowSpan > rows.length - index) cell.rowSpan = rows.length - index;
  });
}

/**
 * rows[cut]부터 다음 쪽으로 갈 때 경계에 걸친 세로 합친 칸을 이어 준다 - 그리개는 이어지는 칸을 숨겨 두고(display: none) 첫 칸을 rowSpan으로 늘린다.
 * 그대로 옮기면 다음 쪽 표에 그 열이 없어 뒤 칸이 왼쪽으로 밀린다. 위 줄들의 높이에 들지 않는 글은 이어진 칸으로 넘긴다. 줄을 옮기기 전에 부른다.
 */
export function carryMergedCells(rows: readonly HTMLElement[], cut: number): void {
  const below = [...rows[cut].children] as HTMLTableCellElement[];
  const plans = rows.slice(0, cut).flatMap((row, index) =>
    ([...row.children] as HTMLTableCellElement[]).flatMap((cell) => {
      if (cell.rowSpan <= cut - index) return [];
      const column = readColumn(cell);
      const twin = below.find((one) => one.style.display === "none" && readColumn(one) === column);
      if (twin === undefined) return [];
      const room = rows[cut - 1].offsetTop + rows[cut - 1].offsetHeight - row.offsetTop;
      return [{ cell, twin, above: cut - index, tail: planCellTail(cell, room) }];
    }),
  );
  for (const { cell, twin, above, tail } of plans) {
    twin.rowSpan = cell.rowSpan - above;
    cell.rowSpan = above;
    twin.style.display = "";
    linkParts(cell, twin);
    if (tail === null) continue;
    const rest = tail.split === null ? [] : [cutParagraph(tail.kids[0], tail.split.node, tail.split.offset)];
    twin.replaceChildren(...rest, ...tail.kids.slice(rest.length));
  }
}

/** 합친 칸의 글 가운데 room에 들지 않는 것 - 다 들면 null. 첫 글도 들지 않으면 그대로 둔다(칸이 비지 않게) */
function planCellTail(cell: HTMLElement, room: number): { kids: HTMLElement[]; split: { node: Node; offset: number } | null } | null {
  const kids = [...cell.children] as HTMLElement[];
  const padding = Number.parseFloat(getComputedStyle(cell).paddingTop) || 0;
  const shift = (kids[0]?.offsetTop ?? 0) - padding; // 가운데 · 아래 맞춤으로 내려간 만큼
  const over = kids.findIndex((kid) => kid.offsetTop + kid.offsetHeight - shift > room + PAGE_SLACK_PX);
  if (over < 0) return null;
  const kid = kids[over];
  const plan = kid.tagName === "P" ? planParagraph(kid, { room: room - (kid.offsetTop - shift), usable: room, isAtTop: over === 0, isPlain: true }) : null;
  if (plan?.kind === "cut") return { kids: kids.slice(over), split: plan };
  const from = plan?.kind === "all" ? over + 1 : over;
  return from === 0 || from >= kids.length ? null : { kids: kids.slice(from), split: null };
}

/** 나뉜 조각의 모양 - 뒷조각은 이어지는 글이라 번호 · 첫 줄 들여쓰기 · 위 여백 · 위 테두리가 없다 */
export const SPLIT_CSS = `
p.${REST_CLASS} { margin-top: 0 !important; padding-top: 0 !important; border-top: none !important; text-indent: 0 !important; display: block !important; }
p.${REST_CLASS}::before { content: none !important; }
p.${CUT_CLASS} { margin-bottom: 0 !important; padding-bottom: 0 !important; border-bottom: none !important; }
`;
