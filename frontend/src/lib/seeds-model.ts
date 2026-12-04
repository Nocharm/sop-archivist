// 관리 > 정답표 씨앗 · 추천 점검 화면의 표시 규칙 - 열 고르기 보기, 고른 열을 layout에 넣기, 비율 글자. 머리 찾기 · 줄 맞추기 · 점검
// 숫자는 서버가 했다(seed_sheet · seeds · recommend.evaluate_bundle) - 여기는 받은 값을 그리는 꼴만 정한다.
import type { TFunc } from "./api-errors";
import { SEED_ROLES, type EvalOrigins, type EvalRun, type SeedLayout, type SeedRole, type SheetPreview } from "./api-seeds";

/** 가져오기 결과 수의 차례(N13-R7) - 결과 칩이 이 차례로 보인다 */
export const IMPORT_COUNT_KEYS = ["rows", "matched", "deleted", "na", "unmatched_doc", "unmatched_asis", "unmatched_tobe", "relaxed"] as const;
export type ImportCountKey = (typeof IMPORT_COUNT_KEYS)[number];
/** 사람이 볼 수(못 맞춤) - 칩을 경고 색으로 */
export const WARN_COUNT_KEYS: ReadonlySet<ImportCountKey> = new Set(["unmatched_doc", "unmatched_asis", "unmatched_tobe"]);
/** 채택률의 차례 - ai / recommended / human / seed */
export const ORIGIN_ORDER = ["ai", "recommended", "human", "seed"] as const satisfies readonly (keyof EvalOrigins)[];

export const NO_COLUMN = "";

/** 역할 열 Select 보기 - "열 없음" 다음에 머리 줄의 열마다 `B · SOP No.` */
export function buildColumnOptions(headers: SheetPreview["headers"], t: TFunc): { value: string; label: string }[] {
  const columns = Object.keys(headers).sort((a, b) => a.length - b.length || a.localeCompare(b));
  return [{ value: NO_COLUMN, label: t("admin.seeds.noColumn") }, ...columns.map((letter) => ({ value: letter, label: `${letter} · ${headers[letter]}` }))];
}

/** 한 역할의 열을 바꾼 layout - 빈 값이면 그 역할을 뺀다. As-is 번호 열을 바꾸면 덜 깊은 열(step_more)도 버린다(사람이 고른 한 열만 쓴다) */
export function setRoleColumn(layout: SeedLayout, role: SeedRole, letter: string): SeedLayout {
  const columns = { ...layout.columns };
  if (letter === NO_COLUMN) delete columns[role];
  else columns[role] = letter;
  return { ...layout, columns, step_more: role === "asis_step" ? [] : layout.step_more };
}

/** 미리보기 첫 줄에서 그 역할 칸의 글 - 열이 없거나 비면 "" */
export function pickFirstValue(preview: SheetPreview, layout: SeedLayout, role: SeedRole): string {
  const letter = layout.columns[role];
  const first = preview.preview[0];
  return letter === undefined || first === undefined ? "" : (first.cells[letter] ?? "");
}

/** 가져오려면 꼭 열이 있어야 하는 역할 - 서버 seed_sheet.REQUIRED_ROLES와 같다(어긋나도 가져오기는 서버가 422로 막는다) */
export const REQUIRED_SEED_ROLES: readonly SeedRole[] = ["asis_doc", "tobe_doc", "tobe_step"];

/** 지금 고른 열로 본 문제들 - 머리 줄이 없다는 서버 값은 그대로, 칸 없음(missing) · 한 열에 두 역할(duplicate)은 고른 열로 다시 센다(서버 list_layout_issues와 같은 규칙) */
export function listLayoutIssues(layout: SeedLayout, serverIssues: readonly string[]): string[] {
  const kept = serverIssues.filter((issue) => !issue.startsWith("missing:") && !issue.startsWith("duplicate:"));
  if (layout.header_row === null) return kept;
  const issues = [...kept, ...REQUIRED_SEED_ROLES.filter((role) => layout.columns[role] === undefined).map((role) => `missing:${role}`)];
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const role of SEED_ROLES) {
    const letter = layout.columns[role];
    if (letter === undefined) continue;
    if (seen.has(letter)) duplicated.add(letter);
    seen.add(letter);
  }
  return [...issues, ...[...duplicated].map((letter) => `duplicate:${letter}`)];
}

/** 서버가 본 문제 한 줄 - no_header · missing:<역할> · duplicate:<열> */
export function describeIssue(issue: string, t: TFunc): string {
  const [kind, value = ""] = issue.split(":");
  if (kind === "missing") return t("admin.seeds.issue.missing", { role: t(`admin.seeds.role.${value}`) });
  if (kind === "duplicate") return t("admin.seeds.issue.duplicate", { column: value });
  return t("admin.seeds.issue.noHeader");
}

/** 비율 - 몫 / 전체를 반올림한 백분율, 전체가 0이면 "—" */
export function formatShare(part: number, total: number): string {
  return total > 0 ? `${Math.round((part / total) * 100)}%` : "—";
}

/** 점검 실행 하나의 칸 글 - 1순위 · 3순위 안 · 1순위 문서의 비율 */
export function formatRunShares(run: EvalRun | undefined): { top1: string; top3: string; doc1: string } {
  if (run === undefined) return { top1: "—", top3: "—", doc1: "—" };
  return { top1: formatShare(run.top1, run.n), top3: formatShare(run.top3, run.n), doc1: formatShare(run.doc1, run.n) };
}

/** 채택률 글 - `0 / 58% / 42% / 0`(ai / recommended / human / seed, 0은 0으로) */
export function formatOriginShares(origins: EvalOrigins): string {
  const total = ORIGIN_ORDER.reduce((sum, key) => sum + origins[key], 0);
  return ORIGIN_ORDER.map((key) => (origins[key] === 0 ? "0" : formatShare(origins[key], total))).join(" / ");
}
