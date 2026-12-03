// 묶음 안 단계 띠 - Documents · Assign · Export. 한 벌의 마크업을 <html data-shell>에 따라 CSS가 왼쪽 레일(72px) 또는 상단 2단(38px)으로 그린다. 그래서 저장된 배치가 첫 페인트부터 맞다.
"use client";

import Link from "next/link";

import { useI18n } from "@/lib/i18n";
import { getStageHref, STAGES, type StageKey } from "@/lib/stages";

export function StageNav({ bundleId, current }: { bundleId: number; current: StageKey | null }) {
  const { t } = useI18n();
  return (
    <nav className="stages" aria-label={t("stage.nav")} data-testid="stage-nav">
      {STAGES.map((stage) => (
        <Link
          key={stage.key}
          href={getStageHref(bundleId, stage.key)}
          className="stg"
          data-stage={stage.key}
          aria-current={current === stage.key ? "page" : undefined}
          data-testid={`stage-nav-${stage.key}`}
        >
          <span className="stg-n" aria-hidden>
            {stage.step}
          </span>
          {t(`stage.${stage.key}`)}
        </Link>
      ))}
    </nav>
  );
}
