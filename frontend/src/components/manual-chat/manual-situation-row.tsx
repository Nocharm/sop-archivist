// 설명서에 묻기 창의 "지금 화면 함께 보내기" 줄과 질문 제안(사용자 결정 2026-12-16) - 체크를 끄면 질문만 간다. 펼치면 사내 모델로 갈 글이 그대로 보인다.
"use client";

import { ChevronDown, ChevronUp, EyeOff, MessageCircleQuestion } from "lucide-react";
import { useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import type { ManualSituation } from "@/lib/manual-situation";
import { BUTTON_ICON } from "@/lib/ui-classes";

interface ManualSituationRowProps {
  situation: ManualSituation;
  isOn: boolean;
  onToggle: (isOn: boolean) => void;
}

export function ManualSituationRow({ situation, isOn, onToggle }: ManualSituationRowProps) {
  const { t } = useI18n();
  const [isOpen, setOpen] = useState(false);
  const Chevron = isOpen ? ChevronUp : ChevronDown;
  const label = t(isOpen ? "manualChat.sit.hide" : "manualChat.sit.show");
  return (
    <div className="mchat-sit" data-off={isOn ? undefined : ""} data-testid="manual-chat-situation">
      <div className="mchat-sit-head">
        <Checkbox
          checked={isOn}
          onChange={onToggle}
          testId="manual-chat-situation-on"
          className="mchat-sit-check"
          label={
            <>
              <b>{t("manualChat.sit.send")}</b>
              <span data-testid="manual-chat-situation-summary">{` · ${situation.summary}`}</span>
            </>
          }
        />
        <Tooltip align="end" label={label}>
          <button type="button" className={`${BUTTON_ICON} mchat-sit-more`} aria-label={label} aria-expanded={isOpen} data-testid="manual-chat-situation-toggle" onClick={() => setOpen((open) => !open)}>
            <Chevron size={14} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      </div>
      {isOpen && (
        <div className="mchat-sit-body" data-testid="manual-chat-situation-lines">
          <dl>
            {situation.lines.map((line, at) => (
              <div key={at}>
                <dt>{line.label}</dt>
                <dd>{line.text}</dd>
              </div>
            ))}
          </dl>
          <p>
            <EyeOff size={14} strokeWidth={1.5} aria-hidden />
            {t("manualChat.sit.note")}
          </p>
        </div>
      )}
    </div>
  );
}

/** 지금 화면에서 물어볼 만한 것 - 누르면 바로 묻는다(AI가 지은 것이 아니라 화면 상태마다 정해 둔 문구) */
export function ManualQuestionList({ questions, onAsk }: { questions: readonly string[]; onAsk: (question: string) => void }) {
  const { t } = useI18n();
  if (questions.length === 0) return null;
  return (
    <div className="mchat-sugs" data-testid="manual-chat-questions">
      <span>{t("manualChat.questions")}</span>
      {questions.map((question, at) => (
        <button key={question} type="button" className="mchat-sug" data-testid={`manual-chat-question-${at}`} onClick={() => onAsk(question)}>
          <MessageCircleQuestion size={14} strokeWidth={1.5} aria-hidden />
          {question}
        </button>
      ))}
    </div>
  );
}
