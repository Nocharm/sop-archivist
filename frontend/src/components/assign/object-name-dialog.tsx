// 표 · 그림 오브젝트 이름 창(설계 2026-12-10 §5.3) - 만들기(New paragraph here가 오브젝트 만들기인 줄 · Shift+N)와 Rename…이 같은 창을 쓴다.
// 범위 · 미리 채운 이름 · 물려받기를 잃는 줄 수는 서버 미리보기(object-preview)가 쓰기와 같은 범위 고르기로 센 값이다 - 여기는 그리기만.
"use client";

import { Check, X } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/modal";
import type { ObjectPreview } from "@/lib/api-paragraphs";
import { useI18n } from "@/lib/i18n";
import { canSubmitObjectName, planObjectDialog, type ObjectDialogMode } from "@/lib/paragraph-model";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_FIELD } from "@/lib/ui-classes";

interface ObjectNameDialogProps {
  kind: "table" | "figure";
  mode: ObjectDialogMode;
  /** 만들기의 서버 미리보기 - 바꾸기는 null */
  preview: ObjectPreview | null;
  /** 처음 채울 이름 - 만들기는 미리보기 이름, 바꾸기는 지금 이름 */
  initialName: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

export function ObjectNameDialog({ kind, mode, preview, initialName, onSubmit, onClose }: ObjectNameDialogProps) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const plan = planObjectDialog(kind, mode, preview);
  const isReady = canSubmitObjectName(name);
  const submit = () => {
    if (isReady) onSubmit(name.trim());
  };
  return (
    <Modal
      testId="assign-object-dialog"
      title={t(plan.titleKey)}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={BUTTON_SECONDARY} data-testid="assign-object-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <button type="button" className={BUTTON_PRIMARY} disabled={!isReady} data-testid="assign-object-create" onClick={submit}>
            <Check size={16} strokeWidth={1.5} aria-hidden />
            {t(plan.submitKey)}
          </button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label className="grid gap-1 text-xs leading-5 text-ink-3">
          {t("assign.object.name")}
          <input
            autoFocus
            className={`${INPUT_FIELD} h-8`}
            value={name}
            maxLength={80}
            data-testid="assign-object-name"
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        {plan.range !== null && (
          <p className="text-xs leading-5 text-ink-3" data-testid="assign-object-range">
            {t(plan.range.key, { n: plan.range.n })}
          </p>
        )}
        {plan.uninherited !== null && (
          <p className="text-xs leading-5 text-ink-3" data-testid="assign-object-uninherited">
            {t("assign.object.uninherited", { label: plan.uninherited.label, n: plan.uninherited.n })}
          </p>
        )}
      </form>
    </Modal>
  );
}
