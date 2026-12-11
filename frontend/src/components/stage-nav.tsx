// 묶음 안 단계 띠 - Documents · Assign · Export. 한 벌의 마크업을 <html data-shell>에 따라 CSS가 왼쪽 레일(72px) 또는 상단 2단(38px)으로 그린다. 그래서 저장된 배치가 첫 페인트부터 맞다.
// 좁은 창(1280px 아래)의 레일은 48px에 번호만 남는다 - 이름은 올리면 옆에 뜬다(이름이 그려진 폭에서는 같은 말을 또 띄우지 않는다).
// 화면이 놓은 배지(lib/use-stage-badge.ts - Assign의 알림이 Export에)는 번호 옆의 수이고, 올리면 단계 이름과 풀이가 뜬다.
"use client";

import Link from "next/link";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { useStageBadge } from "@/lib/use-stage-badge";
import { getStageHref, STAGES, type StageKey } from "@/lib/stages";
import { useUiPref } from "@/lib/use-ui-pref";
import { useWidthStage } from "@/lib/use-width-stage";

function StageLink({ bundleId, stage, current, isSlimRail }: { bundleId: number; stage: (typeof STAGES)[number]; current: StageKey | null; isSlimRail: boolean }) {
  const { t } = useI18n();
  const badge = useStageBadge(bundleId, stage.key);
  const name = t(`stage.${stage.key}`);
  return (
    <Tooltip side="right" label={badge === null ? name : `${name} · ${badge.label}`} suppressed={!isSlimRail && badge === null}>
      <Link href={getStageHref(bundleId, stage.key)} className="stg" data-stage={stage.key} aria-current={current === stage.key ? "page" : undefined} data-testid={`stage-nav-${stage.key}`}>
        <span className="stg-n" aria-hidden>
          {stage.step}
        </span>
        <span className="stg-label">{name}</span>
        {badge !== null && (
          <span className="stg-badge tabular-nums" data-testid={`stage-nav-${stage.key}-badge`} data-count={badge.count}>
            <span aria-hidden>{badge.count}</span>
            <span className="sr-only">{badge.label}</span>
          </span>
        )}
      </Link>
    </Tooltip>
  );
}

export function StageNav({ bundleId, current }: { bundleId: number; current: StageKey | null }) {
  const { t } = useI18n();
  const widthStage = useWidthStage();
  const shell = useUiPref("shell");
  const isSlimRail = widthStage === "narrow" && shell === "rail";
  return (
    <nav className="stages" aria-label={t("stage.nav")} data-testid="stage-nav">
      {STAGES.map((stage) => (
        <StageLink key={stage.key} bundleId={bundleId} stage={stage} current={current} isSlimRail={isSlimRail} />
      ))}
    </nav>
  );
}
