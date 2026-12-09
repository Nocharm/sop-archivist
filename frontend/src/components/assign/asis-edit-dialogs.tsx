// As-is 손질의 창 - 묶음 열쇠 적기(Start group here · Move to group), 줄 나누기, 번호 차례가 튄 자리(⚠) 살피기, 매핑이 옮겨지는 손질의 확인,
// 문단 Excel 되받기. 무엇이 어디로 옮겨지는지 · 어디가 튀었는지는 서버가 보낸 값을 그대로 보인다(화면이 셈하지 않는다).
"use client";

import { Check, FileSpreadsheet, Scissors, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";

import { InlineNotice } from "@/components/inline-notice";
import { Modal } from "@/components/modal";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { BusyLabel } from "@/components/ui/motion";
import type { AsisEditQuestion, MovedMapping, ParagraphImport } from "@/lib/api-asis-edit";
import { humanizeApiError, type TFunc } from "@/lib/api-errors";
import { canSplitAt, cleanGroupKey, filterGroupKeys, listSplitPieces, type BreakSide } from "@/lib/asis-edit-model";
import { formatNodeLabelWithDoc, type NodeIndex } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_FIELD } from "@/lib/ui-classes";

/** 서버 상한(backend constants.GROUP_KEY_MAX)과 같다 */
const GROUP_KEY_MAX = 100;

// --- 묶음 열쇠 ---

interface KeyDialogProps {
  mode: "start" | "move";
  /** 설명 한 줄의 i18n 열쇠 - 없으면 As-is 손질의 글(To-be 묶음 시작은 assign.tobeEdit.startGroupNote) */
  noteKey?: string;
  /** 열쇠 글자 상한 - 없으면 As-is 묶음 열쇠(GROUP_KEY_MAX), To-be 묶음은 마디 라벨 칸(60) */
  maxLength?: number;
  /** 앞서 서버가 열쇠를 받지 않은 까닭(다시 연 창) */
  error?: string | null;
  /** 처음 값 - Start group here는 그 줄의 읽은 번호 */
  initial: string;
  /** 그 문서에 지금 있는 열쇠 */
  keys: readonly string[];
  /** 무엇에 쓰나("Lines · 3") */
  scope: string;
  onSubmit: (key: string) => void;
  onClose: () => void;
}

export function KeyDialog({ mode, noteKey, maxLength = GROUP_KEY_MAX, error = null, initial, keys, scope, onSubmit, onClose }: KeyDialogProps) {
  const { t } = useI18n();
  const [typed, setTyped] = useState(initial);
  const key = cleanGroupKey(typed);
  const exists = keys.includes(key);
  const choices = mode === "move" ? filterGroupKeys(keys, typed) : [];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (key !== "") onSubmit(key);
  };
  return (
    <Modal
      testId="assign-key-dialog"
      title={t(mode === "start" ? "assign.edit.startGroup" : "assign.edit.moveToGroup")}
      subtitle={scope}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={BUTTON_SECONDARY} data-testid="assign-key-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <button type="submit" form="assign-key-form" className={BUTTON_PRIMARY} disabled={key === ""} data-testid="assign-key-confirm">
            <Check size={16} strokeWidth={1.5} aria-hidden />
            {t(mode === "start" ? "assign.edit.startConfirm" : "assign.edit.moveConfirm")}
          </button>
        </>
      }
    >
      <form id="assign-key-form" className="space-y-3" onSubmit={submit}>
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-ink-2">{t("assign.edit.keyLabel")}</span>
          <input
            type="text"
            className={`${INPUT_FIELD} font-mono`}
            value={typed}
            maxLength={maxLength}
            autoFocus
            placeholder={t("assign.edit.keyPlaceholder")}
            data-testid="assign-key-input"
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <p className="text-xs leading-5 text-ink-3" data-testid="assign-key-note">
          {t(noteKey ?? (mode === "start" ? "assign.edit.startNote" : "assign.edit.moveNote"))}
          {exists && ` ${t("assign.edit.keyExists", { key })}`}
        </p>
        {error !== null && (
          <p className="text-xs leading-5 text-danger" role="alert" data-testid="assign-key-error">
            {error}
          </p>
        )}
        {choices.length > 0 && (
          <div className="flex flex-wrap gap-1" role="group" aria-label={t("assign.edit.keyChoices")}>
            {choices.map((choice) => (
              <button key={choice} type="button" className="chip-toggle font-mono" data-testid={`assign-key-choice-${choice}`} onClick={() => setTyped(choice)}>
                {choice}
              </button>
            ))}
          </div>
        )}
      </form>
    </Modal>
  );
}

// --- 나누기 ---

/** 나누기 창이 보내는 자리 - 손으로 고른 한 자리(at) 또는 서버가 준 문장 경계 전부(cuts, 손질 한 번 · 되돌리기 한 번) */
export type SplitPlace = { at: number } | { cuts: number[] };

interface SplitDialogProps {
  text: string;
  /** 서버 sentence-cuts(둘째 문장부터의 시작 자리) - 읽는 동안은 null, 하나 이상이면 문장마다 나누기 단추가 보인다 */
  cuts: readonly number[] | null;
  onSubmit: (place: SplitPlace) => void;
  onClose: () => void;
}

export function SplitDialog({ text, cuts, onSubmit, onClose }: SplitDialogProps) {
  const { t } = useI18n();
  const [at, setAt] = useState(0);
  // 문장마다 나누기를 눌렀다 - 글 안을 다시 누르면 한 자리 나누기로 돌아간다
  const [isBySentence, setIsBySentence] = useState(false);
  const sentenceCuts = cuts !== null && cuts.length >= 1 ? cuts : null;
  const sentencePieces = sentenceCuts === null ? [] : listSplitPieces(text, sentenceCuts);
  const isSentenceMode = isBySentence && sentenceCuts !== null;
  const isReady = isSentenceMode || canSplitAt(text, at);
  const pickPlace = (place: number) => {
    setAt(place);
    setIsBySentence(false);
  };
  const submit = () => onSubmit(isSentenceMode && sentenceCuts !== null ? { cuts: [...sentenceCuts] } : { at });
  return (
    <Modal
      testId="assign-split-dialog"
      title={t("assign.edit.split")}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={BUTTON_SECONDARY} data-testid="assign-split-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <button type="button" className={BUTTON_PRIMARY} disabled={!isReady} data-testid="assign-split-confirm" onClick={submit}>
            <Scissors size={16} strokeWidth={1.5} aria-hidden />
            {t("assign.edit.splitConfirm")}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs leading-5 text-ink-3">{t("assign.edit.splitHelp")}</p>
        {sentenceCuts !== null && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn" aria-pressed={isSentenceMode} data-testid="assign-split-sentences" onClick={() => setIsBySentence(true)}>
              <Scissors size={14} strokeWidth={1.5} aria-hidden />
              {t("assign.edit.splitSentences", { count: sentencePieces.length })}
            </button>
            <span className="text-xs leading-5 text-ink-3">{t("assign.edit.splitSentencesHelp")}</span>
          </div>
        )}
        <textarea
          readOnly
          className={`${INPUT_FIELD} h-28 py-1.5`}
          value={text}
          aria-label={t("assign.edit.splitText")}
          data-testid="assign-split-text"
          // 글은 고치지 못한다 - 커서 자리만 읽는다(누르기 · 화살표 글쇠 · 끌어 고르기의 시작)
          // 누르기 · 글쇠만 한 자리 모드로 돌린다 - onSelect는 창을 열 때도 불려 문장마다 고름을 지우면 안 된다
          onSelect={(event) => setAt(event.currentTarget.selectionStart)}
          onClick={(event) => pickPlace(event.currentTarget.selectionStart)}
          onKeyUp={(event) => pickPlace(event.currentTarget.selectionStart)}
        />
        {isSentenceMode ? (
          <div className="grid gap-1.5 text-[13px] leading-5" data-testid="assign-split-preview" data-ready="" data-pieces={sentencePieces.length}>
            {sentencePieces.map((piece, index) => (
              <span key={index} className="rounded-md bg-sunken px-2 py-1 text-ink" data-testid={`assign-split-piece-${index}`}>
                {piece}
              </span>
            ))}
          </div>
        ) : (
          <div className="grid gap-1.5 text-[13px] leading-5" data-testid="assign-split-preview" data-ready={isReady ? "" : undefined}>
            <span className="rounded-md bg-sunken px-2 py-1 text-ink" data-testid="assign-split-front">
              {isReady ? text.slice(0, at).trim() : t("assign.edit.splitPick")}
            </span>
            {isReady && (
              <span className="rounded-md bg-sunken px-2 py-1 text-ink" data-testid="assign-split-back">
                {text.slice(at).trim()}
              </span>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

// --- 번호 차례가 튄 자리 ---

interface BreakDialogProps {
  prev: BreakSide;
  here: BreakSide;
  /** 그 줄에 쓴다 - table이면 그 줄이 든 표의 번호 줄 전부에 */
  onStart: (side: BreakSide) => void;
  onNotStart: (side: BreakSide, table: boolean) => void;
  onMove: (side: BreakSide) => void;
  onDismiss: () => void;
  onClose: () => void;
}

export function BreakDialog({ prev, here, onStart, onNotStart, onMove, onDismiss, onClose }: BreakDialogProps) {
  const { t } = useI18n();
  const sides: { id: "prev" | "here"; side: BreakSide; label: string }[] = [
    { id: "prev", side: prev, label: t("assign.edit.breakPrev") },
    { id: "here", side: here, label: t("assign.edit.breakHere") },
  ];
  return (
    <Modal
      testId="assign-break-dialog"
      title={t("assign.edit.breakTitle")}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" data-testid="assign-break-dismiss" onClick={onDismiss}>
            {t("assign.edit.dismiss")}
          </button>
          <span className="flex-1" />
          <button type="button" className={BUTTON_SECONDARY} data-testid="assign-break-close" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.close")}
          </button>
        </>
      }
    >
      <p className="mb-3 text-xs leading-5 text-ink-3">{t("assign.edit.breakHelp", { prev: prev.key, here: here.key })}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {sides.map(({ id, side, label }) => (
          <section key={id} className="grid content-start gap-2 rounded-md border border-line-2 p-3" data-testid={`assign-break-${id}`}>
            <header className="flex items-baseline gap-2 text-xs text-ink-3">
              <span>{label}</span>
              <span className="asg-key">{side.key}</span>
            </header>
            <p className="asg-clamp text-[13px] leading-5 text-ink" data-testid={`assign-break-${id}-text`}>
              {side.text}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="btn" data-testid={`assign-break-${id}-start`} onClick={() => onStart(side)}>
                {t("assign.edit.startGroup")}
              </button>
              <button type="button" className="btn" data-testid={`assign-break-${id}-close`} onClick={() => onNotStart(side, false)}>
                {t("assign.edit.notStart")}
              </button>
              {side.tableIndex !== null && (
                <button type="button" className="btn" data-testid={`assign-break-${id}-close-table`} onClick={() => onNotStart(side, true)}>
                  {t("assign.edit.notStartTable")}
                </button>
              )}
              <button type="button" className="btn" data-testid={`assign-break-${id}-move`} onClick={() => onMove(side)}>
                {t("assign.edit.moveToGroup")}
              </button>
            </div>
          </section>
        ))}
      </div>
    </Modal>
  );
}

// --- 매핑이 옮겨지는 손질의 확인 ---

function formatTargets(targets: MovedMapping["targets"], nodeIndex: NodeIndex, t: TFunc): string {
  return targets
    .map((target) => (target.kind === "node" && target.node_id !== null ? formatNodeLabelWithDoc(target.node_id, nodeIndex) : t(target.kind === "na" ? "assign.na" : "assign.deleted")))
    .join(" · ");
}

/** 사라지는 묶음의 매핑이 어디로 가는지 한 줄씩 - 서버가 정한 갈래(mode)를 말로 옮긴다 */
export function MovedList({ moved, nodeIndex }: { moved: readonly MovedMapping[]; nodeIndex: NodeIndex }) {
  const { t } = useI18n();
  return (
    <>
      {moved.map((item) => (
        <span key={item.from_key} data-testid={`assign-moved-${item.from_key}`} data-mode={item.mode}>
          {t(`assign.edit.moved.${item.mode}`, { from: item.from_key, to: item.to_key ?? "", targets: formatTargets(item.targets, nodeIndex, t), n: item.lines })}
        </span>
      ))}
    </>
  );
}

interface EditConfirmProps {
  moved: readonly MovedMapping[];
  question: AsisEditQuestion | null;
  nodeIndex: NodeIndex;
  /** keep은 붙이는 두 줄의 매핑이 다를 때 남길 쪽 */
  onConfirm: (keep?: "front" | "back") => void;
  onClose: () => void;
}

export function EditConfirm({ moved, question, nodeIndex, onConfirm, onClose }: EditConfirmProps) {
  const { t } = useI18n();
  if (question?.kind === "join") {
    const describe = (targets: MovedMapping["targets"]) => (targets.length === 0 ? t("assign.edit.joinNone") : formatTargets(targets, nodeIndex, t));
    return (
      <Modal
        testId="assign-join-keep"
        title={t("assign.edit.joinKeepTitle")}
        size="sm"
        onClose={onClose}
        footer={
          <button type="button" className={BUTTON_SECONDARY} data-testid="assign-join-keep-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
        }
      >
        <p className="mb-3 text-[13px] leading-5 text-ink-2">{t("assign.edit.joinKeepHelp")}</p>
        <div className="grid gap-2">
          <button type="button" className="btn justify-start" data-testid="assign-join-keep-front" onClick={() => onConfirm("front")}>
            {t("assign.edit.joinKeepFront", { targets: describe(question.front) })}
          </button>
          <button type="button" className="btn justify-start" data-testid="assign-join-keep-back" onClick={() => onConfirm("back")}>
            {t("assign.edit.joinKeepBack", { targets: describe(question.back) })}
          </button>
        </div>
      </Modal>
    );
  }
  const summary: ReactNode = (
    <>
      <MovedList moved={moved} nodeIndex={nodeIndex} />
      {question?.kind === "table" && <span data-testid="assign-edit-confirm-table">{t("assign.edit.tableMappings", { n: question.lines })}</span>}
    </>
  );
  return (
    <ConfirmModal
      testId="assign-edit-confirm"
      title={t("assign.edit.confirmTitle")}
      summary={summary}
      confirmLabel={t("assign.edit.confirm")}
      onConfirm={() => onConfirm()}
      onClose={onClose}
    />
  );
}

// --- 문단 Excel 되받기 ---

interface ExcelDialogProps {
  nodeIndex: NodeIndex;
  /** 쓰기가 줄 서 있으면 Apply를 잠근다 - 줄 선 쓰기와 섞이지 않게 */
  isBusy: boolean;
  onPreview: (file: { bytes: ArrayBuffer; fileName: string }) => Promise<ParagraphImport>;
  onApply: (file: { bytes: ArrayBuffer; fileName: string }) => Promise<void>;
  onClose: () => void;
}

export function ExcelDialog({ nodeIndex, isBusy, onPreview, onApply, onClose }: ExcelDialogProps) {
  const { t } = useI18n();
  const [file, setFile] = useState<{ bytes: ArrayBuffer; fileName: string } | null>(null);
  const [preview, setPreview] = useState<ParagraphImport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [isWorking, setIsWorking] = useState(false);

  const pick = async (picked: File | undefined) => {
    if (picked === undefined) return;
    setIsWorking(true);
    setError(null);
    setPreview(null);
    try {
      // 고른 그 자리에서 읽어 둔다 - 미리 보기와 Apply가 같은 바이트를 보낸다
      const next = { bytes: await picked.arrayBuffer(), fileName: picked.name };
      setFile(next);
      setPreview(await onPreview(next));
    } catch (err) {
      setFile(null);
      setError(err);
    } finally {
      setIsWorking(false);
    }
  };

  const apply = async () => {
    if (file === null) return;
    setIsWorking(true);
    setError(null);
    try {
      await onApply(file);
      onClose();
    } catch (err) {
      setError(err);
      setIsWorking(false);
    }
  };

  const total = preview?.documents.reduce((sum, document) => sum + document.changed_lines + document.noise_lines, 0) ?? 0;
  return (
    <Modal
      testId="assign-excel-dialog"
      title={t("assign.edit.excelImport")}
      size="md"
      isBusy={isWorking}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={BUTTON_SECONDARY} disabled={isWorking} data-testid="assign-excel-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <button type="button" className={BUTTON_PRIMARY} disabled={isWorking || isBusy || preview === null || total === 0} data-testid="assign-excel-apply" onClick={() => void apply()}>
            <BusyLabel busy={isWorking && preview !== null} label={t("assign.edit.excelApply")} busyLabel={t("common.saving")} />
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-xs leading-5 text-ink-3">{t("assign.edit.excelHelp")}</p>
        <label className="btn w-fit cursor-pointer">
          <FileSpreadsheet size={16} strokeWidth={1.5} aria-hidden />
          {file === null ? t("assign.edit.excelPick") : file.fileName}
          <input type="file" accept=".xlsx" className="sr-only" disabled={isWorking} data-testid="assign-excel-file" onChange={(event) => void pick(event.target.files?.[0])} />
        </label>
        {error !== null && (
          <InlineNotice testId="assign-excel-error" tone="error">
            {humanizeApiError(error, t)}
          </InlineNotice>
        )}
        {preview !== null && (
          <div className="grid gap-2" data-testid="assign-excel-preview">
            {preview.documents.map((document) => (
              <div key={document.document_id} className="grid gap-1 rounded-md bg-sunken px-3 py-2 text-[13px] leading-5 text-ink-2" data-testid={`assign-excel-doc-${document.document_id}`}>
                <span className="asg-key">{document.doc_no || document.title}</span>
                <span data-testid={`assign-excel-doc-${document.document_id}-counts`}>
                  {t("assign.edit.excelCounts", {
                    lines: document.changed_lines,
                    noise: document.noise_lines,
                    added: document.new_groups,
                    gone: document.vanishing_groups,
                    mapped: document.vanishing_with_mappings,
                  })}
                </span>
                <MovedList moved={document.moved_mappings} nodeIndex={nodeIndex} />
              </div>
            ))}
            {total === 0 && <span className="text-xs text-ink-3">{t("assign.edit.excelNothing")}</span>}
          </div>
        )}
      </div>
    </Modal>
  );
}
