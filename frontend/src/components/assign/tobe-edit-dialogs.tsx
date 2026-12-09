// To-be 구조 고침의 창 - 번호 · 제목 고치기와 새 섹션 번호(작은 입력 상자 하나), 매핑이 옮겨지는 합치기 · 되돌리기의 확인.
// 옮겨질 묶음 수와 받는 섹션은 서버가 보낸 moved_mappings를 그대로 보인다(화면이 셈하지 않는다 - lib/tobe-edit-model.ts).
"use client";

import { Check, X } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Modal } from "@/components/modal";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { useI18n } from "@/lib/i18n";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_FIELD } from "@/lib/ui-classes";

/** 서버 상한(backend tobe_tree.LABEL_MAX_CHARS · TITLE_MAX_CHARS)과 같다 */
const LABEL_MAX = 60;
const TITLE_MAX = 500;

interface TobeLabelDialogProps {
  /** relabel = 번호 · 제목 고치기, promote = 새 섹션 시작(번호만 - 제목은 그 줄 글) */
  mode: "relabel" | "promote";
  initialLabel: string;
  initialTitle: string;
  /** 고치는 제목의 언어(묶음 출력 언어) - 다른 언어 제목은 그대로다 */
  langName: string;
  /** promote - 새 섹션 머리가 될 줄의 글 */
  lineText?: string;
  /** 앞서 서버가 번호를 받지 않은 까닭(다시 연 창) */
  error?: string | null;
  onSubmit: (typed: { label: string; title: string }) => void;
  onClose: () => void;
}

export function TobeLabelDialog({ mode, initialLabel, initialTitle, langName, lineText, error = null, onSubmit, onClose }: TobeLabelDialogProps) {
  const { t } = useI18n();
  const [label, setLabel] = useState(initialLabel);
  const [title, setTitle] = useState(initialTitle);
  const isRelabel = mode === "relabel";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit({ label, title });
  };
  return (
    <Modal
      testId="assign-tobe-label-dialog"
      title={t(isRelabel ? "assign.tobeEdit.relabel" : "assign.tobeEdit.promote")}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={BUTTON_SECONDARY} data-testid="assign-tobe-label-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <button type="submit" form="assign-tobe-label-form" className={BUTTON_PRIMARY} data-testid="assign-tobe-label-confirm">
            <Check size={16} strokeWidth={1.5} aria-hidden />
            {t(isRelabel ? "assign.tobeEdit.relabelConfirm" : "assign.tobeEdit.promoteConfirm")}
          </button>
        </>
      }
    >
      <form id="assign-tobe-label-form" className="space-y-3" onSubmit={submit}>
        {lineText !== undefined && (
          <p className="rounded-md bg-sunken px-3 py-2 text-[13px] leading-5 text-ink-2" data-testid="assign-tobe-label-line">
            {lineText}
          </p>
        )}
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-ink-2">{t("assign.tobeEdit.number")}</span>
          <input
            type="text"
            className={`${INPUT_FIELD} font-mono`}
            value={label}
            maxLength={LABEL_MAX}
            autoFocus
            placeholder={t(isRelabel ? "assign.tobeEdit.numberPlaceholder" : "assign.tobeEdit.numberFromLine")}
            data-testid="assign-tobe-label-input"
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        {isRelabel && (
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-2">{t("assign.tobeEdit.title", { lang: langName })}</span>
            <input type="text" className={INPUT_FIELD} value={title} maxLength={TITLE_MAX} data-testid="assign-tobe-title-input" onChange={(event) => setTitle(event.target.value)} />
          </label>
        )}
        <p className="text-xs leading-5 text-ink-3" data-testid="assign-tobe-label-note">
          {t(isRelabel ? "assign.tobeEdit.relabelNote" : "assign.tobeEdit.promoteNote")}
        </p>
        {error !== null && (
          <p className="text-xs leading-5 text-danger" role="alert" data-testid="assign-tobe-label-error">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

interface TobeMoveConfirmProps {
  /** 옮겨지는 As-is 대상 수(서버 moved_mappings) */
  count: number;
  /** 받는 섹션의 이름(합치기는 앞 섹션 · 윗섹션, 새 섹션 되돌리기는 원래 섹션) */
  targetLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function TobeMoveConfirm({ count, targetLabel, onConfirm, onClose }: TobeMoveConfirmProps) {
  const { t } = useI18n();
  return (
    <ConfirmModal
      testId="assign-tobe-confirm"
      title={t("assign.edit.confirmTitle")}
      summary={
        <span data-testid="assign-tobe-confirm-text" data-count={count}>
          {t("assign.tobeEdit.confirmMove", { n: count, label: targetLabel })}
        </span>
      }
      confirmLabel={t("assign.edit.confirm")}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
