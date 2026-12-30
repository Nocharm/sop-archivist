// Bundle 목록의 ⋯(사용자 결정 2026-12-30) - 카드와 표의 Bundle마다 수정 · 초기화 · 삭제를 들어가지 않고 연다. 할 수 있는 것이 없으면 그리지 않는다.
// 창은 목록 항목이 아니라 새로 받은 Bundle(revision · 지워질 수)로 연다 - 목록은 연 지 오래됐을 수 있다.
"use client";

import { MoreHorizontal } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import { BundleActionWindow, BundleMenuItems, canEditBundle, type BundleAction } from "@/components/bundles/bundle-menu-items";
import { Menu } from "@/components/ui/menu";
import { showToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { getBundle, type BundleListItem } from "@/lib/api-bundles";
import { humanizeApiError } from "@/lib/api-errors";
import { putBundle, useBundle } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";

export function hasBundleMenu(bundle: BundleListItem): boolean {
  return canEditBundle(bundle) || bundle.can_delete;
}

/** onChanged - 창을 닫을 때마다(고쳤든 아니든) 목록을 다시 읽는다 */
export function BundleRowMenu({ bundle, onChanged }: { bundle: BundleListItem; onChanged: () => void }) {
  const { t } = useI18n();
  const [isOpen, setOpen] = useState(false);
  const [action, setAction] = useState<BundleAction | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  if (!hasBundleMenu(bundle)) return null;
  const testId = `bundles-menu-${bundle.id}`;

  async function handlePick(next: BundleAction) {
    setOpen(false);
    try {
      putBundle(await getBundle(bundle.id));
      setAction(next);
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
      onChanged();
    }
  }

  function handleClose() {
    setAction(null);
    onChanged();
  }

  return (
    // 메뉴 · 창의 누름이 카드(줄)까지 올라가면 Bundle이 열린다 - portal도 React에서는 이 안이다
    <span className="inline-flex flex-none" onClick={(event) => event.stopPropagation()}>
      <Tooltip label={t("bundles.menu")}>
        <button
          ref={buttonRef}
          type="button"
          className="btn ghost icon bundle-more"
          aria-label={t("bundles.menuOf", { title: bundle.title })}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          data-testid={testId}
          onClick={() => setOpen((open) => !open)}
        >
          <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden />
        </button>
      </Tooltip>
      {isOpen && (
        <Menu anchorRef={buttonRef} onClose={() => setOpen(false)} align="end" testId={`${testId}-list`} label={t("bundles.menu")}>
          <BundleMenuItems bundle={bundle} testId={testId} onPick={(next) => void handlePick(next)} />
        </Menu>
      )}
      {/* 창은 body로 - 표 칸 안에 그리면 칸의 오른쪽 정렬 · 줄바꿈 금지를 물려받아 글과 입력 칸이 창 밖으로 밀린다 */}
      {action !== null && createPortal(<RowWindow bundleId={bundle.id} action={action} onClose={handleClose} />, document.body)}
    </span>
  );
}

function RowWindow({ bundleId, action, onClose }: { bundleId: number; action: BundleAction; onClose: () => void }) {
  const { bundle } = useBundle(bundleId); // 거절(409)되면 창이 다시 읽어 캐시에 넣는다 - 그 값을 따라간다
  return bundle === null ? null : <BundleActionWindow action={action} bundle={bundle} onClose={onClose} onDeleted={onClose} />;
}
