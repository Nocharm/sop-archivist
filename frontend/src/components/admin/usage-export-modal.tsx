// 관리 > Usage > Export CSV 창 - 무엇(날 · 사람 · 요청 · 쓰기 넷 중 하나)과 달 범위(시작 달 ~ 끝 달)를 골라 CSV로 받는다. 거르기(묶음 · 사람)는 싣지 않는다 - 받은 파일에서 거른다.
"use client";

import { Download, Loader2, X } from "lucide-react";
import { useState } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { Select } from "@/components/ui/select";
import {
  fetchUsageExport,
  USAGE_EXPORT_KINDS,
  type UsageExportKind,
} from "@/lib/api-usage";
import { humanizeApiError } from "@/lib/api-errors";
import { formatKst } from "@/lib/datetime";
import { useI18n } from "@/lib/i18n";
import { saveBlob } from "@/lib/save-file";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "@/lib/ui-classes";
import { isExportRangeValid, listExportMonths } from "@/lib/usage-model";

const MONTH_COUNT = 24; // 고를 수 있는 달 수 - 서버 상한(한 번에 24달)과 같아 어떤 범위를 골라도 넘지 않는다

interface UsageExportModalProps {
  onClose: () => void;
}

export function UsageExportModal({ onClose }: UsageExportModalProps) {
  const { t } = useI18n();
  const [months] = useState(() =>
    listExportMonths(
      formatKst(new Date().toISOString()).slice(0, 7),
      MONTH_COUNT,
    ),
  );
  const [kind, setKind] = useState<UsageExportKind>("daily");
  const [from, setFrom] = useState(months[0]);
  const [to, setTo] = useState(months[0]);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const isValid = isExportRangeValid(from, to);
  const monthOptions = months.map((month) => ({ value: month, label: month }));

  const handleDownload = async () => {
    setIsBusy(true);
    setError(null);
    try {
      const { blob, fileName } = await fetchUsageExport(kind, from, to);
      saveBlob(blob, fileName ?? `usage-${kind}-${from}_${to}.csv`);
      onClose();
    } catch (caught) {
      setError(caught);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Modal
      title={t("usage.export.title")}
      testId="usage-export"
      isBusy={isBusy}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            disabled={isBusy}
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className={BUTTON_PRIMARY}
            data-testid="usage-export-download"
            disabled={isBusy || !isValid}
            onClick={() => void handleDownload()}
          >
            {isBusy ? (
              <Loader2
                size={15}
                strokeWidth={1.5}
                className="animate-spin"
                aria-hidden
              />
            ) : (
              <Download size={15} strokeWidth={1.5} aria-hidden />
            )}
            {t("usage.export.download")}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-semibold text-ink-2">
            {t("usage.export.kind")}
          </legend>
          <div
            className="adm-export-kinds"
            role="radiogroup"
            aria-label={t("usage.export.kind")}
          >
            {USAGE_EXPORT_KINDS.map((value) => (
              <label
                key={value}
                className="adm-export-kind"
                data-checked={kind === value}
              >
                <input
                  type="radio"
                  name="usage-export-kind"
                  value={value}
                  data-testid={`usage-export-kind-${value}`}
                  checked={kind === value}
                  onChange={() => setKind(value)}
                />
                <span className="adm-two">
                  <span className="font-semibold">
                    {t(`usage.export.kind.${value}`)}
                  </span>
                  <span className="adm-t2">
                    {t(`usage.export.kind.${value}.hint`)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="space-y-1.5">
          <span className="block text-sm font-semibold text-ink-2">
            {t("usage.export.period")}
          </span>
          <div className="flex items-center gap-2">
            <Select
              testId="usage-export-from"
              ariaLabel={t("usage.export.from")}
              value={from}
              options={monthOptions}
              width={120}
              mono
              onChange={setFrom}
            />
            <span aria-hidden>~</span>
            <Select
              testId="usage-export-to"
              ariaLabel={t("usage.export.to")}
              value={to}
              options={monthOptions}
              width={120}
              mono
              onChange={setTo}
            />
          </div>
          <span className="block text-xs text-ink-3">
            {isValid
              ? t("usage.export.periodHint")
              : t("usage.export.badRange")}
          </span>
        </div>
        {error !== null && (
          <InlineNotice tone="error" testId="usage-export-error">
            {humanizeApiError(error, t)}
          </InlineNotice>
        )}
      </div>
    </Modal>
  );
}
