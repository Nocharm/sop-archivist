// 문서 줄의 표시 규칙 - 경고 칩 문구 · 상태 까닭 문구를 서버가 보낸 값에서 짓는다(판정은 서버가 했다, 여기는 글자만 정한다).
import type { TFunc } from "./api-errors";
import type { DocumentWarning, SopDocument } from "./api-documents";

export interface WarningChip {
  label: string;
  /** 라벨 뒤에 " · "로 잇는 수(변경 추적의 변경 수 · 겹친 섹션 번호 · 확인할 섹션 번호의 수) */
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
  if (warning.kind === "duplicate_path") {
    return {
      label: t("documents.warning.duplicateSections"),
      count: String(warning.detail.count),
      tip: t("documents.warning.duplicateSectionsTip", { paths: warning.detail.paths.join(", ") }),
    };
  }
  if (warning.kind === "suspicious_section_number") {
    return {
      label: t("documents.warning.checkSectionNumbers"),
      count: String(warning.detail.count),
      tip: t("documents.warning.checkSectionNumbersTip", { paths: warning.detail.paths.join(", ") }),
    };
  }
  if (warning.kind === "no_sections") {
    return { label: t("documents.warning.noSections"), count: null, tip: t("documents.warning.noSectionsTip") };
  }
  return null;
}

/** 받지 않았거나 실패한 까닭의 문구 키 - 거절은 rule.<code>(서버 거절 코드와 같은 이름), 실패는 documents.failed.<code>. ready면 null */
export function getReasonKey(document: Pick<SopDocument, "status" | "reject_code">): string | null {
  if (document.status === "ready" || !document.reject_code) return null;
  return document.status === "rejected" ? `rule.${document.reject_code}` : `documents.failed.${document.reject_code}`;
}
