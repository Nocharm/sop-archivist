// 결과 표 위의 보기 단추 둘(사용자 결정 2026-12-30) - Export와 배정 화면 바닥 시트가 함께 쓴다.
// 행 묶기(One row | Row each)는 묶음의 값이라 표와 Excel이 함께 바뀌고, To-be Title 열은 이 브라우저의 표에서만 숨긴다(Excel에는 늘 있다).
"use client";

import { Rows3, SquareMenu, TextInitial } from "lucide-react";
import { useState } from "react";

import { showToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { humanizeApiError } from "@/lib/api-errors";
import { setRowLayout, type PreviewSheet, type RowLayout } from "@/lib/api-export";
import { joinExportLine } from "@/lib/export-undo";
import { useI18n } from "@/lib/i18n";
import { setSheetTitle, useSheetTitle } from "@/lib/sheet-view-prefs";

const LAYOUTS = [
  { id: "one", Icon: SquareMenu },
  { id: "each", Icon: Rows3 },
] as const;

interface RowLayoutToggleProps {
  bundleId: number;
  /** 서버의 지금 값 - 미리보기를 받기 전이면 undefined */
  layout: RowLayout | undefined;
  canWrite: boolean;
  testId: string;
  /** 바꿨다 - 표를 다시 읽는다 */
  onChanged: () => void;
}

export function RowLayoutToggle({ bundleId, layout, canWrite, testId, onChanged }: RowLayoutToggleProps) {
  const { t } = useI18n();
  const [wanted, setWanted] = useState<RowLayout | null>(null); // 누른 값 - 표를 다시 읽을 때까지 눌린 채로 보인다
  if (layout === undefined) return null;
  if (wanted === layout) setWanted(null);

  async function choose(next: RowLayout) {
    if (next === (wanted ?? layout)) return;
    setWanted(next);
    try {
      await joinExportLine(bundleId, setRowLayout(bundleId, next));
      onChanged();
    } catch (error) {
      setWanted(null);
      showToast(humanizeApiError(error, t), "error");
    }
  }

  return (
    <span className="sv-layout" role="group" aria-label={t("export.layout.label")} data-testid={testId}>
      <span>{t("export.layout.label")}</span>
      <span className="view-seg">
        {LAYOUTS.map(({ id, Icon }) => (
          <Tooltip key={id} label={t(canWrite ? `export.layout.${id}Tip` : "export.layout.locked")}>
            <button
              type="button"
              aria-pressed={(wanted ?? layout) === id}
              disabled={!canWrite}
              data-testid={`${testId}-${id}`}
              onClick={(event) => {
                event.currentTarget.blur(); // 바닥 시트의 다음 Space가 이 단추를 누르지 않게
                void choose(id);
              }}
            >
              <Icon size={14} strokeWidth={1.75} aria-hidden />
              {t(`export.layout.${id}`)}
            </button>
          </Tooltip>
        ))}
      </span>
    </span>
  );
}

/** To-be Title 열 보이기 - 표(viewKey = 그 SheetPreview의 testId)와 같은 기억을 읽고 쓴다 */
export function SheetTitleToggle({ sheet, viewKey, testId }: { sheet: PreviewSheet | null | undefined; viewKey: string; testId: string }) {
  const { t } = useI18n();
  const isShown = useSheetTitle(viewKey);
  if (sheet?.column_keys?.includes("title") !== true || !sheet.column_keys.includes("to_step_no")) return null;
  return (
    <Tooltip label={t(isShown ? "export.preview.titleOn" : "export.preview.titleOff")}>
      <button
        type="button"
        className="btn ghost h-7 flex-none sv-fit"
        aria-pressed={isShown}
        data-testid={testId}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setSheetTitle(viewKey, !isShown)}
      >
        <TextInitial size={14} strokeWidth={1.75} aria-hidden />
        {t("export.preview.title")}
      </button>
    </Tooltip>
  );
}
