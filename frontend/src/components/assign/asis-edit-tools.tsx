// As-is 손질 도구 - 왼쪽 칸 메뉴(오른쪽 클릭 · 줄 끝 ⋯)의 항목과 그 창들을 한데 묶는다. 묶음 우회 도구(Start group here · Not a group start ·
// Move to group · Reset grouping), 줄 다듬기(Split · Join with next · Language · noise), 표 읽기(Read table as · Back to band table), 문서 메뉴의
// 손질 되돌리기 · 문단 Excel. 손질은 배정 화면의 쓰기 줄에 서서 나가고(lib/use-assign-queue.ts), 확인이 필요하다는 답이 오면 확인 창을 띄워 다시 보낸다.
"use client";

import { Ban, CornerDownRight, Download, EyeClosed, EyeOff, Eye, FileSpreadsheet, Link2, MoveRight, RotateCcw, Rows3, Scissors, Undo2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { BreakDialog, EditConfirm, ExcelDialog, KeyDialog, SplitDialog } from "@/components/assign/asis-edit-dialogs";
import { showToast } from "@/components/ui/toast";
import { applyParagraphExcel, downloadParagraphExcel, getSentenceCuts, previewParagraphExcel, type AsisEditInput, type AsisEditResult, type AsisEditTarget } from "@/lib/api-asis-edit";
import type { AsisBreak, AsisDocument, AsisGroup, AsisLine, TableReadAs } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import {
  buildSubjectTarget,
  canHideLines,
  countEditTarget,
  findLineTable,
  findSubjectFirstLine,
  listGroupKeys,
  listJoinLines,
  listReadChoices,
  readBreakSides,
  readDefaultKey,
  type BreakSide,
  type EditSubject,
} from "@/lib/asis-edit-model";
import type { AssignCommand, NodeIndex, PickState } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { saveBlob } from "@/lib/save-file";

type Dialog =
  | { kind: "key"; mode: "start" | "move"; document: AsisDocument; target: AsisEditTarget; initial: string }
  /** cuts는 서버 sentence-cuts - 창을 연 뒤 받아 채운다(받는 동안 null) */
  | { kind: "split"; document: AsisDocument; lineId: number; text: string; cuts: readonly number[] | null }
  | { kind: "break"; document: AsisDocument; group: AsisGroup; found: AsisBreak }
  | { kind: "confirm"; input: AsisEditInput; result: AsisEditResult }
  | { kind: "excel" };

interface AsisEditArgs {
  bundleId: number;
  /** 묶음 출력 언어 - 줄 숨기기 · 보이기가 줄 언어를 그 반대 · 그 언어로 바꾼다(1차 LG, 화면에 언어 말은 없다) */
  outputLang: "ko" | "en";
  pick: PickState;
  nodeIndex: NodeIndex;
  /** 쓰기가 줄 서 있다 - 문단 Excel 되받기는 줄이 빌 때만 쓴다 */
  isBusy: boolean;
  enqueue: (command: AssignCommand) => void;
  readRevision: () => number | null;
  reload: () => Promise<void>;
}

export interface AsisEditTools {
  /** 그 대상의 메뉴에 더할 손질 항목(`.menu-item` 단추들) - close는 메뉴를 닫는다 */
  renderMenuItems: (subject: EditSubject, close: () => void) => ReactNode;
  /** 묶음 머리의 ⚠ - 두 줄을 나란히 보이고 도구를 고른다 */
  openBreak: (document: AsisDocument, group: AsisGroup) => void;
  /** 손질 응답 - 확인이 필요하면 확인 창을, 바뀐 것이 없으면 알림을 띄운다 */
  handleResult: (result: AsisEditResult, command: AssignCommand) => void;
  openExcelImport: () => void;
  /** 문단 Excel을 받는다 - 문서를 주지 않으면 묶음의 As-is 전부 */
  downloadExcel: (document: AsisDocument | null) => void;
  dialogs: ReactNode;
}

const READ_ICON: Record<TableReadAs, typeof Rows3> = { paragraphs: Rows3, rows: Rows3, heading: CornerDownRight };

export function useAsisEdit({ bundleId, outputLang, pick, nodeIndex, isBusy, enqueue, readRevision, reload }: AsisEditArgs): AsisEditTools {
  const { t } = useI18n();
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const send = (document: AsisDocument, target: AsisEditTarget, rest: Omit<AsisEditInput, "document_id" | keyof AsisEditTarget>) => {
    enqueue({ type: "asis_edit", input: { document_id: document.id, ...target, ...rest } });
  };

  /** 나누기 창 - 창을 열 때만 그 줄의 문장 경계를 서버에 묻는다(줄 목록에 늘 싣지 않는다 - 2만 줄 문서). 받은 뒤 같은 창이면 채운다 */
  const openSplit = (document: AsisDocument, line: AsisLine) => {
    setDialog({ kind: "split", document, lineId: line.id, text: line.text, cuts: null });
    const fill = (cuts: readonly number[]) => setDialog((open) => (open?.kind === "split" && open.lineId === line.id ? { ...open, cuts } : open));
    getSentenceCuts(bundleId, line.id)
      .then(({ cuts }) => fill(cuts))
      .catch((error: unknown) => {
        fill([]); // 한 자리 나누기는 그대로 쓸 수 있다
        showToast(humanizeApiError(error, t), "error");
      });
  };

  const describeScope = (target: AsisEditTarget) => {
    const scope = countEditTarget(target, pick);
    return t(`assign.edit.scope.${scope.kind}`, { n: scope.n });
  };

  const downloadExcel = (document: AsisDocument | null) => {
    downloadParagraphExcel(bundleId, document?.id ?? null, "paragraphs.xlsx")
      .then(({ blob, fileName }) => saveBlob(blob, fileName))
      .catch((error: unknown) => showToast(humanizeApiError(error, t), "error"));
  };

  function renderMenuItems(subject: EditSubject, close: () => void): ReactNode {
    const testId = `assign-edit-${subject.kind}`;
    const run = (action: () => void) => () => {
      close();
      action();
    };
    if (subject.kind === "document") {
      const { document } = subject;
      return (
        <>
          <div className="menu-sep" role="separator" />
          <div className="menu-label">{t("assign.edit.menu")}</div>
          <button type="button" role="menuitem" className="menu-item" disabled={document.last_edit_id === null} data-testid={`${testId}-undo`} onClick={run(() => enqueue({ type: "asis_undo", documentId: document.id }))}>
            <Undo2 size={14} strokeWidth={1.5} aria-hidden />
            <span className="flex-1">{t("assign.edit.undoLast")}</span>
          </button>
          <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-excel-download`} onClick={run(() => downloadExcel(document))}>
            <Download size={14} strokeWidth={1.5} aria-hidden />
            <span className="flex-1">{t("assign.edit.excelDownload")}</span>
          </button>
          <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-excel-import`} onClick={run(() => setDialog({ kind: "excel" }))}>
            <FileSpreadsheet size={14} strokeWidth={1.5} aria-hidden />
            <span className="flex-1">{t("assign.edit.excelImport")}</span>
          </button>
        </>
      );
    }
    const target = buildSubjectTarget(subject, pick);
    if (target === null) return null;
    const { document } = subject;
    const line = subject.kind === "line" ? subject.line : null;
    // 묶음 행이 대신 보이는 머리 글 줄(서버 heading_line_id - 줄 목록에 없다) - 그 줄의 나누기는 묶음 행 메뉴에서(1차 T1)
    const headLine = subject.kind === "group" ? subject.group.lines.find((one) => one.id === subject.group.heading_line_id && one.is_content !== false) : undefined;
    const isShown = line !== null && line.hidden !== true && subject.kind === "line" && subject.group !== null;
    // 표 도구는 표 머리 줄과, 띠 표(제목 줄 하나로 읽는 표)의 제목 줄이 갖는다
    const table = subject.kind === "table" ? subject.table : line !== null ? findLineTable(line, document.tables) : undefined;
    const readChoices = table !== undefined && (subject.kind === "table" || table.read_as === "heading") ? listReadChoices(table) : [];
    const hasKey = line === null || line.key_start !== undefined || line.key_pin !== undefined || pick.lines.length > 1;
    return (
      <>
        <div className="menu-sep" role="separator" />
        <div className="menu-label">{t(subject.kind === "table" ? "assign.edit.menuTable" : "assign.edit.menu")}</div>
        {subject.kind !== "table" && (line === null || isShown) && (
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            data-testid={`${testId}-start`}
            onClick={run(() => setDialog({ kind: "key", mode: "start", document, target, initial: readDefaultKey(findSubjectFirstLine(subject)) }))}
          >
            <CornerDownRight size={14} strokeWidth={1.5} aria-hidden />
            <span className="flex-1">{t("assign.edit.startGroup")}</span>
          </button>
        )}
        {(line === null || isShown) && (
          <>
            <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-not-start`} onClick={run(() => send(document, target, { op: "key_start", value: "" }))}>
              <Ban size={14} strokeWidth={1.5} aria-hidden />
              <span className="flex-1">{t("assign.edit.notStart")}</span>
            </button>
            <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-move`} onClick={run(() => setDialog({ kind: "key", mode: "move", document, target, initial: "" }))}>
              <MoveRight size={14} strokeWidth={1.5} aria-hidden />
              <span className="flex-1">{t("assign.edit.moveToGroup")}</span>
            </button>
          </>
        )}
        <button type="button" role="menuitem" className="menu-item" disabled={!hasKey} data-testid={`${testId}-reset`} onClick={run(() => send(document, target, { op: "reset" }))}>
          <RotateCcw size={14} strokeWidth={1.5} aria-hidden />
          <span className="flex-1">{t("assign.edit.reset")}</span>
        </button>
        {headLine !== undefined && (
          <>
            <div className="menu-sep" role="separator" />
            <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-split`} onClick={run(() => openSplit(document, headLine))}>
              <Scissors size={14} strokeWidth={1.5} aria-hidden />
              <span className="flex-1">{t("assign.edit.split")}</span>
            </button>
          </>
        )}
        {line !== null && (
          <>
            <div className="menu-sep" role="separator" />
            {isShown && line.is_content !== false && (
              <>
                <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-split`} onClick={run(() => openSplit(document, line))}>
                  <Scissors size={14} strokeWidth={1.5} aria-hidden />
                  <span className="flex-1">{t("assign.edit.split")}</span>
                </button>
                <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-join`} onClick={run(() => send(document, { line_ids: listJoinLines(subject) }, { op: "join" }))}>
                  <Link2 size={14} strokeWidth={1.5} aria-hidden />
                  <span className="flex-1">{t("assign.edit.join")}</span>
                </button>
              </>
            )}
            {renderVisibility(subject, line, document, target, run)}
          </>
        )}
        <button
          type="button"
          role="menuitem"
          className="menu-item"
          data-testid={`${testId}-noise`}
          onClick={run(() => send(document, target, { op: "noise", value: line === null ? true : line.is_noise !== true }))}
        >
          {line?.is_noise === true ? <Eye size={14} strokeWidth={1.5} aria-hidden /> : <EyeOff size={14} strokeWidth={1.5} aria-hidden />}
          <span className="flex-1">{t(line?.is_noise === true ? "assign.edit.notNoise" : "assign.edit.markNoise")}</span>
        </button>
        {table !== undefined &&
          readChoices.map((mode) => {
            const Icon = READ_ICON[mode];
            return (
              <button key={mode} type="button" role="menuitem" className="menu-item" data-testid={`${testId}-read-${mode}`} onClick={run(() => send(document, { table_index: table.index }, { op: "read_as", value: mode }))}>
                <Icon size={14} strokeWidth={1.5} aria-hidden />
                <span className="flex-1">{t(`assign.edit.readAs.${mode}`)}</span>
              </button>
            );
          })}
      </>
    );
  }

  /**
   * 숨기기 · 보이기(원칙 4 - 언어는 숨김/보임만, 1차 LG) - 속은 op lang: 숨기기는 출력 언어의 반대 언어로, 보이기는 출력 언어로.
   * 고른 줄만 바꾼다 - 범위로 보내면 그 사이의 숨은 번역 줄까지 바뀐다(서버도 범위를 받지 않는다)
   */
  function renderVisibility(subject: EditSubject, line: AsisLine, document: AsisDocument, target: AsisEditTarget, run: (action: () => void) => () => void): ReactNode {
    if (subject.kind !== "line" || subject.group === null) return null;
    const exact = buildSubjectTarget(subject, pick, true) ?? target;
    const testId = `assign-edit-${subject.kind}`;
    if (line.hidden === true) {
      // 잡음 줄은 Not noise로 보인다 - 이미 출력 언어인 숨은 줄은 언어로 보일 수 없다
      if (line.is_noise === true || line.lang === outputLang) return null;
      return (
        <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-show`} onClick={run(() => send(document, exact, { op: "lang", value: outputLang }))}>
          <Eye size={14} strokeWidth={1.5} aria-hidden />
          <span className="flex-1">{t("assign.edit.showLine")}</span>
        </button>
      );
    }
    const isEnabled = canHideLines(subject.group, exact.line_ids ?? [line.id], outputLang);
    const reason = isEnabled ? undefined : t("assign.edit.hideLast");
    return (
      <button
        type="button"
        role="menuitem"
        className="menu-item"
        aria-disabled={isEnabled ? undefined : "true"}
        aria-label={reason === undefined ? undefined : `${t("assign.edit.hideLine")} - ${reason}`}
        data-tip={reason}
        data-tip-side="right"
        data-testid={`${testId}-hide`}
        onClick={isEnabled ? run(() => send(document, exact, { op: "lang", value: outputLang === "ko" ? "en" : "ko" })) : undefined}
      >
        <EyeClosed size={14} strokeWidth={1.5} aria-hidden />
        <span className="flex-1">{t("assign.edit.hideLine")}</span>
      </button>
    );
  }

  function handleResult(result: AsisEditResult, command: AssignCommand) {
    if (command.type !== "asis_edit") return;
    if (!result.applied) setDialog({ kind: "confirm", input: command.input, result });
    else if (!result.changed) showToast(t("assign.edit.nothing"), "info");
  }

  function renderDialog(): ReactNode {
    if (dialog === null) return null;
    const close = () => setDialog(null);
    if (dialog.kind === "key") {
      return (
        <KeyDialog
          mode={dialog.mode}
          initial={dialog.initial}
          keys={listGroupKeys(dialog.document)}
          scope={describeScope(dialog.target)}
          onClose={close}
          onSubmit={(key) => {
            close();
            send(dialog.document, dialog.target, { op: dialog.mode === "start" ? "key_start" : "key_pin", value: key });
          }}
        />
      );
    }
    if (dialog.kind === "split") {
      return (
        <SplitDialog
          text={dialog.text}
          cuts={dialog.cuts}
          onClose={close}
          onSubmit={(place) => {
            close();
            send(dialog.document, { line_ids: [dialog.lineId] }, { op: "split", ...place });
          }}
        />
      );
    }
    if (dialog.kind === "break") {
      const { document } = dialog;
      const { prev, here } = readBreakSides(dialog.group, dialog.found);
      const lineOf = (side: BreakSide): AsisEditTarget => ({ line_ids: [side.lineId] });
      return (
        <BreakDialog
          prev={prev}
          here={here}
          onClose={close}
          onStart={(side) => setDialog({ kind: "key", mode: "start", document, target: lineOf(side), initial: readDefaultKey({ number: side.key }) })}
          onMove={(side) => setDialog({ kind: "key", mode: "move", document, target: lineOf(side), initial: "" })}
          onNotStart={(side, wholeTable) => {
            close();
            send(document, wholeTable && side.tableIndex !== null ? { table_index: side.tableIndex } : lineOf(side), { op: "key_start", value: "" });
          }}
          onDismiss={() => {
            close();
            send(document, lineOf(here), { op: "dismiss", value: true });
          }}
        />
      );
    }
    if (dialog.kind === "confirm") {
      return (
        <EditConfirm
          moved={dialog.result.moved_mappings}
          question={dialog.result.question}
          nodeIndex={nodeIndex}
          onClose={close}
          onConfirm={(keep) => {
            close();
            enqueue({ type: "asis_edit", input: { ...dialog.input, confirm: true, ...(keep === undefined ? {} : { keep }) } });
          }}
        />
      );
    }
    return (
      <ExcelDialog
        nodeIndex={nodeIndex}
        isBusy={isBusy}
        onClose={close}
        onPreview={(file) => previewParagraphExcel(bundleId, file)}
        onApply={async (file) => {
          const revision = readRevision();
          if (revision === null) throw new Error("mappings are not loaded");
          try {
            await applyParagraphExcel(bundleId, file, revision);
            showToast(t("assign.edit.excelApplied"));
          } finally {
            // 받아들여졌든 거절됐든 묶음이 바뀌었을 수 있다 - 세 읽기를 다시 한다
            await reload();
          }
        }}
      />
    );
  }

  return {
    renderMenuItems,
    openBreak: (document, group) => {
      const found = group.breaks?.[0];
      if (found !== undefined) setDialog({ kind: "break", document, group, found });
    },
    handleResult,
    openExcelImport: () => setDialog({ kind: "excel" }),
    downloadExcel,
    dialogs: renderDialog(),
  };
}
