// 결과 표의 칸에서 바로 쓰는 입력(사용자 결정 2026-12-29) - 칸 위에 뜨는 글 칸과 아래 한 줄(Pick list · 비교 · 자리 수 · 다음). Enter는 저장하고 다음 빈 칸, Shift+Enter 줄바꿈,
// Tab 옆 칸, Esc 취소, 칸을 떠나도 저장. 한글로 쓰면 창과 같은 영문 추천이 아래에 뜨고, ↓로 가리킨 뒤의 Enter만 그 문구를 넣는다.
// 무엇을 저장하고 어디로 갈지는 use-sheet-writer.tsx가 정한다. Pick list 플라이아웃도 그쪽이 그린다(표의 끌기 · 칸 누르기로 새지 않게).
"use client";

import { Columns2, CornerDownLeft, ListChecks, Pencil } from "lucide-react";
import { useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { flushSync } from "react-dom";

import { PickSuggestList, usePickSuggest } from "@/components/assign/pick-suggest";
import { CHANGE_SUMMARY_MAX, JUSTIFICATION_EXTRA_MAX, type PickField } from "@/lib/api-assign";
import { findAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
import { getFlyAnchor, type PickItem, type TextDraft } from "@/lib/row-card-model";
import { selectBlank } from "@/lib/select-blank";

/** 칸을 여는 법 - 그 자리에서 쓰기 · Pick list를 편 채 · 비교가 있는 창 */
export type OpenHow = "write" | "list" | "window";
/** 칸을 떠나는 법 - 다음 빈 칸 · 옆 칸 · 앞 칸 · 그냥 닫기 */
export type LeaveHow = "next" | "side" | "back" | "close";

export interface CellEditorHandle {
  /** Pick list에서 고른 글을 넣는다 */
  put: (item: PickItem) => void;
  focus: () => void;
}

interface CellEditorProps {
  ref: Ref<CellEditorHandle>;
  field: PickField;
  start: TextDraft;
  place: { n: number; total: number } | null;
  /** Tab · Shift+Tab으로 갈 칸이 있나 - 없으면 Tab은 아래 단추로 간다 */
  hasSide: boolean;
  hasBack: boolean;
  isListOpen: boolean;
  testId: string;
  onList: (isOpen: boolean) => void;
  onLeave: (draft: TextDraft, how: LeaveHow) => void;
  onCancel: () => void;
  /** 아직 아무것도 쓰지 않은 칸의 Ctrl+Z - 글 칸에는 되돌릴 것이 없으니 마지막 저장을 되돌린다. 이 칸을 닫았으면 true */
  onUndo: () => boolean;
  /** 쓰던 글을 들고 비교 창으로 */
  onWindow: (draft: TextDraft) => void;
}

const revealNearest = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest", inline: "nearest" });

export function CellEditor({ ref, field, start, place, hasSide, hasBack, isListOpen, testId, onList, onLeave, onCancel, onUndo, onWindow }: CellEditorProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(start);
  const area = useRef<HTMLTextAreaElement>(null);
  const isClosing = useRef(false); // 닫히며 오는 blur가 한 번 더 저장하지 않게
  const isSpaceHeld = useRef(true); // 바닥 시트를 Space로 누른 채 칸을 열면 그 키 반복이 글로 들어온다 - 여기서 새로 누를 때까지 막는다
  const suggest = usePickSuggest(field, draft.text, setDraft);
  const label = t(field === "change_summary" ? "assign.card.summary" : "assign.extra.title");

  useImperativeHandle(ref, () => ({
    put: (item) => {
      flushSync(() => setDraft({ text: item.text, picked: item }));
      area.current?.focus();
      if (area.current !== null) selectBlank(area.current);
    },
    focus: () => area.current?.focus(),
  }));

  function leave(how: LeaveHow) {
    isClosing.current = true;
    onLeave(draft, how);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === " " && event.repeat && isSpaceHeld.current) {
      event.preventDefault();
      return;
    }
    if (event.key === " ") isSpaceHeld.current = false;
    if (draft === start && findAssignKey(event.nativeEvent)?.id === "undo") {
      event.preventDefault();
      if (!event.repeat) isClosing.current = onUndo();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { selectionStart, selectionEnd, value } = event.currentTarget;
    if (!event.shiftKey && suggest.handleKey({ key: event.key, atEnd: selectionStart === value.length && selectionEnd === value.length })) event.preventDefault();
    else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) leave("next"); // 꾹 누르고 있으면 빈 칸을 줄줄이 지나친다
    } else if (event.key === "Tab" && (event.shiftKey ? hasBack : hasSide)) {
      event.preventDefault();
      leave(event.shiftKey ? "back" : "side");
    }
  }

  return (
    <div
      ref={revealNearest}
      className="sv-ed"
      data-testid={`${testId}-editor`}
      onPointerDown={(event) => event.stopPropagation()} // 표 끌기가 포커스를 가져가지 않게
      onMouseDown={(event) => {
        if (event.target !== area.current) event.preventDefault();
      }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing || isListOpen) return; // 열린 Pick list의 Esc는 그 상자가 받는다
        event.preventDefault();
        isClosing.current = true;
        onCancel();
      }}
      onBlur={(event) => {
        // Pick list로 간 것 · 안의 단추로 간 것 · 다른 창으로 간 것(글 칸이 여전히 활성)은 떠난 것이 아니다
        if (isClosing.current || isListOpen || event.currentTarget.contains(event.relatedTarget) || document.activeElement === event.target) return;
        leave("close");
      }}
    >
      <textarea
        ref={area}
        className="sv-ed-area"
        rows={2}
        value={draft.text}
        maxLength={field === "change_summary" ? CHANGE_SUMMARY_MAX : JUSTIFICATION_EXTRA_MAX}
        aria-label={label}
        placeholder={label}
        autoFocus={!isListOpen}
        data-testid={`${testId}-input`}
        onFocus={(event) => {
          if (event.currentTarget.dataset.seen === undefined) selectBlank(event.currentTarget);
          event.currentTarget.dataset.seen = "";
        }}
        onChange={(event) => setDraft({ text: event.target.value, picked: draft.picked })}
        onKeyDown={handleKeyDown}
      />
      <div key={String(suggest.suggestions !== null)} ref={revealNearest} className="sv-ed-sug">
        <PickSuggestList suggest={suggest} testId={`${testId}-suggest`} />
      </div>
      <div className="sv-ed-bar">
        <button type="button" aria-expanded={isListOpen} aria-haspopup="dialog" data-fly={getFlyAnchor("cell", field)} autoFocus={isListOpen} data-testid={`${testId}-editor-list`} onClick={(event) => {
          event.currentTarget.focus(); // 글 칸에 초점이 남으면 1~9가 고르기 대신 글로 들어간다
          onList(!isListOpen);
        }}>
          <ListChecks size={12} strokeWidth={1.75} aria-hidden />
          {t("assign.card.pickList")}
        </button>
        <button
          type="button"
          aria-label={t("export.cell.window")}
          data-tip={t("export.cell.window")}
          data-testid={`${testId}-editor-window`}
          onClick={() => {
            isClosing.current = true;
            onWindow(draft);
          }}
        >
          <Columns2 size={12} strokeWidth={1.75} aria-hidden />
          <span>{t("export.cell.compare")}</span>
        </button>
        <span className="flex-1" />
        {place !== null && (
          <span className="sv-ed-place" role="img" aria-label={t("export.cell.place", place)} data-testid={`${testId}-place`}>
            {place.n} / {place.total}
          </span>
        )}
        <button type="button" data-next="" aria-label={t("export.cell.nextTip")} data-testid={`${testId}-next`} onClick={() => leave("next")}>
          {t("export.cell.next")}
          <CornerDownLeft size={12} strokeWidth={2} aria-hidden />
        </button>
      </div>
    </div>
  );
}

interface CellToolsProps {
  column: number;
  /** 칸 머리 - 읽어 주는 이름에 붙는다 */
  header: string;
  isEmpty: boolean;
  testId: string;
  onOpen: (how: OpenHow) => void;
}

/** 칸에 올리면 뜨는 단추 - 글이 있으면 오른쪽 위에 아이콘 둘, 빈 칸이면 가운데에 쓰기까지 셋(사용자 결정 2026-12-29) */
export function CellTools({ column, header, isEmpty, testId, onOpen }: CellToolsProps) {
  const { t } = useI18n();
  return (
    <span className="sv-tools" data-mid={isEmpty ? "" : undefined}>
      <button type="button" className="sv-tool" data-tip={t("assign.card.pickList")} aria-label={`${t("assign.card.pickList")} - ${header}`} data-testid={`${testId}-list-${column}`} onClick={() => onOpen("list")}>
        <ListChecks size={12} strokeWidth={1.75} aria-hidden />
      </button>
      {isEmpty && (
        <button type="button" className="sv-tool" data-wide="" aria-label={`${t("export.edit.write")} - ${header}`} data-testid={`${testId}-edit-${column}`} onClick={() => onOpen("write")}>
          <Pencil size={11} strokeWidth={1.75} aria-hidden />
          {t("export.edit.write")}
        </button>
      )}
      <button type="button" className="sv-tool" data-tip={t("export.cell.window")} aria-label={`${t("export.cell.window")} - ${header}`} data-testid={`${testId}-window-${column}`} onClick={() => onOpen("window")}>
        <Columns2 size={12} strokeWidth={1.75} aria-hidden />
      </button>
    </span>
  );
}
