// 상단 막대 오른쪽 무리 앞의 Members(수) 단추 - 묶음 자리(bundle-bar.tsx)는 제목 · 언어만 두고, 구성원은 막대 오른쪽에 둔다(사용자 결정 2026-12-15 Q1 B "구성원은 우측 정렬로").
// 창은 제 상태로 연다 - 제목 메뉴의 Members도 같은 창(MembersModal)을 따로 연다. 좁은 창(1280 아래)에서는 그리지 않고 제목 메뉴에서만 연다.
"use client";

import { Users } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { MembersModal } from "@/components/bundles/members-modal";
import { Tooltip } from "@/components/ui/tooltip";
import type { Bundle } from "@/lib/api-bundles";
import { useI18n } from "@/lib/i18n";

export function BundleMembersButton({ bundle }: { bundle: Bundle }) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const label = `${t("members.title")} ${bundle.members.length}`;
  return (
    <>
      <Tooltip whenClipped label={label}>
        <button type="button" className="btn ghost tb-members" aria-label={label} data-testid="bundle-members" onClick={() => setIsOpen(true)}>
          <Users size={15} strokeWidth={1.5} aria-hidden />
          <span className="tb-members-label" data-clip>
            {t("members.title")}
          </span>
          <span className="tabular-nums">{bundle.members.length}</span>
        </button>
      </Tooltip>
      {/* 창은 body로 - 상단 막대(.tb) 안에 그리면 막대의 글 색 · 단추 색을 물려받는다 */}
      {isOpen && createPortal(<MembersModal bundle={bundle} onClose={() => setIsOpen(false)} />, document.body)}
    </>
  );
}
