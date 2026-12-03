// 관리 > 정답표 씨앗 > 정답표 가져오기 창 - 서버가 찾은 머리 줄과 역할 열을 보이고 사람이 열을 고쳐(Select) Import를 눌러야 가져온다(G9).
// 가져온 뒤에는 결과 수 · 못 맞춘 줄(위 200개)을 보인다 - 정답표의 빈틈은 메우라고 권하지 않는다(U12). 파일은 고를 때 읽어 둔 바이트를
// 그대로 다시 보낸다(K3, 서버는 파일을 남기지 않는다).
"use client";

import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { Select } from "@/components/ui/select";
import { showToast } from "@/components/ui/toast";
import { humanizeApiError } from "@/lib/api-errors";
import { importSeedSheet, listSeeds, SEED_ROLES, type SeedBundle, type SeedImportResult, type SeedLayout, type SeedRole, type SheetPreview } from "@/lib/api-seeds";
import { useI18n } from "@/lib/i18n";
import { buildColumnOptions, describeIssue, IMPORT_COUNT_KEYS, NO_COLUMN, pickFirstValue, setRoleColumn, WARN_COUNT_KEYS } from "@/lib/seeds-model";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "@/lib/ui-classes";

export interface PickedSheet {
  bytes: ArrayBuffer;
  fileName: string;
  preview: SheetPreview;
}

interface SeedImportModalProps {
  seed: SeedBundle;
  sheet: PickedSheet;
  onClose: () => void;
  /** 가져오기가 끝났다 - 목록이 다시 읽는다 */
  onImported: () => void;
}

function ImportResultView({ result }: { result: SeedImportResult }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3" data-testid="seeds-result">
      <div className="flex flex-wrap gap-1.5">
        {IMPORT_COUNT_KEYS.map((key) => (
          <span key={key} className={`pill ${WARN_COUNT_KEYS.has(key) && result.record[key] > 0 ? "warn" : "quiet"}`} data-testid={`seeds-count-${key}`} data-count={result.record[key]}>
            {t(`admin.seeds.count.${key}`)} <span className="tabular-nums">{result.record[key]}</span>
          </span>
        ))}
      </div>
      <p className="text-xs text-ink-3">{t("admin.seeds.gapNote")}</p>
      {result.kept_human_groups > 0 && (
        <InlineNotice testId="seeds-kept-human" tone="info">
          {t("admin.seeds.keptHuman", { n: result.kept_human_groups })}
        </InlineNotice>
      )}
      {result.unmatched.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold text-ink-2">{t("admin.seeds.unmatchedTitle")}</h3>
          <ul className="max-h-64 space-y-0.5 overflow-auto text-xs" data-testid="seeds-unmatched">
            {result.unmatched.map((row) => (
              <li key={`${row.row}-${row.reason}`} className="grid grid-cols-[64px_120px_minmax(0,1fr)] gap-2" data-testid={`seeds-unmatched-${row.row}`}>
                <span className="tabular-nums text-ink-3">{t("admin.seeds.row", { row: row.row })}</span>
                <span>{t(`admin.seeds.reason.${row.reason}`)}</span>
                <span className="break-words text-ink-2">{row.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function SeedImportModal({ seed, sheet, onClose, onImported }: SeedImportModalProps) {
  const { t } = useI18n();
  const [layout, setLayout] = useState<SeedLayout>(sheet.preview.layout);
  const [isBusy, setIsBusy] = useState(false);
  const [result, setResult] = useState<SeedImportResult | null>(null);
  const { preview } = sheet;
  const options = buildColumnOptions(preview.headers, t);
  const hasHeader = layout.header_row !== null;

  async function handleImport() {
    setIsBusy(true);
    try {
      // 문서를 올리면 묶음 revision이 오른다 - 가져오기 직전에 지금 값을 읽는다
      const fresh = (await listSeeds()).seeds.find((item) => item.id === seed.id);
      const out = await importSeedSheet(seed.id, { bytes: sheet.bytes, fileName: sheet.fileName, layout, revision: fresh?.revision ?? seed.revision });
      setResult(out);
      showToast(t("admin.seeds.imported"));
      onImported();
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setIsBusy(false);
    }
  }

  const footer =
    result === null ? (
      <>
        <button type="button" className={BUTTON_SECONDARY} data-testid="seeds-import-cancel" onClick={onClose} disabled={isBusy}>
          {t("admin.seeds.cancel")}
        </button>
        <button type="button" className={BUTTON_PRIMARY} data-testid="seeds-import-submit" onClick={() => void handleImport()} disabled={isBusy || !hasHeader}>
          {t("admin.seeds.importSubmit")}
        </button>
      </>
    ) : (
      <button type="button" className={BUTTON_PRIMARY} data-testid="seeds-result-close" onClick={onClose}>
        {t("admin.seeds.close")}
      </button>
    );

  return (
    <Modal
      title={t("admin.seeds.previewTitle")}
      subtitle={`${seed.code} · ${sheet.fileName}`}
      onClose={onClose}
      testId="seeds-import-modal"
      size="xl"
      isBusy={isBusy}
      footer={footer}
    >
      {result !== null ? (
        <ImportResultView result={result} />
      ) : (
        <div className="space-y-3">
          {hasHeader && (
            <p className="text-xs text-ink-2" data-testid="seeds-header-row">
              {t("admin.seeds.headerRow", { row: layout.header_row ?? 0, rows: preview.n_rows })}
            </p>
          )}
          {preview.issues.map((issue) => (
            <InlineNotice key={issue} testId={`seeds-issue-${issue}`} tone="error">
              {describeIssue(issue, t)}
            </InlineNotice>
          ))}
          {hasHeader && (
            <table className="w-full text-sm" data-testid="seeds-roles">
              <thead>
                <tr className="text-left text-xs text-ink-3">
                  <th className="py-1 pr-2 font-medium">{t("admin.seeds.colRole")}</th>
                  <th className="py-1 pr-2 font-medium">{t("admin.seeds.colColumn")}</th>
                  <th className="py-1 pr-2 font-medium">{t("admin.seeds.colFirst")}</th>
                </tr>
              </thead>
              <tbody>
                {SEED_ROLES.map((role: SeedRole) => (
                  <tr key={role} className="border-t border-line" data-testid={`seeds-role-row-${role}`}>
                    <td className="py-1 pr-2 whitespace-nowrap">{t(`admin.seeds.role.${role}`)}</td>
                    <td className="py-1 pr-2">
                      <Select<string>
                        testId={`seeds-role-${role}`}
                        ariaLabel={t(`admin.seeds.role.${role}`)}
                        size="sm"
                        value={layout.columns[role] ?? NO_COLUMN}
                        options={options}
                        onChange={(letter) => setLayout((prev) => setRoleColumn(prev, role, letter))}
                      />
                    </td>
                    <td className="max-w-0 truncate py-1 pr-2 text-ink-2" data-testid={`seeds-role-${role}-value`}>
                      {pickFirstValue(preview, layout, role)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="text-xs text-ink-3">{t("admin.seeds.fileNote")}</p>
        </div>
      )}
    </Modal>
  );
}
