// 원본 보기 구석의 머리말 · 꼬리말 아이콘(사용자 요청 2026-12-30) - 이어 보기에서는 머리말이 문서 처음에, 꼬리말이 끝에 한 번만 있어
// 그것이 화면에 없을 때만 뜨고, 올리거나 초점을 주면 지금 보는 구역의 것을 원본 모양 그대로 보인다. 언제 뜨는지는 lib/use-original-follow.ts readSpot.
// 그리는 사본은 원본의 숨긴 칸에서 읽는다(original-flow.ts listBands) - 다시 받거나 그리지 않는다.
"use client";

import { PanelTop } from "lucide-react";
import { useCallback, useState, type RefObject } from "react";

import { buildBandPaper, listBands } from "@/components/original/original-flow";
import { openOriginalRoot } from "@/components/original/original-render";
import { TAB_EVERY_ATTR, fitTabs } from "@/components/original/original-tabs";
import { useI18n } from "@/lib/i18n";
import type { BandSlot } from "@/lib/original-flow-model";
import { readRoot } from "@/lib/original-target";

const SLOT_LABEL = {
  firstHeader: "original.bands.firstHeader",
  header: "original.bands.header",
  evenHeader: "original.bands.evenHeader",
  footer: "original.bands.footer",
  evenFooter: "original.bands.evenFooter",
  firstFooter: "original.bands.firstFooter",
} as const satisfies Record<BandSlot, string>;

/** 머리말 하나 - 제 그림자 뿌리에 그린다(올린 문서의 스타일이 앱에 닿지 않게). 칸보다 넓으면 폭에 맞춘다 */
function BandPaper({ source, root, page, total }: { source: HTMLElement; root: ShadowRoot; page: number; total: number }) {
  const draw = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === null) return;
      const body = buildBandPaper(source, page, total);
      const every = root.querySelector(`[${TAB_EVERY_ATTR}]`)?.getAttribute(TAB_EVERY_ATTR);
      if (every) body.setAttribute(TAB_EVERY_ATTR, every);
      openOriginalRoot(node, { styles: root.firstElementChild?.cloneNode(true) as HTMLElement, body });
      const paper = body.querySelector<HTMLElement>("section");
      if (paper !== null) {
        // 자리에 매인 그림(로고)은 줄 높이에 들지 않는다 - 그 아래 끝까지 종이를 늘린다
        const top = paper.getBoundingClientRect().top;
        const ends = [...paper.querySelectorAll("img, svg, canvas, table")].map((el) => el.getBoundingClientRect().bottom - top);
        paper.style.minHeight = `${Math.max(0, ...ends)}px`;
        paper.style.zoom = String(Math.min(1, node.clientWidth / (Number(source.dataset.width) || node.clientWidth)));
      }
      fitTabs(body);
    },
    [source, root, page, total],
  );
  return <div ref={draw} className="ov-bands-paper" />;
}

/** 판 위에서 상자까지(단추 높이)와 아래 여백(px) - 상자가 판 밖으로 잘리지 않게 뺀다 */
const BOX_TOP_PX = 44;

interface OriginalBandsProps {
  host: RefObject<HTMLElement | null>;
  /** 지금 보는 구역의 머리말 · 꼬리말 차례(OriginalSpot.bands) - 비면 아이콘이 없다 */
  bands: string;
  page: number;
  /** 전체 쪽 수 - 0이면 쪽 번호 자리에 파일에 저장된 글 */
  total: number;
  testId: string;
}

export function OriginalBands({ host, bands, page, total, testId }: OriginalBandsProps) {
  const { t } = useI18n();
  // 연 때의 그림 - 열 때 원본에서 읽는다(그리는 동안 ref를 읽지 않게)
  const [shown, setShown] = useState<{ root: ShadowRoot; room: number } | null>(null);
  if (bands === "") {
    // 연 채로 머리말이 보이면 단추째 사라져 닫힘이 오지 않는다 - 다음에 뜰 때 저절로 열려 있지 않게
    if (shown !== null) setShown(null);
    return null;
  }
  const open = () => {
    const root = host.current === null ? null : readRoot(host.current);
    if (root instanceof ShadowRoot && host.current !== null) setShown({ root, room: (host.current.parentElement?.clientHeight ?? 0) - BOX_TOP_PX });
  };
  const close = () => setShown(null);
  return (
    <div className="ov-bands">
      <div className="ov-bands-hold" onPointerEnter={open} onPointerLeave={close} onFocus={open} onBlur={close}>
        <button type="button" className="ov-bands-btn" aria-label={t("original.bands")} aria-expanded={shown !== null} data-testid={`${testId}-bands`}>
          <PanelTop size={15} strokeWidth={1.5} aria-hidden />
        </button>
        {shown !== null && (
          <div className="ov-bands-box" style={{ maxHeight: `min(420px, ${Math.max(shown.room, 80)}px)` }} data-testid={`${testId}-bands-box`}>
            {listBands(shown.root, bands, page).map(({ slot, source, page: own }) => (
              <div key={`${slot}/${bands}/${own}`} data-slot={slot}>
                <p className="ov-bands-name">{t(SLOT_LABEL[slot])}</p>
                <BandPaper source={source} root={shown.root} page={own} total={total} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
