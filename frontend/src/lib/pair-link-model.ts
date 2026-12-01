// 한/영 짝째 잇기 계획(F1, 공용 계약 C1) - 클릭 Enter · 끌기 · 추천 받기 · 여러 줄 잇기가 모두 이 한 곳에서 짝을 다룬다(G10).
// 짝은 잇기 때문에 풀리지 않는다 - 짝을 푸는 길은 '짝 풀기' 하나다(F1-R5). 서버 쪽은 backend app/sop/pair_link.py(출처 수 세기).
import type { Disposition, UnitLang } from "./api-sop";

/** 이을 New - 기존 새 문장 id */
export type TargetKey = number;

export interface PairLinkOld {
  id: number;
  lang: UnitLang;
  pair_id: number | null;
  /** 지금 처분 - 짝 안에 살아 있는 단위가 있으면 삭제 · 이동한 단위는 싣지 않는다(되살리지 않는다). 모르면 비운다 */
  disposition?: Disposition;
}

export interface PairLinkNew {
  key: TargetKey;
  lang: UnitLang;
  /** 같은 New 문서의 한/영 짝 상대 - 고른 New에 없으면 다른 언어로 더한다 */
  partner_target_id: number | null;
}

export interface PairLinkInput {
  /** 고른 Old 단위 */
  olds: readonly PairLinkOld[];
  /** 짝 상대를 찾을 단위 - 고른 단위와 pair_id가 같은 단위를 함께 싣는다. 없으면 olds 안에서만 */
  pool?: readonly PairLinkOld[];
  /** 고른 New */
  news: readonly PairLinkNew[];
  /** 각 Old 단위의 지금 이음 - moved를 센다 */
  links?: ReadonlyMap<number, readonly TargetKey[]>;
}

export interface PairLinkMove {
  unitId: number;
  from: TargetKey;
  to: TargetKey;
}

export interface PairLinkPlan {
  /** New → 출처로 실을 Old 단위(같은 언어 먼저) */
  sourcesByTarget: Map<TargetKey, number[]>;
  /** 다른 언어 Old가 실리는 New - '번역 이음'으로 보인다(F1-R3) */
  translationTargets: Set<TargetKey>;
  /** 지금 다른 New에 이어져 있다가 이번 New로 옮겨 가는 이음(F1-R4) */
  moved: PairLinkMove[];
}

const LANGUAGES: ReadonlySet<UnitLang> = new Set(["ko", "en"]);
const DEAD: ReadonlySet<Disposition> = new Set(["delete", "move_external"]);

/** 짝 상대의 언어 - 한/영 짝이라 ko ↔ en, 그 밖은 모른다 */
function readPartnerLang(lang: UnitLang): UnitLang | null {
  if (lang === "ko") return "en";
  return lang === "en" ? "ko" : null;
}

/**
 * 이음에 실을 Old 단위 - 고른 단위와 그 짝 전부(F1-R1). 짝 안에 살아 있는 단위가 있으면 삭제 · 이동한 단위는 뺀다(되살리지 않는다,
 * 짝 전부가 삭제면 사람이 다시 정하는 것이라 그대로 싣는다). 고른 차례, 그다음 짝 상대.
 */
export function collectPairUnits<T extends PairLinkOld>(olds: readonly T[], pool: readonly T[] = []): T[] {
  const picked = new Map<number, T>();
  for (const unit of olds) if (!picked.has(unit.id)) picked.set(unit.id, unit);
  const pairs = new Set([...picked.values()].flatMap((unit) => (unit.pair_id === null ? [] : [unit.pair_id])));
  for (const unit of pool) if (unit.pair_id !== null && pairs.has(unit.pair_id) && !picked.has(unit.id)) picked.set(unit.id, unit);
  const units = [...picked.values()];
  const isAlive = (unit: T) => unit.disposition === undefined || !DEAD.has(unit.disposition);
  const groupOf = (unit: T) => (unit.pair_id === null ? `u${unit.id}` : `p${unit.pair_id}`);
  const living = new Set(units.filter(isAlive).map(groupOf));
  return units.filter((unit) => isAlive(unit) || !living.has(groupOf(unit)));
}

/** 고른 New와 그 짝 상대 - 상대가 고른 것에 없으면 다른 언어로 더한다(언어를 모르면 더하지 않는다) */
function expandPartners(news: readonly PairLinkNew[]): Array<{ key: TargetKey; lang: UnitLang }> {
  const out = new Map<TargetKey, UnitLang>();
  for (const item of news) if (!out.has(item.key)) out.set(item.key, item.lang);
  for (const item of news) {
    const lang = readPartnerLang(item.lang);
    if (item.partner_target_id !== null && lang !== null && !out.has(item.partner_target_id)) out.set(item.partner_target_id, lang);
  }
  return [...out].map(([key, lang]) => ({ key, lang }));
}

/**
 * 짝째 잇기 계획(F1-R1~R4). 언어마다: 같은 언어 New가 있으면 언어끼리(R2), 없는 언어의 Old는 고른 New 모두에(R3 - 번역 이음).
 * Old에 없는 언어의 New는 줄 단위 모두가 출처다(번역, 제품 명세 §7.7). 짝 상대의 다른 이음은 이번 New로 옮긴다(moved, R4).
 * release_unit_ids는 만들지 않는다 - 잇기는 짝을 풀지 않는다.
 */
export function planPairLink(input: PairLinkInput): PairLinkPlan {
  const units = collectPairUnits(input.olds, input.pool);
  const news = expandPartners(input.news);
  const newLangs = new Set(news.map((item) => item.lang));
  const sourcesByTarget = new Map<TargetKey, number[]>();
  const translationTargets = new Set<TargetKey>();
  for (const target of news) {
    const same = units.filter((unit) => unit.lang === target.lang);
    // 같은 언어 New가 없는 Old는 이 New에도 실린다 - 같은 언어 먼저
    const strays = units.filter((unit) => unit.lang !== target.lang && !newLangs.has(unit.lang));
    const sources = same.length > 0 ? [...same, ...strays] : units;
    sourcesByTarget.set(target.key, sources.map((unit) => unit.id));
    if (LANGUAGES.has(target.lang) && sources.some((unit) => LANGUAGES.has(unit.lang) && unit.lang !== target.lang)) translationTargets.add(target.key);
  }
  const moved: PairLinkMove[] = [];
  for (const unit of units) {
    const next = news.filter((target) => sourcesByTarget.get(target.key)?.includes(unit.id)).map((target) => target.key);
    if (next.length === 0) continue;
    for (const from of input.links?.get(unit.id) ?? []) if (!next.includes(from)) moved.push({ unitId: unit.id, from, to: next[0] });
  }
  return { sourcesByTarget, translationTargets, moved };
}

/**
 * 변경 종류가 세는 출처 수 - 같은 짝(pairOf: 단위 → 짝 id)의 단위는 하나로 센다(한/영 짝을 한 New에 이어도 합침이 아니다).
 * langOf를 주면 한 짝 안의 같은 언어 단위는 따로 센다(문단 짝의 한글 두 문장을 한 New에 이으면 합침). 서버 pair_link.count_change_sources의 사본(rule-cases.json pair_link)
 */
export function countChangeSources(sourceUnitIds: readonly number[], pairOf: ReadonlyMap<number, number>, langOf?: ReadonlyMap<number, UnitLang>): number {
  const sides = new Map<string, number>();
  for (const id of new Set(sourceUnitIds)) {
    const pair = pairOf.get(id);
    // 언어를 모르면 짝 안의 단위마다 따로 칸을 두어 짝 하나를 1로 센다
    const side = pair === undefined ? `u${id}|` : `p${pair}|${langOf === undefined ? `u${id}` : (langOf.get(id) ?? "")}`;
    sides.set(side, (sides.get(side) ?? 0) + 1);
  }
  const widest = new Map<string, number>();
  for (const [side, count] of sides) {
    const group = side.slice(0, side.indexOf("|"));
    widest.set(group, Math.max(widest.get(group) ?? 0, count));
  }
  return [...widest.values()].reduce((sum, count) => sum + count, 0);
}
