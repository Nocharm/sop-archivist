// Change summary · Justification의 Pick list 플라이아웃 - 위에서부터 AI 제안(청할 때만 만든다), 관리자가 정한 Pick list, 이 묶음에서 쓴 글. 항목을 누르거나 1~9면
// 그 글이 들어가고 닫힌다. 빈칸(`__`)이 든 문구는 부르는 쪽이 창을 열어 채우게 한다. 무엇을 어떤 차례로 보일지는 lib/row-card-model.ts listPickItems,
// AI 글의 숫자 확인 · 사유의 출처는 서버 판정이다(원문에 없는 숫자는 한 줄로 알린다). 카드와 글 고치기 창이 같은 것을 쓴다.
"use client";

import { ArrowLeftRight, Info, ListChecks, RotateCcw, Sparkles, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { AiModelChip, formatSelectorLabel } from "@/components/ai-model-chip";
import { Flyout } from "@/components/ui/flyout";
import { Tooltip } from "@/components/ui/tooltip";
import { WaitingDots } from "@/components/ui/waiting-dots";
import type { PickField, SummaryState, TextLang } from "@/lib/api-assign";
import { formatShortKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import { listPickItems, splitBlanks, type PickItem, type PickSection, type PickSources } from "@/lib/row-card-model";
import type { AiModelChoice } from "@/lib/use-ai-model-choice";

const LANGS: readonly TextLang[] = ["en", "ko"];
const LIST_WIDTH = 560; // 문구 대부분이 한 줄에 들어가는 폭(px, 사용자 요청 2026-12-29)
const MAX_NUMBERED = 9; // 글쇠 1~9 - 그 뒤 항목은 번호 없이

/** 카드의 AI 제안과 그것을 청하는 길 - 다음에 실을 사유처럼 견줄 글이 없으면 없다 */
export interface PickAi {
  state: SummaryState | null;
  isStarting: boolean;
  onStart: (force: boolean) => void;
  /** 보내기 전 모델 고르기 - 없으면 칩을 그리지 않는다 */
  model?: AiModelChoice;
}

interface PickFlyoutProps {
  anchor: string;
  field: PickField;
  sources: Omit<PickSources, "suggestion">;
  ai: PickAi | null;
  lang: TextLang;
  onLang: (lang: TextLang) => void;
  onPick: (item: PickItem) => void;
  onClose: () => void;
}

/** 문구 글 - 빈칸은 밑줄 자리로 */
export function PickText({ text }: { text: string }) {
  return splitBlanks(text).map((part, at) => (part.isBlank ? <i key={at} className="fly-blank" aria-label="__" /> : <span key={at}>{part.text}</span>));
}

export function PickFlyout({ anchor, field, sources, ai, lang, onLang, onPick, onClose }: PickFlyoutProps) {
  const { t } = useI18n();
  const [isEvidenceOpen, setEvidenceOpen] = useState(false);
  const suggestion = ai?.state?.suggestion ?? null;
  const items = listPickItems(field, { ...sources, suggestion }, lang);
  const isWaiting = ai !== null && (ai.isStarting || ai.state?.state === "queued" || ai.state?.state === "running");
  const isAiShown = ai !== null && ai.state !== null && (isWaiting || !["off", "same"].includes(ai.state.state));
  const error = ai?.state?.state === "failed" ? ai.state.error : null;
  const examples = suggestion?.examples ?? [];

  function renderItems(section: PickSection, skipRestore: () => void) {
    return items.map((item, index) =>
      item.section !== section ? null : (
        <button
          key={`${section}-${index}`}
          type="button"
          className="fly-item"
          data-fly-item=""
          data-fly-n={index < MAX_NUMBERED ? index + 1 : undefined}
          data-testid={`assign-fly-item-${index + 1}`}
          // 다시 만드는 동안 보이는 앞 제안 - 고를 수는 있다
          data-old={section === "ai" && isWaiting ? "" : undefined}
          onClick={() => {
            skipRestore();
            onPick(item);
          }}
        >
          {index < MAX_NUMBERED ? <kbd aria-hidden>{index + 1}</kbd> : <span />}
          <span className="fly-text">
            <PickText text={item.text} />
            {item.numbers.length > 0 && (
              <span className="fly-warn" data-testid={`assign-fly-item-${index + 1}-numbers`}>
                <TriangleAlert size={12} strokeWidth={1.75} aria-hidden />
                {t("assign.fly.numbers", { numbers: item.numbers.join(", ") })}
              </span>
            )}
            {item.isFromOther && <span className="fly-note">{t(lang === "ko" ? "assign.fly.fromEnglish" : "assign.fly.fromKorean")}</span>}
          </span>
          <span className="fly-tag">{item.style !== null ? t(`assign.fly.style.${item.style}`) : item.isBlank ? t("assign.fly.fillIn") : item.rows > 0 ? t("assign.extra.rows", { n: item.rows }) : ""}</span>
        </button>
      ),
    );
  }

  return (
    <Flyout
      anchor={anchor}
      title={t(field === "change_summary" ? "assign.card.summary" : "assign.extra.title")}
      hint={t("assign.fly.hint")}
      headEnd={
        <span className="view-seg fly-langs" role="group" aria-label={t("assign.fly.lang")}>
          {LANGS.map((option) => (
            <button key={option} type="button" aria-pressed={lang === option} data-testid={`assign-fly-lang-${option}`} onClick={() => onLang(option)}>
              {option.toUpperCase()}
            </button>
          ))}
        </span>
      }
      width={LIST_WIDTH}
      onClose={onClose}
      testId="assign-fly-pick"
    >
      {({ skipRestore }) => (
        <>
          {isAiShown && (
            <section className="fly-sec" data-testid="assign-fly-ai" data-state={isWaiting ? "waiting" : ai.state?.state}>
              <h4 data-tone="ai">
                <Sparkles size={13} strokeWidth={1.75} aria-hidden />
                {t(field === "change_summary" ? "assign.fly.aiSummary" : "assign.fly.aiJustification")}
                {examples.length > 0 && (
                  <Tooltip label={t("assign.fly.evidenceTip", { n: examples.length })}>
                    <button type="button" className="fly-info" aria-expanded={isEvidenceOpen} aria-label={t("assign.fly.evidence")} data-testid="assign-fly-evidence" onClick={() => setEvidenceOpen(!isEvidenceOpen)}>
                      <Info size={13} strokeWidth={1.75} aria-hidden />
                    </button>
                  </Tooltip>
                )}
                {ai.model !== undefined && (
                  <span className="ml-auto">
                    <AiModelChip choice={ai.model} testId="assign-fly-ai-model" />
                  </span>
                )}
                {suggestion !== null && !isWaiting && (
                  <button type="button" className={`btn ghost asg-mini ${ai.model === undefined ? "ml-auto" : ""}`} data-testid="assign-fly-ai-again" onClick={() => ai.onStart(true)}>
                    <RotateCcw size={13} strokeWidth={1.75} aria-hidden />
                    {t("assign.fly.again")}
                  </button>
                )}
              </h4>
              {isEvidenceOpen && (
                <ul className="fly-evidence" data-testid="assign-fly-evidence-list">
                  {examples.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              )}
              {isWaiting && (
                <p className="asg-await fly-wait" role="status" data-testid="assign-fly-ai-waiting">
                  <WaitingDots waiting label={t("assign.fly.writing")} />
                  <span>{(ai.state?.ahead ?? 0) > 0 && !ai.isStarting ? t("assign.fly.ahead", { n: ai.state?.ahead ?? 0 }) : t("assign.fly.writing")}</span>
                </p>
              )}
              {error !== null && !isWaiting && (
                <p className="fly-warn fly-error" role="alert" data-testid="assign-fly-ai-error">
                  <TriangleAlert size={12} strokeWidth={1.75} aria-hidden />
                  {t("assign.fly.failed", { reason: t(`ai.error.${error === "" ? "internal" : error}`) })}
                </p>
              )}
              {suggestion === null && !isWaiting && (
                <button type="button" className="btn fly-ask" data-testid="assign-fly-ai-ask" onClick={() => ai.onStart(error !== null)}>
                  <Sparkles size={14} strokeWidth={1.5} aria-hidden />
                  {t(error !== null ? "common.retry" : "assign.fly.ask")}
                  {field === "change_summary" && <kbd>{formatShortKey("ai_summary")}</kbd>}
                </button>
              )}
              {suggestion !== null && !items.some((item) => item.section === "ai") && <p className="fly-none">{t("assign.fly.noAiText")}</p>}
              {suggestion !== null && suggestion.model !== "" && (
                <p className="fly-none" data-testid="assign-fly-ai-by">
                  {t("ai.chip.by", { model: formatSelectorLabel(ai.model?.models ?? null, suggestion.model) })}
                </p>
              )}
              {suggestion !== null && suggestion.model !== "" && suggestion.switched_from !== "" && (
                <p className="fly-warn fly-switched" data-testid="assign-fly-ai-switched">
                  <ArrowLeftRight size={12} strokeWidth={1.75} aria-hidden />
                  {t("ai.switched.summary", { from: formatSelectorLabel(ai.model?.models ?? null, suggestion.switched_from) })}
                </p>
              )}
              {renderItems("ai", skipRestore)}
            </section>
          )}
          <section className="fly-sec">
            <h4>
              <ListChecks size={13} strokeWidth={1.75} aria-hidden />
              {t("assign.card.pickList")}
            </h4>
            {!items.some((item) => item.section === "list") && <p className="fly-none">{t("assign.fly.listEmpty")}</p>}
            {renderItems("list", skipRestore)}
          </section>
          {items.some((item) => item.section === "bundle") && (
            <section className="fly-sec" data-testid="assign-fly-bundle">
              <h4>
                <RotateCcw size={13} strokeWidth={1.75} aria-hidden />
                {t("assign.fly.usedHere")}
              </h4>
              {renderItems("bundle", skipRestore)}
            </section>
          )}
        </>
      )}
    </Flyout>
  );
}
