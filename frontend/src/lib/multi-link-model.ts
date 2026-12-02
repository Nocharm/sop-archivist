// 여러 줄을 한 번에 잇기(F3, 공용 계약 C3) - 고른 Old 줄들과 New들로 계획을 세우고(planMultiLink) 그 계획을 groups/save 한 요청으로 짓는다(buildMultiLinkSave).
// 클릭 Enter · 끌어 놓기(F3) · 표째 잇기(F4) · 모아 확정(F6) · 하위 따라 잇기(F18)가 같은 두 함수를 쓴다. 짝은 줄마다 pair-link-model(C1)이 다룬다.
// 줄마다 이을 New가 이미 정해져 온 쪽(F6 같은 글)은 planLinkPairs로 계획을 세운다 - 저장은 같은 buildMultiLinkSave.
import type { GroupSaveInput } from "./api-sop";
import { buildGroupSave, readHumanReason, type RowLinkPlan, type SaveContext } from "./classify-model";
import { collectPairUnits, planPairLink, type PairLinkNew, type PairLinkOld, type TargetKey } from "./pair-link-model";

export const MULTI_LINK_MAX_UNITS = 500; // groups/save 한 요청의 단위 수 상한(backend GroupSaveIn.units) - 넘으면 서버가 422로 통째 거절한다
export const MULTI_LINK_MAX_TARGETS = 2000; // 같은 요청의 새 문장 수 상한(backend GroupSaveIn.targets)
export const MULTI_LINK_MAX_SOURCES = 200; // 새 문장 하나의 출처 단위 수 상한(backend TargetIn.source_unit_ids) - '모두 여기'로 한 문장에 몰리면 넘는다

/** 고른 Old 줄 하나 - 한/영 짝은 한 줄로 센다 */
export interface MultiLinkOld {
  rowKey: string;
  /** 문서 순서의 자리 - 작을수록 앞 */
  order: number;
  /** 줄의 단위 - 짝이면 구성원 모두 */
  units: readonly PairLinkOld[];
  /** 더해 잇기(끄는 도중 Ctrl, F3-R8)에서 남길 지금 이음 - 없으면 바꿔 잇는다(그 줄의 다른 이음은 걷힌다) */
  keep?: readonly TargetKey[];
}

/** 고른 New 하나 - 한/영 짝 New는 둘이 한 자리(하나로 센다) */
export interface MultiLinkNew {
  /** 문서 순서의 자리 - 작을수록 앞 */
  order: number;
  targets: readonly PairLinkNew[];
  /** 화면에서 번호를 붙일 New 박스(Unit) - 화면이 아닌 쪽은 비운다 */
  boxIds?: readonly number[];
  /** 그 새 문장에 지금 이어진 Old 단위 - 문장당 출처 상한을 셀 때 고른 줄 밖의 것을 더한다(F3-R5로 출처가 쌓인다). 모르면 비운다(지은 요청을 readSaveOverflow가 다시 센다) */
  linked?: ReadonlyMap<TargetKey, readonly number[]>;
}

export interface MultiLinkPair {
  old: MultiLinkOld;
  target: MultiLinkNew;
}

/** 넘은 상한 - units = 한 요청의 Old 단위, targets = 한 요청의 새 문장, sources = 새 문장 하나의 출처 단위 */
export interface MultiLinkOverflow {
  of: "units" | "targets" | "sources";
  limit: number;
  count: number;
}

/** 상한 알림의 문구 - 무엇을 세는지 말한다({n} = 그 상한) */
export const MULTI_LINK_OVERFLOW_KEYS: Record<MultiLinkOverflow["of"], string> = { units: "assign.multi.tooManyUnits", targets: "assign.multi.tooManyTargets", sources: "assign.multi.tooManySources" };

/** all_here = New가 하나라 고른 Old 모두를 거기에, in_order = 개수가 같아 문서 순서로 하나씩, count_mismatch = 개수가 달라 막음, too_many = 한 요청 상한을 넘어 막음 */
export type MultiLinkPlan =
  | { kind: "all_here"; target: MultiLinkNew; olds: readonly MultiLinkOld[] }
  | { kind: "in_order"; pairs: readonly MultiLinkPair[] }
  | { kind: "count_mismatch"; oldCount: number; newCount: number }
  | ({ kind: "too_many" } & MultiLinkOverflow);

const byOrder = (a: { order: number }, b: { order: number }) => a.order - b.order;

/**
 * 여러 줄 잇기의 계획(F3-R3). New가 하나면 모두 여기, 개수가 같으면 문서 순서로 하나씩, 다르면 막는다. 고른 차례는 보지 않는다(문서 순서).
 * 한 요청 상한(단위 500 · 새 문장 2000 · 문장당 출처 200)을 넘으면 일부만 저장하지 않고 통째로 막는다(Review Focus 5) - 여기서는 고른 것과 아는 이음만 세고, 닫힌 묶음까지 센 것은 readSaveOverflow가 본다.
 */
export function planMultiLink(olds: readonly MultiLinkOld[], news: readonly MultiLinkNew[]): MultiLinkPlan {
  const over = findOverflow(olds, news);
  if (over !== null) return { kind: "too_many", ...over };
  const rows = [...olds].sort(byOrder);
  const targets = [...news].sort(byOrder);
  const plan: MultiLinkPlan | null = targets.length === 1 && rows.length > 0 ? { kind: "all_here", target: targets[0], olds: rows } : rows.length > 0 && targets.length === rows.length ? { kind: "in_order", pairs: rows.map((row, index) => ({ old: row, target: targets[index] })) } : null;
  if (plan === null) return { kind: "count_mismatch", oldCount: rows.length, newCount: targets.length };
  const crowded = findCrowdedTarget(listPlanPairs(plan));
  return crowded === null ? plan : { kind: "too_many", ...crowded };
}

/**
 * 줄마다 이을 New를 이미 아는 계획 - 같은 글 모아 확정(F6)처럼 짝이 정해져 온 것. 받은 짝 그대로 잇는다(한 줄이 New 여러 곳에, 여러 줄이 같은 New에 가도 된다).
 * 상한은 planMultiLink와 같이 통째로 막는다 - 두 줄이 함께 쓰는 New 문장은 한 번만 센다
 */
export function planLinkPairs(pairs: readonly MultiLinkPair[]): MultiLinkPlan {
  if (pairs.length === 0) return { kind: "count_mismatch", oldCount: 0, newCount: 0 };
  const shared = new Map<TargetKey, MultiLinkNew["targets"][number]>(pairs.flatMap(({ target }) => target.targets.map((item) => [item.key, item] as const)));
  const over = findOverflow(pairs.map((pair) => pair.old), [{ order: 0, targets: [...shared.values()] }]) ?? findCrowdedTarget(pairs);
  return over === null ? { kind: "in_order", pairs } : { kind: "too_many", ...over };
}

/** 고른 Old 단위 · New 문장이 한 요청 상한을 넘나 */
function findOverflow(olds: readonly MultiLinkOld[], news: readonly MultiLinkNew[]): MultiLinkOverflow | null {
  const unitCount = olds.reduce((sum, row) => sum + row.units.length, 0);
  if (unitCount > MULTI_LINK_MAX_UNITS) return { of: "units", limit: MULTI_LINK_MAX_UNITS, count: unitCount };
  const targetCount = news.reduce((sum, item) => sum + item.targets.length, 0);
  return targetCount > MULTI_LINK_MAX_TARGETS ? { of: "targets", limit: MULTI_LINK_MAX_TARGETS, count: targetCount } : null;
}

/**
 * 한 새 문장에 출처가 상한보다 많이 몰리나 - 줄마다 짝째 계획(C1)이 그 문장에 실을 단위와, 그 문장에 이미 이어진 고른 줄 밖의 단위(linked)를 함께 센다.
 * 서버는 문장당 200을 넘으면 요청을 422로 통째 거절한다 - '모두 여기'로 한 문장에 몰 때 먼저 막는다
 */
function findCrowdedTarget(pairs: readonly MultiLinkPair[]): MultiLinkOverflow | null {
  const sources = new Map<TargetKey, Set<number>>();
  const add = (key: TargetKey, unitIds: readonly number[]) => {
    const held = sources.get(key) ?? new Set<number>();
    for (const id of unitIds) held.add(id);
    sources.set(key, held);
  };
  for (const { old, target } of pairs) for (const [key, unitIds] of planPairLink({ olds: old.units, news: target.targets }).sourcesByTarget) add(key, unitIds);
  for (const target of new Set(pairs.map((pair) => pair.target))) for (const [key, unitIds] of target.linked ?? []) add(key, unitIds);
  const count = Math.max(0, ...[...sources.values()].map((held) => held.size));
  return count > MULTI_LINK_MAX_SOURCES ? { of: "sources", limit: MULTI_LINK_MAX_SOURCES, count } : null;
}

/** 계획이 잇는 줄과 New - 막힌 계획은 빈 목록 */
export function listPlanPairs(plan: MultiLinkPlan): MultiLinkPair[] {
  if (plan.kind === "all_here") return plan.olds.map((row) => ({ old: row, target: plan.target }));
  return plan.kind === "in_order" ? [...plan.pairs] : [];
}

/** 계획이 건드리는 새 문장 - 이을 것과 남길 이음. 저장에 실을 묶음을 받을 때 쓴다 */
export function listPlanTargets(plan: MultiLinkPlan): TargetKey[] {
  return [...new Set(listPlanPairs(plan).flatMap(({ old, target }) => [...(old.keep ?? []), ...target.targets.flatMap((item) => (item.partner_target_id === null ? [item.key] : [item.key, item.partner_target_id]))]))];
}

/**
 * 계획을 groups/save 한 요청으로(F3-R4) - 한 요청 = 되돌리기 한 번, 하나라도 낡았으면 서버가 통째 409다. context.units는 계획의 모든 줄 단위(보낼 때의 revision),
 * context.group은 그 단위들과 새 문장들의 묶음을 합친 것(mergeGroups - 닫힘을 지키려면 빠짐없이). 줄마다 짝째 계획(C1)을 세워 합친 뒤 줄 하나의 잇기와 같은 길(buildGroupSave)로 짓는다:
 * 바꿔 잇기라 줄의 다른 이음은 걷히고(keep이면 남는다), 이미 다른 Old에 이어진 New에는 출처로 더한다(F3-R5). 사람이 쓴 사유는 줄마다 그대로 둔다.
 */
export function buildMultiLinkSave(plan: MultiLinkPlan, context: SaveContext): GroupSaveInput {
  const pairs = listPlanPairs(plan);
  if (pairs.length === 0) throw new Error(`multi link: nothing to save for a ${plan.kind} plan`);
  const saved = new Map((context.group?.units ?? []).map((unit) => [unit.unit_id, unit.decision]));
  const langOf = new Map((context.group?.targets ?? []).map((target) => [target.id, target.lang]));
  const sources = new Map<TargetKey, number[]>();
  const translationIds = new Set<TargetKey>();
  const reasons = new Map<number, string>();
  for (const { old, target } of pairs) {
    const olds = old.units.map((unit) => ({ ...unit, disposition: unit.disposition ?? saved.get(unit.id)?.disposition }));
    const asked = new Set(target.targets.map((item) => item.key));
    const kept = (old.keep ?? []).filter((key) => !asked.has(key)).map((key) => ({ key, lang: langOf.get(key) ?? ("neutral" as const), partner_target_id: null }));
    const link = planPairLink({ olds, news: [...kept, ...target.targets] });
    for (const [key, unitIds] of link.sourcesByTarget) sources.set(key, [...new Set([...(sources.get(key) ?? []), ...unitIds])]);
    for (const key of link.translationTargets) translationIds.add(key);
    const active = collectPairUnits(olds);
    const reason = active.map((unit) => readHumanReason(saved.get(unit.id))).find(Boolean) ?? "";
    for (const unit of active) reasons.set(unit.id, reason);
  }
  const link: RowLinkPlan = { units: context.units.filter((unit) => reasons.has(unit.id)), sourcesOf: (targetId) => sources.get(targetId), translationIds };
  const body = buildGroupSave({ destination: { kind: "link", targetIds: [...sources.keys()] }, texts: {}, reason: "", moveCode: "" }, context, "confirm", "", link);
  return { ...body, units: body.units.map((unit) => (reasons.has(unit.unit_id) ? { ...unit, reason: reasons.get(unit.unit_id) ?? "" } : unit)) };
}

/** 지은 요청이 서버 상한을 넘나 - 고른 줄과 합쳐져 있던 다른 줄 · 문장까지 실려야 닫히므로 지은 뒤에 한 번 더 센다. 넘으면 보내지 않는다 */
export function readSaveOverflow(body: Pick<GroupSaveInput, "units" | "targets">): MultiLinkOverflow | null {
  if (body.units.length > MULTI_LINK_MAX_UNITS) return { of: "units", limit: MULTI_LINK_MAX_UNITS, count: body.units.length };
  if (body.targets.length > MULTI_LINK_MAX_TARGETS) return { of: "targets", limit: MULTI_LINK_MAX_TARGETS, count: body.targets.length };
  const widest = Math.max(0, ...body.targets.map((target) => target.source_unit_ids.length));
  return widest > MULTI_LINK_MAX_SOURCES ? { of: "sources", limit: MULTI_LINK_MAX_SOURCES, count: widest } : null;
}
