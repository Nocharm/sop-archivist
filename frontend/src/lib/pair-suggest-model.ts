// 짝 제안(F2-R4 · R5) - 짝이 아닌 Old KO · EN 두 줄이 서로 짝인 New 두 문장에 하나씩 이어져 있으면 그 둘을 한/영 짝으로 제안한다.
// 읽을 때 화면이 계산하고 저장하지 않는다(R6 - 이음 · 짝 · New 짝 상대가 이미 내려온다). 칩은 하나를, '한 번에 맺기'는 연 문서 안의 제안을 모두 맺는다.
import type { ViewUnit, WrittenSentence } from "./api-sop";

export type PairSuggestUnit = Pick<ViewUnit, "id" | "kind" | "lang" | "pair_id" | "group_unit_id" | "noise_kind">;
export type PairSuggestTarget = Pick<WrittenSentence, "target_id" | "lang" | "source_unit_ids" | "partner_target_id">;

export interface PairSuggestView {
  /** 연 Old 문서의 Unit - 짝은 한 문서 안에서만 맺는다(R5 '한 번에 맺기'도 연 문서 안) */
  units: readonly PairSuggestUnit[];
  /** New(이미 쓴 문서)의 최상위 문장 - 이음(source_unit_ids)과 같은 New 문서의 한/영 짝 상대 */
  written: readonly PairSuggestTarget[];
  /** 저장하지 않은 고름이 있는 Unit - 제안하지 않는다(맺기 메뉴와 같은 막음) */
  hasDraft?: (unitId: number) => boolean;
}

export interface PairSuggestion {
  /** 제안 하나의 이름 - `ko-en` Unit id */
  key: string;
  koId: number;
  enId: number;
  /** 맺을 Unit - [KO, EN] */
  unitIds: [number, number];
}

// 짝을 맺는 글 Unit - 캡션은 묶음에 딸린 글이라 이웃 문장과 짝 맺지 않는다(메뉴 buildJoin과 같다)
const PAIR_KINDS: ReadonlySet<PairSuggestUnit["kind"]> = new Set(["sentence", "heading", "cell_sentence"]);

/** 제안에 실을 수 있는 Unit - 한글 · 영어 글, 짝 없음(확정 짝 · 제안 짝 모두), 묶인 칸 · 저절로 삭제된 줄 · 저장 안 한 고름이 아님. 참조 줄은 언어가 ref라 빠진다 */
function isFree(unit: PairSuggestUnit | undefined, hasDraft: (unitId: number) => boolean): unit is PairSuggestUnit {
  if (unit === undefined || !PAIR_KINDS.has(unit.kind)) return false;
  if (unit.lang !== "ko" && unit.lang !== "en") return false;
  return unit.pair_id === null && unit.group_unit_id === null && !unit.noise_kind && !hasDraft(unit.id);
}

/**
 * 연 문서의 짝 제안 - 서로 짝인 New 두 문장(KO · EN)이 저마다 출처를 하나만 두고, 그 출처가 같은 언어의 짝 없는 Old 줄이며
 * 그 줄이 다른 New에 이어져 있지 않을 때(맺어도 이음이 갈리지 않는다 - 서버가 따를 쪽을 묻지 않는다). 한 Unit은 제안 하나에만, New 순서대로.
 */
export function listPairSuggestions(view: PairSuggestView): PairSuggestion[] {
  const hasDraft = view.hasDraft ?? (() => false);
  const units = new Map(view.units.map((unit) => [unit.id, unit]));
  const targets = new Map(view.written.map((target) => [target.target_id, target]));
  const linkCount = new Map<number, number>();
  for (const target of view.written) for (const unitId of target.source_unit_ids) linkCount.set(unitId, (linkCount.get(unitId) ?? 0) + 1);
  const taken = new Set<number>();
  const out: PairSuggestion[] = [];
  for (const target of view.written) {
    if (target.lang !== "ko" || target.partner_target_id === null) continue;
    const partner = targets.get(target.partner_target_id);
    if (partner === undefined || partner.lang !== "en" || partner.partner_target_id !== target.target_id) continue;
    if (target.source_unit_ids.length !== 1 || partner.source_unit_ids.length !== 1) continue;
    const ko = units.get(target.source_unit_ids[0]);
    const en = units.get(partner.source_unit_ids[0]);
    if (!isFree(ko, hasDraft) || !isFree(en, hasDraft) || ko.lang !== "ko" || en.lang !== "en") continue;
    if (linkCount.get(ko.id) !== 1 || linkCount.get(en.id) !== 1 || taken.has(ko.id) || taken.has(en.id)) continue;
    taken.add(ko.id).add(en.id);
    out.push({ key: `${ko.id}-${en.id}`, koId: ko.id, enId: en.id, unitIds: [ko.id, en.id] });
  }
  return out;
}
