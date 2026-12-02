// 하위 따라 잇기(F18) 모델 - 서버 계획(children-plan: 짝 · 이미 이은 줄 · 짝 없는 열린 줄)을 판의 줄로 묶고, 켬 · 짝 바꿈 · 띠의 두 수 · 낡은 줄을 정하는 순수 함수.
// 하위 찾기와 짝 짓기 차례(번호 → 같은 글 → 비슷 → 차례)는 서버에만 있다(backend app/sop/children_plan.py) - 여기는 받은 줄을 Old 줄(한/영 짝은 한 줄)로 묶어 그릴 것을 짓는다.
// 저장은 여러 줄 잇기(multi-link-model planLinkPairs → groups/save 한 요청)가 맡는다.
import type { ChildBasis, ChildPair, UnitLang, ViewUnit } from "./api-sop";
import { getSectionLevel } from "./strip-pill-model";

/** 판의 한 줄 - Old 하위 줄 하나(한/영 짝은 한 줄)와 서버가 세운 짝 */
export interface ChildLine {
  /** Old 줄 열쇠(classify-model buildRows) */
  rowKey: string;
  /** 계획에 든 그 줄의 단위 - 온 차례(문서 순) */
  unitIds: number[];
  /** 서버가 세운 짝의 New 문장(짝 줄이면 언어마다 하나), 짝이 없으면 빈 목록. 이미 이은 줄이면 지금 이음 */
  targetIds: number[];
  /** 근거 - 한 줄에 여럿이 섞이면 가장 약한 것. 짝이 없거나 이미 이은 줄은 null */
  basis: ChildBasis | null;
  /** 서버가 켜 둔 줄 - 그 줄의 모든 짝이 근거 있는 짝(번호 · 같은 글 · 비슷) */
  isChecked: boolean;
  /** 이미 이은 줄 - 건드리지 않는다(F18-R6) */
  isLinked: boolean;
}

export interface ChildPlan {
  lines: ChildLine[];
  /** 열린 New 자리(온 차례) - 한/영 짝 New 문장은 한 자리다. 이미 이은 줄의 New는 들지 않는다 */
  slots: number[][];
}

/** 사람이 판에서 바꾼 것 - checks = 켬을 뒤집은 줄, mates = 짝을 바꾼 줄(빈 목록이면 짝을 내준 줄) */
export interface ChildPicks {
  checks: ReadonlyMap<string, boolean>;
  mates: ReadonlyMap<string, readonly number[]>;
}

export const NO_CHILD_PICKS: ChildPicks = { checks: new Map(), mates: new Map() };

// 한 줄에 근거가 섞이면(짝의 한글은 번호, 영어는 차례) 약한 쪽을 적는다 - 약한 짝이 하나라도 있으면 사람이 본다
const BASIS_RANK: Record<ChildBasis, number> = { order: 0, similar: 1, identical: 2, number: 3 };

/**
 * 서버 계획을 Old 줄마다 한 줄로 - 한/영 짝의 두 단위는 한 줄에 모인다. 줄이 없는 단위(받지 않은 문서 등)는 빼고 그 짝 New는 남는 자리로 둔다.
 * slotKeyOf는 New 문장의 자리 열쇠(한/영 짝 New는 같은 열쇠)
 */
export function buildChildPlan(rows: readonly ChildPair[], rowKeyOf: (unitId: number) => string | undefined, slotKeyOf: (targetId: number) => number): ChildPlan {
  const lines = new Map<string, ChildLine>();
  const slots = new Map<number, number[]>();
  const addSlot = (targetId: number) => {
    const held = slots.get(slotKeyOf(targetId)) ?? [];
    if (!held.includes(targetId)) slots.set(slotKeyOf(targetId), [...held, targetId]);
  };
  for (const row of rows) {
    if (row.target_id !== null && !row.already_linked) addSlot(row.target_id);
    const rowKey = row.old_unit_id === null ? undefined : rowKeyOf(row.old_unit_id);
    if (row.old_unit_id === null || rowKey === undefined) continue;
    const line = lines.get(rowKey) ?? { rowKey, unitIds: [], targetIds: [], basis: null, isChecked: true, isLinked: false };
    line.unitIds.push(row.old_unit_id);
    line.isLinked = line.isLinked || row.already_linked;
    if (row.target_id !== null && !line.targetIds.includes(row.target_id)) line.targetIds.push(row.target_id);
    if (row.basis !== null && (line.basis === null || BASIS_RANK[row.basis] < BASIS_RANK[line.basis])) line.basis = row.basis;
    // 짝을 못 세운 쪽은 켬을 흔들지 않는다 - 잇기는 짝째라 짝이 선 쪽을 따라간다(F1)
    if (row.target_id !== null) line.isChecked = line.isChecked && row.checked;
    lines.set(rowKey, line);
  }
  return {
    lines: [...lines.values()].map((line) => (line.isLinked || line.targetIds.length === 0 ? { ...line, basis: null, isChecked: false } : line)),
    slots: [...slots.values()],
  };
}

/** 띠의 두 수(F18-R1 · R9) - 아직 잇지 않은 Old 줄과 열린 New 자리 */
export function countChildren(plan: ChildPlan): { oldCount: number; newCount: number } {
  return { oldCount: plan.lines.filter((line) => !line.isLinked).length, newCount: plan.slots.length };
}

/** 그 줄에 사람이 바꾼 것을 얹은 모습 */
export interface ResolvedChildLine extends ChildLine {
  /** 지금 짝 - 사람이 바꿨으면 그 자리, 아니면 서버의 짝 */
  mateIds: number[];
  isManual: boolean;
  isOn: boolean;
}

/** 줄마다 지금 짝과 켬 - 이미 이은 줄 · 짝 없는 줄은 켤 수 없다. 사람이 짝을 바꾼 줄의 켬은 바꿀 때 정해 둔다(swapChildMate) */
export function resolveChildLines(plan: ChildPlan, picks: ChildPicks): ResolvedChildLine[] {
  return plan.lines.map((line) => {
    const picked = line.isLinked ? undefined : picks.mates.get(line.rowKey);
    const mateIds = [...(picked ?? line.targetIds)];
    const isManual = picked !== undefined;
    const isOn = !line.isLinked && mateIds.length > 0 && (picks.checks.get(line.rowKey) ?? (!isManual && line.isChecked));
    return { ...line, mateIds, isManual, isOn };
  });
}

/** 어느 줄도 갖지 않은 열린 New 자리 - 짝을 바꿀 때 고른다 */
export function listSpareSlots(plan: ChildPlan, picks: ChildPicks, slotKeyOf: (targetId: number) => number): number[][] {
  const held = new Set(resolveChildLines(plan, picks).filter((line) => !line.isLinked).flatMap((line) => line.mateIds.map(slotKeyOf)));
  return plan.slots.filter((slot) => !slot.some((targetId) => held.has(slotKeyOf(targetId))));
}

/** 줄 하나의 체크를 뒤집는다 - 이미 이은 줄 · 짝 없는 줄은 그대로 */
export function toggleChildLine(picks: ChildPicks, line: ResolvedChildLine): ChildPicks {
  if (line.isLinked || line.mateIds.length === 0) return picks;
  return { ...picks, checks: new Map(picks.checks).set(line.rowKey, !line.isOn) };
}

/**
 * 그 줄의 짝을 고른 New 자리로 바꾼다(F18-R4 "New를 눌러 바꾼다") - 사람이 고른 줄은 켠다.
 * 그 자리를 가졌던 줄은 이 줄의 옛 짝을 받고(맞바꿈, 없었으면 짝 없음) 꺼 둔다 - 사람이 한 번 더 본다. 옛 짝이 남으면 빈 자리가 된다
 */
export function swapChildMate(plan: ChildPlan, picks: ChildPicks, rowKey: string, slot: readonly number[], slotKeyOf: (targetId: number) => number): ChildPicks {
  const lines = resolveChildLines(plan, picks);
  const line = lines.find((item) => item.rowKey === rowKey);
  const wanted = new Set(slot.map(slotKeyOf));
  if (line === undefined || line.isLinked || slot.length === 0 || line.mateIds.some((id) => wanted.has(slotKeyOf(id)))) return picks;
  const holder = lines.find((item) => !item.isLinked && item.rowKey !== rowKey && item.mateIds.some((id) => wanted.has(slotKeyOf(id))));
  const mates = new Map(picks.mates).set(rowKey, [...slot]);
  const checks = new Map(picks.checks).set(rowKey, true);
  if (holder !== undefined) {
    mates.set(holder.rowKey, line.mateIds);
    checks.set(holder.rowKey, false);
  }
  return { checks, mates };
}

/**
 * 잇기를 누른 때 이미 낡은 줄(Review Focus 2) - 계획을 읽은 뒤 그 Old 줄(짝이면 두 쪽 모두 - 잇기는 짝째라 정해 둔 짝 상대의 이음까지 옮긴다)을 정했거나 New 문장에 출처가 생겼다.
 * 그 줄은 건너뛰고 수를 알린다(확정을 덮어쓰지 않는다)
 */
export function listStaleChildLines(lines: readonly ResolvedChildLine[], isRowOpen: (rowKey: string) => boolean, isTargetFree: (targetId: number) => boolean): ResolvedChildLine[] {
  return lines.filter((line) => !isRowOpen(line.rowKey) || !line.mateIds.every(isTargetFree));
}

/**
 * 하위를 물을 수 있는 줄인가 - 제목이거나 숫자 번호 줄(7.1). 우클릭 메뉴와 이은 뒤 계획을 물을지 가르는 문지기일 뿐이고, 하위가 무엇인지는 서버가 정한다(children_plan.find_children).
 * 묶인 칸 문장 · 사람이 고치지 않은 숫자 칸 번호 · 저절로 삭제된 줄은 절을 열지 않는다
 */
export function isSectionOpener(unit: Pick<ViewUnit, "kind" | "number" | "group_unit_id" | "noise_kind">): boolean {
  if (unit.noise_kind || unit.group_unit_id !== null) return false;
  if (unit.kind === "heading") return true;
  const number = unit.number;
  if (number === null || number.value === null || (number.source === "cell" && !number.is_set)) return false;
  return getSectionLevel(number.value) > 0;
}

/** 판이 그리는 New 자리 하나 */
export interface ChildMateView {
  targetId: number;
  text: string;
  /** 자리 이름("WI-04 · 2. Operation" · "WI-04 · Table 2 · C-3") */
  place: string;
  /** New 표 칸 새 문장이다 - 글만으로는 어느 표 어느 행인지 몰라 판이 자리 이름을 함께 적는다(F5) */
  isCell: boolean;
}

/** 짝을 바꿀 때 고를 자리 - heldBy는 그 자리를 가진 다른 줄(고르면 맞바꾼다), 빈 자리면 null */
export interface ChildChoiceView {
  targetIds: number[];
  text: string;
  place: string;
  heldBy: string | null;
}

export interface ChildLineView {
  rowKey: string;
  /** Old 줄의 글 - 계획에 든 첫 단위의 것(번호 · 글머리 그대로) */
  oldText: string;
  lang: UnitLang;
  mates: ChildMateView[];
  /** 근거 - 사람이 짝을 바꾼 줄 · 이미 이은 줄 · 짝 없는 줄은 null */
  basis: ChildBasis | null;
  isManual: boolean;
  isLinked: boolean;
  isOn: boolean;
  /** 지금 이을 수 없는 줄의 까닭(참조 번호 확인 등, 문구 열쇠) - 체크가 꺼진 채 잠긴다. 아니면 null */
  blockKey: string | null;
  /** 한/영 짝 줄이면 함께 이어지는 다른 언어("KO" · "EN"), 아니면 null */
  mate: string | null;
  choices: ChildChoiceView[];
}

export interface ChildrenView {
  lines: ChildLineView[];
  /** 띠 · 판 머리의 두 수와 켠 줄 수 */
  counts: { oldCount: number; newCount: number; on: number };
}

/** 판의 줄을 그릴 때 읽는 것 - 화면이 이미 받은 Old 단위와 New 문장 목록 */
export interface ChildrenRead {
  unitOf: (unitId: number) => { text: string; lang: UnitLang } | undefined;
  /** 그 줄의 모든 단위 - 계획에 없는 짝 상대를 찾는다 */
  rowUnitsOf: (rowKey: string) => readonly number[];
  /** New 문장(칸 포함)의 글 · 자리 이름 · New 문서 안 차례, 표 칸이면 isCell */
  targetOf: (targetId: number) => { text: string; place: string; order: number; isCell?: boolean } | undefined;
  /** 그 줄을 지금 이을 수 없는 까닭(문구 열쇠) - 없으면 null */
  blockOf: (rowKey: string) => string | null;
  slotKeyOf: (targetId: number) => number;
}

const PAIR_LANGS: ReadonlySet<UnitLang> = new Set(["ko", "en"]);

/** 판에 그릴 것 - 줄마다 Old 글 · 지금 짝 · 근거 · 켬 · 바꿀 자리, 그리고 두 수와 켠 줄 수 */
export function buildChildrenView(plan: ChildPlan, picks: ChildPicks, read: ChildrenRead): ChildrenView {
  const resolved = resolveChildLines(plan, picks);
  const holderOf = new Map(resolved.filter((line) => !line.isLinked).flatMap((line) => line.mateIds.map((id) => [read.slotKeyOf(id), line.rowKey] as const)));
  const orderOf = (slot: readonly number[]) => read.targetOf(slot[0] ?? -1)?.order ?? Number.MAX_SAFE_INTEGER;
  const slots = [...plan.slots].sort((a, b) => orderOf(a) - orderOf(b));
  const lines = resolved.map((line): ChildLineView => {
    const unit = read.unitOf(line.unitIds[0] ?? -1);
    const blockKey = line.isLinked ? null : read.blockOf(line.rowKey);
    const own = new Set(line.mateIds.map(read.slotKeyOf));
    // 짝 상대 - 그 줄에서 계획에 들지 않은 다른 언어 단위. 잇기는 짝째라 함께 이어진다(F1)
    const mate = line.isLinked ? undefined : read.rowUnitsOf(line.rowKey).filter((id) => !line.unitIds.includes(id)).map((id) => read.unitOf(id)?.lang).find((lang) => lang !== undefined && PAIR_LANGS.has(lang));
    return {
      rowKey: line.rowKey,
      oldText: unit?.text ?? "",
      lang: unit?.lang ?? "neutral",
      // 한/영 짝 New는 한 자리 - 첫 문장으로 보인다
      mates: line.mateIds.filter((id, at, all) => all.findIndex((other) => read.slotKeyOf(other) === read.slotKeyOf(id)) === at).map((id) => ({ targetId: id, text: read.targetOf(id)?.text ?? `#${id}`, place: read.targetOf(id)?.place ?? "", isCell: read.targetOf(id)?.isCell === true })),
      basis: line.isManual ? null : line.basis,
      isManual: line.isManual,
      isLinked: line.isLinked,
      isOn: blockKey === null && line.isOn,
      blockKey,
      mate: mate === undefined ? null : mate.toUpperCase(),
      choices: line.isLinked
        ? []
        : slots.filter((slot) => !slot.some((id) => own.has(read.slotKeyOf(id)))).map((slot) => ({ targetIds: slot, text: read.targetOf(slot[0] ?? -1)?.text ?? `#${slot[0]}`, place: read.targetOf(slot[0] ?? -1)?.place ?? "", heldBy: holderOf.get(read.slotKeyOf(slot[0] ?? -1)) ?? null })),
    };
  });
  return { lines, counts: { ...countChildren(plan), on: lines.filter((line) => line.isOn).length } };
}
