// 관리 > 아이콘 사전(N6-R6, `reference.manage`) - 사전 목록(그림 · 두 언어 이름 · 출처, 이름 고치기 · 지우기)과 후보(템플릿의 작은 그림 ·
// 묶음에서 붙인 이름) · 뺀 것. 후보는 이름을 골라 **Add to dictionary**로 올리거나 **Dismiss**로 빼고, 뺀 것은 **Restore**로 후보로
// 되돌린다(U-e — 뺀 사람 · 때는 서버가 아는 것만). 사전에 올려도 묶음 이름은 그대로 이긴다.
// 후보 그림은 그 묶음 문서에서 읽는다 - 구성원이 아니어도 그림만 보이고 문서 글은 없다.
"use client";

import { BookMarked, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useState } from "react";

import { IconChip } from "@/components/assign/icon-chip";
import { InlineNotice } from "@/components/inline-notice";
import { PanelTitle } from "@/components/admin/panel-title";
import { CommitInput } from "@/components/ui/commit-input";
import { DataList, type DataColumn } from "@/components/ui/data-list";
import { EmptyState } from "@/components/ui/empty-state";
import { MorphButton } from "@/components/ui/morph-button";
import { showToast } from "@/components/ui/toast";
import { humanizeApiError, type TFunc } from "@/lib/api-errors";
import {
  addDictionaryIcon,
  deleteDictionaryIcon,
  dismissIconCandidate,
  getAdminIconImagePath,
  getAdminIcons,
  restoreIconCandidate,
  updateDictionaryIcon,
  type IconCandidate,
  type IconDictionaryEntry,
  type IconDismissed,
  type IconNameInput,
} from "@/lib/api-icons";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { useLoaded } from "@/lib/use-loaded";

const NAME_MAX = 100; // backend ICON_NAME_MAX

export function IconsPanel() {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => getAdminIcons(signal));
  const dictionary = loaded.data?.dictionary ?? null;
  const candidates = loaded.data?.candidates ?? null;
  const dismissed = loaded.data?.dismissed ?? null;

  // 올리기 · 빼기 · 되돌리기 · 지우기는 여러 목록을 함께 바꾸므로 다시 읽는다(줄 수가 적다). 이름 고치기는 칸이 응답 값을 따라간다
  async function run(action: () => Promise<unknown>, done: string): Promise<boolean> {
    try {
      await action();
      showToast(t(done));
      loaded.reload();
      return true;
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
      return false;
    }
  }

  async function rename(entry: IconDictionaryEntry, change: Partial<IconNameInput>): Promise<boolean> {
    return run(() => updateDictionaryIcon(entry.md5, { name_ko: change.name_ko ?? entry.name_ko, name_en: change.name_en ?? entry.name_en }), "admin.icons.saved");
  }

  const columns: DataColumn<IconDictionaryEntry>[] = [
    { key: "picture", header: t("admin.icons.colPicture"), nowrap: true, cell: (entry) => <AdminIcon md5={entry.md5} name={entry.name_en || entry.name_ko} /> },
    {
      key: "ko",
      header: t("admin.icons.colKo"),
      grow: true,
      minWidth: 160,
      card: "title",
      cell: (entry) => <CommitInput value={entry.name_ko} testId={`icons-dict-${entry.md5}-ko`} className="asg-field w-full" ariaLabel={t("admin.icons.colKo")} maxLength={NAME_MAX} onCommit={(next) => rename(entry, { name_ko: next })} />,
    },
    {
      key: "en",
      header: t("admin.icons.colEn"),
      grow: true,
      minWidth: 160,
      cell: (entry) => <CommitInput value={entry.name_en} testId={`icons-dict-${entry.md5}-en`} className="asg-field w-full" ariaLabel={t("admin.icons.colEn")} maxLength={NAME_MAX} onCommit={(next) => rename(entry, { name_en: next })} />,
    },
    { key: "origin", header: t("admin.icons.colOrigin"), nowrap: true, cell: (entry) => t(`admin.icons.origin.${entry.origin}`) },
    {
      key: "by",
      header: t("admin.icons.colBy"),
      nowrap: true,
      cell: (entry) => (
        <span className="grid text-xs">
          <span>{entry.created_by}</span>
          <span className="text-ink-3">{formatKst(entry.created_at)}</span>
        </span>
      ),
    },
    {
      key: "delete",
      header: "",
      nowrap: true,
      card: "actions",
      cell: (entry) => <MorphButton icon={Trash2} label={t("admin.icons.delete")} tone="danger" testId={`icons-dict-${entry.md5}-delete`} onClick={() => void run(() => deleteDictionaryIcon(entry.md5), "admin.icons.deleted")} />,
    },
  ];

  return (
    <section data-testid="icons-panel" className="space-y-6">
      <PanelTitle title={t("admin.tab.icons")} info={t("admin.icons.hint")} testId="icons-info" />
      {loaded.error !== null && (
        <InlineNotice testId="icons-admin-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      )}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{t("admin.icons.candidates")}</h3>
        {candidates !== null && candidates.length === 0 && <p className="text-sm text-ink-3" data-testid="icons-candidates-empty">{t("admin.icons.noCandidates")}</p>}
        {candidates !== null && candidates.length > 0 && (
          <ul className="grid gap-2" data-testid="icons-candidates">
            {candidates.map((candidate) => (
              <CandidateRow
                key={candidate.md5}
                candidate={candidate}
                t={t}
                onAdd={(input) => run(() => addDictionaryIcon(candidate.md5, input), "admin.icons.added")}
                onDismiss={() => void run(() => dismissIconCandidate(candidate.md5), "admin.icons.dismissed")}
              />
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{t("admin.icons.dictionary")}</h3>
        {dictionary !== null && dictionary.length === 0 && <EmptyState icon={BookMarked} testId="icons-dict-empty" title={t("admin.icons.empty")} body={t("admin.icons.emptyBody")} compact />}
        {(dictionary === null || dictionary.length > 0) && loaded.error === null && (
          <DataList view="table" rows={dictionary} columns={columns} getRowKey={(entry) => entry.md5} testId="icons-dict-table" rowTestId={(entry) => `icons-dict-${entry.md5}`} framed />
        )}
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{t("admin.icons.dismissedList")}</h3>
        {dismissed !== null && dismissed.length === 0 && <p className="text-sm text-ink-3" data-testid="icons-dismissed-empty">{t("admin.icons.noDismissed")}</p>}
        {dismissed !== null && dismissed.length > 0 && (
          <ul className="grid gap-2" data-testid="icons-dismissed">
            {dismissed.map((item) => (
              <DismissedRow key={item.md5} item={item} t={t} onRestore={() => run(() => restoreIconCandidate(item.md5), "admin.icons.restored")} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function CandidateRow({ candidate, t, onAdd, onDismiss }: { candidate: IconCandidate; t: TFunc; onAdd: (input: IconNameInput) => Promise<boolean>; onDismiss: () => void }) {
  const [nameKo, setNameKo] = useState(candidate.name_ko);
  const [nameEn, setNameEn] = useState(candidate.name_en);
  const [isSaving, setIsSaving] = useState(false);
  const input = { name_ko: nameKo.trim(), name_en: nameEn.trim() };
  const testBase = `icons-candidate-${candidate.md5}`;
  const variants = candidate.variants.map((variant) => `${[variant.name_ko, variant.name_en].filter(Boolean).join(" / ")} (${variant.bundles})`);
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-[var(--r-2)] border border-line p-3" data-testid={testBase}>
      <AdminIcon md5={candidate.md5} name={null} />
      <span className="grid min-w-0 flex-1 gap-0.5 text-sm">
        <span className="flex flex-wrap items-center gap-2">
          <span className="tag">{t(`admin.icons.origin.${candidate.origin}`)}</span>
          {candidate.bundles > 0 && <span className="text-ink-3">{t("admin.icons.bundles", { n: candidate.bundles })}</span>}
        </span>
        {variants.length > 0 && (
          <span className="truncate text-xs text-ink-3" data-testid={`${testBase}-variants`}>
            {variants.join(" · ")}
          </span>
        )}
      </span>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (isSaving || (input.name_ko === "" && input.name_en === "")) return;
          setIsSaving(true);
          void onAdd(input).finally(() => setIsSaving(false));
        }}
      >
        <input className="asg-field w-36" data-testid={`${testBase}-ko`} aria-label={t("admin.icons.colKo")} placeholder={t("admin.icons.colKo")} maxLength={NAME_MAX} value={nameKo} onChange={(event) => setNameKo(event.target.value)} />
        <input className="asg-field w-36" data-testid={`${testBase}-en`} aria-label={t("admin.icons.colEn")} placeholder={t("admin.icons.colEn")} maxLength={NAME_MAX} value={nameEn} onChange={(event) => setNameEn(event.target.value)} />
        <button type="submit" className="btn" data-testid={`${testBase}-add`} disabled={isSaving || (input.name_ko === "" && input.name_en === "")}>
          <Plus size={14} strokeWidth={1.5} aria-hidden />
          {t("admin.icons.add")}
        </button>
        <button type="button" className="btn ghost" data-testid={`${testBase}-dismiss`} disabled={isSaving} onClick={onDismiss}>
          <X size={14} strokeWidth={1.5} aria-hidden />
          {t("admin.icons.dismiss")}
        </button>
      </form>
    </li>
  );
}

function DismissedRow({ item, t, onRestore }: { item: IconDismissed; t: TFunc; onRestore: () => Promise<boolean> }) {
  const [isSaving, setIsSaving] = useState(false);
  const testBase = `icons-dismissed-${item.md5}`;
  const name = [item.name_ko, item.name_en].filter(Boolean).join(" / ");
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-[var(--r-2)] border border-line p-3" data-testid={testBase}>
      <AdminIcon md5={item.md5} name={null} />
      <span className="grid min-w-0 flex-1 gap-0.5 text-sm">
        <span className="flex flex-wrap items-center gap-2">
          <span className="tag">{t(`admin.icons.origin.${item.origin}`)}</span>
          {name !== "" && <span className="min-w-0 break-words" data-testid={`${testBase}-name`}>{name}</span>}
          {item.bundles > 0 && <span className="text-ink-3">{t("admin.icons.bundles", { n: item.bundles })}</span>}
        </span>
        {item.dismissed_by !== null && item.dismissed_at !== null && (
          <span className="text-xs text-ink-3" data-testid={`${testBase}-by`}>
            {t("admin.icons.dismissedBy", { who: item.dismissed_by, when: formatKst(item.dismissed_at) })}
          </span>
        )}
      </span>
      <button
        type="button"
        className="btn ghost"
        data-testid={`${testBase}-restore`}
        disabled={isSaving}
        onClick={() => {
          setIsSaving(true);
          void onRestore().finally(() => setIsSaving(false));
        }}
      >
        <RotateCcw size={14} strokeWidth={1.5} aria-hidden />
        {t("admin.icons.restore")}
      </button>
    </li>
  );
}

/** 관리 화면의 아이콘 그림 - 사전 행의 그림 또는 이름을 붙인 묶음 문서의 그림(GET /admin/icons/{md5}/image) */
function AdminIcon({ md5, name }: { md5: string; name: string | null }) {
  return <IconChip token={{ at: 0, md5, name }} imagePath={getAdminIconImagePath(md5)} />;
}
