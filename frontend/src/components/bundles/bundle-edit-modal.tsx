// 묶음 고치기 창 - 제목과 묶음 사유(owner). 출력 언어는 만든 뒤 바꿀 수 없어 보이기만 한다. 저장은 읽은 revision을 싣는다.
"use client";

import { Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { BundleDeleteModal } from "@/components/bundles/bundle-delete-modal";
import { Modal } from "@/components/modal";
import { MorphButton } from "@/components/ui/morph-button";
import { BusyLabel } from "@/components/ui/motion";
import { showToast } from "@/components/ui/toast";
import { BUNDLE_TITLE_MAX, JUSTIFICATION_MAX, updateBundle, type Bundle } from "@/lib/api-bundles";
import { humanizeApiError } from "@/lib/api-errors";
import { loadBundle, putBundle } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_FIELD } from "@/lib/ui-classes";

/** canEdit은 owner만 - 구성원이 아닌 bundle.admin은 제목을 고치지 못하고(서버가 403) 지우기만 연다 */
export function BundleEditModal({ bundle, canEdit, onClose }: { bundle: Bundle; canEdit: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(bundle.title);
  const [justification, setJustification] = useState(bundle.default_justification);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const changed = title.trim() !== bundle.title || justification !== bundle.default_justification;
  const canSave = canEdit && changed && title.trim() !== "" && !isSaving;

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
        // 창을 여는 단추가 bundle-edit이라 창은 따로 부른다(같은 testid면 닫힘을 기다릴 수 없다)
        testId="bundle-edit-window"
        title={t("bundles.edit")}
        size="md"
        onClose={onClose}
        isBusy={isSaving}
        footer={
          <>
            <button type="button" data-testid="bundle-edit-cancel" className={BUTTON_SECONDARY} disabled={isSaving} onClick={onClose}>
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
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-2">{t("bundles.field.title")}</span>
            <input type="text" data-testid="bundle-edit-title" className={INPUT_FIELD} value={title} disabled={!canEdit} maxLength={BUNDLE_TITLE_MAX} autoFocus onChange={(event) => setTitle(event.target.value)} />
          </label>
          <div className="space-y-1">
            <span className="block text-sm font-semibold text-ink-2">{t("bundles.field.outputLang")}</span>
            <span className="block text-sm text-ink" data-testid="bundle-edit-lang">
              {t(`bundles.lang.${bundle.output_lang}`)}
              <span className="ml-2 text-xs text-ink-3">{t("bundles.outputLangFixed")}</span>
            </span>
          </div>
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-2">{t("bundles.field.justification")}</span>
            <textarea
              data-testid="bundle-edit-justification"
              className={`${INPUT_FIELD} h-24 py-1.5`}
              value={justification}
              disabled={!canEdit}
              maxLength={JUSTIFICATION_MAX}
              onChange={(event) => setJustification(event.target.value)}
            />
          </label>
          {error !== null && (
            <InlineNotice testId="bundle-edit-error" tone="error">
              {humanizeApiError(error, t)}
            </InlineNotice>
          )}
        </form>
        {bundle.can_delete && (
          <section className="space-y-2 border-t border-line pt-4" data-testid="bundle-delete-zone">
            <h3 className="text-sm font-semibold text-danger">{t("bundles.delete.zone")}</h3>
            <p className="text-[13px] text-ink-3">{t("bundles.delete.zoneHint")}</p>
            <MorphButton icon={Trash2} label={t("bundles.delete.open")} tone="danger" testId="bundle-delete" disabled={isSaving} onClick={() => setIsDeleteOpen(true)} />
          </section>
        )}
      </Modal>
      {isDeleteOpen && <BundleDeleteModal bundle={bundle} onClose={() => setIsDeleteOpen(false)} />}
    </>
  );
}
