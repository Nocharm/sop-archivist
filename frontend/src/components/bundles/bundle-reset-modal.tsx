// Bundle 초기화 창(사용자 결정 2026-12-29) - 어디까지 되돌릴지 단계로 고르고(뒤의 단계가 앞의 것을 품는다), 지워지는 수(서버가 셈) · 남는 것을 보인 뒤 묶음 제목을
// 그대로 쳐야 단추가 켜진다. 바로 앞 초기화가 남아 있으면 맨 위에서 되돌린다 - 그 뒤에 한 일이 있으면 잃는 수를 보이고 한 번 더 묻는다.
// 창이 센 revision을 싣는다 - 그새 누가 저장했으면(409) 지우지 않고 수를 다시 센다.
"use client";

import { Check, Eraser, EyeOff, FileDiff, FileText, History, Link2, Loader2, MessageSquareText, PencilLine, RotateCw, Settings2, ShieldCheck, SquarePlus, Undo2, Users, X, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { MorphButton } from "@/components/ui/morph-button";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { getBundleResetCounts, resetBundle, undoBundleReset, type Bundle, type BundleResetCounts, type ResetLevel, type ResetPrevious } from "@/lib/api-bundles";
import { humanizeApiError } from "@/lib/api-errors";
import { loadBundle, noteBundleReset } from "@/lib/bundle-store";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { INPUT_FIELD } from "@/lib/ui-classes";
import { useLoaded } from "@/lib/use-loaded";

const LEVELS: readonly { level: ResetLevel; icon: LucideIcon }[] = [
  { level: "mappings", icon: Link2 },
  { level: "edits", icon: PencilLine },
  { level: "all", icon: EyeOff },
];

type CountKey = Exclude<keyof BundleResetCounts, "revision" | "documents_kept" | "previous">;

/** from은 그것이 지워지기 시작하는 단계(LEVELS의 자리) */
const REMOVED: readonly { key: CountKey; icon: LucideIcon; label: string; from: number }[] = [
  { key: "mappings", icon: Link2, label: "bundles.reset.level.mappings", from: 0 },
  { key: "change_summaries", icon: FileDiff, label: "assign.card.summary", from: 0 },
  { key: "justifications", icon: MessageSquareText, label: "assign.extra.title", from: 0 },
  { key: "new_marks", icon: SquarePlus, label: "assign.tab.new", from: 0 },
  { key: "rechecks", icon: RotateCw, label: "assign.chip.recheck", from: 0 },
  { key: "edits", icon: PencilLine, label: "bundles.reset.edits", from: 1 },
  { key: "hidden_lines", icon: EyeOff, label: "bundles.reset.hidden", from: 2 },
];

/** until까지의 단계에서 남는다 */
const KEPT: readonly { icon: LucideIcon; label: string; until: number }[] = [
  { icon: FileText, label: "bundles.reset.kept.documents", until: 2 },
  { icon: Users, label: "bundles.reset.kept.members", until: 2 },
  { icon: Settings2, label: "bundles.reset.kept.settings", until: 2 },
  { icon: PencilLine, label: "bundles.reset.edits", until: 0 },
  { icon: EyeOff, label: "bundles.reset.hidden", until: 1 },
];

export function BundleResetModal({ bundle, onClose }: { bundle: Bundle; onClose: () => void }) {
  const { t } = useI18n();
  const [level, setLevel] = useState<ResetLevel>("mappings");
  const [typed, setTyped] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const counts = useLoaded(() => getBundleResetCounts(bundle.id), String(bundle.id));
  const depth = LEVELS.findIndex((item) => item.level === level);
  const removed = REMOVED.filter(({ from }) => from <= depth);
  const isEmpty = counts.data !== null && removed.every(({ key }) => counts.data?.[key] === 0);
  const canReset = counts.data !== null && !counts.isLoading && counts.error === null && !isEmpty && typed.trim() === bundle.title.trim() && !isBusy;

  const handleWrite = async (write: (revision: number) => Promise<unknown>, done: string) => {
    if (counts.data === null) return;
    setIsBusy(true);
    try {
      await write(counts.data.revision);
    } catch (err) {
      showToast(humanizeApiError(err, t), "error");
      // 지울 수가 달라졌다 - 창은 두고 다시 세어, 바뀐 수를 보고 정하게 한다
      if (err instanceof ApiError && (err.status === 409 || err.status === 422)) counts.reload();
      setIsBusy(false);
      return;
    }
    noteBundleReset(bundle.id);
    void loadBundle(bundle.id);
    showToast(done);
    onClose();
  };

  return (
    <Modal
      testId="bundle-reset-window"
      title={t("bundles.reset.title")}
      size="lg"
      onClose={onClose}
      isBusy={isBusy}
      footer={
        <>
          <button type="button" className="btn" data-testid="bundle-reset-cancel" disabled={isBusy} onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <MorphButton
            icon={Eraser}
            label={t("bundles.reset.confirm")}
            tone="danger"
            revealLabel
            testId="bundle-reset-confirm"
            disabled={!canReset}
            onClick={() => void handleWrite((revision) => resetBundle(bundle.id, revision, level), t("bundles.reset.done"))}
          />
        </>
      }
    >
      {counts.data?.previous && (
        <PreviousReset
          previous={counts.data.previous}
          isBusy={isBusy || counts.isLoading}
          onGoBack={() => void handleWrite((revision) => undoBundleReset(bundle.id, revision), t("bundles.reset.back.done"))}
        />
      )}
      <fieldset className="reset-levels">
        <legend>{t("bundles.reset.howFar")}</legend>
        {LEVELS.map(({ level: value, icon: Icon }, index) => (
          <label key={value} className="reset-level" data-cleared={index <= depth ? "" : undefined} data-testid={`bundle-reset-level-${value}`}>
            <input
              type="radio"
              name="reset-level"
              className="sr-only"
              checked={value === level}
              disabled={isBusy}
              data-modal-focus={value === level ? "" : undefined}
              onChange={() => setLevel(value)}
            />
            <span className="reset-level-no" aria-hidden>
              {index + 1}
            </span>
            <Icon size={18} strokeWidth={1.5} aria-hidden />
            <span className="reset-level-text">
              <b>{t(`bundles.reset.level.${value}`)}</b>
              <small>{t(`bundles.reset.level.${value}.hint`)}</small>
            </span>
            <span className="reset-level-state">{t(index <= depth ? "bundles.reset.cleared" : "bundles.reset.stays")}</span>
          </label>
        ))}
      </fieldset>
      <section className="reset-part" data-tone="danger">
        <h3 className="reset-head">
          <Eraser size={15} strokeWidth={1.5} aria-hidden />
          {t("bundles.reset.removed")}
        </h3>
        <dl className="reset-counts" data-testid="bundle-reset-counts" aria-busy={counts.isLoading}>
          {removed.map(({ key, icon: Icon, label }) => (
            <div key={key} className="reset-count" data-testid={`bundle-reset-count-${key}`} data-empty={counts.data?.[key] === 0 ? "" : undefined}>
              <Icon size={16} strokeWidth={1.5} aria-hidden />
              <dd>{counts.data === null ? counts.error === null ? <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden /> : "-" : counts.data[key].toLocaleString()}</dd>
              <dt>{t(label)}</dt>
            </div>
          ))}
        </dl>
        {counts.error !== null && (
          <InlineNotice testId="bundle-reset-error" tone="error">
            {humanizeApiError(counts.error, t)}
          </InlineNotice>
        )}
        {isEmpty && <p className="text-[13px] leading-5 text-ink-2" data-testid="bundle-reset-empty">{t("rule.reset_nothing")}</p>}
        {depth > 0 && counts.data !== null && counts.data.documents_kept > 0 && (
          <p className="text-[13px] leading-5 text-ink-2" data-testid="bundle-reset-documents-kept">{t("bundles.reset.documentsKept", { n: counts.data.documents_kept })}</p>
        )}
      </section>
      <section className="reset-part">
        <h3 className="reset-head">
          <ShieldCheck size={15} strokeWidth={1.5} aria-hidden />
          {t("bundles.reset.kept")}
        </h3>
        <ul className="reset-kept" data-testid="bundle-reset-kept">
          {KEPT.filter(({ until }) => depth <= until).map(({ label, icon: Icon }) => (
            <li key={label}>
              <Icon size={15} strokeWidth={1.5} aria-hidden />
              {t(label)}
            </li>
          ))}
        </ul>
      </section>
      <p className="reset-undo" data-testid="bundle-reset-undo">
        <Undo2 size={16} strokeWidth={1.5} aria-hidden />
        <span>{t("bundles.reset.undo")}</span>
      </p>
      <label className="block space-y-1">
        <span className="text-sm font-semibold text-ink-2">{t("bundles.delete.typeLabel", { title: bundle.title })}</span>
        <input type="text" data-testid="bundle-reset-type" className={INPUT_FIELD} value={typed} autoComplete="off" disabled={isEmpty} onChange={(event) => setTyped(event.target.value)} />
      </label>
    </Modal>
  );
}

/** 바로 앞 초기화 - 그 뒤에 한 일이 없으면 바로 되돌리고, 있으면 잃는 수를 보이며 한 번 더 묻는다 */
function PreviousReset({ previous, isBusy, onGoBack }: { previous: ResetPrevious; isBusy: boolean; onGoBack: () => void }) {
  const { t } = useI18n();
  const [isAsking, setIsAsking] = useState(false);
  const facts = [
    { key: "mappings", n: previous.mappings_removed },
    { key: "edits", n: previous.edits_removed },
    { key: "missing", n: previous.mappings_missing },
  ].filter(({ n }) => n > 0);
  return (
    <section className="reset-part" data-testid="bundle-reset-previous">
      <div className="flex items-center gap-3">
        <h3 className="reset-head min-w-0 flex-1">
          <History size={15} strokeWidth={1.5} aria-hidden />
          <span>{t("bundles.reset.back.when", { at: formatKst(previous.reset_at), actor: previous.reset_by, level: t(`bundles.reset.level.${previous.level}`) })}</span>
        </h3>
        <button type="button" className="btn" data-testid="bundle-reset-back" disabled={isBusy || isAsking} onClick={() => (facts.length > 0 ? setIsAsking(true) : onGoBack())}>
          <Undo2 size={16} strokeWidth={1.5} aria-hidden />
          {t("bundles.reset.back")}
        </button>
      </div>
      {facts.length > 0 && (
        <div className="flex items-center gap-3">
          <ul className="reset-lost" data-testid="bundle-reset-back-lost">
            {facts.map(({ key, n }) => (
              <li key={key}>{t(`bundles.reset.back.${key}`, { n })}</li>
            ))}
          </ul>
          {isAsking && (
            <button type="button" className="btn danger" data-testid="bundle-reset-back-confirm" disabled={isBusy} onClick={onGoBack}>
              <Check size={16} strokeWidth={1.5} aria-hidden />
              {t("bundles.reset.back.anyway")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
