// 고름 두 겹(11-23 명세 C1) - 누른 조각(진하게)과 그것이 든 배정 박스 · 묶음(짝 카드 · 표, 얇은 테와 꼬리표).
// 아직 표인 표의 칸을 누르면 칸이 골라지고 줄 · 배정 · 삭제는 표째다. J/K · 저장 뒤 다음 박스는 박스(줄)에서 걷는다
import type { ViewTable, ViewUnit } from "@/lib/api-sop";
import type { AssignMenuAction } from "@/lib/assign-context-menu-model";
import { getTableName } from "@/lib/unwrap-model";

/** 누른 조각 unitId, 그것이 든 줄의 박스 boxId, 둘레에 그릴 묶음(없으면 null) - table은 꼬리표의 표 이름(서버가 센 캡션 번호, F10) */
export interface PickScope {
  unitId: number;
  boxId: number;
  group: { kind: "pair" | "table"; unitIds: readonly number[]; table: string | null } | null;
}

/** 칸 문장 · 캡션 → 그 묶음(표 · 그림) 단위, 아니면 자기 - 끌기 · 줄 찾기가 쓰는 박스 */
export function resolveBoxUnit(unitId: number, units: ReadonlyMap<number, ViewUnit>): number {
  return units.get(unitId)?.group_unit_id ?? unitId;
}

/** 그 Unit의 줄 키 - 묶인 칸 문장 · 캡션이면 그 묶음의 줄. groupOf는 묶인 Unit → 묶음 단위 */
export function readRowKeyOf(unitId: number, rowOfUnit: ReadonlyMap<number, string>, groupOf: ReadonlyMap<number, number>): string | null {
  const own = rowOfUnit.get(unitId);
  if (own !== undefined) return own;
  const groupId = groupOf.get(unitId);
  return (groupId === undefined ? undefined : rowOfUnit.get(groupId)) ?? null;
}

/** J/K가 서 있는 박스 - 칸을 골라도 걷기는 줄(묶음) 단위다(C1-R4) */
export function readNavUnit(scope: PickScope): number {
  return scope.boxId;
}

/**
 * 누른 조각 → 두 겹 고름. 묶인 칸 문장은 표 묶음, 같은 짝이 둘 이상인 줄은 짝 묶음, 그 밖(표 머리를 누른 표 · 벗긴 줄 · 그림 · 외톨이)은 묶음 없음.
 * headPicksTable - New 용지(칸마다 박스)에서 표 머리 줄을 눌렀으면 표 전체가 고름이다(F4-R1): 표 박스 하나를 표 묶음으로 두른다
 */
export function buildPickScope(
  unitId: number,
  rowUnitIds: readonly number[],
  units: ReadonlyMap<number, ViewUnit>,
  tables: ReadonlyMap<number, ViewTable>,
  t: (key: string, vars?: Record<string, string | number>) => string,
  headPicksTable = false,
): PickScope {
  const boxId = resolveBoxUnit(unitId, units);
  const pressed = units.get(unitId);
  if (headPicksTable && pressed?.kind === "table" && boxId === unitId) {
    const table = pressed.table_id === null ? undefined : tables.get(pressed.table_id);
    return { unitId, boxId, group: { kind: "table", unitIds: [unitId], table: table ? getTableName(table, t) : null } };
  }
  if (units.get(unitId)?.kind === "cell_sentence" && boxId !== unitId) {
    const tableId = units.get(boxId)?.table_id ?? null;
    const table = tableId === null ? undefined : tables.get(tableId);
    return { unitId, boxId, group: { kind: "table", unitIds: rowUnitIds, table: table ? getTableName(table, t) : null } };
  }
  const pairId = units.get(boxId)?.pair_id ?? null;
  const mates = pairId === null ? [] : rowUnitIds.filter((id) => units.get(id)?.pair_id === pairId);
  return { unitId, boxId, group: mates.length >= 2 ? { kind: "pair", unitIds: mates, table: null } : null };
}

const NO_HIDDEN: ReadonlySet<AssignMenuAction> = new Set();
// 칸 줄에서 숨기는 표 항목 - 표 벗기기는 아래 표 줄에 있다(글쇠는 표 줄의 항목을 읽는다)
const CELL_HIDDEN: ReadonlySet<AssignMenuAction> = new Set(["table_layout"]);

/** 다듬기를 줄 세울 고름 - 오른쪽 칸이 New 쪽(한 단 New · 양 단에서 New를 마지막에 누름)이거나 Old 고름이 없으면 맨 앞에 둘 박스(firstId) 하나, 아니면 Old의 두 겹 고름 */
export function pickShapeScope(scope: PickScope | null, firstId: number | null, isNewSide: boolean): PickScope {
  if (!isNewSide && scope !== null) return scope;
  return { unitId: firstId ?? -1, boxId: firstId ?? -1, group: null };
}

/** 오른쪽 칸 다듬기 대상 - 칸을 골랐으면 그 칸이 맨 앞(C1-R3), 다음이 줄의 Unit(지금 차례에서 누른 박스가 앞). hidden은 그 줄에 두지 않는 항목 */
export function buildShapeTargets(scope: PickScope, rowUnits: readonly ViewUnit[], cell: ViewUnit | null): { unit: ViewUnit; hidden: ReadonlySet<AssignMenuAction> }[] {
  const rest = [...rowUnits].sort((a, b) => Number(b.id === scope.unitId) - Number(a.id === scope.unitId)).map((unit) => ({ unit, hidden: NO_HIDDEN }));
  return cell === null ? rest : [{ unit: cell, hidden: CELL_HIDDEN }, ...rest];
}
