// Bundle 하나를 다루는 메뉴 항목 셋(Edit bundle · Reset bundle · Delete bundle)과 그 창 - 상단 막대의 제목 메뉴(bundle-bar.tsx)와 Bundle 목록의 ⋯(bundle-row-menu.tsx)이 함께 쓴다.
// 고치기는 owner만(구성원이 아닌 bundle.admin은 서버가 403), 초기화 · 삭제는 서버가 보낸 can_delete.
"use client";

import { Eraser, Pencil, Trash2 } from "lucide-react";

import { BundleDeleteModal } from "@/components/bundles/bundle-delete-modal";
import { BundleEditModal } from "@/components/bundles/bundle-edit-modal";
import { BundleResetModal } from "@/components/bundles/bundle-reset-modal";
import type { Bundle, BundleListItem } from "@/lib/api-bundles";
import { useI18n } from "@/lib/i18n";

export type BundleAction = "edit" | "reset" | "delete";

export function canEditBundle(bundle: BundleListItem): boolean {
  return bundle.my_role === "owner";
}

interface BundleMenuItemsProps {
  bundle: BundleListItem;
  /** 항목의 testid 머리 - `<testId>-edit` · `-reset` · `-delete` */
  testId: string;
  /** 위에 다른 항목이 있다 - 첫 항목 앞에도 줄을 긋는다 */
  hasItemsAbove?: boolean;
  onPick: (action: BundleAction) => void;
}

export function BundleMenuItems({ bundle, testId, hasItemsAbove = false, onPick }: BundleMenuItemsProps) {
  const { t } = useI18n();
  const canEdit = canEditBundle(bundle);
  return (
    <>
      {canEdit && (
        <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-edit`} onClick={() => onPick("edit")}>
          <Pencil size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
          {t("bundles.edit")}
        </button>
      )}
      {bundle.can_delete && (
        <>
          {(canEdit || hasItemsAbove) && <div className="menu-sep" role="separator" />}
          <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-reset`} onClick={() => onPick("reset")}>
            <Eraser size={15} strokeWidth={1.5} className="text-ink-3" aria-hidden />
            {t("bundles.reset.open")}
          </button>
          <div className="menu-sep" role="separator" />
          <button type="button" role="menuitem" className="menu-item danger" data-testid={`${testId}-delete`} onClick={() => onPick("delete")}>
            <Trash2 size={15} strokeWidth={1.5} aria-hidden />
            {t("bundles.delete.open")}
          </button>
        </>
      )}
    </>
  );
}

interface BundleActionWindowProps {
  action: BundleAction;
  bundle: Bundle;
  onClose: () => void;
  /** 지운 뒤 - 없으면 Bundle 목록으로 간다 */
  onDeleted?: () => void;
}

export function BundleActionWindow({ action, bundle, onClose, onDeleted }: BundleActionWindowProps) {
  if (action === "edit") return <BundleEditModal bundle={bundle} onClose={onClose} />;
  if (action === "reset") return <BundleResetModal bundle={bundle} onClose={onClose} />;
  return <BundleDeleteModal bundle={bundle} onClose={onClose} onDeleted={onDeleted} />;
}
