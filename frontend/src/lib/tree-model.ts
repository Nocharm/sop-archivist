// 두 Tree(As-is · To-be 문단 나무)의 화면 계산 - 문단의 깊이(서버 level - lib/paragraph-model.ts)와 접기 · 문서 접기를 지난 줄 차례, 그리고 두 Tree가 함께 쓰는 거름 보기(planFilterView).
// 깊이 · 접기는 들여쓰기와 쉐브론에만 쓰는 보이기 계산이다(docs/design/2026-12-05-v2-ui-base.html 층 2, D3 · D4).
// 거름 보기(3-1, D15): 찾기 · 거름 칩에 맞는 줄 + 위 조상(톤 다운) + 빠진 줄은 "⋯ n hidden" 한 줄(두 번 눌러 펴면 그 자리에 "⋯ n unhidden") - 커서 줄은 맞지 않아도 남는다.
import type { SideDocument } from "./api-paragraphs";
import type { ParagraphIndex, ParagraphInfo } from "./paragraph-model";
import type { MatchKind } from "./tree-search";

/** 그 문단이 보이게 펼칠 접힘 - 접힌 윗문단을 모두 빼고 그 문서의 접힘도 뺀다. 바뀐 것이 없으면 같은 값을 돌려준다(다시 그리지 않게) */
export function revealInFolds(folds: TreeFolds, index: ParagraphIndex, paragraphId: number): TreeFolds {
  const info = index.get(paragraphId);
  if (info === undefined) return folds;
  let paragraphs = folds.paragraphs;
  for (let up = info.parentId; up !== null; up = index.get(up)?.parentId ?? null) {
    if (!paragraphs.has(up)) continue;
    if (paragraphs === folds.paragraphs) paragraphs = new Set(paragraphs);
    (paragraphs as Set<number>).delete(up);
  }
  const documentId = info.document.id;
  const documents = folds.documents.has(documentId) ? new Set([...folds.documents].filter((id) => id !== documentId)) : folds.documents;
  return paragraphs === folds.paragraphs && documents === folds.documents ? folds : { paragraphs, documents };
}

/**
 * 고른 줄과 그 아래 접힌 자손을 끝까지 편다(P3 - 고르면 끝까지 드릴인) - 두 Tree가 같이 쓴다(윗문단을 readParent로).
 * 다른 가지와 고른 줄 위의 접힘은 그대로 두고 저절로 접지 않는다. 바뀐 것이 없으면 같은 집합을 돌려준다(다시 그리지 않게)
 */
export function unfoldSubtree(folded: ReadonlySet<number>, rootId: number, readParent: (id: number) => number | undefined): ReadonlySet<number> {
  let next: Set<number> | null = null;
  for (const id of folded) {
    // 접힌 줄에서 위로 올라가며 고른 줄을 만나면 그 아래다(자기 자신 포함) - 접힌 줄 수 × 깊이만 돈다
    for (let up: number | undefined = id; up !== undefined; up = readParent(up)) {
      if (up !== rootId) continue;
      next ??= new Set(folded);
      next.delete(id);
      break;
    }
  }
  return next ?? folded;
}

/**
 * 고른 줄의 조상 줄(P5, 사용자 요청 2026-12-05) - 고른 줄이 하위 항목이면 이 줄들에 한 단계 낮은 선택 톤(`data-ancestor-of-selected`)을 단다.
 * 두 Tree가 같은 윗줄 읽기(paragraph-model parentId)를 쓴다(As-is 커서 문단, To-be 고른 문단). 가까운 것부터, 자기는 빼고
 */
export function listSelectedAncestors(id: number | null, readParent: (id: number) => number | null | undefined): ReadonlySet<number> {
  const ancestors = new Set<number>();
  if (id === null) return ancestors;
  for (let up = readParent(id); up !== null && up !== undefined && up !== id && !ancestors.has(up); up = readParent(up)) ancestors.add(up);
  return ancestors;
}

/**
 * 한 단계 낮은 선택 톤을 받을 문단(P8, 사용자 승인 2026-12-05 · 두 Tree 같게 2026-12-29) - 커서 문단의 조상, 그리고 문단째 고르지 않고 그 안의 줄만 고른 문단
 * (진한 선택은 고른 줄이 받는다)
 */
export function listPickAncestors(pick: { cursor: number | null; paragraphs: readonly number[]; titles: readonly number[] }, readParent: (id: number) => number | null | undefined): ReadonlySet<number> {
  const titles = new Set(pick.titles);
  return new Set([...pick.paragraphs.filter((id) => !titles.has(id)), ...listSelectedAncestors(pick.cursor, readParent)]);
}

/** 거름 보기의 줄 톤 - match 맞는 줄 · kept 맞지 않지만 남긴 고른 줄 · context 맞지 않지만 지금 일에 걸린 줄(간 곳 · 추천 · 방금 보낸 곳, 톤 다운) · ancestor 그 줄들의 위 조상(톤 다운) · opened 두 번 누른 "⋯ n hidden"이 편 줄 */
export type FilterTone = "match" | "kept" | "context" | "ancestor" | "opened";

export interface FilterRow {
  id: number;
  depth: number;
  isMatch: boolean;
  isKept: boolean;
  isContext?: boolean;
}

export type FilterStep =
  | { type: "row"; at: number; tone: FilterTone }
  /** 이어서 빠진 줄 - 이름은 첫 줄 id, 깊이는 첫 줄의 것 */
  | { type: "gap"; ids: number[]; depth: number }
  /** 편 틈의 머리 - group은 펼 때의 첫 줄 id, count는 맞지 않는데 펴서 보이는 줄 수 */
  | { type: "opened"; group: number; count: number; depth: number };

/** 편 틈 - 편 줄 id → 그 틈의 이름(펼 때의 첫 줄 id). 줄마다 들고 있어 편 줄을 눌러 커서가 그 안에 서도 나머지가 도로 숨지 않는다 */
export type OpenedGaps = ReadonlyMap<number, number>;

/** 줄마다 든 편 틈(없으면 null) - 펼 때 없던 줄(숨은 줄 보기를 켬 · 문단을 나눔)이 같은 틈의 두 줄 사이에 서면 그 틈에 든다 */
function readOpenedGroups(rows: readonly FilterRow[], openedGaps: OpenedGaps): (number | null)[] {
  const groups = rows.map((row) => openedGaps.get(row.id) ?? null);
  let last = -1;
  for (let at = 0; at < groups.length; at += 1) {
    if (groups[at] === null) continue;
    if (last !== -1 && groups[last] === groups[at]) groups.fill(groups[at], last + 1, at);
    last = at;
  }
  return groups;
}

/**
 * 거름 보기의 줄 계획(두 Tree가 같이 쓴다) - rows는 나무 차례(윗줄이 먼저)와 깊이. 맞는 줄과 남길 줄의 위 조상을 살리고, 이어서 빠진 줄은 하나의 틈으로 묶는다.
 * openedGaps에 든 틈은 그 자리만 펼치고 첫 줄 위에 머리(opened)를 둔다 - 다시 숨기는 줄. 조상은 깊이 쌓기로 한 번에 찾는다 - 긴 문서(수천 줄)에서도 줄 수에 비례한다
 */
export function planFilterView(rows: readonly FilterRow[], openedGaps: OpenedGaps): FilterStep[] {
  const tones: (FilterTone | null)[] = rows.map(() => null);
  const stack: number[] = [];
  rows.forEach((row, at) => {
    while (stack.length > 0 && rows[stack[stack.length - 1]].depth >= row.depth) stack.pop();
    if (row.isMatch || row.isKept || row.isContext === true) {
      tones[at] = row.isMatch ? "match" : row.isKept ? "kept" : "context";
      // 위로 올라가며 조상을 살린다 - 이미 살아 있는 줄을 만나면 그 위도 살아 있다
      for (let up = stack.length - 1; up >= 0 && tones[stack[up]] === null; up -= 1) tones[stack[up]] = "ancestor";
    }
    stack.push(at);
  });
  const steps: FilterStep[] = [];
  let run: number[] = [];
  const closeRun = () => {
    if (run.length === 0) return;
    steps.push({ type: "gap", ids: run.map((at) => rows[at].id), depth: rows[run[0]].depth });
    run = [];
  };
  const groups = readOpenedGroups(rows, openedGaps);
  const counts = new Map<number, number>();
  groups.forEach((group, at) => {
    if (group !== null && tones[at] !== "match") counts.set(group, (counts.get(group) ?? 0) + 1);
  });
  tones.forEach((tone, at) => {
    const group = groups[at];
    if (tone === null && group === null) {
      run.push(at);
      return;
    }
    closeRun();
    const count = group === null ? undefined : counts.get(group);
    if (group !== null && count !== undefined) {
      steps.push({ type: "opened", group, count, depth: rows[at].depth });
      counts.delete(group); // 머리는 틈마다 하나
    }
    steps.push({ type: "row", at, tone: tone ?? "opened" });
  });
  closeRun();
  return steps;
}

/** 거름 보기에서 이름 줄만 남기는 문서인가 - 맞는 줄이 없고 남긴 줄(커서)도 없다. 두 Tree가 같은 판정을 쓴다 */
export function isEmptyFilterDocument(nMatches: number, steps: readonly FilterStep[]): boolean {
  return nMatches === 0 && !steps.some((step) => step.type === "row");
}

export type TreeItem =
  /** nMatches - 거름 보기일 때 그 문서에서 맞은 문단 수(머리에 보인다, 0이면 머리를 흐린다) */
  | { type: "document"; document: SideDocument; isFolded: boolean; nMatches?: number; isEmpty?: true }
  /** tone - 거름 보기일 때만. kind - 찾기에 맞은 문단의 판정(칠 등급이 이것을 따른다) */
  | { type: "paragraph"; info: ParagraphInfo; depth: number; hasChildren: boolean; isFolded: boolean; tone?: FilterTone; kind?: MatchKind }
  /** 거름 보기에서 이어서 빠진 문단 - "⋯ n hidden", 두 번 누르면 그 자리만 펼친다 */
  | { type: "gap"; document: SideDocument; ids: number[]; depth: number }
  /** 편 틈의 머리 - "⋯ n unhidden", 두 번 누르면 다시 숨긴다 */
  | { type: "opened"; document: SideDocument; group: number; count: number; depth: number };

/** 그려질 줄 - Tree 줄에 더해, 거름 보기에서 이어진 빈 문서 머리를 접은 한 줄("⋯ n documents with no match", 두 번 누르면 그 덩이만 편다). isOpened면 편 덩이의 머리(두 번 누르면 다시 접는다) */
export type TreeDrawItem = TreeItem | { type: "empties"; documents: SideDocument[]; isOpened?: true };

// 이만큼 이어진 빈 문서부터 한 줄로 접는다 - 하나뿐이면 같은 높이의 줄을 바꿔 그리기만 해 접을 까닭이 없다
const EMPTY_FOLD_MIN = 2;

/**
 * 거름 보기의 빈 문서 머리(isEmpty)가 이어진 덩이를 한 줄로 접는다(사용자 2026-12-14 F3 - 거름 화면이 빈 문서 이름으로 차지 않게).
 * opened(사람이 편 문서 id)에 든 덩이는 머리를 두고 펴고, keepDocumentId(굴러 갈 문서)가 든 덩이는 편 그대로. 접은 것이 없으면 같은 배열을 돌려준다
 */
export function foldEmptyDocuments(items: readonly TreeItem[], opened: ReadonlySet<number>, keepDocumentId: number | null): readonly TreeDrawItem[] {
  const out: TreeDrawItem[] = [];
  let run: Extract<TreeItem, { type: "document" }>[] = [];
  let hasRow = false; // 덩이의 머리 줄이 하나라도 섰나
  const closeRun = () => {
    const documents = run.map((item) => item.document);
    const isOpened = documents.length >= EMPTY_FOLD_MIN && documents.some((document) => opened.has(document.id));
    const isPlain = !isOpened && (documents.length < EMPTY_FOLD_MIN || documents.some((document) => document.id === keepDocumentId));
    if (isPlain) out.push(...run);
    else {
      out.push(...(isOpened ? [{ type: "empties" as const, documents, isOpened }, ...run] : [{ type: "empties" as const, documents }]));
      hasRow = true;
    }
    run = [];
  };
  for (const item of items) {
    if (item.type === "document" && item.isEmpty === true) {
      run.push(item);
      continue;
    }
    if (run.length > 0) closeRun();
    out.push(item);
  }
  if (run.length > 0) closeRun();
  return hasRow ? out : items;
}

// 틈 툴팁에 보일 문단 수 - 보이는 줄에 붙은 쪽만(한쪽만 붙었으면 그쪽 3개, 두 쪽이면 앞 · 뒤 2개씩). 전부 싣으면 목록을 덮을 만큼 길었다(사용자 2026-12-14)
const GAP_TIP_ONE_SIDE = 3;
const GAP_TIP_TWO_SIDES = 2;
// 한 줄에 싣는 글자 수 - 보이는 끝은 툴팁이 줄마다 말줄임한다(.tip[data-rows]), 이것은 긴 제목을 통째로 싣지 않게만
const GAP_TIP_CHARS = 120;

/** 틈이 어느 쪽에서 보이는 줄에 붙었나 - before: 다음 줄 앞(문서 맨 앞 틈), after: 앞 줄 뒤(문서 맨 끝 틈), both: 두 줄 사이 */
export type GapEdge = "before" | "after" | "both";

/**
 * 거름 보기의 틈 "⋯ n hidden" 툴팁에 보일 숨은 문단(사용자 2026-12-14 - 맞은 문단 바로 앞뒤 맥락을 펼치지 않고 본다).
 * 보이는 줄에 붙은 끝의 문단만 번호 · 제목 한 줄씩, head는 틈의 앞쪽(앞 줄 바로 뒤) · tail은 뒤쪽(다음 줄 바로 앞), nMore는 그 사이에 빠진 수
 */
export function listGapRows(document: SideDocument, ids: readonly number[], edge: GapEdge): { head: string[]; tail: string[]; nMore: number } {
  const nHead = edge === "before" ? 0 : edge === "after" ? GAP_TIP_ONE_SIDE : GAP_TIP_TWO_SIDES;
  const nTail = edge === "after" ? 0 : edge === "before" ? GAP_TIP_ONE_SIDE : GAP_TIP_TWO_SIDES;
  const headIds = ids.slice(0, Math.min(nHead, ids.length));
  const tailIds = ids.slice(Math.max(headIds.length, ids.length - nTail));
  const byId = new Map(document.paragraphs.filter((paragraph) => headIds.includes(paragraph.id) || tailIds.includes(paragraph.id)).map((paragraph) => [paragraph.id, paragraph]));
  const format = (id: number) => {
    const paragraph = byId.get(id);
    const text = paragraph === undefined ? "" : [paragraph.label, paragraph.title].filter((part) => part !== "").join("  ");
    return text.length > GAP_TIP_CHARS ? `${text.slice(0, GAP_TIP_CHARS - 1)}…` : text;
  };
  return { head: headIds.map(format), tail: tailIds.map(format), nMore: ids.length - headIds.length - tailIds.length };
}

export interface TreeFolds {
  /** 아래 문단을 접은 문단 */
  paragraphs: ReadonlySet<number>;
  /** 문단을 접은 문서 - 문서 머리는 남는다 */
  documents: ReadonlySet<number>;
}

/** 거름 보기 - 맞는 문단(상태 거름 · 찾기를 지난 것)과 펼친 틈 */
export interface TreeFilterView {
  matches: ReadonlySet<number>;
  openedGaps: OpenedGaps;
  /** 찾기에 맞은 문단과 그 종류 - 상태 거름만이면 비었다 */
  hits?: ReadonlyMap<number, MatchKind>;
  /** 맞지 않아도 흐리게 함께 보일 문단(To-be의 Unassigned 거름 - 고른 As-is가 간 곳 · 추천 · 방금 보낸 곳) */
  context?: ReadonlySet<number>;
  /** 맞지 않아도 남길 고른 문단들 - 여럿 고름의 커서 아닌 문단 */
  kept?: ReadonlySet<number>;
}

export interface TreeView {
  folds: TreeFolds;
  /** 접힌 곳 · 거름에 빠져도 남기는 문단(As-is 커서 · To-be 고른 문단) */
  keep: number | null;
  /** 숨은 줄 보기 - 줄이 모두 숨은 문단도 그린다(흐리게) */
  showHidden: boolean;
  /** 그릴 문서(To-be 문서 거름) - 없으면 전부 */
  documentIds?: ReadonlySet<number> | null;
  filter?: TreeFilterView;
}

export interface TreePlan {
  items: TreeItem[];
  /** 보이는 문단의 차례 - 글쇠 이동 · 범위 고르기가 이 차례를 쓴다(접힌 문단은 건너뛰고, 거름 보기에서는 맞는 · 커서 · 펼친 문단만 - 조상은 뺀다) */
  order: number[];
}

/** 그 문서에서 그릴 문단 - 숨은 문단은 숨은 줄 보기일 때만(남길 문단은 늘) */
function listShownInfos(document: SideDocument, index: ParagraphIndex, view: TreeView): ParagraphInfo[] {
  return document.paragraphs.flatMap((paragraph) => {
    const info = index.get(paragraph.id);
    if (info === undefined || (paragraph.hidden && !view.showHidden && paragraph.id !== view.keep)) return [];
    return [info];
  });
}

/**
 * 문서들을 Tree 줄로 - 문서 머리와 그 아래 문단(두 Tree가 같은 계획). 접힌 문단의 아래(더 깊은 문단)와 접힌 문서의 문단은 빠진다.
 * keep은 접힌 곳 안에 있어도 남긴다 - 글쇠로 간 문단 · 다음 미배정이 사라지지 않게. 접힘은 그 문단이 보일 때만 듣는다.
 * filter가 있으면 거름 보기(planFilterView) - 문단 접힘은 듣지 않고(맞는 문단이 접힌 곳에 숨지 않게) 문서 접힘만 듣는다
 */
export function planParagraphRows(documents: readonly SideDocument[], index: ParagraphIndex, view: TreeView): TreePlan {
  const items: TreeItem[] = [];
  const order: number[] = [];
  for (const document of documents) {
    if (view.documentIds != null && !view.documentIds.has(document.id)) continue;
    const infos = listShownInfos(document, index, view);
    if (view.filter !== undefined) planFilteredDocument(document, infos, view, view.filter, items, order);
    else planDocument(document, infos, view, items, order);
  }
  return { items, order };
}

/** 숨은 문단이 빠진 틈 - 이 줄의 위(before) 또는 아래(after) 가장자리 */
export type HiddenSeam = { type: "paragraph"; id: number; edge: "before" | "after" } | { type: "document"; id: number; edge: "after" };

/**
 * Tree에 없는 숨은 문단이 있었을 자리(원본 종이에서 숨은 곳을 눌렀을 때) - 같은 문서의 바로 뒤 보이는 문단 위, 뒤에 없으면 앞 문단 아래, 문단이 하나도 안 보이면 문서 머리 아래.
 * 그 문서가 Tree에 없으면(문서 거름) null
 */
export function findHiddenSeam(plan: TreePlan, document: SideDocument, paragraphId: number): HiddenSeam | null {
  const shown = new Set(plan.order);
  const at = document.paragraphs.findIndex((paragraph) => paragraph.id === paragraphId);
  if (at === -1) return null;
  const after = document.paragraphs.slice(at + 1).find((paragraph) => shown.has(paragraph.id));
  if (after !== undefined) return { type: "paragraph", id: after.id, edge: "before" };
  const before = document.paragraphs.slice(0, at).findLast((paragraph) => shown.has(paragraph.id));
  if (before !== undefined) return { type: "paragraph", id: before.id, edge: "after" };
  return plan.items.some((item) => item.type === "document" && item.document.id === document.id) ? { type: "document", id: document.id, edge: "after" } : null;
}

function planDocument(document: SideDocument, infos: readonly ParagraphInfo[], view: TreeView, items: TreeItem[], order: number[]): void {
  const isDocumentFolded = view.folds.documents.has(document.id);
  items.push({ type: "document", document, isFolded: isDocumentFolded });
  let foldDepth: number | null = null;
  for (const info of infos) {
    const id = info.paragraph.id;
    if (foldDepth !== null && info.depth <= foldDepth) foldDepth = null;
    if (id !== view.keep && (isDocumentFolded || foldDepth !== null)) continue;
    const isFolded = info.hasChildren && view.folds.paragraphs.has(id);
    if (isFolded && foldDepth === null) foldDepth = info.depth;
    items.push({ type: "paragraph", info, depth: info.depth, hasChildren: info.hasChildren, isFolded });
    order.push(id);
  }
}

function planFilteredDocument(document: SideDocument, infos: readonly ParagraphInfo[], view: TreeView, filter: TreeFilterView, items: TreeItem[], order: number[]): void {
  const rows = infos.map(({ paragraph: { id }, depth }) => ({ id, depth, isMatch: filter.matches.has(id), isKept: id === view.keep || filter.kept?.has(id) === true, isContext: filter.context?.has(id) === true }));
  const isFolded = view.folds.documents.has(document.id);
  const nMatches = rows.filter((row) => row.isMatch).length;
  // 접은 문서는 머리만 - 남길 문단은 그래도 남긴다
  const steps = isFolded ? rows.flatMap((row, at): FilterStep[] => (row.isKept ? [{ type: "row", at, tone: row.isMatch ? "match" : "kept" }] : [])) : planFilterView(rows, filter.openedGaps);
  // 맞는 줄도 남긴 줄도 없는 문서는 이름 줄만(P7) - "⋯ n hidden"도 없다
  if (isEmptyFilterDocument(nMatches, steps)) {
    items.push({ type: "document", document, isFolded, nMatches, isEmpty: true });
    return;
  }
  items.push({ type: "document", document, isFolded, nMatches });
  for (const step of steps) {
    if (step.type === "gap") {
      items.push({ type: "gap", document, ids: step.ids, depth: step.depth });
      continue;
    }
    if (step.type === "opened") {
      items.push({ type: "opened", document, group: step.group, count: step.count, depth: step.depth });
      continue;
    }
    const info = infos[step.at];
    const id = info.paragraph.id;
    items.push({ type: "paragraph", info, depth: info.depth, hasChildren: info.hasChildren, isFolded: false, tone: step.tone, kind: filter.hits?.get(id) });
    // 조상과 함께 보이는 줄은 보이기만 한다 - J/K · Shift 범위에 끼면 거름이 숨긴 뜻(이미 보낸 문단)까지 골라 덮어쓴다. 누르면 커서(kept)가 되어 차례에 든다
    if (step.tone !== "ancestor" && step.tone !== "context") order.push(id);
  }
}
