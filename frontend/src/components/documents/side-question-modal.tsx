// 옛 꼴 물음 창(N5-R6) - 올린 To-be가 템플릿 점수 50 미만이면 한 번 묻는다. Keep as To-be는 그대로 두고, Move to As-is는 As-is로
// 옮긴다(서버가 To-be 마디 · 매핑을 지우고 As-is 줄과 묶음을 만든다). 창을 닫아도 Keep과 같다 - 다시 묻지 않는다.
"use client";

import { ArrowLeftRight, Check } from "lucide-react";

import { Modal } from "@/components/modal";
import type { SideAnswer, SopDocument } from "@/lib/api-documents";
import { useI18n } from "@/lib/i18n";

interface SideQuestionModalProps {
  document: SopDocument;
  /** 답을 보내는 중 - 창을 닫지 못하고 단추가 잠긴다 */
  busy: boolean;
  onAnswer: (answer: SideAnswer) => void;
}

export function SideQuestionModal({ document, busy, onAnswer }: SideQuestionModalProps) {
  const { t } = useI18n();
  return (
    <Modal
      title={t("documents.sideQuestion.title")}
      subtitle={document.file_name}
      size="sm"
      testId="documents-side-question"
      isBusy={busy}
      onClose={() => onAnswer("keep")}
      footer={
        <>
          <button type="button" className="btn" data-testid="documents-side-question-keep" disabled={busy} onClick={() => onAnswer("keep")}>
            <Check size={16} strokeWidth={1.5} aria-hidden />
            {t("documents.sideQuestion.keep")}
          </button>
          <button type="button" className="btn pri" data-testid="documents-side-question-move" disabled={busy} onClick={() => onAnswer("move")}>
            <ArrowLeftRight size={16} strokeWidth={1.5} aria-hidden />
            {t("documents.sideQuestion.move")}
          </button>
        </>
      }
    >
      <p className="text-[13px] leading-5 text-ink-2" data-testid="documents-side-question-body">
        {t("documents.sideQuestion.body", { score: document.template?.score ?? "–" })}
      </p>
    </Modal>
  );
}
