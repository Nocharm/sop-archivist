// 배정 화면의 원본 칸 - 커서 묶음이 든 As-is 문서의 원본을 종이 모양으로 보이고, 고른 묶음(또는 줄)의 문단 · 표 칸을 칠해 그 자리로 간다.
// 자리와 번호는 이미 받은 /asis 응답의 줄 값(xml_path · number)이다 - 따로 묻지 않고 화면이 셈하지 않는다. 그리기 · 따라가기는 components/original/original-view.tsx.
// 넓은 화면에서는 세 칸 아래 시트, 좁은 화면(1180px 아래)에서는 To-be 나무 자리에 선다(styles/assign.css .asg-original).
"use client";

import { FileText, X } from "lucide-react";
import { useMemo } from "react";

import { OriginalView } from "@/components/original/original-view";
import { EmptyState } from "@/components/ui/empty-state";
import { Tooltip } from "@/components/ui/tooltip";
import type { AsisDocument } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import { readLineNumbers } from "@/lib/original-numbering-model";
import { listLinePlaces } from "@/lib/original-place-model";
import { BUTTON_ICON } from "@/lib/ui-classes";

interface OriginalPaneProps {
  /** 보일 문서와 칠할 줄들(lib/assign-model readOriginalPick) - 고른 것이 없으면 null */
  subject: { document: AsisDocument; lineIds: readonly number[] } | null;
  /** 글쇠를 꾹 눌러 옮기는 중 - 움직임 없이 바로 간다 */
  repeating: boolean;
  onClose: () => void;
}

export function OriginalPane({ subject, repeating, onClose }: OriginalPaneProps) {
  const { t } = useI18n();
  const document = subject?.document ?? null;
  // 문서 객체가 같으면 같은 배열 · 표다 - 커서를 옮길 때마다 자리 서명을 다시 짓지 않는다(손질로 문서가 갈리면 새로 짓는다)
  const places = useMemo(() => (document === null ? [] : listLinePlaces(document)), [document]);
  const numbers = useMemo(() => (document === null ? new Map<number, string | null>() : readLineNumbers(document)), [document]);

  return (
    <section className="asg-original" data-testid="assign-original-pane" aria-label={t("original.paneTitle")}>
      <header className="asg-original-head">
        <FileText size={14} strokeWidth={1.5} aria-hidden className="flex-none text-ink-3" />
        <span className="flex-none font-semibold text-ink">{t("original.paneTitle")}</span>
        {document !== null && (
          <>
            <span className="asg-key" data-testid="assign-original-doc">
              {document.doc_no || document.title}
            </span>
            {document.doc_no !== "" && <span className="asg-ellipsis text-ink-2">{document.title}</span>}
          </>
        )}
        <span className="flex-1" />
        <Tooltip label={`${t("common.close")} (${formatAssignKey("original")})`}>
          <button type="button" className={BUTTON_ICON} aria-label={t("common.close")} data-testid="assign-original-close" onClick={onClose}>
            <X size={14} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      </header>
      {subject === null || document === null ? (
        <div className="grid place-items-center overflow-auto">
          <EmptyState icon={FileText} compact testId="assign-original-empty" title={t("original.pickFirst")} />
        </div>
      ) : (
        <OriginalView docId={document.id} follow={{ places, numbers, pickedIds: subject.lineIds, repeating }} testId="assign-original" />
      )}
    </section>
  );
}
