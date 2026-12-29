// Send 탭 - As-is 없이 To-be만 골랐을 때(사용자 결정 2026-12-29). 머리(문서 · 번호 + 제목 · 받은 수 · 문서 수) 아래에 As-is 문서 용지를 왼쪽에 쌓고, 고른 To-be 문서 용지로
// 선을 모은다. 받은 As-is가 다른 To-be로도 갔으면 같은 문서는 그 용지 안의 점선 줄, 다른 문서는 오른쪽 아래 "Also sent to" 점선 용지. 용지 속 문단을 누르면 그 Tree가 그 자리로 간다(고름은 그대로), 올리면 호버 연결이 짚는다.
// 무엇을 어디에 그릴지는 lib/received-model.ts.
"use client";

import { Check, SkipForward } from "lucide-react";
import type { CSSProperties } from "react";

import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import type { ParagraphInfo } from "@/lib/paragraph-model";
import { SHEET_PX, type DocSheet, type ReceivedPlan } from "@/lib/received-model";

/** 두 기둥 사이(px) - 선이 지나는 폭 */
const LANE_PX = 44;
const SIZES = Object.fromEntries(Object.entries(SHEET_PX).map(([name, px]) => [`--rcv-${name}`, `${px}px`])) as CSSProperties;

interface ReceivedPanelProps {
  /** 고른 To-be 문단(하나 이상, 첫째가 머리) */
  targets: readonly ParagraphInfo[];
  plan: ReceivedPlan;
  onShow: (side: "asis" | "tobe", paragraphId: number) => void;
  onNextUnassigned: (() => void) | null;
}

function Sheet({ sheet, onShow }: { sheet: DocSheet; onShow: ReceivedPanelProps["onShow"] }) {
  const { t } = useI18n();
  return (
    <article className="asg-rcv-sheet" data-tone={sheet.tone} data-testid={`assign-received-${sheet.key}`} style={{ top: sheet.top, height: sheet.height }}>
      <header className="asg-rcv-head">
        <b className="asg-ellipsis">{sheet.docNo || sheet.title}</b>
        {sheet.docNo !== "" && <span className="asg-ellipsis">{sheet.title}</span>}
      </header>
      <div className="asg-rcv-rows">
        {sheet.rows.map((row, at) =>
          row.kind === "mark" ? (
            <button key={row.id} type="button" className="asg-rcv-mark" data-also={row.isAlso ? "" : undefined} data-hv={`${sheet.side === "asis" ? "g" : "n"}:${row.id}`} data-testid={`assign-received-mark-${row.id}`} onClick={() => onShow(sheet.side, row.id)}>
              {row.label !== "" && <code>{row.label}</code>}
              <span className="asg-ellipsis" data-tip={row.title} data-tip-clip="">{row.title}</span>
              {row.isAlso && <em>{t("assign.received.alsoTag")}</em>}
            </button>
          ) : (
            <i key={`bar-${at}`} className="asg-rcv-bar" data-top={row.level === 1 ? "" : undefined} style={{ marginLeft: (row.level - 1) * 8, width: `${row.width}%` }} aria-hidden />
          ),
        )}
      </div>
      <footer className="asg-rcv-foot" data-testid={`assign-received-${sheet.key}-place`}>
        {sheet.at.join(" · ")} / {sheet.total}
      </footer>
    </article>
  );
}

export function ReceivedPanel({ targets, plan, onShow, onNextUnassigned }: ReceivedPanelProps) {
  const { t } = useI18n();
  const [first] = targets;
  const isMany = targets.length > 1;
  // 여럿이면 고른 문단들의 문서 번호를 나란히, 제목은 수로 - 첫 문단 제목만 크면 하나만 고른 것처럼 읽힌다
  const documents = [...new Set(targets.map((target) => target.document.doc_no || target.document.title))].join(" · ");
  const tip = useDelegatedTip();
  return (
    <div className="asg-ins" role="tabpanel" aria-label={t("assign.tab.send")} data-testid="assign-send">
      <header className="asg-ihd" data-testid="assign-received-head">
        <div className="asg-icrumb">
          <span className="asg-ellipsis asg-icrumb-doc">{documents}</span>
        </div>
        <div className="asg-ittl">
          {!isMany && <span className="asg-ino">{first.paragraph.label}</span>}
          <span className="asg-clamp">{isMany ? t("assign.received.many", { n: targets.length }) : first.paragraph.title}</span>
        </div>
        <div className="asg-imeta">
          <span className="asg-pill" data-tone="acc" data-testid="assign-received-count">{t("assign.received.count", { n: plan.nReceived })}</span>
          <span className="asg-pill" data-testid="assign-received-documents">{t("assign.received.documents", { n: plan.nDocuments })}</span>
        </div>
      </header>
      <div className="asg-ibd">
        <section className="asg-isec" aria-label={t("assign.received.title")}>
          <h3 className="asg-ish" data-tone="sent">
            <Check size={13} strokeWidth={2} aria-hidden />
            {t("assign.received.title")}
            <b>{plan.nReceived}</b>
          </h3>
          <div className="asg-rcv" {...tip.handlers} style={{ ...SIZES, height: plan.height, gridTemplateColumns: `minmax(0, 1fr) ${LANE_PX}px minmax(0, 1fr)` }}>
            {tip.node}
            <div className="asg-rcv-col">
              <h4>{t("documents.side.asis")}</h4>
              {plan.asis.map((sheet) => <Sheet key={sheet.key} sheet={sheet} onShow={onShow} />)}
            </div>
            <svg className="asg-rcv-lane" width={LANE_PX} height={plan.height} aria-hidden data-testid="assign-received-links">
              {plan.links.map((link) => (
                <g key={link.key} data-main={link.isMain ? "" : undefined}>
                  <path d={`M0,${link.y1} C${LANE_PX / 2},${link.y1} ${LANE_PX / 2},${link.y2} ${LANE_PX},${link.y2}`} />
                  <circle cx={0} cy={link.y1} r={3} />
                  <circle cx={LANE_PX} cy={link.y2} r={3} />
                </g>
              ))}
            </svg>
            <div className="asg-rcv-col">
              <h4>{t("documents.side.tobe")}</h4>
              {plan.tobe.map((sheet) => <Sheet key={sheet.key} sheet={sheet} onShow={onShow} />)}
              {plan.alsoTop !== null && <h4 style={{ top: plan.alsoTop }}>{t("assign.received.also")}</h4>}
              {plan.also.map((sheet) => <Sheet key={sheet.key} sheet={sheet} onShow={onShow} />)}
            </div>
          </div>
        </section>
        {onNextUnassigned !== null && (
          <button type="button" className="btn self-start" data-testid="assign-received-next-unassigned" onClick={onNextUnassigned}>
            <SkipForward size={15} strokeWidth={1.5} aria-hidden />
            {t("assign.nextUnassigned")}
            <kbd>{formatAssignKey("next_unassigned")}</kbd>
          </button>
        )}
      </div>
    </div>
  );
}
