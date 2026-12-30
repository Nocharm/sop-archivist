// 원본 보기의 탭 - 그리개는 탭 글자를 늘 같은 폭의 빈칸(em space)으로 그린다. 문서의 탭 멈춤(lib/original-format-model)까지 그 빈칸을 늘린다.
// 폭은 글자 사이(letter-spacing)로 - 상자로 바꾸면 밑줄 친 탭(서명란)의 줄이 끊긴다. 이어 붙이고 쪽 번호를 채운 뒤에 부른다.

import { findTabStop, type TabStop } from "@/lib/original-format-model";

/** 문단의 탭 멈춤(JSON) / 종이 뿌리의 기본 탭 간격(px) */
export const TABS_ATTR = "data-ov-tabs";
export const TAB_EVERY_ATTR = "data-ov-tab-every";

const TAB_GLYPH_RE = /^\p{Zs}$/u;
const LEADER_STYLE: Record<NonNullable<TabStop["leader"]>, string> = {
  dot: "underline dotted 1px",
  dash: "underline dashed 1px",
  line: "underline solid 1px",
  middle: "line-through dotted 1px",
};

/** 문단 안의 글자 노드와 통째로 놓이는 것(그림 · 도형 상자)을 문서 차례로 */
function listLeaves(p: HTMLElement): Node[] {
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
function readScale(el: HTMLElement, rect: DOMRect): number {
  const scale = el.offsetWidth > 0 && rect.width > 0 ? rect.width / el.offsetWidth : 1;
  return Math.abs(scale - 1) < 0.01 ? 1 : scale;
}

function readRects(leaf: Node): DOMRect[] {
  if (leaf instanceof Element) return [leaf.getBoundingClientRect()];
  const range = (leaf.ownerDocument as Document).createRange();
  range.selectNodeContents(leaf);
  // 배치가 없는 환경(jsdom)에는 없다
  return typeof range.getClientRects === "function" ? [...range.getClientRects()] : [];
}

/** 그리개가 그린 탭 - run(span) 안의 span에 빈칸 글자 하나 */
function isTab(leaf: Node): boolean {
  const el = leaf.parentElement;
  return leaf.nodeType === Node.TEXT_NODE && TAB_GLYPH_RE.test(leaf.nodeValue ?? "") && leaf.nodeValue !== " " && el?.tagName === "SPAN" && el.childNodes.length === 1 && el.parentElement?.tagName !== "P" && el.parentElement?.tagName !== "A";
}

type TabJob = { p: HTMLElement; stops: TabStop[]; leaves: Node[]; tabs: number[]; textAlign: string };

function planTab(job: TabJob, round: number, every: number): { el: HTMLElement; width: number; leader: TabStop["leader"] } | null {
  const { p, leaves, tabs } = job;
  const base = p.getBoundingClientRect();
  const el = leaves[tabs[round]].parentElement as HTMLElement;
  if (base.width === 0) return null;
  const scale = readScale(p, base);
  const style = getComputedStyle(p);
  const px = (value: string) => Number.parseFloat(value) || 0;
  const origin = base.left / scale - px(style.marginLeft);
  const own = el.getBoundingClientRect();
  const pen = own.left / scale - origin;
  const right = base.right / scale - origin;
  const stop = findTabStop({
    pen,
    stops: job.stops,
    hangingAt: px(style.textIndent) < 0 ? px(style.marginLeft) : null,
    every,
    right,
    margin: right + px(style.marginRight),
  });
  if (stop === null) return null;
  let room = stop.pos - pen;
  if (stop.align !== "left") {
    // 맞출 글은 다음 탭이나 줄바꿈(br) 앞까지
    const after = leaves.slice(tabs[round] + 1, tabs[round + 1]);
    const broken = after.findIndex((leaf) => leaf.nodeName === "BR");
    const text = (broken < 0 ? after : after.slice(0, broken)).reduce((sum, leaf) => sum + readRects(leaf).reduce((all, rect) => all + rect.width, 0), 0) / scale;
    room -= Math.max(stop.align === "right" ? text : text / 2, stop.pos + text - right); // 들여쓴 오른쪽 끝을 넘으면 다음 줄로 떨어진다
    room -= 0.5; // 오른쪽 끝에 딱 맞춘 글이 반올림으로 다음 줄로 넘어가지 않게
  }
  return { el, width: Math.max(0, room) - own.width / scale, leader: stop.leader };
}

/**
 * 탭마다 멈춤까지의 폭을 준다 - 문단들의 n번째 탭을 한꺼번에 재고 한꺼번에 쓴다(탭마다 배치를 다시 하지 않게).
 * 이어 붙이고 쪽 번호를 채운 뒤에 부른다(joinSheets).
 */
export function fitTabs(root: HTMLElement): void {
  const every = Number(root.getAttribute(TAB_EVERY_ATTR));
  const jobs: TabJob[] = [];
  for (const p of root.querySelectorAll<HTMLElement>(`.sopa-ov-wrapper p[${TABS_ATTR}]`)) {
    const leaves = listLeaves(p);
    const tabs = leaves.flatMap((leaf, index) => (isTab(leaf) ? [index] : []));
    if (tabs.length > 0) jobs.push({ p, stops: JSON.parse(p.getAttribute(TABS_ATTR) ?? "[]") as TabStop[], leaves, tabs, textAlign: p.style.textAlign });
  }
  // 양쪽 · 가운데 맞춤이 자리를 흔들지 않게 왼쪽 맞춤으로 재고 되돌린다
  for (const { p } of jobs) p.style.textAlign = "left";
  const rounds = Math.max(0, ...jobs.map((job) => job.tabs.length));
  for (let round = 0; round < rounds; round += 1) {
    const plans = jobs.flatMap((job) => (round < job.tabs.length ? (planTab(job, round, every) ?? []) : []));
    for (const { el, width, leader } of plans) {
      el.style.letterSpacing = `${width.toFixed(2)}px`;
      if (leader === null) continue;
      el.style.textDecoration = LEADER_STYLE[leader];
      el.style.textUnderlineOffset = "0px";
    }
  }
  for (const { p, textAlign } of jobs) p.style.textAlign = textAlign;
}
