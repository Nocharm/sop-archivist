// 결과 표의 To-be 세 칸(Doc No. · Title · Step No.) - 한 As-is가 여러 To-be로 갔으면 문서마다 한 줄로 그리고, Step No.가 다른 문서끼리는 점선으로 가른다(사용자 결정 2026-12-30).
// 묶음은 서버가 짓는다(meta.groups). ① ② 표시와 쉼표는 Excel에만 있다 - 화면은 줄과 알약으로 갈린다. 같은 문서 번호는 올리면 표 전체에서 함께 칠한다.
"use client";

import type { ReactNode, TdHTMLAttributes } from "react";

import { StepPill, StepText, type SheetSteps } from "@/components/export/step-pills";
import type { TargetLine } from "@/lib/export-model";
import { useI18n } from "@/lib/i18n";
import { getPillId } from "@/lib/step-level-model";

type CellProps = TdHTMLAttributes<HTMLTableCellElement> & Partial<Record<`data-${string}`, string | undefined>>;

interface TargetCellProps {
  line: TargetLine;
  columnKey: string;
  /** 묶음 사이의 점선 - 행의 첫 줄에는 없다 */
  isSplit: boolean;
  /** 제목 열을 숨겼다 - 문서 번호에 올리면 제목을 보인다 */
  isTitleHidden: boolean;
  /** 표가 칸마다 붙이는 것(띠 색 · 세로줄) */
  cellProps: CellProps;
  /** To-be에만 있는 행 - 문서 번호가 Assign을 여는 단추다 */
  onOpen?: () => void;
  openTestId: string;
  /** Step No.를 줄여 쓴다(use-step-levels.tsx) - 없으면 읽기만 */
  steps?: SheetSteps;
  /** 이 묶음의 자리(행 · 묶음) - 필의 id */
  at: { row: number; group: number };
}

export function TargetCell({ line, columnKey, isSplit, isTitleHidden, cellProps, onOpen, openTestId, steps, at }: TargetCellProps) {
  const { t } = useI18n();
  const part = isSplit ? "split" : line.isHead ? undefined : "more";
  if (columnKey === "to_step_no") {
    return (
      <td {...cellProps} data-part={part}>
        {line.isHead && <span className="sv-steps">
          {line.group.steps.map((step, index) => {
            if (step.text === "") return null;
            const id = getPillId(at.row, at.group, index);
            return steps === undefined ? <StepText key={id} step={step} /> : <StepPill key={id} id={id} step={step} steps={steps} />;
          })}
        </span>}
      </td>
    );
  }
  const { doc } = line;
  if (columnKey === "title") {
    return (
      <td {...cellProps} data-part={part} data-doc={doc.document_id}>
        {doc.title}
      </td>
    );
  }
  return (
    <td
      {...cellProps}
      data-part={part}
      data-id=""
      data-doc={doc.document_id}
      data-tip={isTitleHidden && doc.title !== "" ? `${doc.doc_no} - ${doc.title}` : doc.doc_no}
      data-tip-clip={isTitleHidden ? undefined : ""}
    >
      {onOpen === undefined ? doc.doc_no : renderOpen(doc.doc_no, t("export.preview.openTobe"), openTestId, onOpen)}
    </td>
  );
}

/** As-is가 없는 행의 첫 글 - 누르면 Assign에서 그 To-be 문단을 연다 */
export function renderOpen(text: string, label: string, testId: string, onOpen: () => void): ReactNode {
  return (
    <button type="button" className="sv-open" data-tip={label} data-testid={testId} onClick={onOpen}>
      {text}
    </button>
  );
}

/** 같은 문서의 칸을 함께 칠한다 - 500행을 호버마다 다시 그리지 않게 표의 표시만 바꾼다 */
export function markSameDocument(table: HTMLTableElement, target: EventTarget | null): void {
  const id = target instanceof Element ? target.closest<HTMLElement>("td[data-doc]")?.dataset.doc : undefined;
  if (table.dataset.doc === id) return;
  for (const cell of table.querySelectorAll("td[data-same]")) cell.removeAttribute("data-same");
  if (id === undefined) {
    delete table.dataset.doc;
    return;
  }
  table.dataset.doc = id;
  for (const cell of table.querySelectorAll(`td[data-doc="${id}"]`)) cell.setAttribute("data-same", "");
}
