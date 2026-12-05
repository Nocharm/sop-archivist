// 배정 화면 위쪽 알림(N6-R5) - 이름 없는 아이콘 종류가 있으면 몇 종인지. 누르면 판이 열린다. 0이면 없다. 막지 않는다.
// 수는 서버가 센 값(`GET /bundles/{id}/icons`의 unnamed)이다 - 화면이 다시 세지 않는다.
// 띠가 한 줄에 들게 짧은 글("4 icons")만 보이고 풀이는 올리면 뜬다(D1 · D15 - 좁은 띠에서는 아이콘과 수만). 알림 전체가 단추다(styles/assign.css .asg-notice).
"use client";

import { Shapes } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";

export function IconsNotice({ count, onOpen }: { count: number; onOpen: () => void }) {
  const { t } = useI18n();
  if (count <= 0) return null;
  return (
    <Tooltip label={`${t("assign.iconsUnnamed", { n: count })} · ${t("assign.iconsOpen")}`}>
      <span className="pill quiet asg-notice" role="status" aria-label={t("assign.iconsUnnamed", { n: count })} data-testid="assign-icons-notice" data-count={count}>
        <Shapes size={12} strokeWidth={1.5} aria-hidden />
        <span className="asg-strip-label" aria-hidden>
          {t("assign.iconsUnnamedShort", { n: count })}
        </span>
        <b className="asg-strip-count tabular-nums" aria-hidden>
          {count}
        </b>
        <button type="button" data-testid="assign-icons-notice-open" onClick={onOpen}>
          {t("assign.iconsOpen")}
        </button>
      </span>
    </Tooltip>
  );
}
