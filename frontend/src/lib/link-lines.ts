// 두 Tree 사이 선 띠(components/assign/link-gutter.tsx)와 To-be 흐림이 쓰는 보이기 계산 - 무엇을 잇고 무엇을 밝히는지는 서버가 준 보낸 곳(ParagraphState의 풀이)과
// 추천 후보로 화면이 정한다. 보낸 곳을 푸는 판정은 서버 하나이고(G15), 여기는 그 값을 어느 줄에 그릴지만 정한다(사본 판정이 아니다).
// 설계: docs/design/2026-12-05-v2-ui-base.html 3-0 "보낸 묶음 · 안 보낸 묶음 · 긴 To-be 문서", 층 2 To-be 상태(사용자 결정 2026-12-05 D11 · D13). 두 쪽 모두 문단이다(한 문단 모델).

import type { ParagraphState, RecommendCandidate } from "@/lib/api-assign";
import { hasOwnTargets } from "@/lib/assign-model";
import type { ParagraphIndex } from "@/lib/paragraph-model";
import type { TreeDrawItem, TreeItem } from "@/lib/tree-model";

/** 선 · 밝힘 · 차례 표시에 쓰는 추천 수 - Send 탭이 보이는 셋(숫자 글쇠 1~3)과 같다 */
export const SUGGEST_LINKS = 3;
/** 판 위 · 아래 끝에서 이만큼(px) 안쪽까지만 "화면 안" - 시안 drawLinks와 같은 값. 키우면 끝에 걸친 줄이 더 일찍 ↑ · ↓로 빠진다 */
export const LINK_EDGE_PX = 4;
/** 위에 붙어 다니는 문서 머리 높이(px, styles/tree-row.css .tree-doc) - 그 밑에 깔린 줄은 보이지 않으니 따라 굴릴 때 화면 밖으로 친다 */
export const STICKY_HEAD_PX = 32;

/**
 * 선의 종류 - 커서 문단 → 저장된 곳(to, 실선) · → Enter를 누르면 보낼 곳(next, 흐르는 점선 - 사용자 요청 2026-12-06) · → 추천(sug, 옅은 점선),
 * 호버한 문단 → 그 곳(hov, 회색 점선), Batch 행을 누른 문단 → 그 행이 갈 곳(bat, 멈춘 파란 점선 - 사용자 요청 2026-12-15, Enter로 보내는 곳이 아니라 흐르지 않는다)
 */
export type LinkKind = "to" | "next" | "sug" | "hov" | "bat";

/** 선의 톤(P2, 사용자 요청 2026-12-05) - strong 확정(저장된 곳)은 또렷하고, low 가이드(추천 · Enter 선 · 호버)는 ↑ · ↓에서 한 단계 낮다 */
export type LinkTone = "strong" | "low";

/** 끝 줄의 깊이(P5) - top 맨 위 절 · Chapter, sub 그 아래 하위 항목(다른 톤의 선). 틈 · 문서 머리는 top */
export type LinkDepth = "top" | "sub";

const LINK_TONE: Readonly<Record<LinkKind, LinkTone>> = { to: "strong", next: "low", sug: "low", hov: "low", bat: "low" };

export function readLinkTone(kind: LinkKind): LinkTone {
  return LINK_TONE[kind];
}

/** 흐르는 선(styles/assign.css .asg-links [data-flow]) - Enter를 누르면 생길 선만 흐른다. 저장된 선은 멈춘 실선(사용자 요청 2026-12-06) */
export function isLinkFlowing(kind: LinkKind): boolean {
  return kind === "next";
}

/** To-be Tree에서 선의 끝이 닿는 줄 - 문단 줄, 찾기 거름으로 빠졌으면 그 자리의 "⋯ n hidden"(id = 그 틈의 첫 문단), 문서를 접었으면 그 문서 머리 */
export interface TobeAnchor {
  kind: "paragraph" | "gap" | "document";
  id: number;
}

/** As-is Tree에서 선이 나가는 줄(P8) - 문단 줄, 또는 자기 대상을 가진 내용 줄(`assign-line-<id>`). 틈 · 문서 머리는 펼친 보기(lib/link-spread.ts)에서 접히거나 걸러진 문단의 것 */
export interface AsisAnchor {
  kind: "paragraph" | "line" | "gap" | "document";
  id: number;
}

export interface LinkEnd {
  kind: LinkKind;
  /** 선이 나가는 As-is 문단 - 줄에서 나가는 선도 그 줄이 그려지지 않았으면(문단 내용을 접음 · 앞 줄만 보임) 이 문단 줄에서 나간다 */
  paragraphId: number;
  /** 선이 나가는 줄(listSentOrigins) */
  origin: AsisAnchor;
  /** 선이 가는 To-be 문단(보낸 곳 · Enter가 보낼 곳 · 추천) - anchor는 그 문단이 그려진 줄로 옮긴 자리다. 찾는 동안 선 거름(planLinkPaint)이 이것을 본다 */
  targetId: number;
  anchor: TobeAnchor;
  /** 끝 줄의 깊이(readAnchorDepth) */
  depth: LinkDepth;
  /** 줄 대상이면 그 To-be 줄 - 그 줄이 그려져 있으면 줄에, 아니면 anchor(문단 줄)에 점선으로 닿는다(줄 단위 매핑 설계 §5.7) */
  tobeLine?: number;
}

/** 지금 그린 To-be 줄 - 문서 거름 · 접힘 · 찾기를 지난 것(tree-model planParagraphRows의 items) */
export interface TobeShown {
  paragraphs: ReadonlySet<number>;
  documents: ReadonlySet<number>;
  /** 찾기 거름으로 빠진 문단 → 그 자리 "⋯ n hidden"의 이름(첫 문단 id) - 그 문단의 선은 그 줄에 닿는다(3-0 선 규칙) */
  gaps: ReadonlyMap<number, number>;
  /** 찾는 중 - 흐림을 쉰다(결과가 먼저) */
  isSearching: boolean;
}

export function buildTobeShown(items: readonly TreeItem[], isSearching: boolean): TobeShown {
  const paragraphs = new Set<number>();
  const documents = new Set<number>();
  const gaps = new Map<number, number>();
  for (const item of items) {
    if (item.type === "paragraph") paragraphs.add(item.info.paragraph.id);
    else if (item.type === "gap") for (const id of item.ids) gaps.set(id, item.ids[0]);
    else if (item.type === "document") documents.add(item.document.id);
  }
  return { paragraphs, documents, gaps, isSearching };
}

/** 그 문단이 간 To-be 문단(서버가 푼 값, 처음 나온 차례) - 줄마다 풀이가 있으면 그 전부. countSourcesByTarget와 같은 읽기 */
export function listSentTargetIds(state: ParagraphState | undefined): number[] {
  if (state === undefined || state.state === "empty") return [];
  const lists = state.line_targets === null ? [state.targets] : Object.values(state.line_targets);
  const ids: number[] = [];
  for (const targets of lists) for (const target of targets) if (target.paragraph_id !== null && !ids.includes(target.paragraph_id)) ids.push(target.paragraph_id);
  return ids;
}

/** 보낸 To-be 문단 하나와 그 선이 나가는 As-is 줄 - 줄 대상이면 그 To-be 줄(targetLine) */
export interface SentOrigin {
  targetId: number;
  origin: AsisAnchor;
  targetLine?: number;
}

function readTargetLine(target: ParagraphState["targets"][number]): number | undefined {
  return target.kind === "line" && target.line_id != null ? target.line_id : undefined;
}

function isSameSent(a: SentOrigin, b: SentOrigin): boolean {
  return a.targetId === b.targetId && a.targetLine === b.targetLine && a.origin.kind === b.origin.kind && a.origin.id === b.origin.id;
}

/**
 * 선의 시작 줄(P8, 사용자 승인 2026-12-05) - 서버가 줄마다 푼 대상(line_targets)과 그 줄의 상속 표시(via - 줄 칩의 "from paragraph"와 같은 읽기 hasOwnTargets)만 읽는다.
 * 자기 대상이 있는 줄(via line)의 To-be 문단은 그 줄에서, 문단을 따르는 줄의 대상(문단 대상)은 문단 줄에서 나간다. 문단 내용이 접혀 있으면(isOpen 거짓) 모두 문단 줄에서.
 * 같은 To-be 문단으로 문단과 줄이 함께 가면 문단 줄 하나로(같은 줄 · 같은 대상도 하나). 차례는 문단 줄의 것 먼저(처음 나온 차례), 그다음 줄의 것
 */
export function listSentOrigins(state: ParagraphState | undefined, isOpen: boolean): SentOrigin[] {
  if (state === undefined || state.state === "empty") return [];
  const head: AsisAnchor = { kind: "paragraph", id: state.id };
  const fromHead: SentOrigin[] = [];
  const fromLines: SentOrigin[] = [];
  const entries: [number | null, ParagraphState["targets"]][] = state.line_targets === null ? [[null, state.targets]] : Object.entries(state.line_targets).map(([key, targets]) => [Number(key), targets]);
  for (const [lineId, targets] of entries) {
    const isOwn = lineId !== null && isOpen && hasOwnTargets(targets, "line");
    for (const target of targets) {
      if (target.paragraph_id === null) continue;
      const targetLine = readTargetLine(target);
      const sent: SentOrigin = { targetId: target.paragraph_id, origin: isOwn && lineId !== null ? { kind: "line", id: lineId } : head, ...(targetLine === undefined ? {} : { targetLine }) };
      const list = isOwn ? fromLines : fromHead;
      if (!list.some((item) => isSameSent(item, sent))) list.push(sent);
    }
  }
  // 같은 To-be 끝(문단 · 줄)으로 문단 줄에서 이미 가면 줄에서는 긋지 않는다
  return [...fromHead, ...fromLines.filter((sent) => !fromHead.some((item) => item.targetId === sent.targetId && item.targetLine === sent.targetLine))];
}

const ASIS_PREFIX: Record<AsisAnchor["kind"], string> = { paragraph: "g", line: "l", gap: "s", document: "d" };

/** As-is 시작 줄의 열쇠(`g12` 문단 · `l34` 줄) - 호버 연결의 data-hv(g: · l:)와 같은 글자 */
export function getAsisAnchorKey(anchor: AsisAnchor): string {
  return `${ASIS_PREFIX[anchor.kind]}${anchor.id}`;
}

/** 시작 줄을 찾는 선택자 - As-is Tree의 문단 줄 · 내용 줄 testid(두 Tree가 같은 이름 - 문단 id는 두 쪽에 걸쳐 하나다) */
export function selectAsisAnchor(anchor: AsisAnchor): string {
  return anchor.kind === "line" ? `[data-testid="assign-line-${anchor.id}"]` : selectTreeRow("asis", { kind: anchor.kind, id: anchor.id });
}

/**
 * 보낸 To-be 문단들의 끝 - 같은 To-be 줄에 문단 줄에서 이미 닿았으면 줄에서는 긋지 않는다(접혀 윗문단에 함께 닿는 것 포함). reached는 이미 그은 끝(열쇠 → 시작 줄 열쇠)
 */
export function addSentEnds(ends: LinkEnd[], reached: Map<string, Set<string>>, kind: LinkKind, paragraphId: number, origins: readonly SentOrigin[], index: ParagraphIndex, shown: TobeShown) {
  const headKey = getAsisAnchorKey({ kind: "paragraph", id: paragraphId });
  for (const { targetId, origin, targetLine } of origins) {
    const anchor = findTobeAnchor(targetId, index, shown);
    if (anchor === null) continue;
    // 줄 대상은 줄마다 다른 끝 - 접혀 문단 줄로 옮겨 같은 끝이 되면 planLinkPaint가 하나로 긋는다
    const key = targetLine === undefined ? getAnchorKey(anchor) : getLineAnchorKey(targetLine);
    const from = reached.get(key) ?? new Set<string>();
    const originKey = getAsisAnchorKey(origin);
    if (from.has(headKey) || from.has(originKey)) continue;
    from.add(originKey);
    reached.set(key, from);
    ends.push({ kind, paragraphId, origin, targetId, anchor, depth: readAnchorDepth(anchor, index), ...(targetLine === undefined ? {} : { tobeLine: targetLine }) });
  }
}

/** To-be 문단들의 윗문단 전부(자기는 빼고) */
export function listAncestorIds(targetIds: readonly number[], index: ParagraphIndex): Set<number> {
  const ancestors = new Set<number>();
  for (const targetId of targetIds) {
    let parentId = index.get(targetId)?.parentId ?? null;
    while (parentId !== null && !ancestors.has(parentId)) {
      ancestors.add(parentId);
      parentId = index.get(parentId)?.parentId ?? null;
    }
  }
  return ancestors;
}

/**
 * 그 To-be 문단의 선이 닿을 줄 - 그려져 있으면 그 줄, 찾기 거름으로 빠졌으면 그 자리의 "⋯ n hidden", 접힌 문단 아래면 펼쳐진 가장 가까운 윗문단(또는 그 윗문단이 든 틈),
 * 문서를 접었으면 그 문서 머리. 문서 거름으로 빠졌으면 null(긋지 않는다)
 */
export function findTobeAnchor(targetId: number, index: ParagraphIndex, shown: TobeShown): TobeAnchor | null {
  const info = index.get(targetId);
  if (info === undefined) return null;
  for (let id: number | null = targetId; id !== null; id = index.get(id)?.parentId ?? null) {
    if (shown.paragraphs.has(id)) return { kind: "paragraph", id };
    const gap = shown.gaps.get(id);
    if (gap !== undefined) return { kind: "gap", id: gap };
  }
  return shown.documents.has(info.document.id) ? { kind: "document", id: info.document.id } : null;
}

/**
 * 끝 줄의 깊이(P5) - 선이 실제로 닿는 문단 줄이 맨 위(문서 바로 아래 - Chapter · 맨 위 절)가 아니면 sub. 접혀서 윗문단에 닿으면 그 윗문단의 깊이다.
 * 틈("⋯ n hidden") · 문서 머리는 항목 줄이 아니라 top
 */
export function readAnchorDepth(anchor: TobeAnchor, index: ParagraphIndex): LinkDepth {
  if (anchor.kind !== "paragraph") return "top";
  return (index.get(anchor.id)?.depth ?? 0) > 0 ? "sub" : "top";
}

const ANCHOR_PREFIX: Record<TobeAnchor["kind"], string> = { paragraph: "n", gap: "g", document: "d" };
const ANCHOR_KIND: Readonly<Record<string, TobeAnchor["kind"]>> = { n: "paragraph", g: "gap", d: "document" };

export function getAnchorKey(anchor: TobeAnchor): string {
  return `${ANCHOR_PREFIX[anchor.kind]}${anchor.id}`;
}

/** To-be 줄 끝의 열쇠(`t61`) - 줄 대상의 선이 닿는 줄 행. 그려지지 않았으면 문단 줄(anchor)로 옮긴다 */
export function getLineAnchorKey(lineId: number): string {
  return `t${lineId}`;
}

/** To-be 줄 행을 찾는 선택자(두 Tree가 같은 줄 testid) */
export function selectTobeLine(lineId: number): string {
  return `[data-testid="assign-line-${lineId}"]`;
}

/** getAnchorKey의 거꾸로 - 모르는 열쇠면 null(틈 열쇠 g를 문서 머리로 읽지 않게) */
export function parseAnchorKey(key: string): TobeAnchor | null {
  const kind = ANCHOR_KIND[key.charAt(0)];
  const id = Number(key.slice(1));
  return kind === undefined || key.length < 2 || !Number.isInteger(id) ? null : { kind, id };
}

/** 끝 줄을 찾는 선택자 - To-be Tree의 문단 줄 · "⋯ n hidden" · 문서 머리 testid(두 Tree가 같은 이름 - 문단 · 문서 id는 두 쪽에 걸쳐 하나다) */
export function selectTobeAnchor(anchor: TobeAnchor): string {
  return selectTreeRow("tobe", anchor);
}

/** 한 Tree에서 그 줄을 찾는 선택자 - 틈만 쪽마다 이름이 다르다 */
export function selectTreeRow(side: "asis" | "tobe", anchor: TobeAnchor): string {
  if (anchor.kind === "gap") return `[data-testid="assign-${side}-gap-${anchor.id}"]`;
  return anchor.kind === "paragraph" ? `[data-testid="assign-para-${anchor.id}"]` : `[data-testid="assign-doc-${anchor.id}"]`;
}

/** 그 줄의 열쇠(getAnchorKey) - 접힌 빈 문서 덩이는 선이 닿지 않아 열쇠가 없다 */
function readRowKey(item: TreeDrawItem): string | null {
  if (item.type === "paragraph") return getAnchorKey({ kind: "paragraph", id: item.info.paragraph.id });
  if (item.type === "gap") return getAnchorKey({ kind: "gap", id: item.ids[0] });
  return item.type === "document" ? getAnchorKey({ kind: "document", id: item.document.id }) : null;
}

/** 줄 열쇠(getAnchorKey) → Tree 줄 차례 - 아직 그리지 않은 구간의 줄을 부를 때(고름 · 따라가기 닻 · ↓ 칩) 그 줄 둘레를 그리고(lib/use-row-window.ts pins), 빈 칸 속 자리 표지를 놓는다 */
export function buildRowIndex(items: readonly TreeDrawItem[]): Map<string, number> {
  const index = new Map<string, number>();
  items.forEach((item, row) => {
    const key = readRowKey(item);
    if (key !== null) index.set(key, row);
  });
  return index;
}

/** 빈 칸(그리지 않은 구간) 속 줄의 자리 표지 - 선의 끝이나 호버로 짚힌 줄이 거기 있으면 어림한 자리에 빈 요소를 둔다. 그래야 선 띠 · 판 가장자리가 그 줄이 위인지 아래인지 센다 */
export interface SpaceMark {
  row: number;
  key: string;
  /** 호버로 짚힌 줄 - 판 가장자리 "n more above · below"가 센다 */
  isLinked: boolean;
}

/** 자리 표지를 찾는 선택자 - 줄이 그려져 있으면 selectTobeAnchor가 먼저다 */
export function selectSpaceMark(key: string): string {
  return `[data-space-mark="${key}"]`;
}

/** 자리 표지를 둘 줄 - 선의 끝(ends)과 호버로 짚힌 줄(linkedKeys), As-is 쪽에서 선이 나가는 줄(originKeys - lib/link-spread.ts). Tree에 없는 열쇠(접힌 곳)는 뺀다. 줄 차례로 */
export function listSpaceMarks(rowIndex: ReadonlyMap<string, number>, ends: readonly LinkEnd[], linkedKeys: Iterable<string>, originKeys: Iterable<string> = []): SpaceMark[] {
  const marks = new Map<string, SpaceMark>();
  const add = (key: string, isLinked: boolean) => {
    const row = rowIndex.get(key);
    if (row === undefined) return;
    const held = marks.get(key);
    marks.set(key, { row, key, isLinked: isLinked || held?.isLinked === true });
  };
  for (const end of ends) add(getAnchorKey(end.anchor), false);
  for (const key of originKeys) add(key, false);
  for (const key of linkedKeys) add(key, true);
  return [...marks.values()].sort((a, b) => a.row - b.row);
}

/** 커서 문단에 맞춘 To-be Tree의 보이기 - 선 띠 · 흐림(D11) · 보낸 곳 막대 · 따라 굴리기가 함께 읽는다 */
export interface TobeLinkView {
  cursorParagraphId: number | null;
  /** 커서 문단의 번호(`← 7.2.1`) */
  cursorKey: string;
  /** 커서 문단이 보낸 To-be 문단 */
  sent: ReadonlySet<number>;
  /** 커서 문단이 줄 대상으로 보낸 To-be 줄 - 그 줄 행 끝의 `← 7.1` */
  sentLines: ReadonlySet<number>;
  /** 추천 차례(1부터) - 위 셋까지 */
  suggestRank: ReadonlyMap<number, number>;
  /** 밝은 To-be 문단 - null이면 흐리지 않는다(커서가 없거나 찾는 동안) */
  bright: ReadonlySet<number> | null;
  /** 커서 문단의 선(보낸 곳 · Enter 선 · 추천) - 끝은 그려진 줄로 옮긴 뒤, 같은 줄에는 하나만 */
  ends: readonly LinkEnd[];
  /** 커서를 옮기면 To-be Tree가 굴러 갈 줄 - 보낸 곳만. 추천 · Enter가 갈 곳으로는 저절로 굴리지 않는다(산만하다 - 사용자 요청 2026-12-11) */
  follow: TobeAnchor | null;
  /** 펼친 보기(As-is 여럿 · To-be만 고름) - 화면 밖 끝을 ↑ · ↓ 칩 대신 꼬리로 그린다(lib/link-spread.ts) */
  isSpread?: true;
}

export interface TobeLinkInput {
  cursorParagraphId: number | null;
  cursorKey: string;
  /** 커서 문단의 서버 풀이 */
  state: ParagraphState | undefined;
  /** 커서 문단의 추천(받은 차례) - 다른 문단의 것이면 빈 목록 */
  candidates: readonly RecommendCandidate[];
  pickedTargetId: number | null;
  /**
   * Enter가 보낼 To-be 문단(assign-model.pickEnterTarget - 가리킨 추천 · 나무에서 고른 문단 · 첫 추천, AI 순위를 기다리는 동안은 나무에서 고른 문단뿐). 그 곳에 흐르는 Enter 선(next)을 긋는다 -
   * 이미 보낸 곳이면 저장 선 하나로 둔다(사용자 요청 2026-12-06)
   */
  enterTargetId?: number | null;
  /** Enter 선이 나가는 줄 - 문단 안 줄을 골랐으면 그 줄들(Enter가 그 줄만 보낸다 - P8과 같은 시작 줄), 아니면 문단 줄 하나. 줄이 그려지지 않았으면 planLinkPaint가 문단 줄로 옮긴다 */
  enterLines?: readonly number[];
  /** To-be 문단 색인 */
  index: ParagraphIndex;
  shown: TobeShown;
  /** 어느 Tree에서든 찾는 중 - 흐림을 쉰다 */
  isSearching?: boolean;
  /** 여럿 고름(As-is · To-be 어느 쪽이든 둘 이상) - 흐림을 쉰다. 밝힘은 커서 문단 하나의 보낸 곳 · 추천이라, 여럿을 보내는 동안 나머지 To-be를 흐리면 고를 곳이 가려진다(사용자 요청 2026-12-15) */
  isMultiPick?: boolean;
  /** 내용 줄을 펼친 As-is 문단 - 그 안의 자기 대상을 가진 줄에서 선이 나간다(P8 listSentOrigins) */
  openParagraphs?: ReadonlySet<number>;
  /** Enter가 보낼 To-be 줄(그 문단에서 고른 To-be 줄 - 줄 대상) - Enter 선이 그 줄들에 닿는다 */
  enterTobeLines?: readonly number[];
  /** Batch 탭에서 누른 행이 갈 곳(커서 문단의 것일 때만) - 있으면 추천 대신 이 곳들에 선(bat)을 긋고 밝힌다. 줄로 좁혔거나 근거 줄이 있으면 선은 그 줄에 닿는다 */
  batchTargets?: readonly BatchLinkTarget[];
}

/** Batch 행이 갈 곳 하나 - To-be 문단과 그 안에서 짚을 줄(좁혀 보낼 줄 · 근거 줄, 없으면 빈 목록) */
export interface BatchLinkTarget {
  paragraphId: number;
  lineIds: readonly number[];
}

const NO_BATCH_TARGETS: readonly BatchLinkTarget[] = [];

const NO_OPEN_PARAGRAPHS: ReadonlySet<number> = new Set();
const NO_LINES: readonly number[] = [];

export const NO_LINKS: TobeLinkView = { cursorParagraphId: null, cursorKey: "", sent: new Set(), sentLines: new Set(), suggestRank: new Map(), bright: null, ends: [], follow: null };

/**
 * D11: 밝은 것 = 보낸 곳 · 그 윗문단 · 추천 1~3 · 고른 곳(안 보낸 문단이면 추천 · 고른 곳만). 찾는 동안은 흐리지 않는다(결과가 먼저).
 * 보낸 곳도 추천도 없으면(안 보낸 문단에 추천이 꺼졌거나 · 못 받았거나 · 받는 중) 흐리지 않는다 - 추천 없이도 Tree가 그대로 쓰여야 한다(G16).
 * D13: 선은 커서 문단 → 보낸 곳 · Enter가 보낼 곳 · 추천(보낸 곳과 겹치는 것은 저장 선 하나, Enter 선과 겹치는 추천은 Enter 선 하나)
 */
export function planTobeLinks({
  cursorParagraphId,
  cursorKey,
  state,
  candidates,
  pickedTargetId,
  enterTargetId = null,
  enterLines = NO_LINES,
  index,
  shown,
  isSearching = false,
  isMultiPick = false,
  openParagraphs = NO_OPEN_PARAGRAPHS,
  enterTobeLines = NO_LINES,
  batchTargets = NO_BATCH_TARGETS,
}: TobeLinkInput): TobeLinkView {
  if (cursorParagraphId === null) return NO_LINKS;
  const sentIds = listSentTargetIds(state);
  // Batch 행을 눌렀으면 Send 탭 추천은 긋지도 밝히지도 않는다 - 펼쳐 보인 곳과 선이 다른 곳을 가리켰다(사용자 보고 2026-12-15)
  const isBatch = batchTargets.length > 0;
  const suggested = isBatch ? batchTargets.map((target) => target.paragraphId) : candidates.slice(0, SUGGEST_LINKS).map((candidate) => candidate.paragraph_id);
  const suggestRank = isBatch ? new Map<number, number>() : new Map(suggested.map((targetId, at) => [targetId, at + 1]));
  let bright: Set<number> | null = null;
  if (!isSearching && !isMultiPick && !shown.isSearching && (sentIds.length > 0 || suggested.length > 0)) {
    bright = new Set([...sentIds, ...listAncestorIds(sentIds, index), ...suggested]);
    if (pickedTargetId !== null) bright.add(pickedTargetId);
    if (enterTargetId !== null) bright.add(enterTargetId);
  }
  const ends: LinkEnd[] = [];
  const reached = new Map<string, Set<string>>();
  addSentEnds(ends, reached, "to", cursorParagraphId, listSentOrigins(state, openParagraphs.has(cursorParagraphId)), index, shown);
  // Enter 선 · 추천은 문단 줄에서 - 이미 선이 닿은 To-be 줄(보낸 곳 · Enter가 갈 곳)에는 긋지 않는다
  const head: AsisAnchor = { kind: "paragraph", id: cursorParagraphId };
  const addHeadEnd = (kind: "next" | "sug" | "bat", targetId: number) => {
    if (sentIds.includes(targetId)) return;
    const anchor = findTobeAnchor(targetId, index, shown);
    if (anchor === null || reached.has(getAnchorKey(anchor))) return;
    reached.set(getAnchorKey(anchor), new Set([getAsisAnchorKey(head)]));
    ends.push({ kind, paragraphId: cursorParagraphId, origin: head, targetId, anchor, depth: readAnchorDepth(anchor, index) });
  };
  if (enterTargetId !== null && enterLines.length === 0) addHeadEnd("next", enterTargetId);
  if (enterTargetId !== null && enterLines.length > 0 && !sentIds.includes(enterTargetId)) {
    // 줄을 골랐으면 Enter 선은 고른 줄마다 - 보내지는 것이 그 줄들이다(P8 시작 줄 규칙과 같다)
    const anchor = findTobeAnchor(enterTargetId, index, shown);
    if (anchor !== null) {
      const origins = enterLines.map((id): AsisAnchor => ({ kind: "line", id }));
      reached.set(getAnchorKey(anchor), new Set(origins.map(getAsisAnchorKey)));
      for (const origin of origins) ends.push({ kind: "next", paragraphId: cursorParagraphId, origin, targetId: enterTargetId, anchor, depth: readAnchorDepth(anchor, index) });
    }
  }
  if (!isBatch) for (const targetId of suggested) addHeadEnd("sug", targetId);
  for (const target of batchTargets) {
    const at = ends.length;
    addHeadEnd("bat", target.paragraphId);
    // 짚을 줄이 있으면 그 줄마다 - 줄이 접혀 있으면 planLinkPaint가 문단 줄로 옮긴다
    const end = ends[at];
    if (end !== undefined && target.lineIds.length > 0) ends.splice(at, 1, ...target.lineIds.map((tobeLine) => ({ ...end, tobeLine })));
  }
  // 고른 To-be 줄로 보낼 Enter 선은 그 줄마다 - 줄이 접혀 있으면 planLinkPaint가 문단 줄로 옮긴다
  if (enterTobeLines.length > 0) {
    const split = ends.flatMap((end) => (end.kind === "next" && end.targetId === enterTargetId ? enterTobeLines.map((tobeLine) => ({ ...end, tobeLine })) : [end]));
    ends.splice(0, ends.length, ...split);
  }
  const follow = ends.find((end) => end.kind === "to")?.anchor ?? null;
  const sentLines = new Set(listSentOrigins(state, false).flatMap((sent) => (sent.targetLine === undefined ? [] : [sent.targetLine])));
  return { cursorParagraphId, cursorKey, sent: new Set(sentIds), sentLines, suggestRank, bright, ends, follow };
}

/** 마우스를 올린 문단의 선(회색 점선) - 커서 문단이면 이미 그었으니 없다. 시작 줄은 확정 선과 같은 규칙(listSentOrigins) */
export function listHoverEnds(
  paragraphId: number | null,
  view: TobeLinkView,
  state: ParagraphState | undefined,
  index: ParagraphIndex,
  shown: TobeShown,
  openParagraphs: ReadonlySet<number> = NO_OPEN_PARAGRAPHS,
): LinkEnd[] {
  if (paragraphId === null || paragraphId === view.cursorParagraphId) return [];
  const ends: LinkEnd[] = [];
  addSentEnds(ends, new Map(), "hov", paragraphId, listSentOrigins(state, openParagraphs.has(paragraphId)), index, shown);
  // 펼친 보기에서 이미 그은 짝은 다시 긋지 않는다
  if (view.isSpread) return ends.filter((end) => !view.ends.some((held) => held.kind === "to" && held.paragraphId === paragraphId && held.targetId === end.targetId));
  return ends;
}

/** 판 하나의 보이는 띠(선 띠 기준 y, px) */
export interface Band {
  top: number;
  bottom: number;
}

export interface LinkMeasure {
  /** As-is 시작 줄 가운데 y(getAsisAnchorKey 열쇠 - 줄에서 나가는 끝은 그 문단 줄도 함께 잰다) - 그려지지 않았으면 null */
  origins: ReadonlyMap<string, number | null>;
  /** 끝 줄 가운데 y(getAnchorKey 열쇠) - 그려지지 않았으면 null(아직 붙이지 않은 구간 = 아래) */
  ends: ReadonlyMap<string, number | null>;
  asis: Band;
  tobe: Band;
}

export interface LinkLine {
  kind: LinkKind;
  depth: LinkDepth;
  /** 줄 대상인데 그 To-be 줄이 접혀 문단 줄에 닿았다 - 점선(styles/assign.css [data-folded]) */
  folded?: true;
  /** 실제로 선이 나간 As-is 줄의 열쇠(줄이 그려지지 않아 문단 줄로 옮겼으면 문단의 것) · 닿은 To-be 줄의 열쇠 - SVG data-from · data-to */
  from: string;
  to: string;
  y1: number;
  y2: number;
}

export interface LinkPaint {
  lines: LinkLine[];
  /** 화면 밖 끝의 수 - 호버 선은 세지 않는다(시안 drawLinks) */
  up: number;
  down: number;
  /** ↑ · ↓를 누르면 굴러 갈 끝 - 그쪽의 보낸 곳 가운데 가장 가까운 것, 보낸 곳이 없으면 추천 가운데 가장 가까운 것 */
  upKey: string | null;
  downKey: string | null;
  /** ↑ · ↓ 표시의 톤 - 그쪽에 보낸 곳이 하나라도 있으면 strong, 추천만이면 low(선과 같은 규칙), 수가 0이면 null */
  upTone: LinkTone | null;
  downTone: LinkTone | null;
  /** 센 끝(↑ · ↓)이 나간 As-is 줄 가운데 y의 위 · 아래(문단 줄 하나면 top = bottom, 고른 줄 여럿이면 그 덩어리) - 센 끝이 없으면 null. placeLinkChips가 칩을 그 곁에 둔다 */
  originSpan: Band | null;
}

export function isInBand(y: number, band: Band): "in" | "up" | "down" {
  if (y < band.top + LINK_EDGE_PX) return "up";
  if (y > band.bottom - LINK_EDGE_PX) return "down";
  return "in";
}

/** 끝 하나의 실제 두 줄과 자리 - 그려지지 않은 내용 줄은 문단 줄로 옮긴다(folded는 To-be 줄이 접혀 문단 줄에 닿음) */
export function resolveLinkEnd(end: LinkEnd, measure: LinkMeasure): { from: string; y1: number | null; key: string; y2: number | null; folded: boolean } {
  let from = getAsisAnchorKey(end.origin);
  let y1 = measure.origins.get(from) ?? null;
  if (y1 === null && end.origin.kind === "line") {
    from = getAsisAnchorKey({ kind: "paragraph", id: end.paragraphId });
    y1 = measure.origins.get(from) ?? null;
  }
  // 줄 대상은 그 To-be 줄이 그려져 있으면 줄에, 아니면 문단 줄(anchor)에 점선으로
  const lineKey = end.tobeLine === undefined ? null : getLineAnchorKey(end.tobeLine);
  const lineY = lineKey === null ? null : (measure.ends.get(lineKey) ?? null);
  const key = lineKey !== null && lineY !== null ? lineKey : getAnchorKey(end.anchor);
  return { from, y1, key, y2: lineY ?? measure.ends.get(key) ?? null, folded: lineKey !== null && lineY === null };
}

/**
 * D13: 두 끝이 모두 화면 안일 때만 긋고, 밖으로 간 To-be 끝은 ↑ n · ↓ n으로 센다(같은 To-be 줄은 한 번). 나가는 As-is 줄이 밖이면 긋지도 세지도 않는다.
 * P8: 줄에서 나가는 끝은 그 줄이 그려지지 않았으면(문단 내용을 접음 · 앞 줄만 보임) 문단 줄에서 - 그렇게 옮겨 같은 두 끝이 되면 하나만.
 * found(사용자 요청 2026-12-06): To-be가 찾기로 걸러 보이는 동안 찾기에 걸린 To-be 문단(머리나 그 안 줄이 걸림) - 그 문단으로 가는 선만 긋고 세며, 걸리지 않은 문단으로 가는
 * 저장 · Enter · 추천 · 호버 선은 "⋯ n hidden"이나 윗문단으로 옮겨 긋지 않는다(인식을 방해한다). null이면 거르지 않는다
 */
export function planLinkPaint(ends: readonly LinkEnd[], measure: LinkMeasure, found: ReadonlySet<number> | null = null): LinkPaint {
  const paint: LinkPaint = { lines: [], up: 0, down: 0, upKey: null, downKey: null, upTone: null, downTone: null, originSpan: null };
  // 쪽마다 · 종류마다 가장 가까운 끝 - 위는 y가 가장 큰 것, 아래는 가장 작은 것(그리지 않은 끝은 맨 아래)
  const nearest: Record<"up" | "down", Partial<Record<"to" | "sug", { y: number; key: string }>>> = { up: {}, down: {} };
  const keep = (side: "up" | "down", kind: "to" | "sug" | "next" | "bat", y: number, key: string) => {
    if (kind === "next" || kind === "bat") kind = "sug"; // Enter 선 · Batch 선도 ↑ · ↓에서는 추천이다(아직 저장 전 - 앞의 가리킨 추천 pt와 같은 자리)
    const held = nearest[side][kind];
    if (held === undefined || (side === "up" ? y > held.y : y < held.y)) nearest[side][kind] = { y, key };
  };
  const drawn = new Set<string>();
  const counted = new Set<string>();
  for (const end of ends) {
    if (found !== null && !found.has(end.targetId)) continue;
    const { from, y1, key, y2, folded } = resolveLinkEnd(end, measure);
    if (y1 === null || isInBand(y1, measure.asis) !== "in") continue;
    if (drawn.has(`${end.kind}:${from}>${key}`)) continue;
    drawn.add(`${end.kind}:${from}>${key}`);
    const where = y2 === null ? "down" : isInBand(y2, measure.tobe);
    if (where === "in" && y2 !== null) {
      paint.lines.push({ kind: end.kind, depth: end.depth, from, to: key, y1, y2, ...(folded ? { folded: true as const } : {}) });
      continue;
    }
    if (end.kind === "hov") continue;
    // 고른 줄 여럿에서 같은 To-be 줄로 가는 Enter 선은 한 번 세도 칩은 그 줄 덩어리 곁에
    const span = paint.originSpan;
    paint.originSpan = span === null ? { top: y1, bottom: y1 } : { top: Math.min(span.top, y1), bottom: Math.max(span.bottom, y1) };
    if (counted.has(key)) continue;
    counted.add(key);
    if (where === "up") {
      paint.up += 1;
      keep("up", end.kind, y2 ?? -Infinity, key);
    } else {
      paint.down += 1;
      keep("down", end.kind, y2 ?? Infinity, key);
    }
  }
  paint.upKey = (nearest.up.to ?? nearest.up.sug)?.key ?? null;
  paint.downKey = (nearest.down.to ?? nearest.down.sug)?.key ?? null;
  if (paint.up > 0) paint.upTone = nearest.up.to === undefined ? "low" : "strong";
  if (paint.down > 0) paint.downTone = nearest.down.to === undefined ? "low" : "strong";
  return paint;
}

/** ↑ · ↓ 칩 높이(px) - styles/assign.css .asg-gmore button(16px 줄 + 테두리 2). 바꾸면 칩끼리 · 띠 끝과의 자리가 어긋난다 */
export const LINK_CHIP_H = 18;
/** 시작 줄 가운데에서 칩 가장자리까지(px) - 그 사이로 나가는 선의 시작이 보인다. 줄이면 칩이 선 시작을 덮는다 */
export const LINK_CHIP_GAP = 8;
/** 띠 위 · 아래 끝에서 칩까지(px) - 예전 띠 끝 자리(위 +6 · 아래 -24)와 같다 */
export const LINK_CHIP_INSET = 6;
/** 위 · 아래 칩이 띠 끝에 밀려 붙을 때 둘 사이(px) */
const LINK_CHIP_STACK = 2;

/**
 * ↑ · ↓ 칩의 자리(선 띠 기준 top, px - 사용자 요청 2026-12-06) - 선이 나가는 As-is 줄(planLinkPaint originSpan) 곁: ↑는 그 줄 바로 위, ↓는 바로 아래.
 * 시작 줄을 모르거나 두 판의 띠 밖이면 예전처럼 띠 끝. 두 판이 함께 보이는 띠(위 · 아래 LINK_CHIP_INSET 안쪽)를 넘지 않게 붙들고, 끝에 밀려 둘이 겹치면 밀린 쪽 옆에 붙여 쌓는다
 */
export function placeLinkChips(span: Band | null, asis: Band, tobe: Band, has: { up: boolean; down: boolean }): { upY: number; downY: number } {
  const top = Math.max(asis.top, tobe.top) + LINK_CHIP_INSET;
  const bottom = Math.min(asis.bottom, tobe.bottom) - LINK_CHIP_INSET - LINK_CHIP_H;
  const clamp = (y: number) => Math.round(Math.max(top, Math.min(bottom, y)));
  if (span === null || span.bottom < top || span.top > bottom + LINK_CHIP_H) return { upY: Math.round(top), downY: Math.round(bottom) };
  let upY = clamp(span.top - LINK_CHIP_GAP - LINK_CHIP_H);
  let downY = clamp(span.bottom + LINK_CHIP_GAP);
  if (has.up && has.down && downY - upY < LINK_CHIP_H + LINK_CHIP_STACK) {
    // 위 끝에 밀렸으면 ↓를 그 밑에, 아래 끝에 밀렸으면 ↑를 그 위에
    if (upY === Math.round(top)) downY = upY + LINK_CHIP_H + LINK_CHIP_STACK;
    else upY = downY - LINK_CHIP_H - LINK_CHIP_STACK;
  }
  return { upY, downY };
}

/** 선 하나 - 왼쪽 끝에서 오른쪽 끝으로 눕힌 S자(시안 drawLinks의 곡선 그대로) */
export function buildLinkPath(line: Pick<LinkLine, "y1" | "y2">, width: number): string {
  const [y1, y2] = [line.y1.toFixed(1), line.y2.toFixed(1)];
  return `M0,${y1} C${(width * 0.55).toFixed(1)},${y1} ${(width * 0.45).toFixed(1)},${y2} ${width},${y2}`;
}

/**
 * 커서를 옮긴 순간 To-be Tree를 따라 굴릴까 - 커서가 바뀐 때만, 그때 보낸 곳이 있을 때만. prev의 undefined는 첫 그림 전이다(첫 커서는 굴리지 않는다 -
 * `?doc=`로 연 자리를 덮지 않게). 같은 커서에서 따라갈 곳만 바뀌면(막 보냄 · 윗문단을 펼쳐 끝이 바뀜 · 찾는 중) 사람이 굴린 자리를 빼앗지 않는다
 */
export function shouldFollow(prev: number | null | undefined, cursor: number | null, hasTarget: boolean): boolean {
  return prev !== undefined && cursor !== null && cursor !== prev && hasTarget;
}

/**
 * 그 줄이 보이게 굴릴 scrollTop - 이미 다 보이면(위에 붙은 문서 머리 밑은 빼고) null, 아니면 판 가운데로.
 * rowTop · rowBottom · view는 같은 기준(화면 y), scrollTop은 지금 값
 */
export function planRowScroll(row: Band, view: Band, scrollTop: number, always = false): number | null {
  if (!always && row.top >= view.top + STICKY_HEAD_PX && row.bottom <= view.bottom) return null;
  const middle = (row.top + row.bottom) / 2 - (view.top + view.bottom) / 2;
  return Math.max(0, Math.round(scrollTop + middle));
}

/** 펼친 문단의 머리 줄을 둘 자리(판 높이 비율) - 가운데 조금 위에 머리를 두어 아래 펼친 내용이 가운데~아래에 보이게(사용자 요청 2026-12-06) */
export const REVEAL_HEAD_AT = 0.4;
/** 머리가 이미 이 띠(판 높이 비율) 안이고 내용 끝이 판 안이면 굴리지 않는다 - 덜 흔들리게. 넓히면 덜 굴리고, 좁히면 머리가 더 자주 40%로 간다 */
export const REVEAL_KEEP_FROM = 0.15;
export const REVEAL_KEEP_TO = 0.45;
/** 내용 끝을 판 바닥에서 띄울 틈(px) - 마지막 줄이 바닥에 붙어 잘려 보이지 않게 */
export const REVEAL_BOTTOM_GAP_PX = 8;

/**
 * 문단을 펼쳐 보일 때 굴릴 scrollTop(추천 가리키기 · Batch 줄 - assign-board revealInTobe) - 굴리지 않으면 null.
 * head - 문단 머리 줄, contentBottom - 펼친 내용 끝(내용이 없으면 머리 끝), view - 판의 보이는 띠, 모두 같은 기준(화면 y).
 * 머리를 판 높이의 REVEAL_HEAD_AT에 두되, 그러면 내용 끝이 잘리면 끝이 보이는 만큼 올리고, 내용이 판보다 길면 머리를 위 여백(붙는 문서 머리 한 줄) 밑에 둔다.
 * maxScrollTop - 더 굴릴 수 없는 끝(판 끝 근처의 문단). focus - 가리킨 추천의 근거 줄(첫 줄 위 ~ 끝 줄 아래): 있으면 머리 대신 그 띠의 가운데를 판 가운데에 둔다
 * (사용자 결정 2026-12-15 줄 추천 시안 q2 - 머리 40%로는 낮은 판 · 긴 섹션에서 근거 줄이 아래쪽에 걸렸다). 띠가 판보다 길면 띠 위 끝을 붙는 머리 밑에
 */
export function planRevealScroll(head: Band, contentBottom: number, view: Band, scrollTop: number, maxScrollTop: number, focus?: Band): number | null {
  const planned = planHeadReveal(head, contentBottom, view, scrollTop, maxScrollTop);
  if (focus === undefined) return planned;
  const room = view.bottom - view.top - STICKY_HEAD_PX - REVEAL_BOTTOM_GAP_PX;
  const offset = focus.bottom - focus.top > room ? focus.top - (view.top + STICKY_HEAD_PX) : (focus.top + focus.bottom) / 2 - (view.top + view.bottom) / 2;
  const next = Math.min(Math.max(0, maxScrollTop), Math.max(0, Math.round(scrollTop + offset)));
  return Math.abs(next - scrollTop) < 1 ? null : next;
}

function planHeadReveal(head: Band, contentBottom: number, view: Band, scrollTop: number, maxScrollTop: number): number | null {
  const height = view.bottom - view.top;
  const offset = head.top - view.top;
  const span = Math.max(contentBottom, head.bottom) - head.top;
  const room = height - STICKY_HEAD_PX - REVEAL_BOTTOM_GAP_PX;
  const fits = span <= room;
  if (fits && offset >= height * REVEAL_KEEP_FROM && offset <= height * REVEAL_KEEP_TO && head.top + span <= view.bottom) return null;
  const want = fits ? Math.max(STICKY_HEAD_PX, Math.min(height * REVEAL_HEAD_AT, height - REVEAL_BOTTOM_GAP_PX - span)) : STICKY_HEAD_PX;
  const next = Math.min(Math.max(0, maxScrollTop), Math.max(0, Math.round(scrollTop + offset - want)));
  return Math.abs(next - scrollTop) < 1 ? null : next;
}
