// 다시 확인할 문단(Recheck, 사용자 결정 2026-12-29) - 고친 파일로 바꿔 글이 달라진 문단은 할 일로 돌아오고, Send 탭이 무엇이 바뀌었는지(RecheckDiff)와
// 이전에 보낸 곳(RecheckCard - 번호 0)을 맨 위에 보인다. Enter = 그대로 보내기(Justification · Change summary까지 서버가 되살린다). 카드의 손은 추천 카드와 같다:
// 한 번 누르기 · 0 = 가리키기, 두 번 누르기 · 한 번 더 = 보내기. 다른 곳으로 보내려면 평소처럼 추천이나 To-be Tree에서 고른다. 무엇이 바뀌었는지는 서버가 정한다.
"use client";

import { PathText } from "@/components/assign/path-text";
import { Segments } from "@/components/assign/text-block";
import type { Recheck, RecheckTarget } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { formatKstShort } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { findLineOwner, formatParagraphLabelWithDoc, type ParagraphIndex } from "@/lib/paragraph-model";

/** 바뀐 줄만 - 글은 그대로인데 함께 돌아온 문단이면 그리지 않는다 */
export function RecheckDiff({ recheck }: { recheck: Recheck }) {
  const { t } = useI18n();
  if (recheck.segments.length === 0) return null;
  return (
    <div className="asg-quote asg-rchk-diff" data-testid="assign-recheck-diff">
      <p className="asg-rchk-what">{t(`assign.recheck.changed.${recheck.side}`, { doc: recheck.document_name, at: formatKstShort(recheck.at) })}</p>
      <p className="whitespace-pre-wrap"><Segments segments={recheck.segments} /></p>
    </div>
  );
}

function describeTarget(target: RecheckTarget, tobeIndex: ParagraphIndex, deleted: string): { path: string; title: string } {
  if (target.kind === "deleted" || target.paragraph_id === null) return { path: deleted, title: "" };
  const line = target.line_id === null ? undefined : findLineOwner(tobeIndex, target.line_id)?.line;
  return { path: formatParagraphLabelWithDoc(target.paragraph_id, tobeIndex), title: line?.text ?? tobeIndex.get(target.paragraph_id)?.paragraph.title ?? "" };
}

interface RecheckCardProps {
  recheck: Recheck;
  tobeIndex: ParagraphIndex;
  /** 보이는 가리킴 - Enter가 이 카드로 간다 */
  pointed: boolean;
  /** 사람이 가리켰다 - 한 번 더 누르면 보낸다 */
  armed: boolean;
  disabled: boolean;
  onPress: (isDouble: boolean) => void;
}

export function RecheckCard({ recheck, tobeIndex, pointed, armed, disabled, onPress }: RecheckCardProps) {
  const { t } = useI18n();
  return (
    <section className="asg-isec" aria-label={t("assign.recheck.title")}>
      <h3 className="asg-ish">
        {t("assign.recheck.title")}
        <span className="asg-ish-hint">{t("assign.recheck.hint", { enter: formatAssignKey("assign") })}</span>
      </h3>
      <button
        type="button"
        className="asg-tcard asg-rchk"
        data-kind="sug"
        data-pointed={pointed ? "" : undefined}
        data-armed={armed ? "" : undefined}
        disabled={disabled}
        data-testid="assign-recheck-card"
        data-hv={`n:${recheck.targets.flatMap((target) => (target.paragraph_id === null ? [] : [target.paragraph_id])).join(",")}`}
        onClick={() => onPress(false)}
        onDoubleClick={() => onPress(true)}
      >
        <kbd className="asg-tcard-n">{formatAssignKey("pick_0")}</kbd>
        <span className="asg-rchk-list">
          {recheck.targets.map((target) => {
            const { path, title } = describeTarget(target, tobeIndex, t("assign.chip.deleted"));
            return (
              <span key={`${target.kind}:${target.paragraph_id}:${target.line_id}`} className="asg-rchk-to">
                <span className="asg-tcard-p"><PathText path={path} /></span>
                {title !== "" && <span className="asg-tcard-t">{title}</span>}
                {target.justification !== "" && <span className="asg-rchk-text"><b>Justification</b> {target.justification}</span>}
                {target.change_summary !== "" && <span className="asg-rchk-text"><b>Change summary</b> {target.change_summary}</span>}
              </span>
            );
          })}
        </span>
        <span className="asg-tcard-k">
          <span className="tag">{t("assign.recheck.tag")}</span>
          {armed && <span className="asg-again">{t("assign.recommend.again")}</span>}
          {pointed && <kbd data-testid="assign-recheck-enter">{formatAssignKey("assign")}</kbd>}
        </span>
      </button>
    </section>
  );
}
