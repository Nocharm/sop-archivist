// 호버 연결(사용자 결정 2026-12-05 D24, 시안 3-8 hv1~hv8) - 마우스를 올린(또는 키보드로 짚은) 것과 이어진 곳을 정한다. 무엇이 어디로 갔는지는 서버가 푼
// 보낸 곳(ParagraphState의 풀이 - listSentTargetIds)만 읽고(G15), 여기는 그 값을 어느 판의 어느 줄에 칠할지만 정한다. 이벤트 · 머묾 · 재기는 lib/use-hover-links.ts,
// 칠은 판마다의 data-linked(styles: 점선 테 + 아주 옅은 칠). 선 띠의 회색 점선(D13)도 여기서 정한 hoverParagraphId 하나를 읽는다 - 한 길.
// 설계: docs/design/2026-12-05-v2-ui-base.html 3-8 "호버 연결 — 여덟 가지 모두 진행".

import type { ParagraphState } from "@/lib/api-assign";
import { findTobeAnchor, getAnchorKey, listSentTargetIds, type Band, type TobeShown } from "@/lib/link-lines";
import type { ParagraphIndex, ParagraphInfo } from "@/lib/paragraph-model";

/** 짚는 것이 있는 판 - DOM에서는 그 판의 data-hv-pane */
export type HoverPane = "asis" | "tobe" | "sheet" | "paper" | "tobepaper" | "send";
/** g = As-is 문단, n = To-be 문단, l = 원본 종이의 문단(그 판 쪽 줄 - paper는 As-is, tobepaper는 To-be) - 글자는 안쪽 열쇠라 그대로 둔다 */
export type HoverKind = "g" | "n" | "l";

/** 짚은 것 - DOM에서는 `data-hv="g:12"` · `data-hv="n:3,4"`(칩이 여러 곳을 가리키면 쉼표) */
export interface HoverSource {
  pane: HoverPane;
  kind: HoverKind;
  ids: readonly number[];
  /** To-be 문단(`n:`)을 짚었을 때 그것을 품은 As-is 문단 줄 - As-is 줄의 보낸 곳 칩이면 그 문단(선 띠의 회색 점선) */
  paragraph?: number;
}

const PANES: ReadonlySet<string> = new Set<HoverPane>(["asis", "tobe", "sheet", "paper", "tobepaper", "send"]);
const SOURCE_RE = /^([gnl]):(\d+(?:,\d+)*)$/;

/** data-hv-pane · data-hv 두 값을 읽는다 - 모르는 판 · 꼴이면 null(짚지 않는다) */
export function parseHoverSource(pane: string | undefined, raw: string | undefined): HoverSource | null {
  if (pane === undefined || raw === undefined || !PANES.has(pane)) return null;
  const match = SOURCE_RE.exec(raw);
  if (match === null) return null;
  return { pane: pane as HoverPane, kind: match[1] as HoverKind, ids: match[2].split(",").map(Number) };
}

/** 같은 짚기인가 - 같은 줄 안에서 칸 · 칩 사이를 움직여도 다시 그리지 않게 */
export function isSameHoverSource(a: HoverSource | null, b: HoverSource | null): boolean {
  if (a === null || b === null) return a === b;
  return a.pane === b.pane && a.kind === b.kind && a.paragraph === b.paragraph && a.ids.length === b.ids.length && a.ids.every((id, at) => id === b.ids[at]);
}

/** 서버 풀이를 양쪽으로 편 것 - As-is 문단 → 간 To-be 문단, To-be 문단 → 거기로 간 As-is 문단(As-is 차례), 줄 → 그 As-is 문단 · To-be 줄 → 그 To-be 문단 */
export interface HoverIndex {
  targetsBySource: ReadonlyMap<number, readonly number[]>;
  sourcesByTarget: ReadonlyMap<number, readonly number[]>;
  paragraphByLine: ReadonlyMap<number, number>;
  tobeParagraphByLine: ReadonlyMap<number, number>;
}

/** 받은 수 배지(countSourcesByTarget)와 같은 읽기 - As-is 문단 하나는 To-be 문단마다 한 번. infos는 As-is 문단(문서 · 문단 차례), tobeIndex는 To-be 종이의 줄을 읽는다 */
export function buildHoverIndex(states: ReadonlyMap<number, ParagraphState>, infos: readonly ParagraphInfo[], tobeIndex?: ParagraphIndex): HoverIndex {
  const targetsBySource = new Map<number, number[]>();
  const sourcesByTarget = new Map<number, number[]>();
  const paragraphByLine = new Map<number, number>();
  const tobeParagraphByLine = new Map<number, number>();
  for (const { paragraph, lines } of tobeIndex?.values() ?? []) for (const line of lines) tobeParagraphByLine.set(line.id, paragraph.id);
  for (const { paragraph, lines } of infos) {
    for (const line of lines) paragraphByLine.set(line.id, paragraph.id);
    const targetIds = listSentTargetIds(states.get(paragraph.id));
    if (targetIds.length === 0) continue;
    targetsBySource.set(paragraph.id, targetIds);
    for (const targetId of targetIds) {
      const list = sourcesByTarget.get(targetId);
      if (list === undefined) sourcesByTarget.set(targetId, [paragraph.id]);
      else list.push(paragraph.id);
    }
  }
  return { targetsBySource, sourcesByTarget, paragraphByLine, tobeParagraphByLine };
}

/** 판마다 칠할 것 - asis · sheet · paper는 As-is 문단 id, targets(To-be Tree) · tobePaper(To-be 원본 종이)는 To-be 문단 id(그릴 줄은 resolveLinkedAnchors) */
export interface HoverLinks {
  asis: ReadonlySet<number>;
  sheet: ReadonlySet<number>;
  paper: ReadonlySet<number>;
  targets: ReadonlySet<number>;
  tobePaper: ReadonlySet<number>;
  /** 선 띠의 회색 점선을 그을 As-is 문단 - As-is 줄(그 줄의 칩 포함)에 올렸을 때만(시안 drawLinks) */
  hoverParagraphId: number | null;
}

const NO_IDS: ReadonlySet<number> = new Set();
export const NO_HOVER_LINKS: HoverLinks = { asis: NO_IDS, sheet: NO_IDS, paper: NO_IDS, targets: NO_IDS, tobePaper: NO_IDS, hoverParagraphId: null };

function collect(ids: readonly number[], map: ReadonlyMap<number, readonly number[]>): Set<number> {
  const out = new Set<number>();
  for (const id of ids) for (const one of map.get(id) ?? []) out.add(one);
  return out;
}

/**
 * 짚은 것 → 이어진 곳(3-8). 짚은 판 자신은 칠하지 않는다(짚은 줄은 호버 바탕이 이미 있다).
 * hv1 As-is 줄 → 간 To-be 문단 · 원본 문단 · 시트 행 / hv2 To-be 문단 → 거기로 간 As-is 문단(줄 · 행 · 문단) / hv3 · hv4 보낸 곳 칩 · 추천 카드 → Tree의 그 To-be 문단만 /
 * hv5 시트 행 → As-is 줄 · 원본 문단(· 간 To-be 문단) / hv6 원본 문단 → 그 줄의 As-is 문단 / To-be 원본 문단 → 그 줄의 To-be 문단(· 거기로 간 As-is 문단, hv2와 같다)
 */
export function planHoverLinks(source: HoverSource | null, index: HoverIndex): HoverLinks {
  if (source === null) return NO_HOVER_LINKS;
  if (source.pane === "tobepaper") {
    const targetIds = source.kind === "l" ? source.ids.flatMap((lineId) => index.tobeParagraphByLine.get(lineId) ?? []) : [];
    if (targetIds.length === 0) return NO_HOVER_LINKS;
    const sources = collect(targetIds, index.sourcesByTarget);
    return { asis: sources, sheet: sources, paper: sources, targets: new Set(targetIds), tobePaper: NO_IDS, hoverParagraphId: null };
  }
  if (source.kind === "n") {
    const targets = new Set(source.ids);
    if (source.pane !== "tobe") return { ...NO_HOVER_LINKS, targets, tobePaper: targets, hoverParagraphId: source.pane === "asis" ? (source.paragraph ?? null) : null };
    const sources = collect(source.ids, index.sourcesByTarget);
    return { asis: sources, sheet: sources, paper: sources, targets: NO_IDS, tobePaper: targets, hoverParagraphId: null };
  }
  const paragraphIds = source.kind === "g" ? source.ids : source.ids.flatMap((lineId) => index.paragraphByLine.get(lineId) ?? []);
  if (paragraphIds.length === 0) return NO_HOVER_LINKS;
  const sources = new Set(paragraphIds);
  const targets = collect(paragraphIds, index.targetsBySource);
  return {
    asis: source.pane === "asis" ? NO_IDS : sources,
    sheet: source.pane === "sheet" ? NO_IDS : sources,
    paper: source.pane === "paper" ? NO_IDS : sources,
    targets,
    tobePaper: targets,
    hoverParagraphId: source.pane === "asis" && paragraphIds.length === 1 ? paragraphIds[0] : null,
  };
}

/** 짚을 To-be 문단 → To-be Tree에서 그 문단이 그려진 줄의 열쇠(n · g · d) - 선 끝과 같은 규칙(findTobeAnchor): 접혔으면 펼친 윗문단, 거름으로 빠졌으면 그 틈 줄 */
export function resolveLinkedAnchors(targets: ReadonlySet<number>, index: ParagraphIndex, shown: TobeShown): ReadonlySet<string> {
  const anchors = new Set<string>();
  for (const targetId of targets) {
    const anchor = findTobeAnchor(targetId, index, shown);
    if (anchor !== null) anchors.add(getAnchorKey(anchor));
  }
  return anchors;
}

/** 문단 행 하나의 글 - 번호 + 제목(번호 없는 문단은 제목만) */
function formatPathPart(info: ParagraphInfo): string {
  const { label, title } = info.paragraph;
  if (label === "") return title;
  return title === "" ? label : `${label} ${title}`;
}

/** hv3: To-be 문단의 온 경로 - 문서 › 장 › 절(번호 + 제목). 칩은 가장 깊은 번호만 보이므로 툴팁이 이것을 싣는다. 여럿이면 " · "로 */
export function formatTargetPaths(targetIds: readonly number[], index: ParagraphIndex): string {
  const paths: string[] = [];
  for (const targetId of targetIds) {
    const info = index.get(targetId);
    if (info === undefined) continue;
    const parts: string[] = [];
    for (let at: ParagraphInfo | undefined = info; at !== undefined; at = at.parentId === null ? undefined : index.get(at.parentId)) parts.unshift(formatPathPart(at));
    parts.unshift(info.document.doc_no || info.document.title);
    paths.push(parts.join(" › "));
  }
  return paths.join(" · ");
}

/** 받은 수 배지 툴팁에 실을 As-is 번호 수 - 넘으면 "+n" */
export const FROM_KEYS_MAX = 6;

/** hv2: To-be 문단마다 거기로 간 As-is 문단 번호("7.1 · 7.2.1", 번호 없는 문단은 제목) - 받은 수 배지의 툴팁. asisIndex는 As-is 문단 색인 */
export function buildFromKeys(index: HoverIndex, asisIndex: ParagraphIndex, max = FROM_KEYS_MAX): Map<number, string> {
  const keyOf = (paragraphId: number) => {
    const paragraph = asisIndex.get(paragraphId)?.paragraph;
    return paragraph === undefined ? `#${paragraphId}` : paragraph.label || paragraph.title;
  };
  const out = new Map<number, string>();
  for (const [targetId, sourceIds] of index.sourcesByTarget) {
    const keys = sourceIds.slice(0, max).map(keyOf);
    out.set(targetId, sourceIds.length > max ? `${keys.join(" · ")} +${sourceIds.length - max}` : keys.join(" · "));
  }
  return out;
}

/**
 * 판 가장자리의 "↑ n more above · ↓ n more below"(3-8: 화면 밖이면 칠만 하고 굴리지 않는다) - 보이는 띠에서 온전히 위 · 아래로 벗어난 줄을 센다(반쯤 보이면 보이는 것).
 * expected - 칠할 줄의 수. 그려진 줄보다 많으면 아직 붙이지 않은 아래 구간(useProgressiveList)이라 아래로 센다
 */
export function countOffscreen(rows: readonly Band[], band: Band, expected = rows.length): { up: number; down: number } {
  let up = 0;
  let down = Math.max(0, expected - rows.length);
  for (const row of rows) {
    if (row.bottom <= band.top) up += 1;
    else if (row.top >= band.bottom) down += 1;
  }
  return { up, down };
}
