// 묶음 안 단계 띠 - Documents · Assign · Export. 한 벌의 마크업을 <html data-shell>에 따라 CSS가 왼쪽 레일(72px) 또는 상단 2단(38px)으로 그린다. 그래서 저장된 배치가 첫 페인트부터 맞다.
// 좁은 창(1280px 아래)의 레일은 48px에 번호만 남는다 - 이름은 올리면 옆에 뜬다(이름이 그려진 폭에서는 같은 말을 또 띄우지 않는다).
// 화면이 놓은 배지(lib/use-stage-badge.ts - Assign의 알림이 Export에)는 번호 옆의 수이고, 올리면 단계 이름과 풀이가 뜬다.
// 배지가 있는 단계를 누르면 바로 가는 메뉴(사용자 요청 2026-12-11): 그 단계 열기 · 아이콘 이름 창(lib/use-icon-names.ts) · Plant 정하기(Documents). 배지가 없으면 그냥 링크.
"use client";

import Link from "next/link";
import { useRef, useState, type RefObject } from "react";

import { Menu } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";
import { openIconNames } from "@/lib/use-icon-names";
import { useStageBadge, type StageBadge } from "@/lib/use-stage-badge";
import { getStageHref, STAGES, type StageKey } from "@/lib/stages";
import { useUiPref } from "@/lib/use-ui-pref";
import { useWidthStage } from "@/lib/use-width-stage";

function StageLink({ bundleId, stage, current, isRail, isSlimRail }: { bundleId: number; stage: (typeof STAGES)[number]; current: StageKey | null; isRail: boolean; isSlimRail: boolean }) {
  const { t } = useI18n();
  const badge = useStageBadge(bundleId, stage.key);
  const name = t(`stage.${stage.key}`);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [isMenuOpen, setMenuOpen] = useState(false);
  const href = getStageHref(bundleId, stage.key);
  const inner = (
    <>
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
    </>
  );
  const common = { className: "stg", "data-stage": stage.key, "aria-current": current === stage.key ? ("page" as const) : undefined, "data-testid": `stage-nav-${stage.key}` };
  const hasMenu = badge !== null && badge.items.some((item) => item.count > 0);
  return (
    <>
      <Tooltip side="right" label={badge === null ? name : `${name} · ${badge.label}`} suppressed={(!isSlimRail && badge === null) || isMenuOpen}>
        {hasMenu ? (
          <button type="button" ref={anchorRef} {...common} aria-haspopup="menu" aria-expanded={isMenuOpen} onClick={() => setMenuOpen((open) => !open)}>
            {inner}
          </button>
        ) : (
          <Link href={href} {...common}>
            {inner}
          </Link>
        )}
      </Tooltip>
      {hasMenu && isMenuOpen && <StageMenu anchorRef={anchorRef} isRail={isRail} badge={badge} name={name} onOpenStage={() => navigate(href)} onClose={() => setMenuOpen(false)} />}
    </>
  );
}

interface StageMenuProps {
  anchorRef: RefObject<HTMLButtonElement | null>;
  /** 왼쪽 레일이면 단추 오른쪽에, 위 탭이면 아래에 */
  isRail: boolean;
  badge: StageBadge;
  name: string;
  onOpenStage: () => void;
  onClose: () => void;
}

/** 배지가 있는 단계의 메뉴 - 단계 열기와 배지가 센 항목마다 바로 가는 곳 */
function StageMenu({ anchorRef, isRail, badge, name, onOpenStage, onClose }: StageMenuProps) {
  const { t } = useI18n();
  const testId = `stage-nav-${badge.stage}-menu`;
  const choose = (run: () => void) => () => {
    onClose();
    run();
  };
  return (
    <Menu anchorRef={anchorRef} onClose={onClose} testId={testId} label={name} place={isRail ? (anchor, menu) => ({ left: anchor.right + 6, top: Math.min(anchor.top, window.innerHeight - menu.height - 8) }) : undefined}>
      <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-open`} onClick={choose(onOpenStage)}>
        {t(`stage.${badge.stage}.menu.open`)}
      </button>
      {badge.items
        .filter((item) => item.count > 0)
        .map((item) => (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            className="menu-item"
            data-testid={`${testId}-${item.key}`}
            data-count={item.count}
            onClick={choose(() => (item.key === "icons" ? openIconNames(badge.bundleId) : navigate(getStageHref(badge.bundleId, "documents"))))}
          >
            <span className="flex-1">{t(`stage.${badge.stage}.menu.${item.key}`)}</span>
            <span className="tabular-nums text-ink-3">{item.count}</span>
          </button>
        ))}
    </Menu>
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
        <StageLink key={stage.key} bundleId={bundleId} stage={stage} current={current} isRail={shell === "rail"} isSlimRail={isSlimRail} />
      ))}
    </nav>
  );
}
