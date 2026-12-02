// 새 문장 종류 - 글을 지닌 종류(문장, 그리고 새로 올린 New 문서의 제목 v1.6.50 F8)를 한 곳에서 가른다.
// 값은 서버 constants.TEXT_TARGET_KINDS · segment.RULE_HEADING_TARGET의 사본이다(rule-cases.json constants가 대조한다).
import type { DocumentView } from "./api-sop";

/** 글을 지닌 새 문장 - 잇기 · 후보 · 찾기 · 변경 종류에서 제목 새 문장은 문장과 같은 길을 간다 */
export const TEXT_TARGET_KINDS: readonly string[] = ["sentence", "heading"];

/** 이 번호 이상의 쪼개기 규칙으로 올린 New 문서만 제목도 새 문장을 갖는다 - 이미 올린 문서의 제목은 이을 수 없다(F8-R1 · R6) */
export const RULE_HEADING_TARGET = 3;

export function isTextTarget<K extends string>(kind: K): kind is Extract<K, "sentence" | "heading"> {
  return TEXT_TARGET_KINDS.includes(kind);
}

/** 그 New 문서의 제목을 이을 수 있나 - 문서 보기가 실은 추출의 규칙 번호로 가른다(옛 응답 · 추출 없는 문서는 아니다) */
export function canLinkHeadings(view: Pick<DocumentView, "extraction"> | null | undefined): boolean {
  return (view?.extraction?.split_rule ?? 0) >= RULE_HEADING_TARGET;
}
