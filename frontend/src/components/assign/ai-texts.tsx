// 한 번 청한 글이 두 칸에 함께 선다(사용자 결정 2026-12-30) - 기다림 · 모델 · 언어 · 다시 쓰기는 이끄는 칸(isLead)에만 있고, 다른 칸은 고를 글뿐이다.
// 글쓰기 창의 칸 아래에 서는 AI 글 - 기다림 · 실패 · 쓴 글(Change summary는 세 가지, Justification은 하나)과 모델 칩. 누른 글이 칸에 들어갈 뿐이고 저장은 창의 Save다.
// 두 글이 다른 내용이라고 AI가 보면 글 대신 빨간 경고가 먼저 선다(사용자 결정 2026-12-30) - 글은 접어 두고, 일부만 맞으면 글 위에 주황 한 줄이다. 매핑은 사람이 고친다.
// AI 글의 숫자 확인 · 사유의 출처는 서버 판정이다(원문에 없는 숫자는 한 줄로 알린다). 청하고 읽는 것은 lib/use-text-ai.ts.
"use client";

import { ArrowLeftRight, ChevronDown, Info, ListTree, RotateCcw, Sparkles, TriangleAlert, X } from "lucide-react";
import { useState } from "react";

import { AiModelChip, formatSelectorLabel } from "@/components/ai-model-chip";
import { LangSwitch } from "@/components/assign/pick-flyout";
import { Tooltip } from "@/components/ui/tooltip";
import { WaitingDots } from "@/components/ui/waiting-dots";
import type { PickField, SummaryMatch, TextLang } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { listPickItems, type PickItem } from "@/lib/row-card-model";
import type { TextAi } from "@/lib/use-text-ai";

interface AiTextsProps {
  field: PickField;
  isLead: boolean;
  /** 이 제안을 받은 뒤에 쓴 글이 있다 - 다시 쓰면 참고한다 */
  hasUnused: boolean;
  /** 여러 To-be 가운데 AI가 견준 자리의 번호 - 하나뿐이면 빈 글 */
  step: string;
  /** 다른 내용이라 글을 접어 두었다 */
  isFolded: boolean;
  onFold: (isFolded: boolean) => void;
  /** To-be 다시 고르기 - 갈 As-is가 없으면 null */
  onRepick: (() => void) | null;
  ai: TextAi;
  lang: TextLang;
  onLang: (lang: TextLang) => void;
  onAgain: () => void;
  onPick: (item: PickItem) => void;
  onClose: () => void;
}

/** 그 글이 무슨 내용인지 - Excel에 넣을 글이 아니라 읽을 말이라 화면 언어로, 없으면 다른 언어로 */
const readSide = (side: SummaryMatch["asis"], lang: TextLang) => side[lang] ?? side.en ?? side.ko ?? "";

export function AiTexts({ field, isLead, hasUnused, step, isFolded, onFold, onRepick, ai, lang, onLang, onAgain, onPick, onClose }: AiTextsProps) {
  const { t, lang: uiLang } = useI18n();
  const [isEvidenceOpen, setEvidenceOpen] = useState(false);
  const { state, isWaiting, model } = ai;
  const suggestion = state?.suggestion ?? null;
  const match = suggestion?.match ?? null;
  const isUnrelated = match?.verdict === "unrelated";
  const sides = match === null ? [] : [{ name: "As-is", text: readSide(match.asis, uiLang) }, { name: step === "" ? "To-be" : `To-be ${step}`, text: readSide(match.tobe, uiLang) }].filter((side) => side.text !== "");
  const items = isFolded ? [] : listPickItems(field, { suggestion, lists: null, justifications: [], summaries: [] }, lang);
  const error = state?.state === "failed" ? state.error : null;
  const examples = suggestion?.examples ?? [];
  const testId = isLead ? "assign-edit-ai" : "assign-edit-ai-also";
  const used = suggestion?.entered ?? [];
  return (
    <section className="edt-ai" aria-label={t(field === "change_summary" ? "assign.fly.aiSummary" : "assign.fly.aiJustification")} data-testid={testId} data-state={isWaiting ? "waiting" : state?.state} data-match={match?.verdict}>
      <header>
        {isLead && isUnrelated ? <TriangleAlert size={14} strokeWidth={1.75} aria-hidden /> : <Sparkles size={13} strokeWidth={1.75} aria-hidden />}
        <b>{t(isLead && isUnrelated ? "assign.match.unrelated" : field === "change_summary" ? "assign.fly.aiSummary" : "assign.fly.aiJustification")}</b>
        {isLead && examples.length > 0 && (
          <Tooltip label={t("assign.fly.evidenceTip", { n: examples.length })}>
            <button type="button" className="fly-info" aria-expanded={isEvidenceOpen} aria-label={t("assign.fly.evidence")} data-testid="assign-edit-ai-evidence" onClick={() => setEvidenceOpen(!isEvidenceOpen)}>
              <Info size={13} strokeWidth={1.75} aria-hidden />
            </button>
          </Tooltip>
        )}
        <span className="ml-auto" />
        {isLead && <AiModelChip choice={model} testId="assign-edit-ai-model" />}
        {isLead && <LangSwitch lang={lang} onLang={onLang} testId="assign-edit-ai-lang" />}
        {isLead && (suggestion !== null || error !== null) && !isWaiting && (
          <button type="button" className="btn ghost asg-mini" data-testid="assign-edit-ai-again" onClick={onAgain}>
            <RotateCcw size={13} strokeWidth={1.75} aria-hidden />
            {t(error !== null ? "common.retry" : "assign.fly.again")}
          </button>
        )}
        <button type="button" className="fly-info" aria-label={t("common.close")} data-testid={`${testId}-close`} onClick={onClose}>
          <X size={14} strokeWidth={1.75} aria-hidden />
        </button>
      </header>
      {isLead && isEvidenceOpen && (
        <ul className="fly-evidence" data-testid="assign-edit-ai-evidence-list">
          {examples.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      {isLead && isWaiting && (
        <p className="asg-await fly-wait" role="status" data-testid="assign-edit-ai-waiting">
          <WaitingDots waiting label={t("assign.fly.writing")} />
          <span>{(state?.ahead ?? 0) > 0 && !ai.isStarting ? t("assign.fly.ahead", { n: state?.ahead ?? 0 }) : t("assign.fly.writing")}</span>
        </p>
      )}
      {isLead && error !== null && !isWaiting && (
        <p className="fly-warn fly-error" role="alert" data-testid="assign-edit-ai-error">
          <TriangleAlert size={12} strokeWidth={1.75} aria-hidden />
          {t("assign.fly.failed", { reason: t(`ai.error.${error === "" ? "internal" : error}`) })}
        </p>
      )}
      {isLead && isUnrelated && (
        <div className="edt-ai-match" data-testid="assign-edit-ai-unrelated">
          {sides.length > 0 && (
            <dl>
              {sides.map((side) => (
                <div key={side.name}>
                  <dt>{side.name}</dt>
                  <dd>{side.text}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="edt-ai-acts">
            {onRepick !== null && (
              <button type="button" className="btn asg-mini edt-ai-repick" data-testid="assign-edit-ai-repick" onClick={onRepick}>
                <ListTree size={13} strokeWidth={1.75} aria-hidden />
                {t("assign.match.repick")}
              </button>
            )}
            <button type="button" className="btn asg-mini edt-ai-show" aria-expanded={!isFolded} data-testid="assign-edit-ai-show" onClick={() => onFold(!isFolded)}>
              <ChevronDown size={13} strokeWidth={1.75} aria-hidden />
              {t(isFolded ? "assign.match.show" : "assign.match.hide")}
            </button>
          </div>
        </div>
      )}
      {isLead && match?.verdict === "partial" && (
        <p className="edt-ai-partial" data-testid="assign-edit-ai-partial">
          <TriangleAlert size={12} strokeWidth={1.75} aria-hidden />
          <span>
            <b>{t("assign.match.partial")}</b>
            {sides.length > 0 && ` - ${sides.map((side) => `${side.name}: ${side.text}`).join(" / ")}`}
          </span>
        </p>
      )}
      {suggestion !== null && !isFolded && items.length === 0 && <p className="fly-none">{t("assign.fly.noAiText")}</p>}
      {items.map((item, index) => (
        // 다시 만드는 동안 보이는 앞 제안(data-old) - 고를 수는 있다
        <button key={index} type="button" className="edt-ai-item" data-testid={`${testId}-item-${index + 1}`} data-old={isWaiting ? "" : undefined} onClick={() => onPick(item)}>
          {item.style !== null && <span className="edt-ai-style">{t(`assign.fly.style.${item.style}`)}</span>}
          <span className="fly-text">
            {item.text}
            {item.numbers.length > 0 && (
              <span className="fly-warn" data-testid={`${testId}-item-${index + 1}-numbers`}>
                <TriangleAlert size={12} strokeWidth={1.75} aria-hidden />
                {t("assign.fly.numbers", { numbers: item.numbers.join(", ") })}
              </span>
            )}
            {item.isFromOther && <span className="fly-note">{t(lang === "ko" ? "assign.fly.fromEnglish" : "assign.fly.fromKorean")}</span>}
          </span>
        </button>
      ))}
      {isLead && suggestion !== null && (suggestion.model !== "" || used.length > 0) && (
        <p className="fly-none edt-ai-by" data-testid="assign-edit-ai-by">
          {suggestion.model !== "" && <span>{t("ai.chip.by", { model: formatSelectorLabel(model.models ?? null, suggestion.model) })}</span>}
          {used.length > 0 && (
            <span className="edt-ai-used" data-testid="assign-edit-ai-used">
              {t("assign.fly.used", { fields: used.map((item) => t(item === "change_summary" ? "assign.card.summary" : "assign.extra.title")).join(" · ") })}
            </span>
          )}
        </p>
      )}
      {isLead && hasUnused && !isFolded && !isWaiting && (
        <p className="fly-none edt-ai-unused" data-testid="assign-edit-ai-unused">
          <Info size={12} strokeWidth={1.75} aria-hidden />
          {t("assign.fly.unused")}
        </p>
      )}
      {isLead && suggestion !== null && suggestion.model !== "" && suggestion.switched_from !== "" && (
        <p className="fly-warn fly-switched" data-testid="assign-edit-ai-switched">
          <ArrowLeftRight size={12} strokeWidth={1.75} aria-hidden />
          {t("ai.switched.summary", { from: formatSelectorLabel(model.models ?? null, suggestion.switched_from) })}
        </p>
      )}
    </section>
  );
}
