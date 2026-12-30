// Send 탭 - As-is 없이 To-be만 골랐을 때(사용자 결정 2026-12-29). 머리(문서 · 번호 + 제목 · 받은 수 · 문서 수 · 다음 Unassigned) 아래에 As-is 문서 용지를 왼쪽에 쌓고, 고른 To-be 문서 용지로
// 선을 모은다. 받은 As-is가 다른 To-be로도 갔으면 같은 문서는 그 용지 안의 점선 줄, 다른 문서는 오른쪽 아래 "Also sent to" 점선 용지. 용지 속 문단을 누르면 그 Tree가 그 자리로 간다(고름은 그대로), 올리면 호버 연결이 짚는다.
// 무엇을 어디에 그릴지는 lib/received-model.ts, 용지는 doc-picture.tsx.
"use client";

import { Check, SkipForward } from "lucide-react";

import { DocSheets, type ShowParagraph } from "@/components/assign/doc-picture";
import { useDelegatedTip } from "@/components/ui/delegated-tip";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import type { ParagraphInfo } from "@/lib/paragraph-model";
import type { ReceivedPlan } from "@/lib/received-model";

/** 두 기둥 사이(px) - 선이 지나는 폭 */
const LANE_PX = 44;

interface ReceivedPanelProps {
  /** 고른 To-be 문단(하나 이상, 첫째가 머리) */
  targets: readonly ParagraphInfo[];
  plan: ReceivedPlan;
  onShow: ShowParagraph;
  onNextUnassigned: (() => void) | null;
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
          {/* 굴러가지 않는 머리에 - 용지가 아무리 길어도 같은 자리(사용자 결정 2026-12-30) */}
          {onNextUnassigned !== null && (
            <button type="button" className="btn asg-mini ml-auto" data-testid="assign-received-next-unassigned" onClick={onNextUnassigned}>
              <SkipForward size={14} strokeWidth={1.5} aria-hidden />
              {t("assign.nextUnassigned")}
              <kbd>{formatAssignKey("next_unassigned")}</kbd>
            </button>
          )}
        </div>
      </header>
      <div className="asg-ibd">
        <section className="asg-isec" aria-label={t("assign.received.title")}>
          <h3 className="asg-ish" data-tone="sent">
            <Check size={13} strokeWidth={2} aria-hidden />
            {t("assign.received.title")}
            <b>{plan.nReceived}</b>
          </h3>
          <div {...tip.handlers}>
            {tip.node}
            <DocSheets plan={plan} lane={LANE_PX} testId="assign-received" onShow={onShow} />
          </div>
        </section>
      </div>
    </div>
  );
}
