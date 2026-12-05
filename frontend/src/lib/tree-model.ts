// As-is Tree의 화면 계산 - 묶음의 깊이(같은 문서에서 열쇠의 앞마디가 되는 묶음 아래)와 접기 · 문서 접기를 지난 줄 차례.
// 묶음 열쇠는 서버 값이고(G15) 여기는 받은 열쇠끼리의 위아래만 본다 - 들여쓰기와 쉐브론에만 쓰는 보이기 계산이다(docs/design/2026-12-05-v2-ui-base.html 층 2, D3 · D4).
import type { AsisDocument } from "./api-assign";
import type { GroupEntry } from "./assign-model";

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

export type AsisTreeItem =
  | { type: "document"; document: AsisDocument; isFolded: boolean }
  | { type: "group"; entry: GroupEntry; depth: number; hasChildren: boolean; isFolded: boolean }
  /** 숨은 줄 보기일 때 문서 끝의 묶음 밖 줄(잡음 · 머리말 · 꼬리말) */
  | { type: "ungrouped"; document: AsisDocument };

export interface AsisFolds {
  /** 아래 묶음을 접은 묶음 */
  groups: ReadonlySet<number>;
  /** 묶음을 접은 문서 - 문서 머리는 남는다 */
  documents: ReadonlySet<number>;
}

export interface AsisTreePlan {
  items: AsisTreeItem[];
  /** 보이는 묶음의 차례 - 글쇠 이동 · 범위 고르기가 이 차례를 쓴다(접힌 묶음은 건너뛴다) */
  order: number[];
}

/**
 * 거름을 지난 묶음(문서 · 묶음 차례)을 Tree 줄로 - 문서 머리 · 묶음 · 묶음 밖 줄. 접힌 묶음의 아래(더 깊은 묶음)와 접힌 문서의 묶음은 빠진다.
 * keep(커서 묶음)은 접힌 곳 안에 있어도 남긴다 - 글쇠로 간 묶음 · 다음 미배정이 사라지지 않게. 접힘은 그 묶음이 보일 때만 듣는다(거름에 빠진 윗묶음은 아래를 가리지 않는다)
 */
export function planAsisRows(entries: readonly GroupEntry[], shape: AsisTreeShape, folds: AsisFolds, keep: number | null): AsisTreePlan {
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
