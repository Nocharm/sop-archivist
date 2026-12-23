// New bundle 창 - 제목, 출력 언어(둘 중 하나, 기본값 없음), 묶음 사유. 언어를 고르기 전에는 만들기 단추가 꺼져 있다.
"use client";

import { Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { useDiscardGuard } from "@/components/ui/discard-guard";
import { InfoTip } from "@/components/ui/info-tip";
import { BusyLabel } from "@/components/ui/motion";
import { BUNDLE_TITLE_MAX, createBundle, JUSTIFICATION_MAX, OUTPUT_LANGS, type Bundle } from "@/lib/api-bundles";
import { humanizeApiError } from "@/lib/api-errors";
import { useI18n } from "@/lib/i18n";
import { buildBundleInput, EMPTY_NEW_BUNDLE, type NewBundleDraft } from "@/lib/new-bundle-model";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_FIELD } from "@/lib/ui-classes";

interface NewBundleModalProps {
  onClose: () => void;
  onCreated: (bundle: Bundle) => void;
}

export function NewBundleModal({ onClose, onCreated }: NewBundleModalProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<NewBundleDraft>(EMPTY_NEW_BUNDLE);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const input = buildBundleInput(draft);
  const guard = useDiscardGuard(draft.title.trim() !== "" || draft.justification.trim() !== "", onClose);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (input === null || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      onCreated(await createBundle(input));
    } catch (err) {
      setError(err);
      setIsSaving(false);
    }
  };

  return (
    <>
      <Modal
        testId="new-bundle"
        title={t("bundles.new")}
        size="md"
        onClose={guard.requestClose}
        isBusy={isSaving}
        footer={
          <>
            <button type="button" data-testid="new-bundle-cancel" className={BUTTON_SECONDARY} disabled={isSaving} onClick={guard.requestClose}>
              <X size={16} strokeWidth={1.5} aria-hidden />
              {t("common.cancel")}
            </button>
            <button type="submit" form="new-bundle-form" data-testid="new-bundle-create" className={BUTTON_PRIMARY} disabled={input === null || isSaving}>
              <BusyLabel busy={isSaving} label={t("bundles.create")} busyLabel={t("bundles.creating")} icon={<Plus size={16} strokeWidth={1.5} aria-hidden />} />
            </button>
          </>
        }
      >
        <form id="new-bundle-form" className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-2">{t("bundles.field.title")}</span>
            <input
              type="text"
              data-testid="new-bundle-title"
              className={INPUT_FIELD}
              value={draft.title}
              maxLength={BUNDLE_TITLE_MAX}
              autoFocus
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
          <fieldset className="space-y-1.5">
            <legend className="flex items-center gap-1.5 text-sm font-semibold text-ink-2">
              {t("bundles.field.outputLang")}
              <InfoTip text={t("bundles.outputLangTip")} testId="new-bundle-lang-tip" />
            </legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("bundles.field.outputLang")}>
              {OUTPUT_LANGS.map((lang) => (
                <label key={lang} className="lang-choice" data-checked={draft.outputLang === lang}>
                  <input
                    type="radio"
                    name="new-bundle-lang"
                    value={lang}
                    data-testid={`new-bundle-lang-${lang}`}
                    checked={draft.outputLang === lang}
                    onChange={() => setDraft({ ...draft, outputLang: lang })}
                  />
                  {t(`bundles.lang.${lang}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-2">{t("bundles.field.justification")}</span>
            <textarea
              data-testid="new-bundle-justification"
              className={`${INPUT_FIELD} h-24 py-1.5`}
              value={draft.justification}
              maxLength={JUSTIFICATION_MAX}
              onChange={(event) => setDraft({ ...draft, justification: event.target.value })}
            />
            <span className="block text-xs text-ink-3">{t("bundles.justificationHint")}</span>
          </label>
          {error !== null && (
            <InlineNotice testId="new-bundle-error" tone="error">
              {humanizeApiError(error, t)}
            </InlineNotice>
          )}
        </form>
      </Modal>
      {guard.confirm}
    </>
  );
}
