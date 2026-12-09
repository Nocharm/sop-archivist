// To-be 구조 고침 도구(2026-12-06 명세 §5) - To-be Tree 메뉴(섹션 줄 · 펼친 글 줄 · 문서 머리의 ⋯)의 항목과 그 창들을 한데 묶는다.
// 섹션: 번호 · 제목 고치기 · 섹션 합치기(앞 섹션 · 첫 아랫섹션이면 윗섹션), 글 줄: 여기서 새 섹션 시작 · 여기서 묶음 시작 · 묶음 시작 아님(G2) · 앞(뒤) 섹션으로 보내기,
// 구분선 뒤 숨기기 · 보이기(C2 - As-is와 같은 항목 LineVisibilityItem, 켜짐은 서버 can_hide - 숨은 줄의 메뉴는 Show line 하나),
// 문서: 마지막 구조 고침 되돌리기. 묶음 시작 창은 As-is 손질의 열쇠 창(KeyDialog)을 함께 쓴다.
// 항목이 켜지는지는 서버가 보낸 demote_into · edge · can_promote · can_start_group · starts_group을 읽고(lib/tobe-edit-model.ts - 사본 없음), 고침은 배정 화면의 쓰기 줄에 서서 나간다
// (tobe_edit · tobe_undo - lib/use-assign-queue.ts). 매핑이 옮겨진다는 답(applied: false)이 오면 확인 창을 띄워 confirm을 실어 다시 보낸다.
// Ctrl+Z가 고른 구조 고침 되돌리기도 줄이 tobe_undo로 넘겨 이 handleResult 한 길을 탄다.
"use client";

import { ArrowDownToLine, ArrowUpToLine, Ban, CornerDownRight, ListStart, Merge, PencilLine, Undo2, type LucideIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { KeyDialog } from "@/components/assign/asis-edit-dialogs";
import { LineVisibilityItem } from "@/components/assign/line-visibility-item";
import { TobeLabelDialog, TobeMoveConfirm } from "@/components/assign/tobe-edit-dialogs";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import type { TobeDocument, TobeNode } from "@/lib/api-assign";
import { humanizeApiError, type TFunc } from "@/lib/api-errors";
import type { TobeEditResult } from "@/lib/api-tobe-edit";
import { formatNodeLabel, type AssignCommand, type NodeIndex } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import {
  buildDemoteInput,
  buildDropGroupInput,
  buildLangInput,
  buildMoveInput,
  buildPromoteInput,
  buildRelabelInput,
  buildStartGroupInput,
  countMovedSources,
  readInitialTitle,
  readLineMenu,
  readMoveTarget,
  readDemoteText,
  readNodeMenu,
  readStartGroupKey,
  readUndoItem,
  readVisibilityItem,
  type TobeEditSubject,
  type TobeMenuItem,
} from "@/lib/tobe-edit-model";

type Dialog =
  | { kind: "relabel"; document: TobeDocument; node: TobeNode }
  | { kind: "promote"; documentId: number; lineId: number; lineText: string; label: string; error: string | null }
  | { kind: "start_group"; documentId: number; lineId: number; lineText: string; key: string; error: string | null }
  | { kind: "confirm"; command: Extract<AssignCommand, { type: "tobe_edit" | "tobe_undo" }>; result: TobeEditResult };

/** To-be 묶음 열쇠 상한 - 서버 마디 라벨 칸(backend tobe_tree.LABEL_MAX_CHARS)과 같다 */
const GROUP_KEY_MAX = 60;

interface TobeEditArgs {
  nodeIndex: NodeIndex;
  /** 묶음 출력 언어 - 번호 · 제목 고치기는 이 언어 제목만 바꾼다, 보이기는 줄을 이 언어로 · 숨기기는 다른 언어로 */
  lang: "ko" | "en";
  enqueue: (command: AssignCommand) => void;
}

export interface TobeEditTools {
  /** 그 대상의 메뉴 항목(`.menu-item` 단추들) - close는 메뉴를 닫는다 */
  renderMenuItems: (subject: TobeEditSubject, close: () => void) => ReactNode;
  /** 구조 고침 응답 - 확인이 필요하면 확인 창을, 바뀐 것이 없으면 알림을 띄운다 */
  handleResult: (result: TobeEditResult, command: AssignCommand) => void;
  /** 서버가 새 섹션 번호(tobe_label_invalid) · 묶음 열쇠(group_key_taken · group_key_empty)를 받지 않았다 - 알림 대신 그 창을 까닭과 함께 다시 연다. 맡았으면 true */
  handleRefused: (error: unknown, command: AssignCommand) => boolean;
  dialogs: ReactNode;
}

interface ItemProps {
  testId: string;
  icon: LucideIcon;
  label: string;
  state: TobeMenuItem;
  t: TFunc;
  onRun: () => void;
}

/** 메뉴 항목 하나 - 꺼진 항목은 aria-disabled(포커스를 받아 까닭 툴팁을 보인다, 까닭은 data-tip - 감싼 메뉴의 useDelegatedTip이 띄운다) */
function TobeMenuButton({ testId, icon: Icon, label, state, t, onRun }: ItemProps) {
  const reason = state.reason === null ? undefined : t(state.reason);
  return (
    <button
      type="button"
      role="menuitem"
      className="menu-item"
      aria-disabled={state.enabled ? undefined : "true"}
      aria-label={reason === undefined ? undefined : `${label} - ${reason}`}
      data-tip={reason}
      data-tip-side="right"
      data-testid={testId}
      onClick={() => {
        if (state.enabled) onRun();
      }}
    >
      <Icon size={14} strokeWidth={1.5} aria-hidden />
      <span className="flex-1">{label}</span>
    </button>
  );
}

export function useTobeEdit({ nodeIndex, lang, enqueue }: TobeEditArgs): TobeEditTools {
  const { t } = useI18n();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // 마지막으로 보낸 새 섹션 · 묶음 시작의 줄 글 - 서버가 번호 · 열쇠를 받지 않으면 같은 줄로 창을 다시 연다
  const lastLineEdit = useRef<{ lineId: number; lineText: string } | null>(null);

  function renderMenuItems(subject: TobeEditSubject, close: () => void): ReactNode {
    const run = (action: () => void) => () => {
      close();
      action();
    };
    const { document } = subject;
    if (subject.kind === "document") {
      return (
        <>
          <div className="menu-label">{t("assign.tobeEdit.menu")}</div>
          <TobeMenuButton testId="assign-tobe-edit-undo" icon={Undo2} label={t("assign.tobeEdit.undoLast")} state={readUndoItem(document)} t={t} onRun={run(() => enqueue({ type: "tobe_undo", documentId: document.id }))} />
        </>
      );
    }
    if (subject.kind === "node") {
      const { node } = subject;
      const items = readNodeMenu(node);
      const demoteText = readDemoteText(items.demote);
      return (
        <>
          <div className="menu-label">{t("assign.tobeEdit.menu")}</div>
          <TobeMenuButton testId="assign-tobe-edit-relabel" icon={PencilLine} label={t("assign.tobeEdit.relabel")} state={items.relabel} t={t} onRun={run(() => setDialog({ kind: "relabel", document, node }))} />
          <TobeMenuButton
            testId="assign-tobe-edit-demote"
            icon={Merge}
            label={demoteText.intoId === null ? t(demoteText.key) : t(demoteText.key, { label: formatNodeLabel(demoteText.intoId, nodeIndex) })}
            state={items.demote}
            t={t}
            onRun={run(() => enqueue({ type: "tobe_edit", input: buildDemoteInput(document.id, node.id) }))}
          />
        </>
      );
    }
    const { line } = subject;
    const items = readLineMenu(line);
    const visibility = readVisibilityItem(line);
    const showItem = (
      <LineVisibilityItem
        testId="assign-tobe-edit"
        isHidden={visibility.isHidden}
        hideOff={visibility.hide.reason === null ? undefined : t(visibility.hide.reason)}
        t={t}
        onShow={run(() => enqueue({ type: "tobe_edit", input: buildLangInput(document.id, line.id, lang) }))}
        onHide={run(() => enqueue({ type: "tobe_edit", input: buildLangInput(document.id, line.id, lang === "ko" ? "en" : "ko") }))}
      />
    );
    // 숨은 줄은 Show line만 - Bundle에 들지 않은 줄로 구조를 고치지 않는다(As-is 숨은 줄도 묶음 우회 · 나누기 · 붙이기가 없다)
    if (visibility.isHidden) {
      return (
        <>
          <div className="menu-label">{t("assign.tobeEdit.menu")}</div>
          {showItem}
        </>
      );
    }
    return (
      <>
        <div className="menu-label">{t("assign.tobeEdit.menu")}</div>
        <TobeMenuButton
          testId="assign-tobe-edit-promote"
          icon={CornerDownRight}
          label={t("assign.tobeEdit.promote")}
          state={items.promote}
          t={t}
          onRun={run(() => setDialog({ kind: "promote", documentId: document.id, lineId: line.id, lineText: line.text, label: "", error: null }))}
        />
        <TobeMenuButton
          testId="assign-tobe-edit-start-group"
          icon={ListStart}
          label={t("assign.edit.startGroup")}
          state={items.startGroup}
          t={t}
          onRun={run(() => setDialog({ kind: "start_group", documentId: document.id, lineId: line.id, lineText: line.text, key: readStartGroupKey(line), error: null }))}
        />
        <TobeMenuButton
          testId="assign-tobe-edit-not-start"
          icon={Ban}
          label={t("assign.edit.notStart")}
          state={items.dropGroup}
          t={t}
          onRun={run(() => enqueue({ type: "tobe_edit", input: buildDropGroupInput(document.id, line.node_id) }))}
        />
        <TobeMenuButton
          testId="assign-tobe-edit-move-prev"
          icon={ArrowUpToLine}
          label={t("assign.tobeEdit.movePrev")}
          state={items.movePrev}
          t={t}
          onRun={run(() => enqueue({ type: "tobe_edit", input: buildMoveInput(document.id, line.id, "prev") }))}
        />
        <TobeMenuButton
          testId="assign-tobe-edit-move-next"
          icon={ArrowDownToLine}
          label={t("assign.tobeEdit.moveNext")}
          state={items.moveNext}
          t={t}
          onRun={run(() => enqueue({ type: "tobe_edit", input: buildMoveInput(document.id, line.id, "next") }))}
        />
        <div className="menu-sep" role="separator" />
        {showItem}
      </>
    );
  }

  function handleResult(result: TobeEditResult, command: AssignCommand) {
    if (command.type !== "tobe_edit" && command.type !== "tobe_undo") return;
    if (!result.applied) setDialog({ kind: "confirm", command, result });
    else if (!result.changed) showToast(t("assign.edit.nothing"), "info");
  }

  function handleRefused(error: unknown, command: AssignCommand): boolean {
    if (command.type !== "tobe_edit" || (command.input.op !== "promote" && command.input.op !== "start_group")) return false;
    const isStart = command.input.op === "start_group";
    const codes = isStart ? ["group_key_taken", "group_key_empty"] : ["tobe_label_invalid"];
    if (!(error instanceof ApiError) || !codes.includes(error.rule?.code ?? "")) return false;
    const line = lastLineEdit.current;
    const lineId = command.input.line_ids?.[0];
    if (line === null || lineId === undefined || line.lineId !== lineId) return false;
    const { document_id: documentId } = command.input;
    const reason = humanizeApiError(error, t);
    setDialog(
      isStart
        ? { kind: "start_group", documentId, lineId, lineText: line.lineText, key: command.input.key ?? "", error: reason }
        : { kind: "promote", documentId, lineId, lineText: line.lineText, label: command.input.label ?? "", error: reason },
    );
    return true;
  }

  function renderDialog(): ReactNode {
    if (dialog === null) return null;
    const close = () => setDialog(null);
    if (dialog.kind === "relabel") {
      const { document, node } = dialog;
      return (
        <TobeLabelDialog
          mode="relabel"
          initialLabel={node.label}
          initialTitle={readInitialTitle(node)}
          langName={t(`bundles.lang.${lang}`)}
          onClose={close}
          onSubmit={(typed) => {
            close();
            const input = buildRelabelInput(document.id, node, typed, lang);
            if (input !== null) enqueue({ type: "tobe_edit", input });
          }}
        />
      );
    }
    if (dialog.kind === "promote") {
      const { documentId, lineId, lineText } = dialog;
      return (
        <TobeLabelDialog
          mode="promote"
          initialLabel={dialog.label}
          initialTitle=""
          langName={t(`bundles.lang.${lang}`)}
          lineText={lineText}
          error={dialog.error}
          onClose={close}
          onSubmit={(typed) => {
            close();
            lastLineEdit.current = { lineId, lineText };
            enqueue({ type: "tobe_edit", input: buildPromoteInput(documentId, lineId, typed.label) });
          }}
        />
      );
    }
    if (dialog.kind === "start_group") {
      const { documentId, lineId, lineText } = dialog;
      return (
        <KeyDialog
          mode="start"
          noteKey="assign.tobeEdit.startGroupNote"
          maxLength={GROUP_KEY_MAX}
          error={dialog.error}
          initial={dialog.key}
          keys={[]}
          scope={lineText}
          onClose={close}
          onSubmit={(key) => {
            close();
            const input = buildStartGroupInput(documentId, lineId, key);
            if (input === null) return;
            lastLineEdit.current = { lineId, lineText };
            enqueue({ type: "tobe_edit", input });
          }}
        />
      );
    }
    const { command, result } = dialog;
    const target = readMoveTarget(result.moved_mappings);
    return (
      <TobeMoveConfirm
        count={countMovedSources(result.moved_mappings)}
        targetLabel={target === null ? "" : formatNodeLabel(target, nodeIndex)}
        onClose={close}
        onConfirm={() => {
          close();
          enqueue(command.type === "tobe_edit" ? { type: "tobe_edit", input: { ...command.input, confirm: true } } : { type: "tobe_undo", documentId: command.documentId, confirm: true });
        }}
      />
    );
  }

  return { renderMenuItems, handleResult, handleRefused, dialogs: renderDialog() };
}
