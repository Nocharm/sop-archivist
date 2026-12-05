// 호버로 짚은 곳이 판 밖으로 간 수 - 판 위 · 아래 가장자리에 "↑ n more above · ↓ n more below"(시안 3-8: 칠만 하고 굴리지 않는다, 그래서 누를 것이 아니다).
// 판(위치를 가진 부모) 안에 두면 그 안의 굴리는 칸(scroller)에서 짚힌 줄을 잰다 - 재기는 lib/use-hover-links.ts useHoverEdge.
"use client";

import { useState } from "react";

import { useI18n } from "@/lib/i18n";
import { useHoverEdge } from "@/lib/use-hover-links";

interface HoverEdgeProps {
  /** 판 안의 굴리는 칸 선택자 */
  scroller: string;
  /** 이 판에서 짚힌 것 - 바뀌면 다시 잰다, 비면 표시가 없다 */
  links: ReadonlySet<unknown>;
  /** 칠할 줄의 수 - 그려진 줄보다 많으면 아직 붙이지 않은 아래 구간이다(긴 목록) */
  expected?: number;
  /** 바닥 시트가 덮는 높이를 띠에서 뺀다(두 Tree) */
  withSheet?: boolean;
  testId: string;
}

export function HoverEdge({ scroller, links, expected, withSheet = false, testId }: HoverEdgeProps) {
  const { t } = useI18n();
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const edge = useHoverEdge(anchor, scroller, links, expected, withSheet);
  return (
    <span ref={setAnchor} className="hv-edge">
      {edge.up > 0 && (
        <span className="hv-more" data-side="up" style={{ top: edge.top }} data-testid={`${testId}-up`} data-count={edge.up}>
          {t("assign.hover.moreAbove", { n: edge.up })}
        </span>
      )}
      {edge.down > 0 && (
        <span className="hv-more" data-side="down" style={{ bottom: edge.bottom }} data-testid={`${testId}-down`} data-count={edge.down}>
          {t("assign.hover.moreBelow", { n: edge.down })}
        </span>
      )}
    </span>
  );
}
