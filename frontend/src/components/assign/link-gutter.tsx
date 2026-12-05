// 두 Tree 사이의 선 띠(배치 B의 38px · 좁은 모드 26px 칸) - 커서 묶음 → 보낸 곳 실선 · → 추천 옅은 점선, 마우스를 올린 묶음 → 그 곳 회색 점선(D13).
// 두 끝이 화면 안일 때만 긋고, 화면 밖으로 간 To-be 끝은 위 · 아래에 ↑ n · ↓ n(누르면 To-be Tree가 그쪽으로 굴러감). SVG 하나 - 재고 쓰는 일은
// lib/use-link-lines.ts, 무엇을 잇는지는 lib/link-lines.ts. 설계: docs/design/2026-12-05-v2-ui-base.html 3-0 "긴 To-be 문서".
"use client";

import { useRef, useState } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { LinkEnd, TobeLinkView } from "@/lib/link-lines";
import { scrollTobeTo, useFollowScroll, useHoverGroup, useLinkLines } from "@/lib/use-link-lines";

interface LinkGutterProps {
  view: TobeLinkView;
  /** 마우스를 올린 묶음의 선(회색 점선) - lib/link-lines.ts listHoverEnds */
  readHoverEnds: (groupId: number | null) => LinkEnd[];
  /** 사람이 가리킨 추천 섹션(D20) - 그 굴림이 따라 굴리기보다 먼저다 */
  humanPointedId?: number | null;
}

export function LinkGutter({ view, readHoverEnds, humanPointedId = null }: LinkGutterProps) {
  const { t } = useI18n();
  const [gutter, setGutter] = useState<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const hovered = useHoverGroup(gutter);
  const hoverEnds = readHoverEnds(hovered);
  const ends = hoverEnds.length === 0 ? view.ends : [...view.ends, ...hoverEnds];
  const badges = useLinkLines(gutter, svgRef, ends);
  useFollowScroll(gutter, view.cursorGroupId, view.follow, humanPointedId);

  return (
    <div ref={setGutter} className="asg-gut" data-testid="assign-links">
      <svg ref={svgRef} className="asg-links" aria-hidden />
      {badges.up > 0 && (
        <span className="asg-gmore" style={{ top: badges.upY }}>
          <Tooltip label={t("assign.links.moreAbove", { n: badges.up })}>
            <button type="button" aria-label={t("assign.links.moreAbove", { n: badges.up })} data-testid="assign-links-up" data-count={badges.up} onClick={() => scrollTobeTo(gutter, badges.upKey, "jump")}>
              ↑ {badges.up}
            </button>
          </Tooltip>
        </span>
      )}
      {badges.down > 0 && (
        <span className="asg-gmore" style={{ top: badges.downY }}>
          <Tooltip label={t("assign.links.moreBelow", { n: badges.down })}>
            <button type="button" aria-label={t("assign.links.moreBelow", { n: badges.down })} data-testid="assign-links-down" data-count={badges.down} onClick={() => scrollTobeTo(gutter, badges.downKey, "jump")}>
              ↓ {badges.down}
            </button>
          </Tooltip>
        </span>
      )}
    </div>
  );
}
