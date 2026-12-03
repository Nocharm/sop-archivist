// 묶음 아이콘 판(N6-R5) - 이름 없는 아이콘 종류를 나온 수가 많은 차례로 보이고 묶음 출력 언어로 이름을 붙인다. 이름을 저장하면 그 묶음의
// 같은 그림이 모두 따라간다(서버가 읽을 때 이름을 싣는다). 이름 있는 종류는 아래에 접어 두고 거기서도 고친다(사전 이름은 묶음 이름으로 덮는다).
// 다른 묶음에서 붙인 이름은 제안으로만 보이고 누르면 이 묶음의 이름으로 저장한다. 판은 /bundles/[id]/icons와 배정 화면의 창이 함께 쓴다.
"use client";

import { ChevronDown, ChevronRight, Shapes } from "lucide-react";
import { useState } from "react";

import { IconPicture } from "@/components/assign/icon-chip";
import { InlineNotice } from "@/components/inline-notice";
import { EmptyState } from "@/components/ui/empty-state";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { humanizeApiError, type TFunc } from "@/lib/api-errors";
import { getBundleIcons, getDocumentImagePath, putBundleIconName, type BundleIcon, type BundleIcons, type IconNameInput } from "@/lib/api-icons";
import { setBundleRevision } from "@/lib/bundle-store";
import { useI18n } from "@/lib/i18n";
import { buildIconNameInput, splitBundleIcons } from "@/lib/icon-model";
import { useLoaded } from "@/lib/use-loaded";

const NAME_MAX = 100; // backend ICON_NAME_MAX

interface IconBoardProps {
  bundleId: number;
  lang: "ko" | "en";
  canWrite: boolean;
  /** 이름을 저장했다 - 배정 화면이 줄 칩을 다시 읽는다 */
  onChanged?: () => void;
}

export function IconBoard({ bundleId, lang, canWrite, onChanged }: IconBoardProps) {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => getBundleIcons(bundleId, signal), String(bundleId));
  // 저장 응답(판 전체)을 다시 읽지 않고 그대로 보인다 - 이 판의 쓰기는 여기서만 난다
  const [saved, setSaved] = useState<BundleIcons | null>(null);
  const [isNamedOpen, setIsNamedOpen] = useState(false);
  const board = saved ?? loaded.data;

  async function save(kind: BundleIcon, input: IconNameInput): Promise<boolean> {
    if (board === null) return false;
    try {
      const out = await putBundleIconName(bundleId, kind.md5, board.bundle_revision, input);
      setSaved(out);
      setBundleRevision(bundleId, out.bundle_revision);
      showToast(t(input.name_ko === "" && input.name_en === "" ? "icons.cleared" : "icons.saved"));
      onChanged?.();
      return true;
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
        setSaved(null);
        loaded.reload();
      }
      return false;
    }
  }

  if (board === null) {
    if (loaded.error !== null) {
      return (
        <InlineNotice testId="icons-error" tone="error">
          {humanizeApiError(loaded.error, t)}
        </InlineNotice>
      );
    }
    return <span className="sk block h-10 w-full" aria-hidden data-testid="icons-loading" />;
  }
  if (board.kinds.length === 0) return <EmptyState icon={Shapes} testId="icons-empty" title={t("icons.empty")} body={t("icons.emptyBody")} compact />;
  const { unnamed, named } = splitBundleIcons(board.kinds);
  return (
    <div className="space-y-4" data-testid="icons-board" data-unnamed={board.unnamed}>
      <p className="text-sm text-ink-2">{t("icons.hint")}</p>
      {unnamed.length === 0 ? (
        <InlineNotice testId="icons-all-named" tone="info">
          {t("icons.allNamed")}
        </InlineNotice>
      ) : (
        <ul className="grid gap-2" data-testid="icons-unnamed">
          {unnamed.map((kind) => (
            <IconKindRow key={kind.md5} kind={kind} lang={lang} canWrite={canWrite} t={t} onSave={(input) => save(kind, input)} />
          ))}
        </ul>
      )}
      {named.length > 0 && (
        <div className="grid gap-2">
          <button type="button" className="btn ghost w-fit" aria-expanded={isNamedOpen} data-testid="icons-named-toggle" onClick={() => setIsNamedOpen((open) => !open)}>
            {isNamedOpen ? <ChevronDown size={14} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={14} strokeWidth={1.5} aria-hidden />}
            {t("icons.named", { n: named.length })}
          </button>
          {isNamedOpen && (
            <ul className="grid gap-2" data-testid="icons-named">
              {named.map((kind) => (
                <IconKindRow key={kind.md5} kind={kind} lang={lang} canWrite={canWrite} t={t} onSave={(input) => save(kind, input)} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

interface IconKindRowProps {
  kind: BundleIcon;
  lang: "ko" | "en";
  canWrite: boolean;
  t: TFunc;
  onSave: (input: IconNameInput) => Promise<boolean>;
}

function IconKindRow({ kind, lang, canWrite, t, onSave }: IconKindRowProps) {
  const other = lang === "ko" ? "en" : "ko";
  const ownName = lang === "ko" ? kind.name_ko : kind.name_en;
  const otherName = lang === "ko" ? kind.name_en : kind.name_ko;
  // 이름 있는 종류는 지금 이름(사전 이름이면 그것)을 처음 값으로 - 고치면 묶음 이름이 된다
  const [draft, setDraft] = useState(ownName || (kind.source === "dictionary" ? (kind.name ?? "") : ""));
  const [otherDraft, setOtherDraft] = useState(otherName);
  const [isOtherOpen, setIsOtherOpen] = useState(otherName !== "");
  const [isSaving, setIsSaving] = useState(false);
  const input = buildIconNameInput(lang, draft, otherDraft);
  const isEmpty = input.name_ko === "" && input.name_en === "";
  const testBase = `icons-kind-${kind.md5}`;

  async function submit(next: IconNameInput) {
    setIsSaving(true);
    await onSave(next);
    setIsSaving(false);
  }

  return (
    <li className="grid gap-2 rounded-[var(--r-2)] border border-line p-3" data-testid={testBase} data-named={kind.name !== null ? "" : undefined}>
      <div className="flex flex-wrap items-center gap-3">
        <IconTile bundleKind={kind} />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex flex-wrap items-center gap-2 text-sm">
            <b className={kind.name === null ? "font-medium text-ink-3" : "font-medium"} data-testid={`${testBase}-name`}>
              {kind.name ?? t("icons.unnamed")}
            </b>
            <span className="tabular-nums text-ink-3">{t("icons.count", { n: kind.count })}</span>
            {kind.source !== null && <span className="tag">{t(`icons.source.${kind.source}`)}</span>}
          </span>
          <span className="truncate text-xs text-ink-3" data-testid={`${testBase}-places`}>
            {kind.places.join(" · ")}
          </span>
        </div>
        {canWrite && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!isEmpty && !isSaving) void submit(input);
            }}
          >
            <input
              className="asg-field w-44"
              data-testid={`${testBase}-input`}
              aria-label={t(`bundles.lang.${lang}`)}
              placeholder={t("icons.namePlaceholder")}
              maxLength={NAME_MAX}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button type="submit" className="btn" data-testid={`${testBase}-save`} disabled={isEmpty || isSaving}>
              {t("icons.save")}
            </button>
            {kind.source === "bundle" && (
              <button type="button" className="btn ghost" data-testid={`${testBase}-clear`} disabled={isSaving} onClick={() => void submit({ name_ko: "", name_en: "" })}>
                {t("icons.clear")}
              </button>
            )}
          </form>
        )}
      </div>
      {canWrite && kind.suggestion !== null && (
        <button
          type="button"
          className="w-fit text-left text-xs text-accent underline"
          data-testid={`${testBase}-suggestion`}
          disabled={isSaving}
          onClick={() => void submit({ name_ko: kind.suggestion?.name_ko ?? "", name_en: kind.suggestion?.name_en ?? "" })}
        >
          {t("icons.suggestion", { name: kind.suggestion.name })} — {t("icons.useSuggestion")}
        </button>
      )}
      {canWrite && (
        <div className="grid gap-1">
          <button type="button" className="w-fit text-xs text-ink-3 underline" aria-expanded={isOtherOpen} data-testid={`${testBase}-other-toggle`} onClick={() => setIsOtherOpen((open) => !open)}>
            {t("icons.otherLang", { lang: t(`bundles.lang.${other}`) })}
          </button>
          {isOtherOpen && (
            <input
              className="asg-field w-44"
              data-testid={`${testBase}-other-input`}
              aria-label={t(`bundles.lang.${other}`)}
              placeholder={t("icons.namePlaceholder")}
              maxLength={NAME_MAX}
              value={otherDraft}
              onChange={(event) => setOtherDraft(event.target.value)}
            />
          )}
        </div>
      )}
    </li>
  );
}

function IconTile({ bundleKind }: { bundleKind: BundleIcon }) {
  return (
    <span className="icon-tile" data-unnamed={bundleKind.name === null ? "" : undefined} aria-hidden>
      <IconPicture imagePath={getDocumentImagePath(bundleKind.document_id, bundleKind.md5)} />
    </span>
  );
}
