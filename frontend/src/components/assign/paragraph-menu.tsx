// 두 기둥(As-is · To-be)이 함께 쓰는 문단 메뉴 한 벌(한 문단 모델 §6, 사용자 결정 2026-12-10 "두 손질 도구는 완전히 같게") - 위 칸 "Paragraph"는
// 여기서 새 문단 · 위 문단에 붙이기 · 다음 문단으로 보내기 · 숨기기/보이기, 가름줄 아래는 나누기… · 다음 줄과 붙이기, 표 첫 줄이면 표 읽기…(WI 틀 표는 없다).
// 무엇이 켜지는지는 서버가 보낸 can_* 값을 lib/paragraph-model.ts menuItemsFor가 읽어 정한다 - 여기는 그리기와 창(나누기 · 표 읽기)만.
// As-is 줄 · 문단 · 문서 메뉴는 앞에 보내기 항목(components/assign/source-menu.tsx)이 오고 그 뒤에 이 항목들이 붙는다 - 두 쪽 차이는 그 보내기 항목뿐이다.
"use client";

import { ArrowDownToLine, ArrowUpToLine, Check, CornerUpLeft, Eye, EyeClosed, Merge, PencilLine, Pilcrow, Rows3, Scissors, Table2, X, type LucideIcon } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/modal";
import type { TFunc } from "@/lib/api-errors";
import type { LineTable, ParagraphEditInput, ParagraphEditOp, TableReadAs } from "@/lib/api-paragraphs";
import { formatAssignKey, type AssignKeyId } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import { canSplitAt, listNewStarts, listReadChoices, listSplitPieces, menuItemsFor, readLineTable, type MenuItemId, type MenuSubject } from "@/lib/paragraph-model";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, INPUT_FIELD } from "@/lib/ui-classes";

const OP_ICON: Record<MenuItemId, LucideIcon> = {
  new_paragraph: Pilcrow,
  new_each: Rows3,
  attach_up: ArrowUpToLine,
  send_down: ArrowDownToLine,
  hide: EyeClosed,
  show: Eye,
  split_line: Scissors,
  join_next: Merge,
  read_table: Table2,
  make_object: Pilcrow,
  release_object: CornerUpLeft,
  rename: PencilLine,
};

// 글쇠가 있는 항목(사용자 요청 2026-12-10) - 마지막으로 누른 Tree의 고른 줄 · 문단에 같은 조작
// 오브젝트 만들기는 글쇠 표시가 없다 - 그림 · 캡션 · 표 자리 줄은 내용 줄이 아니라 고르지 못해 Shift+N이 닿지 않는다(메뉴로만)
const OP_KEY: Partial<Record<MenuItemId, AssignKeyId>> = { new_paragraph: "new_paragraph", hide: "hide_toggle", show: "hide_toggle" };

/** 메뉴 항목을 누른 뒤 할 일 - 나누기 · 표 읽기 · 오브젝트 이름(만들기 · 바꾸기)은 창을 열고, 나머지는 바로 조작 하나를 보낸다 */
export type ParagraphMenuPick =
  | { kind: "edit"; op: ParagraphEditOp; payload?: ParagraphEditInput["payload"] }
  | { kind: "split" }
  | { kind: "read_table"; table: LineTable }
  | { kind: "object"; mode: "create" | "rename" };

interface ParagraphMenuItemsProps {
  subject: MenuSubject;
  /** 메뉴 testid - 항목은 `<testId>-para-<op>` */
  testId: string;
  t: TFunc;
  onPick: (pick: ParagraphMenuPick) => void;
  /** 고른 줄마다 새 문단에 올린 동안 - 새 문단이 시작할 줄들(Tree가 그 위에 선을 긋는다), 벗어나면 빈 목록 */
  onPreviewStarts: (lineIds: readonly number[]) => void;
}

/** 문단 메뉴 항목 - Menu 안에 그린다(앞에 보내기 항목이 있으면 그 뒤에) */
export function ParagraphMenuItems({ subject, testId, t, onPick, onPreviewStarts }: ParagraphMenuItemsProps) {
  const items = menuItemsFor(subject);
  const lineItems = items.filter((item) => item.section === "line");
  const pick = (op: MenuItemId) => {
    if (op === "new_each") return onPick({ kind: "edit", op: "new_paragraph", payload: { each: true } });
    if (op === "split_line") return onPick({ kind: "split" });
    if (op === "make_object") return onPick({ kind: "object", mode: "create" });
    if (op === "rename") return onPick({ kind: "object", mode: "rename" });
    if (op === "read_table" && subject.kind === "line") {
      const table = readLineTable(subject.info.document, subject.line.id);
      return table === null ? undefined : onPick({ kind: "read_table", table });
    }
    onPick({ kind: "edit", op });
  };
  const renderItem = (item: (typeof items)[number]) => {
    const Icon = OP_ICON[item.id];
    const isEach = item.id === "new_each" && item.enabled;
    const showStarts = isEach ? () => onPreviewStarts(listNewStarts(subject).map((line) => line.id)) : undefined;
    const hideStarts = isEach ? () => onPreviewStarts([]) : undefined;
    // 꺼진 까닭은 서버가 보낸 사유 하나(오브젝트 만들기) - 호버 툴팁
    const reason = !item.enabled && item.disabledReasonKey !== undefined ? t(item.disabledReasonKey) : undefined;
    return (
      // 까닭이 있는 꺼진 항목은 aria-disabled - disabled 단추는 호버를 받지 않아 툴팁이 뜨지 않는다
      <button
        key={item.id}
        type="button"
        role="menuitem"
        className="menu-item"
        disabled={!item.enabled && reason === undefined}
        aria-disabled={!item.enabled ? "true" : undefined}
        data-tip={reason}
        data-testid={`${testId}-para-${item.id}`}
        onMouseEnter={showStarts}
        onMouseLeave={hideStarts}
        onFocus={showStarts}
        onBlur={hideStarts}
        onClick={() => {
          if (item.enabled) pick(item.id);
        }}
      >
        <Icon size={14} strokeWidth={1.5} aria-hidden />
        <span className="flex-1">{t(item.labelKey, item.count === undefined ? undefined : { n: item.count })}</span>
        {OP_KEY[item.id] !== undefined && <kbd>{formatAssignKey(OP_KEY[item.id] ?? "new_paragraph")}</kbd>}
      </button>
    );
  };
  return (
    <>
      <div className="menu-label">{t("assign.para.menu")}</div>
      {items.filter((item) => item.section === "paragraph").map(renderItem)}
      {lineItems.length > 0 && <div className="menu-sep" role="separator" />}
      {lineItems.map(renderItem)}
    </>
  );
}

// --- 창 ---

interface SplitLineDialogProps {
  text: string;
  /** 서버 sentence-cuts(둘째 문장부터의 시작 자리) - 읽는 동안은 null, 하나 이상이면 문장마다 나누기 단추가 보인다 */
  cuts: readonly number[] | null;
  onSubmit: (payload: NonNullable<ParagraphEditInput["payload"]>) => void;
  onClose: () => void;
}

/** 줄 나누기 - 글 안을 눌러 한 자리, 또는 서버가 센 문장 끝마다. 자리는 글자 자리로 보낸다(서버가 다시 본다) */
export function SplitLineDialog({ text, cuts, onSubmit, onClose }: SplitLineDialogProps) {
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
  const submit = () => onSubmit({ cuts: isSentenceMode && sentenceCuts !== null ? [...sentenceCuts] : [at] });
  return (
    <Modal
      testId="assign-split-dialog"
      title={t("assign.para.split")}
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
          // 글은 고치지 못한다 - 커서 자리만 읽는다. 누르기 · 글쇠만 한 자리 모드로 돌린다(onSelect는 창을 열 때도 불린다)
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

interface ReadTableDialogProps {
  table: LineTable;
  onSubmit: (payload: NonNullable<ParagraphEditInput["payload"]>) => void;
  onClose: () => void;
}

/** 표 읽기 - 지금 방식과 다르게 읽을 수 있는 방식(paragraph-model listReadChoices)에서 하나를 고른다 */
export function ReadTableDialog({ table, onSubmit, onClose }: ReadTableDialogProps) {
  const { t } = useI18n();
  const choices = listReadChoices(table);
  const [mode, setMode] = useState<TableReadAs | null>(choices[0] ?? null);
  return (
    <Modal
      testId="assign-read-table-dialog"
      title={t("assign.para.readTable")}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={BUTTON_SECONDARY} data-testid="assign-read-table-cancel" onClick={onClose}>
            <X size={16} strokeWidth={1.5} aria-hidden />
            {t("common.cancel")}
          </button>
          <button type="button" className={BUTTON_PRIMARY} disabled={mode === null} data-testid="assign-read-table-confirm" onClick={() => mode !== null && onSubmit({ table_index: table.index, read_as: mode })}>
            <Table2 size={16} strokeWidth={1.5} aria-hidden />
            {t("assign.para.readTableConfirm")}
          </button>
        </>
      }
    >
      <div className="grid gap-1" role="radiogroup" aria-label={t("assign.para.readTable")}>
        <p className="text-xs leading-5 text-ink-3">{t("assign.edit.tableHead", { rows: table.n_rows, cols: table.n_cols, mode: t(`assign.edit.readName.${table.read_as}`) })}</p>
        {choices.map((choice) => (
          <button key={choice} type="button" role="radio" aria-checked={mode === choice} className="menu-item" data-testid={`assign-read-table-${choice}`} onClick={() => setMode(choice)}>
            <span className="flex-1">{t(`assign.edit.readName.${choice}`)}</span>
            {mode === choice && <Check size={14} strokeWidth={1.5} className="check" aria-hidden />}
          </button>
        ))}
      </div>
    </Modal>
  );
}
