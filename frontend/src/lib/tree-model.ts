// As-is Tree의 화면 계산 - 묶음의 깊이(같은 문서에서 열쇠의 앞마디가 되는 묶음 아래)와 접기 · 문서 접기를 지난 줄 차례, 그리고 두 Tree가 함께 쓰는 거름 보기(planFilterView).
// 묶음 열쇠는 서버 값이고(G15) 여기는 받은 열쇠끼리의 위아래만 본다 - 들여쓰기와 쉐브론에만 쓰는 보이기 계산이다(docs/design/2026-12-05-v2-ui-base.html 층 2, D3 · D4).
// 거름 보기(3-1, D15): 찾기 · 거름 칩에 맞는 줄 + 위 조상(톤 다운) + 빠진 줄은 "⋯ n hidden" 한 줄 - 커서 줄은 맞지 않아도 남는다.
import type { AsisDocument } from "./api-assign";
import type { GroupEntry } from "./assign-model";
import type { MatchKind } from "./tree-search";

export interface AsisTreeShape {
  /** 묶음 → 깊이(0부터) - 앞에 나온 묶음 가운데 열쇠가 `그 열쇠.`로 시작하는 것의 수 */
  depth: ReadonlyMap<number, number>;
  /** 아래 묶음이 있는 묶음 - 쉐브론을 그린다 */
  parents: ReadonlySet<number>;
  /** 묶음 → 바로 위 묶음 */
  parentOf: ReadonlyMap<number, number>;
}

/** 문서마다 묶음 차례대로 열쇠의 앞마디를 쌓아 깊이를 잰다(`7.2` 다음 `7.2.1`은 1, `7.3`은 다시 0). 앞마디 묶음이 없으면 깊이 0 */
export function buildAsisTreeShape(documents: readonly AsisDocument[]): AsisTreeShape {
  const depth = new Map<number, number>();
  const parents = new Set<number>();
  const parentOf = new Map<number, number>();
  for (const document of documents) {
    const stack: { id: number; key: string }[] = [];
    for (const group of document.groups) {
      while (stack.length > 0 && !group.key.startsWith(`${stack[stack.length - 1].key}.`)) stack.pop();
      const parent = stack.at(-1);
      if (parent !== undefined) {
        parents.add(parent.id);
        parentOf.set(group.id, parent.id);
      }
      depth.set(group.id, stack.length);
      stack.push({ id: group.id, key: group.key });
    }
  }
  return { depth, parents, parentOf };
}

/** 그 묶음이 보이게 펼칠 접힘 - 접힌 윗묶음을 모두 빼고 그 문서의 접힘도 뺀다. 바뀐 것이 없으면 같은 집합을 돌려준다(다시 그리지 않게) */
export function revealInFolds(folds: AsisFolds, shape: AsisTreeShape, groupId: number, documentId: number): AsisFolds {
  let groups = folds.groups;
  for (let up = shape.parentOf.get(groupId); up !== undefined; up = shape.parentOf.get(up)) {
    if (!groups.has(up)) continue;
    if (groups === folds.groups) groups = new Set(groups);
    (groups as Set<number>).delete(up);
  }
  const documents = folds.documents.has(documentId) ? new Set([...folds.documents].filter((id) => id !== documentId)) : folds.documents;
  return groups === folds.groups && documents === folds.documents ? folds : { groups, documents };
}

/**
 * 고른 줄과 그 아래 접힌 자손을 끝까지 편다(P3 - 고르면 끝까지 드릴인) - 두 Tree가 같이 쓴다(As-is는 묶음의 윗묶음, To-be는 마디의 윗마디를 readParent로).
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
 * 두 Tree가 윗줄 읽기만 바꿔 쓴다(As-is 커서 묶음 - 열쇠의 앞마디 묶음, To-be 고른 마디 - parent_id). 가까운 것부터, 자기는 빼고
 */
export function listSelectedAncestors(id: number | null, readParent: (id: number) => number | null | undefined): ReadonlySet<number> {
  const ancestors = new Set<number>();
  if (id === null) return ancestors;
  for (let up = readParent(id); up !== null && up !== undefined && up !== id && !ancestors.has(up); up = readParent(up)) ancestors.add(up);
  return ancestors;
}

/**
 * As-is에서 한 단계 낮은 선택 톤을 받을 묶음(P8, 사용자 승인 2026-12-05) - 커서 묶음의 조상, 그리고 커서 묶음 안의 줄을 골랐으면 커서 묶음 자신도
 * (진한 선택은 고른 줄이 받는다). 묶음 자체를 골랐으면(줄 없음) 조상만
 */
export function listAsisSelectedAncestors(cursor: number | null, pickedLines: readonly number[], readParent: (id: number) => number | null | undefined): ReadonlySet<number> {
  const ancestors = listSelectedAncestors(cursor, readParent);
  return cursor === null || pickedLines.length === 0 ? ancestors : new Set([cursor, ...ancestors]);
}

/** 거름 보기의 줄 톤 - match 맞는 줄 · kept 맞지 않지만 남긴 커서 줄 · ancestor 맞는 줄의 위 조상(톤 다운) · opened 누른 "⋯ n hidden"이 편 줄 */
export type FilterTone = "match" | "kept" | "ancestor" | "opened";

export interface FilterRow {
  id: number;
  depth: number;
  isMatch: boolean;
  isKept: boolean;
}

export type FilterStep =
  | { type: "row"; at: number; tone: FilterTone }
  /** 이어서 빠진 줄 - 이름은 첫 줄 id, 깊이는 첫 줄의 것 */
  | { type: "gap"; ids: number[]; depth: number };

/**
 * 거름 보기의 줄 계획(두 Tree가 같이 쓴다) - rows는 나무 차례(윗줄이 먼저)와 깊이. 맞는 줄과 남길 줄의 위 조상을 살리고, 이어서 빠진 줄은 하나의 틈으로 묶는다.
 * openedGaps(틈의 첫 줄 id)에 든 틈은 그 자리만 펼친다. 조상은 깊이 쌓기로 한 번에 찾는다 - 긴 문서(수천 줄)에서도 줄 수에 비례한다
 */
export function planFilterView(rows: readonly FilterRow[], openedGaps: ReadonlySet<number>): FilterStep[] {
  const tones: (FilterTone | null)[] = rows.map(() => null);
  const stack: number[] = [];
  rows.forEach((row, at) => {
    while (stack.length > 0 && rows[stack[stack.length - 1]].depth >= row.depth) stack.pop();
    if (row.isMatch || row.isKept) {
      tones[at] = row.isMatch ? "match" : "kept";
      // 위로 올라가며 조상을 살린다 - 이미 살아 있는 줄을 만나면 그 위도 살아 있다
      for (let up = stack.length - 1; up >= 0 && tones[stack[up]] === null; up -= 1) tones[stack[up]] = "ancestor";
    }
    stack.push(at);
  });
  const steps: FilterStep[] = [];
  let run: number[] = [];
  const closeRun = () => {
    if (run.length === 0) return;
    if (openedGaps.has(rows[run[0]].id)) for (const at of run) steps.push({ type: "row", at, tone: "opened" });
    else steps.push({ type: "gap", ids: run.map((at) => rows[at].id), depth: rows[run[0]].depth });
    run = [];
  };
  tones.forEach((tone, at) => {
    if (tone === null) {
      run.push(at);
      return;
    }
    closeRun();
    steps.push({ type: "row", at, tone });
  });
  closeRun();
  return steps;
}

/** 거름 보기에서 이름 줄만 남기는 문서인가 - 맞는 줄이 없고 남긴 줄(커서)도 없다. 두 Tree가 같은 판정을 쓴다 */
export function isEmptyFilterDocument(nMatches: number, steps: readonly FilterStep[]): boolean {
  return nMatches === 0 && !steps.some((step) => step.type === "row");
}

export type AsisTreeItem =
  /** nMatches - 거름 보기일 때 그 문서에서 맞은 묶음 수(머리에 보인다, 0이면 머리를 흐린다) */
  | { type: "document"; document: AsisDocument; isFolded: boolean; nMatches?: number; isEmpty?: true }
  /** tone - 거름 보기일 때만. kind - 찾기에 맞은 묶음의 판정(칠 등급이 이것을 따른다) */
  | { type: "group"; entry: GroupEntry; depth: number; hasChildren: boolean; isFolded: boolean; tone?: FilterTone; kind?: MatchKind }
  /** 거름 보기에서 이어서 빠진 묶음 - "⋯ n hidden", 누르면 그 자리만 펼친다 */
  | { type: "gap"; document: AsisDocument; ids: number[]; depth: number }
  /** 숨은 줄 보기일 때 문서 끝의 묶음 밖 줄(잡음 · 머리말 · 꼬리말) */
  | { type: "ungrouped"; document: AsisDocument };

export interface AsisFolds {
  /** 아래 묶음을 접은 묶음 */
  groups: ReadonlySet<number>;
  /** 묶음을 접은 문서 - 문서 머리는 남는다 */
  documents: ReadonlySet<number>;
}

/** 거름 보기 - 맞는 묶음(상태 거름과 찾기를 함께 지난 것)과 펼친 틈 */
export interface AsisFilterView {
  matches: ReadonlySet<number>;
  openedGaps: ReadonlySet<number>;
  /** 찾기에 맞은 묶음과 그 종류(assign-model findAsisMatches) - 상태 거름만이면 비었다 */
  hits?: ReadonlyMap<number, MatchKind>;
}

export interface AsisTreePlan {
  items: AsisTreeItem[];
  /** 보이는 묶음의 차례 - 글쇠 이동 · 범위 고르기가 이 차례를 쓴다(접힌 묶음은 건너뛰고, 거름 보기에서는 맞는 · 커서 · 펼친 묶음만 - 조상은 뺀다) */
  order: number[];
}

/**
 * 묶음(문서 · 묶음 차례)을 Tree 줄로 - 문서 머리 · 묶음 · 묶음 밖 줄. 접힌 묶음의 아래(더 깊은 묶음)와 접힌 문서의 묶음은 빠진다.
 * keep(커서 묶음)은 접힌 곳 안에 있어도 남긴다 - 글쇠로 간 묶음 · 다음 미배정이 사라지지 않게. 접힘은 그 묶음이 보일 때만 듣는다(거름에 빠진 윗묶음은 아래를 가리지 않는다).
 * filter가 있으면 거름 보기(planFilterView) - 묶음 접힘은 듣지 않고(맞는 묶음이 접힌 곳에 숨지 않게) 문서 접힘만 듣는다
 */
export function planAsisRows(entries: readonly GroupEntry[], shape: AsisTreeShape, folds: AsisFolds, keep: number | null, filter?: AsisFilterView): AsisTreePlan {
  if (filter !== undefined) return planFilteredAsisRows(entries, shape, folds, keep, filter);
  const items: AsisTreeItem[] = [];
  const order: number[] = [];
  let current: AsisDocument | null = null;
  let foldDepth: number | null = null;
  const closeDocument = () => {
    if (current !== null && !folds.documents.has(current.id) && (current.ungrouped_lines?.length ?? 0) > 0) items.push({ type: "ungrouped", document: current });
  };
  for (const entry of entries) {
    if (entry.document.id !== current?.id) {
      closeDocument();
      current = entry.document;
      foldDepth = null;
      items.push({ type: "document", document: current, isFolded: folds.documents.has(current.id) });
    }
    const id = entry.group.id;
    const depth = shape.depth.get(id) ?? 0;
    if (foldDepth !== null && depth <= foldDepth) foldDepth = null;
    const isKept = id === keep;
    if (!isKept && (folds.documents.has(current.id) || foldDepth !== null)) continue;
    const hasChildren = shape.parents.has(id);
    const isFolded = hasChildren && folds.groups.has(id);
    if (isFolded && foldDepth === null) foldDepth = depth;
    items.push({ type: "group", entry, depth, hasChildren, isFolded });
    order.push(id);
  }
  closeDocument();
  return { items, order };
}

function planFilteredAsisRows(entries: readonly GroupEntry[], shape: AsisTreeShape, folds: AsisFolds, keep: number | null, filter: AsisFilterView): AsisTreePlan {
  const items: AsisTreeItem[] = [];
  const order: number[] = [];
  const flush = (document: AsisDocument, groups: readonly GroupEntry[]) => {
    const rows = groups.map((entry) => ({ id: entry.group.id, depth: shape.depth.get(entry.group.id) ?? 0, isMatch: filter.matches.has(entry.group.id), isKept: entry.group.id === keep }));
    const isFolded = folds.documents.has(document.id);
    const nMatches = rows.filter((row) => row.isMatch).length;
    // 접은 문서는 머리만 - 커서 묶음은 그래도 남긴다
    const steps = isFolded ? rows.flatMap((row, at): FilterStep[] => (row.isKept ? [{ type: "row", at, tone: row.isMatch ? "match" : "kept" }] : [])) : planFilterView(rows, filter.openedGaps);
    // 맞는 줄도 남긴 줄도 없는 문서는 이름 줄만(P7) - "⋯ n hidden"도 묶음 밖 줄도 없다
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
      const entry = groups[step.at];
      const id = entry.group.id;
      items.push({ type: "group", entry, depth: rows[step.at].depth, hasChildren: shape.parents.has(id), isFolded: false, tone: step.tone, kind: filter.hits?.get(id) });
      // 조상은 구조만 보이는 줄이다 - J/K · Shift 범위에 끼면 거름이 숨긴 뜻(이미 보낸 위 묶음)까지 골라 덮어쓴다. 누르면 커서(kept)가 되어 차례에 든다
      if (step.tone !== "ancestor") order.push(id);
    }
    if (!isFolded && (document.ungrouped_lines?.length ?? 0) > 0) items.push({ type: "ungrouped", document });
  };
  let current: GroupEntry[] = [];
  for (const entry of entries) {
    if (current.length > 0 && current[0].document.id !== entry.document.id) {
      flush(current[0].document, current);
      current = [];
    }
    current.push(entry);
  }
  if (current.length > 0) flush(current[0].document, current);
  return { items, order };
}
