// 짝 맺기의 따르기 창(F2-R2 · R6)과 풀기 알림(R3) - 서버가 409 pair_fates_differ로 알린 고를 수 있는 따르기를 읽고, 푼 뒤 이음에서 빠진 언어를 고른다.
// 운명(이음이 갈렸나)은 서버 pair_settle 한 벌이 정한다 - 화면은 사본을 만들지 않고 거절을 받아 창을 연다.
import { ApiError } from "./api";
import type { PairFollow, UnitLang } from "./api-sop";

/** 창의 단추 차례 - KO 따르기 · EN 따르기 · 둘 다 */
export const PAIR_FOLLOWS: readonly PairFollow[] = ["ko", "en", "both"];

/** 맺기가 따를 쪽을 물었나 - 409 pair_fates_differ면 고를 수 있는 따르기(서버 follow_options, 차례는 PAIR_FOLLOWS), 아니면 null */
export function readPairFollowOptions(err: unknown): PairFollow[] | null {
  if (!(err instanceof ApiError) || err.status !== 409 || err.rule?.code !== "pair_fates_differ") return null;
  const options = err.rule.follow_options;
  if (!Array.isArray(options)) return null;
  return PAIR_FOLLOWS.filter((follow) => options.includes(follow));
}

/** 풀기 알림의 문구 키 - 이음에서 빠진 Unit의 언어(한/영 하나)로. 빠진 것이 없거나 언어를 모르면 null */
export function readReleasedKey(releasedIds: readonly number[], langOf: (unitId: number) => UnitLang | undefined): "assign.unpair.releasedEn" | "assign.unpair.releasedKo" | null {
  const langs = new Set(releasedIds.map(langOf));
  if (langs.size !== 1) return null;
  const [lang] = langs;
  if (lang === "en") return "assign.unpair.releasedEn";
  return lang === "ko" ? "assign.unpair.releasedKo" : null;
}
