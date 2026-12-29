// 상단 막대의 묶음 자리(사용자 결정 2026-12-11 Q2 - 옛 묶음 머리 줄을 세 단계 모두 여기로) - 제목 단추와 출력 언어 꼬리표.
// 제목을 누르면 메뉴 하나: 코드 · 출력 언어 · 내 역할 · 전체 제목 · 메모 아래 Members · Edit bundle(owner) · Reset mappings · Delete bundle(둘은 서버 can_delete). 네 창도 여기서 연다(사용자 결정 2026-12-15 —
// 막대의 연필 아이콘을 걷고 지우기를 편집 창 밖으로). 막대의 Members(수) 단추는 오른쪽 무리 앞 bundle-members-button.tsx. 화면 본문 위에 줄을 두지 않아 Assign의 높이를 지킨다.
"use client";

import { ChevronDown, Eraser, Pencil, Trash2, Users } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import { BundleDeleteModal } from "@/components/bundles/bundle-delete-modal";
import { BundleEditModal } from "@/components/bundles/bundle-edit-modal";
import { BundleResetModal } from "@/components/bundles/bundle-reset-modal";
import { MembersModal } from "@/components/bundles/members-modal";
import { RoleTag } from "@/components/status";
import { Menu } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import type { Bundle } from "@/lib/api-bundles";
import { getBundleLabel } from "@/lib/bundle-label";
import { useI18n } from "@/lib/i18n";

type OpenPanel = "info" | "edit" | "members" | "reset" | "delete" | null;

export function BundleBar({ bundle }: { bundle: Bundle }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<OpenPanel>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  // 고치기는 owner만(구성원이 아닌 bundle.admin은 서버가 403) - 지우기는 서버가 보낸 can_delete(owner · bundle.admin)
  const canEdit = bundle.my_role === "owner";
  return (
    <>
      <button
        ref={titleRef}
        type="button"
        className="tb-bundle"
        aria-haspopup="menu"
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
          {bundle.can_delete && (
            <>
              <div className="menu-sep" role="separator" />
              <button type="button" role="menuitem" className="menu-item" data-testid="bundle-info-reset" onClick={() => setOpen("reset")}>
                <Eraser size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
                {t("bundles.reset.open")}
              </button>
              <div className="menu-sep" role="separator" />
              <button type="button" role="menuitem" className="menu-item danger" data-testid="bundle-info-delete" onClick={() => setOpen("delete")}>
                <Trash2 size={15} strokeWidth={1.5} aria-hidden />
                {t("bundles.delete.open")}
              </button>
            </>
          )}
        </Menu>
      )}
      {/* 창은 body로 - 상단 막대(.tb) 안에 그리면 막대의 글 색 · 단추 색을 물려받는다(라이트에서 흰 글) */}
      {open === "edit" && createPortal(<BundleEditModal bundle={bundle} onClose={() => setOpen(null)} />, document.body)}
      {open === "members" && createPortal(<MembersModal bundle={bundle} onClose={() => setOpen(null)} />, document.body)}
      {open === "reset" && createPortal(<BundleResetModal bundle={bundle} onClose={() => setOpen(null)} />, document.body)}
      {open === "delete" && createPortal(<BundleDeleteModal bundle={bundle} onClose={() => setOpen(null)} />, document.body)}
    </>
  );
}
