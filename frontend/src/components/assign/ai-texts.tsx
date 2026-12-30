// 글쓰기 창의 칸 아래에 서는 AI 글 - 기다림 · 실패 · 쓴 글(Change summary는 세 가지, Justification은 하나)과 모델 칩. 누른 글이 칸에 들어갈 뿐이고 저장은 창의 Save다.
// AI 글의 숫자 확인 · 사유의 출처는 서버 판정이다(원문에 없는 숫자는 한 줄로 알린다). 청하고 읽는 것은 lib/use-text-ai.ts.
"use client";

import { ArrowLeftRight, Info, RotateCcw, Sparkles, TriangleAlert, X } from "lucide-react";
import { useState } from "react";

import { AiModelChip, formatSelectorLabel } from "@/components/ai-model-chip";
import { LangSwitch } from "@/components/assign/pick-flyout";
import { Tooltip } from "@/components/ui/tooltip";
import { WaitingDots } from "@/components/ui/waiting-dots";
import type { PickField, TextLang } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { listPickItems, type PickItem } from "@/lib/row-card-model";
import type { TextAi } from "@/lib/use-text-ai";

interface AiTextsProps {
  field: PickField;
  ai: TextAi;
  lang: TextLang;
  onLang: (lang: TextLang) => void;
  onAgain: () => void;
  onPick: (item: PickItem) => void;
  onClose: () => void;
}

export function AiTexts({ field, ai, lang, onLang, onAgain, onPick, onClose }: AiTextsProps) {
  const { t } = useI18n();
  const [isEvidenceOpen, setEvidenceOpen] = useState(false);
  const { state, isWaiting, model } = ai;
  const suggestion = state?.suggestion ?? null;
  const items = listPickItems(field, { suggestion, lists: null, justifications: [], summaries: [] }, lang);
  const error = state?.state === "failed" ? state.error : null;
  const examples = suggestion?.examples ?? [];
  return (
    <section className="edt-ai" aria-label={t(field === "change_summary" ? "assign.fly.aiSummary" : "assign.fly.aiJustification")} data-testid="assign-edit-ai" data-state={isWaiting ? "waiting" : state?.state}>
      <header>
        <Sparkles size={13} strokeWidth={1.75} aria-hidden />
        <b>{t(field === "change_summary" ? "assign.fly.aiSummary" : "assign.fly.aiJustification")}</b>
        {examples.length > 0 && (
          <Tooltip label={t("assign.fly.evidenceTip", { n: examples.length })}>
            <button type="button" className="fly-info" aria-expanded={isEvidenceOpen} aria-label={t("assign.fly.evidence")} data-testid="assign-edit-ai-evidence" onClick={() => setEvidenceOpen(!isEvidenceOpen)}>
              <Info size={13} strokeWidth={1.75} aria-hidden />
            </button>
          </Tooltip>
        )}
        <span className="ml-auto" />
        <AiModelChip choice={model} testId="assign-edit-ai-model" />
        <LangSwitch lang={lang} onLang={onLang} testId="assign-edit-ai-lang" />
        {(suggestion !== null || error !== null) && !isWaiting && (
          <button type="button" className="btn ghost asg-mini" data-testid="assign-edit-ai-again" onClick={onAgain}>
            <RotateCcw size={13} strokeWidth={1.75} aria-hidden />
            {t(error !== null ? "common.retry" : "assign.fly.again")}
          </button>
        )}
        <button type="button" className="fly-info" aria-label={t("common.close")} data-testid="assign-edit-ai-close" onClick={onClose}>
          <X size={14} strokeWidth={1.75} aria-hidden />
        </button>
      </header>
      {isEvidenceOpen && (
        <ul className="fly-evidence" data-testid="assign-edit-ai-evidence-list">
          {examples.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      {isWaiting && (
        <p className="asg-await fly-wait" role="status" data-testid="assign-edit-ai-waiting">
          <WaitingDots waiting label={t("assign.fly.writing")} />
          <span>{(state?.ahead ?? 0) > 0 && !ai.isStarting ? t("assign.fly.ahead", { n: state?.ahead ?? 0 }) : t("assign.fly.writing")}</span>
        </p>
      )}
      {error !== null && !isWaiting && (
        <p className="fly-warn fly-error" role="alert" data-testid="assign-edit-ai-error">
          <TriangleAlert size={12} strokeWidth={1.75} aria-hidden />
          {t("assign.fly.failed", { reason: t(`ai.error.${error === "" ? "internal" : error}`) })}
        </p>
      )}
      {suggestion !== null && items.length === 0 && <p className="fly-none">{t("assign.fly.noAiText")}</p>}
      {items.map((item, index) => (
        // 다시 만드는 동안 보이는 앞 제안(data-old) - 고를 수는 있다
        <button key={index} type="button" className="edt-ai-item" data-testid={`assign-edit-ai-item-${index + 1}`} data-old={isWaiting ? "" : undefined} onClick={() => onPick(item)}>
          {item.style !== null && <span className="edt-ai-style">{t(`assign.fly.style.${item.style}`)}</span>}
          <span className="fly-text">
            {item.text}
            {item.numbers.length > 0 && (
              <span className="fly-warn" data-testid={`assign-edit-ai-item-${index + 1}-numbers`}>
                <TriangleAlert size={12} strokeWidth={1.75} aria-hidden />
                {t("assign.fly.numbers", { numbers: item.numbers.join(", ") })}
              </span>
            )}
            {item.isFromOther && <span className="fly-note">{t(lang === "ko" ? "assign.fly.fromEnglish" : "assign.fly.fromKorean")}</span>}
          </span>
        </button>
      ))}
      {suggestion !== null && suggestion.model !== "" && (
        <p className="fly-none" data-testid="assign-edit-ai-by">
          {t("ai.chip.by", { model: formatSelectorLabel(model.models ?? null, suggestion.model) })}
        </p>
      )}
      {suggestion !== null && suggestion.model !== "" && suggestion.switched_from !== "" && (
        <p className="fly-warn fly-switched" data-testid="assign-edit-ai-switched">
          <ArrowLeftRight size={12} strokeWidth={1.75} aria-hidden />
          {t("ai.switched.summary", { from: formatSelectorLabel(model.models ?? null, suggestion.switched_from) })}
        </p>
      )}
    </section>
  );
}
