// To-be 문서 줄의 템플릿 점수 칸(N05) - `Template 83` 칩(툴팁에 항목마다 ✓ · ✗와 참고 값)과 옛 꼴 점수면 흐린 경고색 Old format? 칩.
// 점수 · 항목 · 옛 꼴 판정은 서버가 보낸 값을 그대로 그린다(lib/template-model). 참고일 뿐이라 막는 빨강은 쓰지 않는다.
// 정상 점수는 줄에 올리거나 초점이 있을 때만 보이고(.doc-quiet, 사용자 결정 2026-12-11 Q5), 옛 꼴이면 늘 보인다.
"use client";

import { Tooltip } from "@/components/ui/tooltip";
import type { SopDocument } from "@/lib/api-documents";
import { useI18n } from "@/lib/i18n";
import { getTemplateChip } from "@/lib/template-model";

export function TemplateCell({ document }: { document: SopDocument }) {
  const { t } = useI18n();
  const chip = getTemplateChip(document.template, document.kind, t);
  if (chip === null) return null;
  const id = document.id;
  return (
    <>
      <Tooltip label={chip.tip}>
        <span className={`pill ${chip.tone} tabular-nums${chip.isOld ? "" : " doc-quiet"}`} tabIndex={0} data-testid={`documents-row-${id}-template`} data-score={document.template?.score ?? ""}>
          {chip.label}
        </span>
      </Tooltip>
      {chip.isOld && (
        <Tooltip label={t("documents.template.oldTip")}>
          <span className="pill warn" tabIndex={0} data-testid={`documents-row-${id}-old-format`}>
            {t("documents.template.oldFormat")}
          </span>
        </Tooltip>
      )}
    </>
  );
}
