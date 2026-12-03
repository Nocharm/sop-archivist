// 배정 화면 위쪽 알림(N7-R4) - 공장을 정하지 않은 As-is 문서가 있으면 몇 개인지와 Documents로 가는 단추. 막지 않는다.
// 수는 서버가 센 값(`axis_undecided_asis`)이다 - 화면이 다시 세지 않는다.
"use client";

import { TriangleAlert } from "lucide-react";

import { useI18n } from "@/lib/i18n";

export function AxisNotice({ count, onOpen }: { count: number; onOpen: () => void }) {
  const { t } = useI18n();
  if (count <= 0) return null;
  return (
    <span className="pill warn" role="status" data-testid="assign-axis-notice" data-count={count}>
      <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
      {t("assign.axisUndecided", { n: count })}
      <button type="button" className="ml-1 underline" data-testid="assign-axis-notice-open" onClick={onOpen}>
        {t("assign.axisUndecidedOpen")}
      </button>
    </span>
  );
}
