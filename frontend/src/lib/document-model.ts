// 문서 줄의 표시 규칙 - 경고 칩 문구 · 상태 까닭 문구를 서버가 보낸 값에서 짓고(판정은 서버가 했다, 여기는 글자만 정한다), 줄 끝 단추 목록을 정한다(두 쪽 같다).
import { ApiError } from "./api";
import { humanizeApiError, type TFunc } from "./api-errors";
import type { DocumentWarning, ReplaceParagraph, SopDocument } from "./api-documents";

export interface WarningChip {
  label: string;
  /** 라벨 뒤에 " · "로 잇는 수(변경 추적의 변경 수) */
  count: string | null;
  tip: string;
}

/** 경고 칩 - 짧은 라벨과 수(칩)와 설명(툴팁). 모르는 경고는 null(화면이 그리지 않는다) */
export function getWarningChip(warning: DocumentWarning, t: TFunc): WarningChip | null {
  if (warning.kind === "tracked_changes_accepted") {
    const { total, insertions, deletions, moves, format_changes: formats } = warning.detail;
    return {
      label: t("documents.warning.tracked"),
      count: t("documents.warning.changes", { n: total }),
      tip: t("documents.warning.trackedTip", { insertions, deletions, moves, formats }),
    };
  }
  if (warning.kind === "no_output_language_lines") {
    const { output_lang: output, shown_lang: shown } = warning.detail;
    return {
      label: t("documents.warning.otherLanguage"),
      count: null,
      tip: t("documents.warning.otherLanguageTip", { output: t(`documents.lang.${output}`), shown: t(`documents.lang.${shown}`) }),
    };
  }
  return null;
}

/** 문서 줄 끝 단추 - 문서로 가는 것(Assign에서 열기 · 원본)이 앞, 받기 · 다시 읽기 · 파일 바꾸기 · 되돌리기 · 지우기가 뒤 */
export type RowAction = "open-assign" | "original" | "paragraph-excel" | "reread" | "replace" | "revert" | "delete";

/**
 * 문서 줄 끝에 둘 단추 - As-is · To-be가 같은 목록이다(한 문단 모델 §7: 두 쪽 같은 파서 · 같은 조작이라 문서 단추도 쪽으로 가르지 않는다 -
 * side를 읽지 않는다). 원본 · 문단 Excel은 원문이 실려 내용을 읽는 사람(canRead - 구성원이거나 bundle.view)에게만, 다시 읽기 · 바꾸기 · 지우기는 쓰기라
 * 구성원(canWrite)에게만. 이전 파일로 되돌리기는 바꾼 문서에만. 읽지 못한 문서는 Assign에서 열기(꺼진 채)와 지우기만
 */
export function listRowActions(document: Pick<SopDocument, "status" | "previous">, canWrite: boolean, canRead: boolean = canWrite): RowAction[] {
  const writes: RowAction[] = canWrite ? ["reread", "replace", ...(document.previous ? (["revert"] as const) : []), "delete"] : [];
  if (document.status !== "ready") return ["open-assign", ...writes.filter((action) => action === "delete")];
  return ["open-assign", ...(canRead || canWrite ? (["original", "paragraph-excel"] as const) : []), ...writes];
}

const SHOWN_ACTIONS: ReadonlySet<RowAction> = new Set(["open-assign", "original"]);

/** 줄에 바로 보일 단추와 ⋯에 모을 것(사용자 결정 2026-12-30) - 자주 쓰는 열기 둘만 밖에 둔다. 모을 것이 하나뿐이면 메뉴 없이 그대로 보인다 */
export function splitRowActions(actions: readonly RowAction[]): { shown: RowAction[]; more: RowAction[] } {
  const more = actions.filter((action) => !SHOWN_ACTIONS.has(action));
  return more.length < 2 ? { shown: [...actions], more: [] } : { shown: actions.filter((action) => SHOWN_ACTIONS.has(action)), more };
}

/** 받지 않았거나 실패한 까닭의 문구 키 - 거절은 rule.<code>(서버 거절 코드와 같은 이름), 실패는 documents.failed.<code>. ready면 null */
export function getReasonKey(document: Pick<SopDocument, "status" | "reject_code">): string | null {
  if (document.status === "ready" || !document.reject_code) return null;
  return document.status === "rejected" ? `rule.${document.reject_code}` : `documents.failed.${document.reject_code}`;
}

/** 확인 창의 문단 이름 줄 - 서버가 보낸 앞의 몇 개와 나머지 수 */
export function formatReplaceNames(paragraphs: readonly ReplaceParagraph[], total: number, t: TFunc): string {
  const names = paragraphs.map(({ label, title }) => [label, title].filter((text) => text !== "").join(" ")).filter((text) => text !== "");
  const rest = total - names.length;
  if (names.length === 0) return "";
  return rest > 0 ? `${names.join(" · ")} · ${t("documents.replace.more", { n: rest })}` : names.join(" · ");
}

/** 바꾸지 못한 까닭 - 읽지 못한 파일이면 업로드와 같은 까닭 문구(거절 · 실패)를 쓴다 */
export function formatReplaceRefusal(error: unknown, t: TFunc): string {
  if (error instanceof ApiError && error.rule?.code === "replace_unreadable" && typeof error.rule.reason === "string") {
    for (const key of [`rule.${error.rule.reason}`, `documents.failed.${error.rule.reason}`]) if (t(key) !== key) return t(key);
  }
  return humanizeApiError(error, t);
}
