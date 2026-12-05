// 배정 화면 위쪽 줄의 As-is 손질 자리 - 번호 차례가 튄 곳(⚠)이 몇 개인지와 첫 자리로 가는 단추, 문단 Excel 받기 · 되받기.
// ⚠ 수는 서버가 묶음마다 센 값을 더한 것이다(lib/asis-edit-model.ts countBreaks) - 화면이 차례를 다시 셈하지 않는다.
// 좁은 띠에서는 아이콘과 수만 남고 알림 전체가 단추가 된다(styles/assign.css .asg-notice) - 올리면 글이 뜬다. 문단 Excel 단추도 아이콘만 남는다.
"use client";

import { Download, FileSpreadsheet, TriangleAlert, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { Menu } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";

interface AsisNoticeProps {
  /** 번호 차례가 튄 곳의 수 */
  nBreaks: number;
  canWrite: boolean;
  onOpenBreak: () => void;
  /** 묶음의 As-is 전부를 문단 Excel로 받는다 */
  onDownload: () => void;
  onImport: () => void;
}

export function AsisNotice({ nBreaks, canWrite, onOpenBreak, onDownload, onImport }: AsisNoticeProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      {nBreaks > 0 && (
        <Tooltip whenClipped label={t("assign.edit.breakNotice", { n: nBreaks })}>
          <span className="pill warn asg-notice" role="status" data-testid="assign-break-notice" data-count={nBreaks}>
            <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
            <span className="asg-strip-label" data-clip>
              {t("assign.edit.breakNotice", { n: nBreaks })}
            </span>
            <b className="asg-strip-count tabular-nums" aria-hidden>
              {nBreaks}
            </b>
            <button type="button" className="ml-1 underline" data-testid="assign-break-notice-open" onClick={onOpenBreak}>
              {t("assign.edit.breakNoticeOpen")}
            </button>
          </span>
        </Tooltip>
      )}
      <Tooltip whenClipped suppressed={isOpen} label={t("assign.edit.excel")}>
        <button ref={anchorRef} type="button" className="btn ghost" aria-haspopup="menu" aria-expanded={isOpen} aria-label={t("assign.edit.excel")} data-testid="assign-excel" onClick={() => setIsOpen((open) => !open)}>
          <FileSpreadsheet size={14} strokeWidth={1.5} aria-hidden />
          <span className="asg-strip-label" data-clip>
            {t("assign.edit.excel")}
          </span>
        </button>
      </Tooltip>
      {isOpen && (
        <Menu anchorRef={anchorRef} onClose={() => setIsOpen(false)} testId="assign-excel-menu" align="start" label={t("assign.edit.excel")}>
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
