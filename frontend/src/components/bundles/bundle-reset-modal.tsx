// 매핑 초기화 확인 창(사용자 결정 2026-12-29) - 지워지는 수(서버가 셈) · 남는 것 · 되돌리는 길을 아이콘으로 나누어 보이고, 묶음 제목을 그대로 쳐야 단추가 켜진다.
// 저장 한 번이라 Assign의 Ctrl+Z 한 번에 돌아온다. 창이 센 revision을 싣는다 - 그새 누가 저장했으면(409) 지우지 않고 수를 다시 센다.
"use client";

import { Eraser, FileDiff, FileText, Link2, Loader2, MessageSquareText, PencilLine, RotateCw, Settings2, ShieldCheck, SquarePlus, Undo2, Users, X, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { MorphButton } from "@/components/ui/morph-button";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { getMappingResetCounts, resetMappings, type Bundle, type MappingResetCounts } from "@/lib/api-bundles";
import { humanizeApiError } from "@/lib/api-errors";
import { loadBundle, noteMappingReset } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { INPUT_FIELD } from "@/lib/ui-classes";
import { useLoaded } from "@/lib/use-loaded";

type CountKey = Exclude<keyof MappingResetCounts, "revision">;

const REMOVED: readonly { key: CountKey; icon: LucideIcon; label: string }[] = [
  { key: "mappings", icon: Link2, label: "bundles.reset.mappings" },
  { key: "change_summaries", icon: FileDiff, label: "assign.card.summary" },
  { key: "justifications", icon: MessageSquareText, label: "assign.extra.title" },
  { key: "new_marks", icon: SquarePlus, label: "assign.tab.new" },
  { key: "rechecks", icon: RotateCw, label: "assign.chip.recheck" },
];

const KEPT = [
  { key: "documents", icon: FileText },
  { key: "edits", icon: PencilLine },
  { key: "members", icon: Users },
  { key: "settings", icon: Settings2 },
] as const;

export function BundleResetModal({ bundle, onClose }: { bundle: Bundle; onClose: () => void }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const counts = useLoaded(() => getMappingResetCounts(bundle.id), String(bundle.id));
  const isEmpty = counts.data !== null && REMOVED.every(({ key }) => counts.data?.[key] === 0);
  const canReset = counts.data !== null && !counts.isLoading && counts.error === null && !isEmpty && typed.trim() === bundle.title.trim() && !isBusy;

  const handleReset = async () => {
    if (!canReset || counts.data === null) return;
    setIsBusy(true);
    try {
      await resetMappings(bundle.id, counts.data.revision);
    } catch (err) {
      showToast(humanizeApiError(err, t), "error");
      // 지울 수가 달라졌다 - 창은 두고 다시 세어, 바뀐 수를 보고 정하게 한다
      if (err instanceof ApiError && (err.status === 409 || err.status === 422)) counts.reload();
      setIsBusy(false);
      return;
    }
    noteMappingReset(bundle.id);
    void loadBundle(bundle.id);
    showToast(t("bundles.reset.done"));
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
          <MorphButton icon={Eraser} label={t("bundles.reset.confirm")} tone="danger" revealLabel testId="bundle-reset-confirm" disabled={!canReset} onClick={() => void handleReset()} />
        </>
      }
    >
      <section className="reset-part" data-tone="danger">
        <h3 className="reset-head">
          <Eraser size={15} strokeWidth={1.5} aria-hidden />
          {t("bundles.reset.removed")}
        </h3>
        <dl className="reset-counts" data-testid="bundle-reset-counts" aria-busy={counts.isLoading}>
          {REMOVED.map(({ key, icon: Icon, label }) => (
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
      </section>
      <section className="reset-part">
        <h3 className="reset-head">
          <ShieldCheck size={15} strokeWidth={1.5} aria-hidden />
          {t("bundles.reset.kept")}
        </h3>
        <ul className="reset-kept" data-testid="bundle-reset-kept">
          {KEPT.map(({ key, icon: Icon }) => (
            <li key={key}>
              <Icon size={15} strokeWidth={1.5} aria-hidden />
              {t(`bundles.reset.kept.${key}`)}
            </li>
          ))}
        </ul>
      </section>
      <p className="reset-undo" data-testid="bundle-reset-undo">
        <Undo2 size={16} strokeWidth={1.5} aria-hidden />
        <span>{t(bundle.my_role === null ? "bundles.reset.undoOutsider" : "bundles.reset.undo")}</span>
      </p>
      <label className="block space-y-1">
        <span className="text-sm font-semibold text-ink-2">{t("bundles.delete.typeLabel", { title: bundle.title })}</span>
        <input type="text" data-testid="bundle-reset-type" className={INPUT_FIELD} value={typed} autoComplete="off" disabled={isEmpty} onChange={(event) => setTyped(event.target.value)} />
      </label>
    </Modal>
  );
}
