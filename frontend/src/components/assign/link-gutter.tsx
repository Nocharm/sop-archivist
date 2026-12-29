// 두 Tree 사이의 선 띠(배치 B의 38px · 좁은 모드 26px 칸) - 커서 문단 → 저장된 곳 실선 · → Enter를 누르면 보낼 곳 흐르는 점선(사용자 요청 2026-12-06) · → 추천 옅은 점선,
// 마우스를 올린 문단 → 그 곳 회색 점선(D13 · P2).
// 문단 안 줄 하나만 따로 보낸 To-be 문단의 선은 그 줄에서 나간다(P8 - 내용을 접으면 문단 줄에서, lib/link-lines.ts listSentOrigins). 하위 항목에 닿는 선은 다른 톤(P5), ↑ · ↓도 그쪽에 보낸 곳이 있으면 진하고 추천만이면 낮은 톤(lib/link-lines.ts readLinkTone · readAnchorDepth).
// 마우스를 올린 문단은 호버 연결(lib/use-hover-links.ts)이 정한 것 하나를 받는다 - 짚기와 회색 점선이 한 길이다.
// To-be가 찾기로 걸러 보이는 동안은 찾기에 걸린 문단으로 가는 선만 긋는다(사용자 요청 2026-12-06 - 걸리지 않은 문단의 선이 "⋯ n hidden"으로 가면 인식을 방해한다).
// As-is를 여럿 골랐거나 To-be만 골랐으면 짝마다 긋고 화면 밖 끝은 칩 대신 점 셋으로 끝난다(펼친 보기, 사용자 결정 2026-12-29 - lib/link-spread.ts). 문단 하나를 골랐으면:
// 두 끝이 화면 안일 때만 긋고, 화면 밖으로 간 To-be 끝은 ↑ n · ↓ n(누르면 To-be Tree가 그쪽으로 굴러감) - 선이 나가는 As-is 줄 바로 위 · 아래에 뜬다(사용자 요청 2026-12-06, lib/link-lines.ts placeLinkChips). SVG 하나 - 재고 쓰는 일은
// lib/use-link-lines.ts, 무엇을 잇는지는 lib/link-lines.ts. 설계: docs/design/2026-12-05-v2-ui-base.html 3-0 "긴 To-be 문서".
"use client";

import { useCallback, useRef, useState } from "react";

import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { LinkEnd, TobeLinkView } from "@/lib/link-lines";
import type { LinkTail } from "@/lib/link-spread";
import { jumpTreeTo, useFollowScroll, useLinkLines } from "@/lib/use-link-lines";

interface LinkGutterProps {
  view: TobeLinkView;
  /** 마우스를 올린 문단의 선(회색 점선) - lib/link-lines.ts listHoverEnds */
  readHoverEnds: (paragraphId: number | null) => LinkEnd[];
  /** 0.12초 머문 As-is 문단(호버 연결의 hoverParagraphId) - 그 문단의 회색 점선 */
  hoverParagraphId?: number | null;
  /** To-be가 찾기로 걸러 보이는 동안 찾기에 걸린 To-be 문단 - 그 문단으로 가는 선만 긋는다(사용자 요청 2026-12-06, lib/link-lines.ts planLinkPaint). 아니면 null */
  found?: ReadonlySet<number> | null;
  /** 선 띠의 빈 곳(단추 밖)을 눌렀다 - 고름을 푼다(사용자 요청 2026-12-10) */
  onBlankClick?: () => void;
  /** ↑ · ↓가 아직 붙이지 않은 To-be 줄로 간다 - 그 줄(열쇠 getAnchorKey)까지 To-be Tree가 그리게 한다(paragraph-tree revealKey) */
  onRevealRow: (key: string) => void;
  /** 같은 일을 As-is Tree에 - To-be에서 나온 꼬리를 누를 때 */
  onRevealAsisRow: (key: string) => void;
}

export function LinkGutter({ view, readHoverEnds, hoverParagraphId = null, found = null, onBlankClick, onRevealRow, onRevealAsisRow }: LinkGutterProps) {
  const { t } = useI18n();
  const [gutter, setGutter] = useState<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const hoverEnds = readHoverEnds(hoverParagraphId);
  const ends = hoverEnds.length === 0 ? view.ends : [...view.ends, ...hoverEnds];
  const readTailTip = useCallback((tail: LinkTail) => t(tail.dir === "up" ? "assign.links.moreAbove" : "assign.links.moreBelow", { n: tail.n }), [t]);
  const badges = useLinkLines(gutter, svgRef, ends, found, view.isSpread === true, readTailTip);
  const tip = useDelegatedTip();
  useFollowScroll(gutter, view.cursorParagraphId, view.follow);

  return (
    <div
      ref={setGutter}
      className="asg-gut"
      data-testid="assign-links"
      onClick={(event) => {
        const target = event.target instanceof Element ? event.target : null;
        const tail = target?.closest<SVGElement>("[data-go-key]");
        if (tail) return tail.dataset.goSide === "asis" ? jumpTreeTo(gutter, "asis", tail.dataset.goKey ?? null, onRevealAsisRow) : jumpTreeTo(gutter, "tobe", tail.dataset.goKey ?? null, onRevealRow);
        if (target === null || target.closest("button") === null) onBlankClick?.();
      }}
      {...tip.handlers}
    >
      {tip.node}
      <svg ref={svgRef} className="asg-links" aria-hidden />
      {badges.up > 0 && (
        <span className="asg-gmore" style={{ top: badges.upY }} data-tone={badges.upTone ?? undefined}>
          <Tooltip label={t("assign.links.moreAbove", { n: badges.up })}>
            <button type="button" aria-label={t("assign.links.moreAbove", { n: badges.up })} data-testid="assign-links-up" data-count={badges.up} data-tone={badges.upTone ?? undefined} onClick={() => jumpTreeTo(gutter, "tobe", badges.upKey, onRevealRow)}>
              ↑ {badges.up}
            </button>
          </Tooltip>
        </span>
      )}
      {badges.down > 0 && (
        <span className="asg-gmore" style={{ top: badges.downY }} data-tone={badges.downTone ?? undefined}>
          <Tooltip label={t("assign.links.moreBelow", { n: badges.down })}>
            <button type="button" aria-label={t("assign.links.moreBelow", { n: badges.down })} data-testid="assign-links-down" data-count={badges.down} data-tone={badges.downTone ?? undefined} onClick={() => jumpTreeTo(gutter, "tobe", badges.downKey, onRevealRow)}>
              ↓ {badges.down}
            </button>
          </Tooltip>
        </span>
      )}
    </div>
  );
}
