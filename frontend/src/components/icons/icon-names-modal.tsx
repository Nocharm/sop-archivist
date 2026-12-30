// 아이콘 이름 창(N6-R5, 사용자 요청 2026-12-11 - 페이지가 아닌 창, Save로 닫기) - 이름 없는 종류를 나온 수가 많은 차례로 보이고 종류마다 이름 하나를 적는다.
// 칸은 적기만 하고 Save가 바뀐 칸을 차례로 저장한 뒤 닫는다(× · Esc · 바깥은 고친 것을 버린다 - 고친 것이 있으면 한 번 묻는다). 이름을 저장하면 그 묶음의
// 같은 그림이 모두 따라간다(서버가 읽을 때 이름을 싣는다). 이름 있는 종류는 아래에 접어 두고 거기서도 고친다(사전 이름은 묶음 이름으로 덮는다).
// 다른 묶음에서 붙인 이름은 제안으로만 보이고 누르면 그 칸에 적는다. 창은 BundleStage가 하나만 그리고 여는 곳은 lib/use-icon-names.ts openIconNames.
"use client";

import { ChevronDown, ChevronRight, Shapes, X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { IconPicture } from "@/components/assign/icon-chip";
import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { showToast } from "@/components/ui/toast";
import { humanizeApiError } from "@/lib/api-errors";
import { getBundleIcons, getDocumentImagePath, putBundleIconName, type BundleIcon, type BundleIcons } from "@/lib/api-icons";
import { setBundleRevision } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { listIconNameChanges, readShownIconName, splitBundleIcons } from "@/lib/icon-model";
import { INPUT_FIELD } from "@/lib/ui-classes";
import { announceIconNamesSaved, closeIconNames, useIconNamesOpen } from "@/lib/use-icon-names";
import { useLoaded } from "@/lib/use-loaded";

const NAME_MAX = 100; // backend ICON_NAME_MAX

/** 묶음 화면의 틀이 그린다 - 그 묶음의 창이 열렸을 때만 */
export function IconNamesHost({ bundleId, canWrite }: { bundleId: number; canWrite: boolean }) {
  const isOpen = useIconNamesOpen(bundleId);
  return isOpen ? <IconNamesModal bundleId={bundleId} canWrite={canWrite} /> : null;
}

function IconNamesModal({ bundleId, canWrite }: { bundleId: number; canWrite: boolean }) {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => getBundleIcons(bundleId, signal), String(bundleId));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [isNamedOpen, setIsNamedOpen] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [isAskingDiscard, setAskingDiscard] = useState(false);
  const board = loaded.data;
  const changes = board === null ? [] : listIconNameChanges(board.kinds, drafts);

  function requestClose() {
    if (changes.length > 0) setAskingDiscard(true);
    else closeIconNames();
  }

  async function handleSave() {
    if (board === null || changes.length === 0) {
      closeIconNames();
      return;
    }
    setSaving(true);
    let revision = board.bundle_revision;
    let done = 0;
    try {
      for (const change of changes) {
        const out: BundleIcons = await putBundleIconName(bundleId, change.md5, revision, { name: change.name });
        revision = out.bundle_revision;
        done += 1;
      }
      setBundleRevision(bundleId, revision);
      showToast(t("icons.savedN", { n: done }));
      announceIconNamesSaved(bundleId);
      closeIconNames();
    } catch (error) {
      // 앞에서 저장한 것은 남는다 - 판을 다시 읽고 고친 칸은 그대로 두어 다시 Save할 수 있게
      showToast(humanizeApiError(error, t), "error");
      if (done > 0) {
        setBundleRevision(bundleId, revision);
        announceIconNamesSaved(bundleId);
      }
      loaded.reload();
    } finally {
      setSaving(false);
    }
  }

  const footer = (
    <>
      <button type="button" className="btn" data-testid="icons-cancel" disabled={isSaving} onClick={requestClose}>
        <X size={16} strokeWidth={1.5} aria-hidden />
        {t("common.cancel")}
      </button>
      {canWrite && (
        <button type="button" className="btn pri" data-testid="icons-save" data-changes={changes.length} disabled={isSaving || board === null} onClick={() => void handleSave()}>
          {changes.length > 0 ? t("icons.saveN", { n: changes.length }) : t("icons.save")}
        </button>
      )}
    </>
  );

  return (
    <>
      <Modal title={t("icons.modalTitle")} onClose={requestClose} testId="icons-modal" size="xl" footer={footer} isBusy={isSaving}>
        <IconNamesBody
          board={board}
          error={loaded.error}
          drafts={drafts}
          canWrite={canWrite && !isSaving}
          isNamedOpen={isNamedOpen}
          onToggleNamed={() => setIsNamedOpen((open) => !open)}
          onDraft={(md5, value) => setDrafts((prev) => ({ ...prev, [md5]: value }))}
          onSaveShortcut={() => void handleSave()}
        />
      </Modal>
      {isAskingDiscard && (
        <ConfirmModal
          title={t("icons.discardTitle")}
          summary={t("icons.discardBody", { n: changes.length })}
          confirmLabel={t("icons.discard")}
          danger
          testId="icons-discard"
          onConfirm={() => {
            setAskingDiscard(false);
            closeIconNames();
          }}
          onClose={() => setAskingDiscard(false)}
        />
      )}
    </>
  );
}

interface IconNamesBodyProps {
  board: BundleIcons | null;
  error: unknown;
  drafts: Readonly<Record<string, string>>;
  canWrite: boolean;
  isNamedOpen: boolean;
  onToggleNamed: () => void;
  onDraft: (md5: string, value: string) => void;
  onSaveShortcut: () => void;
}

function IconNamesBody({ board, error, drafts, canWrite, isNamedOpen, onToggleNamed, onDraft, onSaveShortcut }: IconNamesBodyProps) {
  const { t } = useI18n();
  if (board === null) {
    if (error !== null && error !== undefined) {
      return (
        <InlineNotice testId="icons-error" tone="error">
          {humanizeApiError(error, t)}
        </InlineNotice>
      );
    }
    return <span className="sk block h-10 w-full" aria-hidden data-testid="icons-loading" />;
  }
  if (board.kinds.length === 0) return <EmptyState icon={Shapes} testId="icons-empty" title={t("icons.empty")} body={t("icons.emptyBody")} compact />;
  const { unnamed, named } = splitBundleIcons(board.kinds);
  const row = (kind: BundleIcon) => (
    <IconKindRow key={kind.md5} kind={kind} value={drafts[kind.md5] ?? readShownIconName(kind)} canWrite={canWrite} onChange={(value) => onDraft(kind.md5, value)} onSaveShortcut={onSaveShortcut} />
  );
  return (
    <div className="space-y-4" data-testid="icons-board" data-unnamed={board.unnamed}>
      <p className="text-sm text-ink-2">{t("icons.hint")}</p>
      {unnamed.length === 0 ? (
        <InlineNotice testId="icons-all-named" tone="info">
          {t("icons.allNamed")}
        </InlineNotice>
      ) : (
        <ul className="grid gap-2" data-icon-names="" data-testid="icons-unnamed">
          {unnamed.map(row)}
        </ul>
      )}
      {named.length > 0 && (
        <div className="grid gap-2">
          <button type="button" className="btn ghost w-fit" aria-expanded={isNamedOpen} data-testid="icons-named-toggle" onClick={onToggleNamed}>
            {isNamedOpen ? <ChevronDown size={14} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={14} strokeWidth={1.5} aria-hidden />}
            {t("icons.named", { n: named.length })}
          </button>
          {isNamedOpen && (
            <ul className="grid gap-2" data-icon-names="" data-testid="icons-named">
              {named.map(row)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Enter는 다음 이름 칸으로(저장은 Save · Ctrl+Enter) - 마지막 칸이면 Save로 */
function moveToNextName(event: KeyboardEvent<HTMLInputElement>, onSaveShortcut: () => void) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  if (event.ctrlKey || event.metaKey) {
    onSaveShortcut();
    return;
  }
  const inputs = [...(event.currentTarget.closest("[role=dialog]")?.querySelectorAll<HTMLInputElement>("[data-icon-names] input:not(:disabled)") ?? [])];
  const next = inputs[inputs.indexOf(event.currentTarget) + 1];
  if (next !== undefined) next.focus();
  else event.currentTarget.closest("[role=dialog]")?.querySelector<HTMLButtonElement>('[data-testid="icons-save"]')?.focus();
}

interface IconKindRowProps {
  kind: BundleIcon;
  value: string;
  canWrite: boolean;
  onChange: (value: string) => void;
  onSaveShortcut: () => void;
}

function IconKindRow({ kind, value, canWrite, onChange, onSaveShortcut }: IconKindRowProps) {
  const { t } = useI18n();
  const testBase = `icons-kind-${kind.md5}`;
  const isChanged = value.trim() !== readShownIconName(kind);
  return (
    <li className="grid gap-1 rounded-[var(--r-2)] border border-line px-3 py-2" data-testid={testBase} data-named={kind.name !== null ? "" : undefined} data-changed={isChanged ? "" : undefined}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="icon-tile" data-unnamed={kind.name === null ? "" : undefined} aria-hidden>
          <IconPicture imagePath={getDocumentImagePath(kind.document_id, kind.md5)} />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5 sm:grid-cols-[minmax(160px,320px)_minmax(0,1fr)] sm:items-center sm:gap-3">
          <input
            className={INPUT_FIELD}
            value={value}
            maxLength={NAME_MAX}
            placeholder={t("icons.nameThis")}
            aria-label={t("icons.nameThis")}
            disabled={!canWrite}
            data-testid={`${testBase}-name`}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => moveToNextName(event, onSaveShortcut)}
          />
          <span className="truncate text-xs text-ink-3" data-testid={`${testBase}-places`}>
            {kind.places.join(" · ")}
          </span>
        </div>
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <span className="tabular-nums text-ink-3">{t("icons.count", { n: kind.count })}</span>
          {kind.source !== null && <span className="tag">{t(`icons.source.${kind.source}`)}</span>}
        </span>
      </div>
      {canWrite && kind.suggestion !== null && (
        <button type="button" className="w-fit text-left text-xs text-accent underline" data-testid={`${testBase}-suggestion`} onClick={() => onChange(kind.suggestion?.name ?? "")}>
          {t("icons.suggestion", { name: kind.suggestion.name })} - {t("icons.useSuggestion")}
        </button>
      )}
    </li>
  );
}
