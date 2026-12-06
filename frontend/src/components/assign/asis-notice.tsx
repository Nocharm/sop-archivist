// 배정 화면의 As-is 손질 자리 둘 - 위쪽 띠의 번호 튐 알림(⚠ 몇 곳인지, 누르면 번호 튐 거름을 켜고 첫 자리로 - P6)과 As-is Tree 머리의 문단 Excel 단추(받기 · 되받기).
// ⚠ 수는 서버가 묶음마다 센 값을 더한 것이다(lib/asis-edit-model.ts countBreaks) - 화면이 차례를 다시 셈하지 않는다.
// 알림은 짧은 글만 보이고 풀이는 올리면 뜬다(좁은 띠에서는 아이콘과 수만, 알림 전체가 단추 - styles/assign.css .asg-notice).
// 문단 Excel은 As-is 문서 전부의 일이라 띠가 아니라 As-is Tree 머리의 도구다(D1 · D15 - 띠는 어느 폭에서도 한 줄).
"use client";

import { Download, FileSpreadsheet, TriangleAlert, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { Menu } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";

export function AsisNotice({ nBreaks, onOpenBreak }: { nBreaks: number; onOpenBreak: () => void }) {
  const { t } = useI18n();
  if (nBreaks <= 0) return null;
  return (
    <Tooltip label={`${t("assign.edit.breakNotice", { n: nBreaks })} · ${t("assign.edit.breakNoticeTip")}`}>
      <span className="pill warn asg-notice" role="status" aria-label={t("assign.edit.breakNotice", { n: nBreaks })} data-testid="assign-break-notice" data-count={nBreaks}>
        <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
        <span className="asg-strip-label" aria-hidden>
          {t("assign.edit.breakNotice", { n: nBreaks })}
        </span>
        <b className="asg-strip-count tabular-nums" aria-hidden>
          {nBreaks}
        </b>
        <button type="button" data-testid="assign-break-notice-open" onClick={onOpenBreak}>
          {t("assign.edit.breakNoticeOpen")}
        </button>
      </span>
    </Tooltip>
  );
}

interface ParagraphExcelToolProps {
  canWrite: boolean;
  /** 묶음의 As-is 전부를 문단 Excel로 받는다 */
  onDownload: () => void;
  onImport: () => void;
}

export function ParagraphExcelTool({ canWrite, onDownload, onImport }: ParagraphExcelToolProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Tooltip align="end" suppressed={isOpen} label={t("assign.edit.excel")}>
        <button ref={anchorRef} type="button" className="asg-tool" aria-haspopup="menu" aria-expanded={isOpen} aria-label={t("assign.edit.excel")} data-testid="assign-excel" onClick={() => setIsOpen((open) => !open)}>
          <FileSpreadsheet size={14} strokeWidth={1.5} aria-hidden />
        </button>
      </Tooltip>
      {isOpen && (
        <Menu anchorRef={anchorRef} onClose={() => setIsOpen(false)} testId="assign-excel-menu" align="end" label={t("assign.edit.excel")}>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            data-testid="assign-excel-download"
            onClick={() => {
              setIsOpen(false);
              onDownload();
            }}
          >
            <Download size={14} strokeWidth={1.5} aria-hidden />
            <span className="flex-1">{t("assign.edit.excelDownloadAll")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={!canWrite}
            data-testid="assign-excel-import"
            onClick={() => {
              setIsOpen(false);
              onImport();
            }}
          >
            <Upload size={14} strokeWidth={1.5} aria-hidden />
            <span className="flex-1">{t("assign.edit.excelImport")}</span>
          </button>
        </Menu>
      )}
    </>
  );
}
