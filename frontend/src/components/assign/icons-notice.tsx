// 배정 화면 위쪽 알림(N6-R5) - 이름 없는 아이콘 종류가 있으면 몇 종인지와 판을 여는 단추. 0이면 없다. 막지 않는다.
// 수는 서버가 센 값(`GET /bundles/{id}/icons`의 unnamed)이다 - 화면이 다시 세지 않는다.
"use client";

import { Shapes } from "lucide-react";

import { useI18n } from "@/lib/i18n";

export function IconsNotice({ count, onOpen }: { count: number; onOpen: () => void }) {
  const { t } = useI18n();
  if (count <= 0) return null;
  return (
    <span className="pill quiet" role="status" data-testid="assign-icons-notice" data-count={count}>
      <Shapes size={12} strokeWidth={1.5} aria-hidden />
      {t("assign.iconsUnnamed", { n: count })}
      <button type="button" className="ml-1 underline" data-testid="assign-icons-notice-open" onClick={onOpen}>
        {t("assign.iconsOpen")}
      </button>
    </span>
  );
}
