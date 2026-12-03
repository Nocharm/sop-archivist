// 템플릿 점수 칸의 표시 규칙(N05) - 칩 글자 · 색 · 항목 설명(툴팁)을 서버가 보낸 값에서 짓는다. 점수 · 항목 · 옛 꼴 판정은 서버가 했다
// (backend template_rules) - 여기는 글자만 정한다. 색은 상태 색 둘(조용함 · 주의)만 쓰고 막는 빨강은 쓰지 않는다(N5-R7).
import type { TFunc } from "./api-errors";
import type { DocKind, TemplateScore } from "./api-documents";

/** 값이 없는 칸 - 템플릿이 없으면 참고 값이 비어 이것을 보인다(N5-AC4) */
export const EMPTY_VALUE = "–";
const PASS_MARK = "✓";
const FAIL_MARK = "✗";

export interface TemplateChip {
  label: string;
  /** quiet = 보통, warn = 옛 꼴 점수(흐린 경고색) */
  tone: "quiet" | "warn";
  /** 옛 꼴 점수 - 옆에 Old format? 칩을 붙인다 */
  isOld: boolean;
  /** 툴팁 - 첫 줄 "WI · 5 / 6", 항목마다 ✓ · ✗, 끝 줄 참고 값(줄바꿈으로 잇는다) */
  tip: string;
}

/** 스타일 비율(0~1) → "91%", 없으면 "–" */
export function formatShare(share: number | null): string {
  return share === null ? EMPTY_VALUE : `${Math.round(share * 100)}%`;
}

/** 템플릿 점수 칩 - 점수가 없는 문서(옛 추출)는 null(그리지 않는다) */
export function getTemplateChip(template: TemplateScore | null, kind: DocKind, t: TFunc): TemplateChip | null {
  if (template === null) return null;
  const entries = Object.entries(template.checks);
  const refs = t("documents.template.refs", {
    share: formatShare(template.style_share),
    icons: template.odd_icons === null ? EMPTY_VALUE : template.odd_icons,
  });
  if (template.score === null || entries.length === 0) {
    return { label: t("documents.template.label", { score: EMPTY_VALUE }), tone: "quiet", isOld: false, tip: [t("documents.template.noItems"), refs].join("\n") };
  }
  const passed = entries.filter(([, ok]) => ok).length;
  const lines = [
    t("documents.template.tipHead", { kind: t(`documents.kind.${kind}`), passed, total: entries.length }),
    ...entries.map(([key, ok]) => `${ok ? PASS_MARK : FAIL_MARK} ${t(`documents.template.check.${key}`)}`),
    refs,
  ];
  if (template.old_format) lines.push(t("documents.template.oldTip"));
  return {
    label: t("documents.template.label", { score: template.score }),
    tone: template.old_format ? "warn" : "quiet",
    isOld: template.old_format,
    tip: lines.join("\n"),
  };
}
