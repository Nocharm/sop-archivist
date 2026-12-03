// 관리 화면의 공장 · 기기 별칭 글 - 쉼표로 나눠 쓴다. 서버가 한 번 더 다듬는다(앞뒤 공백 · 중복 · 20개 상한).

import { AXIS_ALIAS_MAX, AXIS_MAX_ALIASES } from "./api-axis";

/** "PA, P-A" → ["PA", "P-A"] - 빈 조각과 같은 별칭(대소문자 무시)을 버리고 상한까지만 */
export function parseAliases(text: string): string[] {
  const seen = new Set<string>();
  const aliases: string[] = [];
  for (const part of text.split(",")) {
    const alias = part.trim().slice(0, AXIS_ALIAS_MAX);
    if (alias === "" || seen.has(alias.toLowerCase())) continue;
    seen.add(alias.toLowerCase());
    aliases.push(alias);
  }
  return aliases.slice(0, AXIS_MAX_ALIASES);
}

export function formatAliases(aliases: readonly string[]): string {
  return aliases.join(", ");
}
