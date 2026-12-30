// As-is 용지 → To-be 용지 그림 - 받은 곳 보기(received-panel.tsx)와 카드 옆 그림(추천 · 보낸 곳, 사용자 결정 2026-12-30)이 함께 그린다. 용지의 자리 · 선은 lib/received-model.ts가 셈한다.
// 용지 속 문단을 누르면 그 Tree가 그 자리로 간다(고름은 그대로), 올리면 호버 연결이 짚는다. 툴팁은 부르는 쪽의 것(useDelegatedTip) 하나를 쓴다.
"use client";

import { useCallback, useState, type CSSProperties } from "react";

import { useI18n } from "@/lib/i18n";
import { PICTURE_PX, SHEET_PX, type DocSheet, type PicturePlan, type SheetPlan } from "@/lib/received-model";

const SIZES = Object.fromEntries(Object.entries(SHEET_PX).map(([name, px]) => [`--rcv-${name}`, `${px}px`])) as CSSProperties;
/** 카드 옆 그림의 두 기둥 사이(px) - 좁은 칸이라 받은 곳 보기보다 좁다 */
const PICTURE_LANE = 28;

export type ShowParagraph = (side: "asis" | "tobe", paragraphId: number) => void;

interface SheetsProps {
  plan: SheetPlan;
  /** 두 기둥 사이(px) - 선이 지나는 폭 */
  lane: number;
  /** data-testid의 앞머리 - 한 화면에 그림이 둘일 수 있다 */
  testId: string;
  onShow: ShowParagraph;
  /** 선의 꼴 - draft는 아직 보내지 않은 짝(점선), saved는 모두 보낸 짝(실선). 없으면 받은 곳 보기의 꼴(고른 것만 실선) */
  line?: "draft" | "saved";
  /** 추천 번호 - 있으면 "함께" 표시 대신 번호를 단다 */
  numbers?: ReadonlyMap<number, string>;
  /** As-is 기둥을 내린 만큼(px) - 선도 그 자리에서 긋는다 */
  shift?: number;
}

export function DocSheets({ plan, lane, testId, onShow, line, numbers, shift = 0 }: SheetsProps) {
  const { t } = useI18n();
  const renderSheet = (sheet: DocSheet) => (
    <article key={sheet.key} className="asg-rcv-sheet" data-tone={sheet.tone} data-testid={`${testId}-${sheet.key}`} style={{ top: sheet.top, height: sheet.height }}>
      <header className="asg-rcv-head">
        <b className="asg-ellipsis">{sheet.docNo || sheet.title}</b>
        {sheet.docNo !== "" && <span className="asg-ellipsis">{sheet.title}</span>}
      </header>
      <div className="asg-rcv-rows">
        {sheet.rows.map((row, at) =>
          row.kind === "mark" ? (
            <button key={row.id} type="button" className="asg-rcv-mark" data-also={row.isAlso ? "" : undefined} data-hv={line === "draft" && sheet.side === "asis" ? undefined : `${sheet.side === "asis" ? "g" : "n"}:${row.id}`} data-testid={`${testId}-mark-${row.id}`} onClick={() => onShow(sheet.side, row.id)}>
              {numbers?.has(row.id) && <kbd>{numbers.get(row.id)}</kbd>}
              {row.label !== "" && <code>{row.label}</code>}
              <span className="asg-ellipsis" data-tip={row.title} data-tip-clip="">{row.title}</span>
              {row.isAlso && numbers === undefined && <em>{t("assign.received.alsoTag")}</em>}
            </button>
          ) : (
            <i key={`bar-${at}`} className="asg-rcv-bar" data-top={row.level === 1 ? "" : undefined} style={{ marginLeft: (row.level - 1) * 8, width: `${row.width}%` }} aria-hidden />
          ),
        )}
      </div>
      <footer className="asg-rcv-foot" data-testid={`${testId}-${sheet.key}-place`}>
        {sheet.at.join(" · ")} / {sheet.total}
      </footer>
    </article>
  );
  const middle = lane / 2;
  return (
    <div className="asg-rcv" data-hv-pane="send" style={{ ...SIZES, height: plan.height, gridTemplateColumns: `minmax(0, 1fr) ${lane}px minmax(0, 1fr)` }}>
      <div className="asg-rcv-col" style={shift === 0 ? undefined : { transform: `translateY(${shift}px)` }}>
        <h4>{t("documents.side.asis")}</h4>
        {plan.asis.map(renderSheet)}
      </div>
      <svg className="asg-rcv-lane" width={lane} height={plan.height} aria-hidden data-line={line} data-testid={`${testId}-links`}>
        {plan.links.map((link) => {
          const y1 = link.y1 + shift;
          return (
            <g key={link.key} data-main={link.isMain ? "" : undefined}>
              <path d={`M0,${y1} C${middle},${y1} ${middle},${link.y2} ${lane},${link.y2}`} />
              <circle cx={0} cy={y1} r={3} />
              <circle cx={lane} cy={link.y2} r={3} />
            </g>
          );
        })}
      </svg>
      <div className="asg-rcv-col">
        <h4>{t("documents.side.tobe")}</h4>
        {plan.tobe.map(renderSheet)}
        {plan.alsoTop !== null && <h4 style={{ top: plan.alsoTop }}>{t("assign.received.also")}</h4>}
        {plan.also.map(renderSheet)}
      </div>
    </div>
  );
}

interface DocPictureProps {
  plan: PicturePlan;
  testId: string;
  onShow: ShowParagraph;
  line: "draft" | "saved";
  numbers?: ReadonlyMap<number, string>;
}

/** 카드 옆 그림 한 장 - 짚은 자리가 바뀌면 부르는 쪽이 key를 바꿔 굴림 자리를 새로 잡는다 */
export function DocPicture({ plan, testId, onShow, line, numbers }: DocPictureProps) {
  const { t } = useI18n();
  const [scrolled, setScrolled] = useState(plan.scrollTop);
  const { scrollTop } = plan;
  const startAt = useCallback((el: HTMLDivElement | null) => {
    if (el !== null) el.scrollTop = scrollTop;
  }, [scrollTop]);
  return (
    <div ref={startAt} className="asg-pic" role="group" aria-label={t("assign.picture.label")} data-testid={testId} style={{ maxHeight: PICTURE_PX.view, padding: PICTURE_PX.pad - 1 }} onScroll={(event) => setScrolled(event.currentTarget.scrollTop)}>
      <DocSheets plan={plan} lane={PICTURE_LANE} testId={testId} onShow={onShow} line={line} numbers={numbers} shift={Math.max(0, Math.min(scrolled, plan.room))} />
    </div>
  );
}
