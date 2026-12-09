// To-be 섹션 글 안의 묶음 줄(G1) - 펼친 섹션의 줄(서버 /tobe-nodes/{id}/lines, 줄마다 바로 든 마디 node_id) 사이에 묶음(줄 마디 - WI 글자 A · B · C-1) 줄을 끼운다.
// 묶음 줄은 처음엔 접혀 있고(섹션마다 묶음이 여럿이라 섹션 글이 길어지지 않게) 섹션처럼 고르고 보낸다. 어느 마디가 묶음인지는 서버 level을 읽기만 한다(assign-model isGroupNode).

import type { TobeNode } from "./api-assign";
import { isGroupNode } from "./assign-model";

const NO_IDS: ReadonlySet<number> = new Set();

export type NodeLineRow<L> =
  /** 섹션 글의 줄 - groupId는 그 줄이 든 묶음(섹션에 바로 든 줄은 null) */
  | { type: "line"; line: L; groupId: number | null }
  /** 묶음 줄 - 그 묶음의 첫 줄 앞에 한 번. depth는 묶음 안의 묶음(C 아래 C-1) 깊이(0부터), nLines는 그 묶음의 줄 수 */
  | { type: "group"; node: TobeNode; depth: number; isOpen: boolean; nLines: number };

/** 묶음 → 그 묶음을 품은 섹션(가장 가까운 묶음 아닌 윗마디) - 묶음은 나무 줄이 없어 나무의 자리 · 굴림은 이 섹션 줄로 찾는다 */
export function mapGroupHolders(nodes: readonly TobeNode[]): Map<number, number> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const holders = new Map<number, number>();
  for (const node of nodes) {
    if (!isGroupNode(node)) continue;
    let parent = node.parent_id === null ? undefined : byId.get(node.parent_id);
    while (parent !== undefined && isGroupNode(parent)) parent = parent.parent_id === null ? undefined : byId.get(parent.parent_id);
    if (parent !== undefined) holders.set(node.id, parent.id);
  }
  return holders;
}

/** 묶음의 윗묶음들(C-1이면 C) - 가까운 것부터 */
function listGroupAncestors(node: TobeNode, groups: ReadonlyMap<number, TobeNode>): TobeNode[] {
  const out: TobeNode[] = [];
  for (let parent = node.parent_id === null ? undefined : groups.get(node.parent_id); parent !== undefined; parent = parent.parent_id === null ? undefined : groups.get(parent.parent_id)) out.push(parent);
  return out;
}

/**
 * 펼친 섹션 글의 줄 계획 - 묶음의 첫 줄 앞에 묶음 줄을 끼우고, 접힌 묶음의 줄은 뺀다(openGroups에 있거나 revealed - 찾기에 걸린 줄 - 가 든 묶음은 펼친다).
 * 윗묶음(C)이 접혀 있으면 아랫묶음(C-1)의 묶음 줄과 글도 숨는다 - 찾기에 걸린 줄이 든 묶음은 윗묶음까지 펼친다.
 * groups는 그 문서의 묶음 마디(id → 마디). 묶음이 아닌 마디에 든 줄(섹션 자신 · 합친 제목)은 그대로 둔다
 */
export function planNodeLineRows<L extends { id: number | null; node_id: number }>(
  lines: readonly L[],
  groups: ReadonlyMap<number, TobeNode>,
  openGroups: ReadonlySet<number>,
  revealed: ReadonlySet<number> = NO_IDS,
): NodeLineRow<L>[] {
  const counts = new Map<number, number>();
  const shown = new Set(openGroups);
  for (const line of lines) {
    const group = groups.get(line.node_id);
    if (group === undefined) continue;
    counts.set(group.id, (counts.get(group.id) ?? 0) + 1);
    if (line.id === null || !revealed.has(line.id)) continue;
    shown.add(group.id);
    for (const parent of listGroupAncestors(group, groups)) shown.add(parent.id);
  }
  const underShown = (node: TobeNode) => listGroupAncestors(node, groups).every((parent) => shown.has(parent.id));
  const rows: NodeLineRow<L>[] = [];
  const placed = new Set<number>();
  for (const line of lines) {
    const node = groups.get(line.node_id);
    if (node === undefined) {
      rows.push({ type: "line", line, groupId: null });
      continue;
    }
    if (!underShown(node)) continue;
    if (!placed.has(node.id)) {
      placed.add(node.id);
      rows.push({ type: "group", node, depth: listGroupAncestors(node, groups).length, isOpen: shown.has(node.id), nLines: counts.get(node.id) ?? 0 });
    }
    if (shown.has(node.id)) rows.push({ type: "line", line, groupId: node.id });
  }
  return rows;
}
