// 배정 화면 위쪽 알림(N7-R4) - 공장을 정하지 않은 As-is 문서가 있으면 몇 개인지와 Documents로 가는 단추. 막지 않는다.
// 흐린 ⓘ 안내일 뿐이다(Plant는 꼭 채울 칸이 아니다 - D27). 수는 서버가 센 값(`axis_undecided_asis`)이다 - 화면이 다시 세지 않는다.
// 좁은 띠에서는 아이콘과 수만 남고 알림 전체가 단추가 된다(styles/assign.css .asg-notice) - 올리면 글이 뜬다.
"use client";

import { Info } from "lucide-react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";

export function AxisNotice({ count, onOpen }: { count: number; onOpen: () => void }) {
  const { t } = useI18n();
  if (count <= 0) return null;
  return (
    <Tooltip whenClipped label={t("assign.axisUndecided", { n: count })}>
      <span className="asg-notice inline-flex items-center gap-1 text-xs text-ink-3" role="status" data-testid="assign-axis-notice" data-count={count}>
        <Info size={12} strokeWidth={1.5} aria-hidden />
        <span className="asg-strip-label" data-clip>
          {t("assign.axisUndecided", { n: count })}
        </span>
        <b className="asg-strip-count tabular-nums" aria-hidden>
          {count}
        </b>
        <button type="button" className="ml-1 underline" data-testid="assign-axis-notice-open" onClick={onOpen}>
          {t("assign.axisUndecidedOpen")}
        </button>
      </span>
    </Tooltip>
  );
}
