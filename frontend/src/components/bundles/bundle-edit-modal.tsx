// 묶음 고치기 창(owner) - 제목과 묶음 메모. 코드 · 출력 언어는 맨 위 한 줄로 보이기만 한다(만든 뒤 바꿀 수 없다). 저장은 읽은 revision을 싣는다.
// 지우기는 이 창이 아니라 제목 메뉴의 Delete bundle(사용자 결정 2026-12-15 Q2 A).
"use client";

import { X } from "lucide-react";
import { useState, type FormEvent } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { useDiscardGuard } from "@/components/ui/discard-guard";
import { BusyLabel } from "@/components/ui/motion";
import { showToast } from "@/components/ui/toast";
import { BUNDLE_TITLE_MAX, JUSTIFICATION_MAX, updateBundle, type Bundle } from "@/lib/api-bundles";
import { humanizeApiError } from "@/lib/api-errors";
import { loadBundle, putBundle } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_FIELD } from "@/lib/ui-classes";

export function BundleEditModal({ bundle, onClose }: { bundle: Bundle; onClose: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(bundle.title);
  const [justification, setJustification] = useState(bundle.default_justification);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const changed = title.trim() !== bundle.title || justification !== bundle.default_justification;
  const guard = useDiscardGuard(changed, onClose);
  const canSave = changed && title.trim() !== "" && !isSaving;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    setIsSaving(true);
    setError(null);
    try {
      putBundle(await updateBundle(bundle.id, { revision: bundle.revision, title: title.trim(), default_justification: justification }));
      showToast(t("common.saved"));
      onClose();
    } catch (err) {
      // 다른 사람이 먼저 고쳤으면(409) 새 값을 받아 둔다 - 창은 그대로 두어 쓴 글을 잃지 않는다
      void loadBundle(bundle.id);
      setError(err);
      setIsSaving(false);
    }
  };

  return (
    <>
      <Modal
        // 창 testid는 여는 메뉴 항목(bundle-info-edit)과 따로 - 같은 testid면 닫힘을 기다릴 수 없다
        testId="bundle-edit-window"
        title={t("bundles.edit")}
        size="md"
        onClose={guard.requestClose}
        isBusy={isSaving}
        footer={
          <>
            <button type="button" data-testid="bundle-edit-cancel" className={BUTTON_SECONDARY} disabled={isSaving} onClick={guard.requestClose}>
              <X size={16} strokeWidth={1.5} aria-hidden />
              {t("common.cancel")}
            </button>
            <button type="submit" form="bundle-edit-form" data-testid="bundle-edit-save" className={BUTTON_PRIMARY} disabled={!canSave}>
              <BusyLabel busy={isSaving} label={t("common.save")} busyLabel={t("common.saving")} />
            </button>
          </>
        }
      >
        <form id="bundle-edit-form" className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-3" data-testid="bundle-edit-lang">
            <span className="font-mono text-[12px]">{bundle.code}</span>
            <span className="tag">{t(`bundles.lang.${bundle.output_lang}`)}</span>
            <span>{t("bundles.outputLangSetAtCreate")}</span>
          </div>
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-2">{t("bundles.field.title")}</span>
            <input type="text" data-testid="bundle-edit-title" className={INPUT_FIELD} value={title} maxLength={BUNDLE_TITLE_MAX} autoFocus onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-2">{t("bundles.field.justification")}</span>
            <textarea
              data-testid="bundle-edit-justification"
              className={`${INPUT_FIELD} h-24 py-1.5`}
              value={justification}
              maxLength={JUSTIFICATION_MAX}
              onChange={(event) => setJustification(event.target.value)}
            />
            <span className="block text-right text-xs tabular-nums text-ink-3" data-testid="bundle-edit-justification-count">
              {`${justification.length} / ${JUSTIFICATION_MAX}`}
            </span>
          </label>
          {error !== null && (
            <InlineNotice testId="bundle-edit-error" tone="error">
              {humanizeApiError(error, t)}
            </InlineNotice>
          )}
        </form>
      </Modal>
      {guard.confirm}
    </>
  );
}
