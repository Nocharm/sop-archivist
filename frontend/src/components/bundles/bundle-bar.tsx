// 상단 막대의 묶음 자리(사용자 결정 2026-12-11 Q2 - 옛 묶음 머리 줄을 세 단계 모두 여기로) - 제목 단추(누르면 코드 · 출력 언어 · 내 역할 · 묶음 사유가 든 작은 판),
// 출력 언어 꼬리표, Members(수), Edit bundle(연필 아이콘 + 툴팁). 창 둘(구성원 · 고치기)도 여기서 연다. 화면 본문 위에 줄을 두지 않아 Assign의 높이를 지킨다.
// 제목 판 아래에도 Members · Edit bundle이 있다 - 좁은 창(1280 아래)에서는 막대의 두 단추를 걷고 판에서만 연다(사용자 요청 2026-12-12, 제목에 자리를 준다).
"use client";

import { ChevronDown, Pencil, Users } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import { BundleEditModal } from "@/components/bundles/bundle-edit-modal";
import { MembersModal } from "@/components/bundles/members-modal";
import { RoleTag } from "@/components/status";
import { Menu } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import type { Bundle } from "@/lib/api-bundles";
import { getBundleLabel } from "@/lib/bundle-label";
import { useI18n } from "@/lib/i18n";
import { useWidthStage } from "@/lib/use-width-stage";

type OpenPanel = "info" | "edit" | "members" | null;

export function BundleBar({ bundle }: { bundle: Bundle }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<OpenPanel>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  const canEdit = bundle.my_role === "owner" || bundle.can_delete;
  const isFolded = useWidthStage() === "narrow";
  return (
    <>
      <button
        ref={titleRef}
        type="button"
        className="tb-bundle"
        aria-haspopup="dialog"
        aria-expanded={open === "info"}
        data-testid="top-bar-bundle-title"
        onClick={() => setOpen(open === "info" ? null : "info")}
      >
        <span className="min-w-0 truncate">{getBundleLabel(bundle)}</span>
        <ChevronDown size={14} strokeWidth={1.5} className="flex-none opacity-70" aria-hidden />
      </button>
      <span data-testid="top-bar-output-lang" className="tag shrink-0 whitespace-nowrap">
        {t(`bundles.lang.${bundle.output_lang}`)}
      </span>
      {bundle.my_role === null && bundle.can_read && (
        <Tooltip label={t("bundles.viewOnly.hint")}>
          <span data-testid="top-bar-view-only" className="tag shrink-0 whitespace-nowrap" tabIndex={0}>
            {t("bundles.viewOnly")}
          </span>
        </Tooltip>
      )}
      {!isFolded && (
        <Tooltip whenClipped label={`${t("members.title")} ${bundle.members.length}`}>
          <button type="button" className="btn ghost tb-members" aria-label={`${t("members.title")} ${bundle.members.length}`} data-testid="bundle-members" onClick={() => setOpen("members")}>
            <Users size={15} strokeWidth={1.5} aria-hidden />
            <span className="tb-members-label" data-clip>
              {t("members.title")}
            </span>
            <span className="tabular-nums">{bundle.members.length}</span>
          </button>
        </Tooltip>
      )}
      {canEdit && !isFolded && (
        <Tooltip label={t("bundles.edit")}>
          <button type="button" className="btn ghost icon" aria-label={t("bundles.edit")} data-testid="bundle-edit" onClick={() => setOpen("edit")}>
            <Pencil size={15} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      )}
      {open === "info" && (
        <Menu anchorRef={titleRef} onClose={() => setOpen(null)} testId="bundle-info" label={t("bundles.info")} scroll={false}>
          <div className="bundle-info">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[12px] text-ink-3" data-testid="bundle-code">
                {bundle.code}
              </span>
              <span className="tag" data-testid="bundle-output-lang">
                {t(`bundles.lang.${bundle.output_lang}`)}
              </span>
              {bundle.my_role && <RoleTag role={bundle.my_role} testId="bundle-my-role" />}
            </div>
            <b className="bundle-info-title" data-testid="bundle-title">
              {bundle.title}
            </b>
            <span className="bundle-info-label">{t("bundles.field.justification")}</span>
            <p className="bundle-info-text" data-testid="bundle-justification" data-empty={bundle.default_justification === "" ? "" : undefined}>
              {bundle.default_justification === "" ? t("bundles.noJustification") : bundle.default_justification}
            </p>
          </div>
          <div className="menu-sep" role="separator" />
          <button type="button" role="menuitem" className="menu-item" data-testid="bundle-info-members" onClick={() => setOpen("members")}>
            <Users size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
            {t("members.title")}
            <span className="ml-auto tabular-nums text-ink-3">{bundle.members.length}</span>
          </button>
          {canEdit && (
            <button type="button" role="menuitem" className="menu-item" data-testid="bundle-info-edit" onClick={() => setOpen("edit")}>
              <Pencil size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
              {t("bundles.edit")}
            </button>
          )}
        </Menu>
      )}
      {/* 창은 body로 - 상단 막대(.tb) 안에 그리면 막대의 글 색 · 단추 색을 물려받는다(라이트에서 흰 글) */}
      {open === "edit" && createPortal(<BundleEditModal bundle={bundle} canEdit={bundle.my_role === "owner"} onClose={() => setOpen(null)} />, document.body)}
      {open === "members" && createPortal(<MembersModal bundle={bundle} onClose={() => setOpen(null)} />, document.body)}
    </>
  );
}
