// 관리 > 템플릿 화면의 표시 규칙 - 자기 점검 글자(빠진 항목의 이름)를 서버가 보낸 항목 결과에서 짓는다. 판정은 서버가 했다.
import type { TFunc } from "./api-errors";
import type { AdminTemplate } from "./api-templates";

/** 자기 점검에서 빠진 항목의 이름들(문서 점수와 같은 항목 이름) - 없으면 빈 목록 */
export function listMissingItems(template: Pick<AdminTemplate, "checks">, t: TFunc): string[] {
  return Object.entries(template.checks)
    .filter(([, passed]) => !passed)
    .map(([key]) => t(`documents.template.check.${key}`));
}

/** 자기 점검 칸 - 점수(General은 "항목 없음")와 빠진 항목(있으면) */
export function formatSelfCheck(template: Pick<AdminTemplate, "checks" | "score">, t: TFunc): { score: string; missing: string | null } {
  if (template.score === null) return { score: t("admin.templates.noItems"), missing: null };
  const missing = listMissingItems(template, t);
  return { score: String(template.score), missing: missing.length > 0 ? t("admin.templates.failedItems", { items: missing.join(", ") }) : null };
}
