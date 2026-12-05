// 호버 연결(사용자 결정 2026-12-05 D24, 시안 3-8 hv1~hv8) - 마우스를 올린(또는 키보드로 짚은) 것과 이어진 곳을 정한다. 무엇이 어디로 갔는지는 서버가 푼
// 보낸 곳(GroupState의 풀이 - listSentNodeIds)만 읽고(G15), 여기는 그 값을 어느 판의 어느 줄에 칠할지만 정한다. 이벤트 · 머묾 · 재기는 lib/use-hover-links.ts,
// 칠은 판마다의 data-linked(styles: 점선 테 + 아주 옅은 칠). 선 띠의 회색 점선(D13)도 여기서 정한 hoverGroupId 하나를 읽는다 - 한 길.
// 설계: docs/design/2026-12-05-v2-ui-base.html 3-8 "호버 연결 — 여덟 가지 모두 진행".

import type { GroupState } from "@/lib/api-assign";
import type { GroupEntry, NodeIndex } from "@/lib/assign-model";
import { findTobeAnchor, getAnchorKey, listSentNodeIds, type Band, type TobeShown } from "@/lib/link-lines";

/** 짚는 것이 있는 판 - DOM에서는 그 판의 data-hv-pane */
export type HoverPane = "asis" | "tobe" | "sheet" | "paper" | "send";
/** g = As-is 묶음, n = To-be 섹션, l = As-is 줄(원본 종이의 문단) */
export type HoverKind = "g" | "n" | "l";

/** 짚은 것 - DOM에서는 `data-hv="g:12"` · `data-hv="n:3,4"`(칩이 여러 곳을 가리키면 쉼표) */
export interface HoverSource {
  pane: HoverPane;
  kind: HoverKind;
  ids: readonly number[];
  /** 섹션(`n:`)을 짚었을 때 그것을 품은 묶음 줄 - As-is 줄의 보낸 곳 칩이면 그 묶음(선 띠의 회색 점선) */
  group?: number;
}

const PANES: ReadonlySet<string> = new Set<HoverPane>(["asis", "tobe", "sheet", "paper", "send"]);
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
  return a.pane === b.pane && a.kind === b.kind && a.group === b.group && a.ids.length === b.ids.length && a.ids.every((id, at) => id === b.ids[at]);
}

/** 서버 풀이를 양쪽으로 편 것 - 묶음 → 간 섹션, 섹션 → 거기로 간 묶음(As-is 차례), 줄 → 그 묶음 */
export interface HoverIndex {
  nodesByGroup: ReadonlyMap<number, readonly number[]>;
  groupsByNode: ReadonlyMap<number, readonly number[]>;
  groupByLine: ReadonlyMap<number, number>;
}

/** 받은 수 배지(countGroupsByNode)와 같은 읽기 - 묶음 하나는 섹션마다 한 번 */
export function buildHoverIndex(states: ReadonlyMap<number, GroupState>, entries: readonly GroupEntry[]): HoverIndex {
  const nodesByGroup = new Map<number, number[]>();
  const groupsByNode = new Map<number, number[]>();
  const groupByLine = new Map<number, number>();
  for (const { group } of entries) {
    for (const line of group.lines) groupByLine.set(line.id, group.id);
    const nodeIds = listSentNodeIds(states.get(group.id));
    if (nodeIds.length === 0) continue;
    nodesByGroup.set(group.id, nodeIds);
    for (const nodeId of nodeIds) {
      const list = groupsByNode.get(nodeId);
      if (list === undefined) groupsByNode.set(nodeId, [group.id]);
      else list.push(group.id);
    }
  }
  return { nodesByGroup, groupsByNode, groupByLine };
}

/** 판마다 칠할 것 - asis · sheet · paper는 묶음 id, nodes는 섹션 id(그릴 줄은 resolveLinkedAnchors) */
export interface HoverLinks {
  asis: ReadonlySet<number>;
  sheet: ReadonlySet<number>;
  paper: ReadonlySet<number>;
  nodes: ReadonlySet<number>;
  /** 선 띠의 회색 점선을 그을 묶음 - As-is 줄(그 줄의 칩 포함)에 올렸을 때만(시안 drawLinks) */
  hoverGroupId: number | null;
}

const NO_IDS: ReadonlySet<number> = new Set();
export const NO_HOVER_LINKS: HoverLinks = { asis: NO_IDS, sheet: NO_IDS, paper: NO_IDS, nodes: NO_IDS, hoverGroupId: null };

function collect(ids: readonly number[], map: ReadonlyMap<number, readonly number[]>): Set<number> {
  const out = new Set<number>();
  for (const id of ids) for (const one of map.get(id) ?? []) out.add(one);
  return out;
}

/**
 * 짚은 것 → 이어진 곳(3-8). 짚은 판 자신은 칠하지 않는다(짚은 줄은 호버 바탕이 이미 있다).
 * hv1 As-is 줄 → 간 섹션 · 원본 문단 · 시트 행 / hv2 To-be 섹션 → 거기로 간 묶음(줄 · 행 · 문단) / hv3 · hv4 보낸 곳 칩 · 추천 카드 → Tree의 그 섹션만 /
 * hv5 시트 행 → As-is 줄 · 원본 문단(· 간 섹션) / hv6 원본 문단 → 그 줄의 묶음
 */
export function planHoverLinks(source: HoverSource | null, index: HoverIndex): HoverLinks {
  if (source === null) return NO_HOVER_LINKS;
  if (source.kind === "n") {
    if (source.pane !== "tobe") return { ...NO_HOVER_LINKS, nodes: new Set(source.ids), hoverGroupId: source.pane === "asis" ? (source.group ?? null) : null };
    const groups = collect(source.ids, index.groupsByNode);
    return { asis: groups, sheet: groups, paper: groups, nodes: NO_IDS, hoverGroupId: null };
  }
  const groupIds = source.kind === "g" ? source.ids : source.ids.flatMap((lineId) => index.groupByLine.get(lineId) ?? []);
  if (groupIds.length === 0) return NO_HOVER_LINKS;
  const groups = new Set(groupIds);
  return {
    asis: source.pane === "asis" ? NO_IDS : groups,
    sheet: source.pane === "sheet" ? NO_IDS : groups,
    paper: source.pane === "paper" ? NO_IDS : groups,
    nodes: collect(groupIds, index.nodesByGroup),
    hoverGroupId: source.pane === "asis" && groupIds.length === 1 ? groupIds[0] : null,
  };
}

/** 짚을 섹션 → To-be Tree에서 그 섹션이 그려진 줄의 열쇠(n · g · d) - 선 끝과 같은 규칙(findTobeAnchor): 접혔으면 펼친 윗마디, 거름으로 빠졌으면 그 틈 줄 */
export function resolveLinkedAnchors(nodes: ReadonlySet<number>, index: NodeIndex, shown: TobeShown): ReadonlySet<string> {
  const anchors = new Set<string>();
  for (const nodeId of nodes) {
    const anchor = findTobeAnchor(nodeId, index, shown);
    if (anchor !== null) anchors.add(getAnchorKey(anchor));
  }
  return anchors;
}

/** hv3: 섹션의 온 경로 - 문서 › 장 › 절(번호 + 제목). 칩은 가장 깊은 번호만 보이므로 툴팁이 이것을 싣는다. 여럿이면 " · "로 */
export function formatNodePaths(nodeIds: readonly number[], index: NodeIndex): string {
  const paths: string[] = [];
  for (const nodeId of nodeIds) {
    const info = index.get(nodeId);
    if (info === undefined) continue;
    const parts: string[] = [];
    for (let at = info; ; ) {
      parts.unshift(at.node.title === "" ? at.node.label : `${at.node.label} ${at.node.title}`);
      const parent = at.node.parent_id === null ? undefined : index.get(at.node.parent_id);
      if (parent === undefined) break;
      at = parent;
    }
    parts.unshift(info.document.doc_no || info.document.title);
    paths.push(parts.join(" › "));
  }
  return paths.join(" · ");
}

/** 받은 수 배지 툴팁에 실을 As-is 번호 수 - 넘으면 "+n" */
export const FROM_KEYS_MAX = 6;

/** hv2: 섹션마다 거기로 간 As-is 묶음 번호("7.1 · 7.2.1") - 받은 수 배지의 툴팁 */
export function buildFromKeys(index: HoverIndex, entries: readonly GroupEntry[], max = FROM_KEYS_MAX): Map<number, string> {
  const keyOf = new Map(entries.map(({ group }) => [group.id, group.key]));
  const out = new Map<number, string>();
  for (const [nodeId, groupIds] of index.groupsByNode) {
    const keys = groupIds.slice(0, max).map((groupId) => keyOf.get(groupId) ?? `#${groupId}`);
    out.set(nodeId, groupIds.length > max ? `${keys.join(" · ")} +${groupIds.length - max}` : keys.join(" · "));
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
