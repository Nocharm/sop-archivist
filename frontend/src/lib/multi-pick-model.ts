// 여럿 고른 줄의 합치기 · 표 벗기기 · 배정 취소 · 언어 바꾸기 계획과 Old · New 여럿 고르기(클릭 하나 · Shift 범위 · Ctrl/⌘ 더하기, F3-R1 · R2) - 이웃 검사와 막는 까닭만 화면이 본다(합치기와 같다).
// 언어마다 합치기 · 짝 다시 맺기 · 표마다의 벗기기는 서버 편집 merge_rows · set_layout_tables가 한 편집으로 한다.
import type { UnitRow, ViewTable, ViewUnit } from "@/lib/api-sop";
import { MERGE_BLOCKER_KEYS, getMergeBlocker } from "@/lib/paper-model";

/** 고른 줄 하나 - Old는 배정 줄(짝이면 구성원 모두), New는 박스와 그 짝 */
export interface MultiRow {
  key: string;
  docId: number;
  units: readonly ViewUnit[];
}

export type MultiPlan<T> = { ok: true; value: T } | { ok: false; reasonKey: string };

const refuse = (reasonKey: string): { ok: false; reasonKey: string } => ({ ok: false, reasonKey });
const PAIR_LANGS = new Set(["ko", "en"]);

/** 한 문서의 줄인가 - 아니면 다른 문서라는 까닭 */
function checkOneDocument(rows: readonly MultiRow[]): { ok: false; reasonKey: string } | null {
  return rows.some((item) => item.docId !== rows[0].docId) ? refuse("assign.bulk.why.otherDoc") : null;
}

/** 고른 줄을 합칠 unit_ids(용지 순). 언어 무리마다 용지 순서로 이웃이어야 한다 - 둘 사이에 있는 Unit이 모두 고른 것이면 이웃이다(번갈아 놓인 한/영 짝) */
export function planMultiMerge(rows: readonly MultiRow[], order: readonly number[], hasDraft: (unit: ViewUnit) => boolean): MultiPlan<readonly number[]> {
  if (rows.length < 2) return refuse("assign.bulk.why.two");
  const otherDoc = checkOneDocument(rows);
  if (otherDoc !== null) return otherDoc;
  const units = rows.flatMap((item) => item.units);
  if (units.some(hasDraft)) return refuse("assign.ctx.why.unsaved");
  const groups = new Map<string, ViewUnit[]>();
  for (const unit of units) groups.set(unit.lang, [...(groups.get(unit.lang) ?? []), unit]);
  for (const group of groups.values()) {
    for (const unit of group) {
      const blocker = getMergeBlocker(group[0], unit);
      if (blocker !== null) return refuse(MERGE_BLOCKER_KEYS[blocker]);
    }
  }
  const hasPair = units.some((unit) => unit.pair_id !== null);
  if (groups.size > 1 && (!hasPair || [...groups.keys()].some((lang) => !PAIR_LANGS.has(lang)))) return refuse("assign.bulk.why.mixed");
  const picked = new Set(units.map((unit) => unit.id));
  const place = new Map(order.map((unitId, index) => [unitId, index]));
  if (units.some((unit) => !place.has(unit.id))) return refuse("assign.bulk.why.notAdjacent");
  for (const group of groups.values()) {
    const spots = group.map((unit) => place.get(unit.id) ?? 0).sort((a, b) => a - b);
    for (let index = spots[0]; index <= spots[spots.length - 1]; index += 1) {
      if (!picked.has(order[index])) return refuse("assign.bulk.why.notAdjacent");
    }
  }
  return { ok: true, value: order.filter((unitId) => picked.has(unitId)) };
}

/** 고른 줄이 모두 표면 벗길 table_ids(고른 차례). null = 표만 고른 것이 아니다(단추 없음) */
export function planMultiUnwrap(rows: readonly MultiRow[], tables: ReadonlyMap<number, ViewTable>): MultiPlan<readonly number[]> | null {
  const tableIds = rows.map((item) => {
    const [unit] = item.units;
    return item.units.length === 1 && unit.kind === "table" && unit.table_id !== null && tables.has(unit.table_id) ? unit.table_id : null;
  });
  if (rows.length === 0 || tableIds.includes(null)) return null;
  return checkOneDocument(rows) ?? { ok: true, value: tableIds.filter((tableId) => tableId !== null) };
}

/** New에서 여럿 고른 박스 → 줄. 짝이면 구성원까지 한 줄(용지 순), 같은 줄은 한 번 */
export function listNewRows(unitIds: readonly number[], units: ReadonlyMap<number, ViewUnit>, docId: number): MultiRow[] {
  const rows = new Map<string, MultiRow>();
  for (const unitId of unitIds) {
    const unit = units.get(unitId);
    if (unit === undefined) continue;
    const key = unit.pair_id === null ? `unit-${unit.id}` : `pair-${unit.pair_id}`;
    if (rows.has(key)) continue;
    const members = unit.pair_id === null ? [unit] : [...units.values()].filter((other) => other.pair_id === unit.pair_id);
    rows.set(key, { key, docId, units: members.sort((a, b) => a.pos_seq - b.pos_seq || a.id - b.id) });
  }
  return [...rows.values()];
}

/** New 여럿 고름의 용지 표시(checkedRows) - 박스 → 줄 키. 짝이면 두 박스가 한 줄이다(Old 여럿 고름의 덩어리 테 · 꼬리표와 같은 꼴) */
export function mapNewChecks(unitIds: readonly number[], units: ReadonlyMap<number, ViewUnit>): Map<number, string> {
  return new Map(listNewRows(unitIds, units, 0).flatMap((item) => item.units.map((unit) => [unit.id, item.key] as const)));
}

/** 줄 키 하나를 고름에 넣거나 뺀다. 클릭은 처음 고를 때 고르고 있던 줄도 넣고(Ctrl+클릭의 규칙), key는 그 줄만 */
export function toggleChecked(checked: ReadonlySet<string>, key: string, active: string | null, via: "click" | "key"): Set<string> {
  const next = new Set(checked);
  if (!next.delete(key)) next.add(key);
  if (via === "click" && active !== null && checked.size === 0 && active !== key) next.add(active);
  return next;
}

/**
 * Old 여럿 고름(F3-R1). checked는 고른 줄 키, anchor는 마지막에 고른 줄(Shift 범위의 기준) · anchorBox는 그때 누른 박스(짝 줄은 박스가 둘이라 어느 쪽에서 시작했는지), base는 지금 범위를 얹기 전의 고름,
 * skipped는 범위에 쓸려 든 확정 · 삭제 줄 - 고른 표시와 일괄 삭제 · 배정 취소에는 들지만 잇기에서는 건너뛴다(확정을 덮어쓰지 않는다, 띠에 "n줄 건너뜀").
 * checked가 비면(다른 곳에서 비웠다) 나머지는 낡은 값이라 읽지 않는다.
 */
export interface OldPicks {
  checked: ReadonlySet<string>;
  anchor: string | null;
  anchorBox: number | null;
  base: ReadonlySet<string>;
  skipped: ReadonlySet<string>;
}

export const NO_OLD_PICKS: OldPicks = { checked: new Set(), anchor: null, anchorBox: null, base: new Set(), skipped: new Set() };

/**
 * 범위가 밟는 자리 - 화면 차례(J/K가 밟는 차례)의 박스 하나. 짝 줄은 박스마다 한 자리라 같은 key가 두 번 나온다(한/영 따로 문서에서는 멀리 떨어져).
 * boxId를 모르면(Pair view의 줄 자리) 그 줄의 첫 자리로 친다
 */
export interface RangeRow {
  key: string;
  docId: number;
  boxId?: number | null;
}

/** one = 그냥 클릭, range = Shift+클릭 · ⇧G 범위의 J/K, toggle = Ctrl/⌘+클릭 */
export type OldPress = "one" | "range" | "toggle";

export interface OldPressContext {
  /** 지금 고른 줄 - 아직 여럿 고르지 않았을 때 범위의 기준이고 첫 Ctrl+클릭이 함께 넣는다. ⇧G 범위의 J/K는 null(기준점은 OldPicks에) */
  active: string | null;
  /** 지금 고른 박스와 이번에 누른 박스(그 줄의 Unit) - 범위는 박스에서 박스까지다. 모르면 그 줄의 첫 자리 */
  activeBoxId?: number | null;
  boxId?: number | null;
  order: readonly RangeRow[];
  /** 확정 · 삭제 줄인가 - 사람이 Ctrl로 콕 집은 줄이 아니면 잇기에서 건너뛴다 */
  isSettled: (key: string) => boolean;
}

/**
 * Old 박스를 누른 뜻(F3-R1) - Shift = 범위, Ctrl/⌘(additive) = 하나 더하기 · 빼기, 아니면 그 줄 하나. 고칠 수 없으면 늘 그 줄 하나다.
 * 범위는 Assign 용지에서만이다 - Pair view의 Shift+클릭은 지금처럼 하나씩 넣고 뺀다(한 줄에 두 언어가 나란해 줄 차례가 용지와 다르다)
 */
export function readOldPress(keys: { shiftKey: boolean; additive?: boolean }, context: { canEdit: boolean; isPairView: boolean }): OldPress {
  if (!context.canEdit || !(keys.shiftKey || keys.additive === true)) return "one";
  return keys.shiftKey && !context.isPairView ? "range" : "toggle";
}

/** 줄 이동 차례(박스마다 한 자리)에서 범위가 밟을 자리 - 박스마다 그대로 두고(짝 줄은 두 번), 줄이 아닌 자리(목차 블록)는 뺀다 */
export function listRangeRows(walk: readonly { key: string | null; boxId: number | null }[], rows: ReadonlyMap<string, { documentId: number }>): RangeRow[] {
  return walk.flatMap(({ key, boxId }) => {
    const row = key === null ? undefined : rows.get(key);
    return key === null || row === undefined ? [] : [{ key, docId: row.documentId, boxId }];
  });
}

/** 그 박스의 자리 - 박스를 모르거나 차례에 없으면 그 줄의 첫 자리 */
function findRangePlace(order: readonly RangeRow[], key: string | null, boxId: number | null | undefined): number {
  const at = boxId == null ? -1 : order.findIndex((row) => row.boxId === boxId && row.key === key);
  return at >= 0 ? at : order.findIndex((row) => row.key === key);
}

/**
 * Old 줄을 눌렀다(F3-R1). 그냥 = 그 줄 하나(여럿 고름은 비운다), Shift = 마지막에 고른 박스부터 누른 박스까지 화면에서 그 사이에 놓인 줄(같은 문서, 화면 차례 -
 * 같은 기준에서 다시 누르면 범위를 바꾼다. 줄이 아니라 박스로 자른다 - 한/영 따로 문서의 짝 줄은 두 박스가 멀리 떨어져 있다), Ctrl/⌘ = 하나 더하기 · 빼기. 다른 문서의 줄은 범위로 잡지 않는다 - 누른 줄 하나만 더하고 그 줄이 새 기준이 된다(Ctrl로는 문서를 넘어 더한다).
 */
export function pressOldRow(picks: OldPicks, key: string, press: OldPress, context: OldPressContext): OldPicks {
  const pressedBox = context.boxId ?? null;
  if (press === "one") return { ...NO_OLD_PICKS, anchor: key, anchorBox: pressedBox };
  const live = picks.checked.size > 0 ? picks : NO_OLD_PICKS;
  if (press === "toggle") {
    const checked = toggleChecked(live.checked, key, context.active, "click");
    // 함께 딸려 든 지금 줄은 사람이 콕 집은 것이 아니다 - 확정 · 삭제 줄이면 잇기에서 건너뛴다
    const swept = [...checked].filter((item) => item !== key && !live.checked.has(item) && context.isSettled(item));
    return { checked, anchor: key, anchorBox: pressedBox, base: checked, skipped: new Set([...live.skipped, ...swept].filter((item) => item !== key && checked.has(item))) };
  }
  // 기준 - 여럿 고르는 중이면 마지막에 고른 박스, 아니면 지금 고른 박스
  const [anchor, anchorBox] = live.anchor !== null ? [live.anchor, live.anchorBox] : [context.active, context.activeBoxId ?? null];
  const from = findRangePlace(context.order, anchor, anchorBox);
  const to = findRangePlace(context.order, key, pressedBox);
  const isOneDoc = from >= 0 && to >= 0 && context.order[from].docId === context.order[to].docId;
  // 기준이 없거나 다른 문서 - 지금 고름에 누른 줄만 더하고 거기서 다시 시작한다
  const base = isOneDoc ? live.base : live.checked;
  const span = isOneDoc ? [...new Set(context.order.slice(Math.min(from, to), Math.max(from, to) + 1).map((row) => row.key))] : [key];
  const swept = span.filter((item) => !base.has(item) && context.isSettled(item));
  return { checked: new Set([...base, ...span]), anchor: isOneDoc ? anchor : key, anchorBox: isOneDoc ? anchorBox : pressedBox, base, skipped: new Set([...[...live.skipped].filter((item) => base.has(item)), ...swept]) };
}

/**
 * New 여럿 고름 - Old와 같은 손짓이다(그냥 클릭 하나 · Shift 범위 · Ctrl/⌘ 더하기 · 빼기). checked는 고른 박스(Unit), anchor는 범위의 기준 박스, base는 지금 범위를 얹기 전 고름.
 * New 여럿 고름이 곧 이을 New 여럿이다(F3-R2 · R3 - Old n : New n은 문서 순서로 하나씩, Old 하나면 모두 그 줄에) - 합치기 · 언어 같은 위쪽 바도 같은 고름을 쓴다.
 * checked가 비었거나 docId(고른 New 문서 - 파일의 문서 id)가 지금 New 고름의 문서와 다르면 낡은 값이라 읽지 않는다(다른 문서로 가면 테가 없는데 수와 잇기 대상만 남았다)
 */
export interface NewPicks {
  docId: number | null;
  checked: ReadonlySet<number>;
  anchor: number | null;
  base: ReadonlySet<number>;
  /** 범위(Shift · ⇧G)에 쓸려 든 박스 - Ctrl로 콕 집은 박스가 아니다. 이 가운데 지금 이을 수 없는 것만 잇기에서 건너뛴다(listNewLinkIds) */
  swept: ReadonlySet<number>;
}

export const NO_NEW_PICKS: NewPicks = { docId: null, checked: new Set(), anchor: null, base: new Set(), swept: new Set() };

/** 지금 셀 New 여럿 고름 - New 고름이 보이고(isShown) 그 문서에서 고른 것만. 아니면 빈 고름(용지에 테가 없는데 위 줄 수 · 잇기 대상이 남지 않게) */
export function readNewChecks(picks: NewPicks, pickDocId: number | null, isShown: boolean): ReadonlySet<number> {
  return isShown && pickDocId !== null && picks.docId === pickDocId ? picks.checked : NO_NEW_PICKS.checked;
}

/**
 * New 박스를 눌렀다 - 그냥 = 여럿 고름을 비운다(그 박스 하나는 New 고름이 맡는다), Shift = 기준 박스부터 누른 박스까지 J/K가 밟는 차례(order)로(같은 기준에서 다시 누르면 범위를 바꾼다),
 * Ctrl/⌘ = 하나 더하기 · 빼기(처음 더할 때는 지금 고른 박스 active도 함께 - Old의 Ctrl+클릭과 같다). 기준이 없거나 차례에 없는 박스면 누른 박스만 더하고 거기서 다시 시작한다.
 * 다른 문서(docId)의 고름은 낡은 값이라 그 문서에서 새로 시작한다
 */
export function pressNewPick(picks: NewPicks, unitId: number, press: OldPress, context: { docId: number; active: number | null; order: readonly number[] }): NewPicks {
  const { docId } = context;
  if (press === "one") return NO_NEW_PICKS;
  const live = picks.checked.size > 0 && picks.docId === docId ? picks : NO_NEW_PICKS;
  if (press === "toggle") {
    const checked = new Set(live.checked);
    if (!checked.delete(unitId)) checked.add(unitId);
    // 함께 딸려 든 지금 박스는 콕 집은 것이 아니다(Old의 Ctrl+클릭과 같다), Ctrl로 누른 박스는 쓸려 든 것에서 빠진다
    const brought = live.checked.size === 0 && context.active !== null && context.active !== unitId ? [context.active] : [];
    for (const id of brought) checked.add(id);
    const swept = new Set([...live.swept, ...brought].filter((id) => id !== unitId && checked.has(id)));
    return { docId, checked, anchor: unitId, base: checked, swept };
  }
  const anchor = live.anchor ?? context.active;
  const [from, to] = [anchor === null ? -1 : context.order.indexOf(anchor), context.order.indexOf(unitId)];
  const isSpan = anchor !== null && from >= 0 && to >= 0;
  // 기준이 없거나 차례에 없는 박스 - 지금 고름에 누른 박스만 더하고 거기서 다시 시작한다
  const base = isSpan ? live.base : live.checked;
  const span = isSpan ? context.order.slice(Math.min(from, to), Math.max(from, to) + 1) : [unitId];
  const swept = new Set([...[...live.swept].filter((id) => base.has(id)), ...span.filter((id) => !base.has(id))]);
  return { docId, checked: new Set([...base, ...span]), anchor: isSpan ? anchor : unitId, base, swept };
}

/** ⇧G - New 범위를 켠다(F3-R10). 지금 박스가 기준점이고 앞 고름(같은 문서)에 더한다 - 켜진 동안의 J/K는 pressNewPick의 범위(active 없이)다 */
export function startNewPickRange(picks: NewPicks, unitId: number, docId: number): NewPicks {
  const live = picks.checked.size > 0 && picks.docId === docId ? picks : NO_NEW_PICKS;
  const { range, checked } = startNewKeyRange(live.checked, unitId);
  return { docId, checked, anchor: range.anchor, base: range.base, swept: live.checked.has(unitId) ? live.swept : new Set([...live.swept, unitId]) };
}

/**
 * 이을 New - 범위에 쓸려 든 박스 가운데 지금 이을 수 없는 것(whyOf가 까닭을 준다 - 제목 · 머리말 …)은 건너뛰고 수를 센다(Old의 확정 · 삭제 줄과 같다).
 * '지금 이을 수 있는가'를 그대로 읽어, 그런 박스가 이을 수 있게 되면 저절로 건너뜀에서 빠진다. 모두 건너뛸 박스면 건너뛰지 않는다 - 잇기가 그 까닭으로 막힌다
 */
export function listNewLinkIds(picks: NewPicks, checked: ReadonlySet<number>, whyOf: (unitId: number) => string | null): { ids: number[]; skipped: number } {
  const all = [...checked];
  const skipped = new Set(all.filter((id) => picks.swept.has(id) && whyOf(id) !== null));
  return skipped.size === all.length ? { ids: all, skipped: 0 } : { ids: all.filter((id) => !skipped.has(id)), skipped: skipped.size };
}

/** 누른 뒤의 New 고름(단추 줄 · Space · 잇기가 붙는 박스) - 누른 박스. Ctrl로 그 박스를 뺐으면 남은 것의 마지막, 다 뺐으면 없다 */
export function readNewFocus(picks: NewPicks, unitId: number, press: OldPress): number | null {
  if (press === "one" || picks.checked.has(unitId)) return unitId;
  return [...picks.checked].at(-1) ?? null;
}

/**
 * ⇧G 범위 고르기(F3-R10) - 켠 쪽. 켜진 동안 J/K로 간 박스까지 기준점부터 고른다(Excel Shift+화살표 - 되돌아가면 줄어든다).
 * Old의 기준점 · 앞 고름은 OldPicks(anchor · anchorBox · base)에 두고, New는 여기에 둔다(기준 박스 · 범위를 얹기 전 고름)
 */
export type KeyRange = { side: "old" } | NewKeyRange;

export interface NewKeyRange {
  side: "new";
  anchor: number;
  base: ReadonlySet<number>;
}

/** ⇧G - Old 범위를 켠다. 지금 박스가 기준점이고 앞 고름(끝난 범위 · Ctrl로 넣은 줄)에 지금 줄을 더한다. 확정 · 삭제 줄이면 범위의 줄처럼 잇기에서 건너뛴다 */
export function startOldKeyRange(picks: OldPicks, key: string, boxId: number | null, isSettled: (key: string) => boolean): OldPicks {
  const live = picks.checked.size > 0 ? picks : NO_OLD_PICKS;
  const swept = !live.checked.has(key) && isSettled(key) ? [key] : [];
  return { checked: new Set([...live.checked, key]), anchor: key, anchorBox: boxId, base: live.checked, skipped: new Set([...live.skipped, ...swept]) };
}

/** 켜진 동안 J/K로 간 박스 - 기준점부터 그 박스까지. Shift+클릭 범위와 같은 셈이다(같은 문서, 화면 차례, 다른 문서면 그 줄부터 다시) */
export function stepOldKeyRange(picks: OldPicks, key: string, boxId: number | null, context: Pick<OldPressContext, "order" | "isSettled">): OldPicks {
  return pressOldRow(picks, key, "range", { active: null, boxId, ...context });
}

/** ⇧G - New 범위를 켠다. 지금 박스가 기준점이고 앞 고름에 더한다 */
export function startNewKeyRange(checked: ReadonlySet<number>, unitId: number): { range: NewKeyRange; checked: ReadonlySet<number> } {
  return { range: { side: "new", anchor: unitId, base: checked }, checked: new Set([...checked, unitId]) };
}

/** 켜진 동안 J/K로 간 New 박스 - 기준점부터 그 박스까지(order는 J/K가 밟는 박스 차례). 차례에 없는 박스면 기준점과 그 박스만 */
export function stepNewKeyRange(range: NewKeyRange, order: readonly number[], unitId: number): Set<number> {
  const [from, to] = [order.indexOf(range.anchor), order.indexOf(unitId)];
  const span = from < 0 || to < 0 ? [range.anchor, unitId] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
  return new Set([...range.base, ...span]);
}

/** J/K가 밟을 차례 - Old 범위 고르기 동안은 목차 · 표지 · 개정 이력 블록을 건너뛴다(블록에 서면 줄 고름이 비어 그때까지 고른 줄을 잃는다) */
export function listKeyWalk(walk: readonly string[], isRanging: boolean, isBlock: (key: string) => boolean): readonly string[] {
  return isRanging ? walk.filter((key) => !isBlock(key)) : walk;
}

/** 범위 고르기가 아직 켜져 있나 - 그 쪽 고름이 비었거나(Esc · 잇기 · 그냥 클릭) 다른 쪽을 골랐으면(New를 고르면) 끝났다. 고름은 남는다 */
export function isKeyRangeLive(range: KeyRange | null, now: { side: "old" | "new" | null; oldCount: number; newCount: number }): boolean {
  if (range === null || range.side !== now.side) return false;
  return (range.side === "old" ? now.oldCount : now.newCount) > 0;
}

/** 잇기에 실을 줄 - 고른 줄에서 범위에 쓸려 든 확정 · 삭제 줄을 뺀다 */
export function listLinkKeys(picks: OldPicks): string[] {
  return [...picks.checked].filter((key) => !picks.skipped.has(key));
}

/** 고른 줄 중 이미 배정된 것을 뺀 배정 취소 대상 - 남은 것이 없으면 까닭. 짝 줄은 구성원 모두 */
export function planBulkClear(rows: readonly MultiRow[], unitMap: ReadonlyMap<number, UnitRow>): MultiPlan<readonly { unit_id: number; revision: number }[]> {
  const decided = rows.flatMap((item) => item.units.flatMap((unit) => unitMap.get(unit.id) ?? []))
    .filter((unit) => unit.decision.disposition !== "unassigned" || unit.status !== "unassigned");
  return decided.length === 0 ? refuse("assign.bulk.why.notAssigned") : { ok: true, value: decided.map((unit) => ({ unit_id: unit.unit_id, revision: unit.decision.revision })) };
}

export interface BulkLang {
  unitIds: readonly number[];
  skipped: number;
}

const LANG_KINDS = new Set(["sentence", "heading", "cell_sentence", "caption"]);

/**
 * 고른 줄을 한 언어로 맞출 unit_ids와 건너뛴 줄 수. 건너뜀 = 이미 그 언어 · 짝 · 합친 박스(can_unmerge) · 글이 아님 · 참조 · 목차 줄 · 못 바꾸는 줄(isLocked: 배정 · 저장 전).
 * 한 문서여야 한다. 줄 하나가 Unit 하나일 때만 바꾼다(짝 줄은 구성원이 둘이라 건너뜀 - 모양을 바꾸는 언어 전환은 줄마다 따로).
 */
export function planBulkLang(rows: readonly MultiRow[], lang: "ko" | "en", isLocked: (unit: ViewUnit) => boolean): MultiPlan<BulkLang> {
  const otherDoc = checkOneDocument(rows);
  if (otherDoc !== null) return otherDoc;
  const picked = rows.flatMap((item) => {
    const [unit] = item.units;
    const isChangeable = item.units.length === 1 && unit.pair_id === null && !unit.can_unmerge && LANG_KINDS.has(unit.kind) && (unit.lang === "ko" || unit.lang === "en") && unit.lang !== lang
      && !unit.noise_kind && !isLocked(unit);
    return isChangeable ? [unit.id] : [];
  });
  return picked.length === 0 ? refuse("assign.bulk.why.noneToChange") : { ok: true, value: { unitIds: picked, skipped: rows.length - picked.length } };
}

export type BulkAction = "delete" | "unassign" | "lang_ko" | "lang_en" | "merge" | "unwrap";

/** 위쪽 바에 놓을 단추(차례대로) - Old는 삭제 · 배정 취소가 앞, New는 합치기부터. 표 벗기기는 표만 골랐을 때만, 못 하는 것은 흐리게 두고 까닭을 보인다 */
export function listBulkActions(side: "old" | "new", rows: readonly MultiRow[]): BulkAction[] {
  const isTables = rows.length > 0 && rows.every((item) => item.units.length === 1 && item.units[0].kind === "table");
  const edits: BulkAction[] = isTables ? ["merge", "unwrap"] : ["merge"];
  return side === "old" ? ["delete", "unassign", "lang_ko", "lang_en", ...edits] : [...edits, "lang_ko", "lang_en"];
}

/**
 * 여러 줄 잇기 띠 · ⇧G 안내가 붙을 Old 박스(v1.6.50 D8 band=box) - 여럿 고름에 마지막으로 든 박스, 그 박스를 Ctrl로 뺐으면 지금 고른 박스,
 * 둘 다 고름 밖이면(A 클릭 → Ctrl+B → Ctrl+A) 남은 고름 가운데 문서 차례로 마지막 박스. checkedUnits는 고른 줄의 Unit(짝 · 표 묶음 포함), order는 용지의 문서 차례
 */
export function pickBandBox(lastPress: number | null, selected: number | null, checkedUnits: { has: (unitId: number) => boolean }, order: readonly number[]): number | null {
  if (lastPress !== null && checkedUnits.has(lastPress)) return lastPress;
  if (selected !== null && checkedUnits.has(selected)) return selected;
  return order.findLast((unitId) => checkedUnits.has(unitId)) ?? null;
}
