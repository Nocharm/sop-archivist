// 결과 표의 칸에서 바로 쓰는 입력(사용자 결정 2026-12-29) - 칸과 같은 크기의 글 칸(칸이 작거나 글이 넘치면 그림자를 두고 떠서 커진다)과 그 아래 떠 있는 줄(Pick list · 비교 · 영문으로 바꾸기, 오른쪽에 두 줄 높이의 Enter 키). Enter는 저장하고 다음 빈 칸, Shift+Enter 줄바꿈,
// Tab 옆 칸, Esc 취소, 칸을 떠나도 저장. 한글로 쓰면 창과 같은 영문 추천이 아래에 뜨고, ↓로 가리킨 뒤의 Enter만 그 문구를 넣는다.
// 무엇을 저장하고 어디로 갈지는 use-sheet-writer.tsx가 정한다. Pick list 플라이아웃도 그쪽이 그린다(표의 끌기 · 칸 누르기로 새지 않게).
"use client";

import { Columns2, CornerDownLeft, ListChecks, PenLine } from "lucide-react";
import { useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { flushSync } from "react-dom";

import { PickSuggestList, TranslateButton, usePickSuggest } from "@/components/assign/pick-suggest";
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
  /** 쓴 글을 저장하고 닫는다 - 다른 칸의 단추를 눌렀다 */
  close: () => void;
  focus: () => void;
}

interface CellEditorProps {
  ref: Ref<CellEditorHandle>;
  field: PickField;
  start: TextDraft;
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

const LOW_CELL_PX = 36; // 두 줄이 안 되는 칸 - 그 크기로는 쓰기 어려워 세 줄 높이로 띄운다
const NARROW_CELL_PX = 220; // 폭에 맞추기로 좁아진 칸 - 아래 단추 줄이 다 들어가지 않아 240px로 띄운다(styles/sheet.css .sv-ed-box)

// 키보드의 Enter 키 모양 - 네모난 키의 위 절반만 왼쪽으로 조금 나온다. 두 줄 높이(44px)에서 턱 3px을 뺀 키 윗면의 윤곽이다(사용자 결정 2026-12-29)
const KEY_SIZE = { width: 50, height: 44 };
const KEY_PATH = "M4 0H46a4 4 0 0 1 4 4V37a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4V22a3 3 0 0 0-3-3H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4Z";

/** 글 칸을 표의 칸에 맞춘다 - 작은 칸이면 키우고, 칸보다 커진 동안(글이 늘 때도)은 떠 있는 모양으로 */
function fitToCell(box: HTMLElement | null) {
  const cell = box?.closest("td");
  if (!box || !cell) return;
  const check = () => {
    box.toggleAttribute("data-low", cell.clientHeight < LOW_CELL_PX);
    box.toggleAttribute("data-narrow", cell.clientWidth < NARROW_CELL_PX);
    box.style.setProperty("--sv-cell-h", `${cell.clientHeight}px`);
    box.toggleAttribute("data-float", box.offsetHeight > cell.clientHeight + 1 || box.offsetWidth > cell.clientWidth + 1);
  };
  check();
  // 시험의 jsdom에는 ResizeObserver가 없다(브라우저는 모두 있다)
  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
  resize?.observe(box);
  resize?.observe(cell); // 쓰는 중에 폭 맞추기를 바꾸면 칸이 달라진다
  return () => resize?.disconnect();
}

/** 글 칸 아래의 줄 · 추천까지 보이게 민다. 칸이 틀보다 높아 글이 머리 뒤로 밀리면 글이 먼저다 */
function revealBelow(element: HTMLElement | null) {
  element?.scrollIntoView({ block: "nearest", inline: "nearest" });
  const area = element?.closest(".sv-ed")?.querySelector(".sv-ed-area");
  const head = area?.closest("table")?.tHead;
  if (area && head && area.getBoundingClientRect().top < head.getBoundingClientRect().bottom) area.scrollIntoView({ block: "start", inline: "nearest" });
}

export function CellEditor({ ref, field, start, hasSide, hasBack, isListOpen, testId, onList, onLeave, onCancel, onUndo, onWindow }: CellEditorProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(start);
  const area = useRef<HTMLTextAreaElement>(null);
  const isClosing = useRef(false); // 닫히며 오는 blur가 한 번 더 저장하지 않게
  const isSpaceHeld = useRef(true); // 바닥 시트를 Space로 누른 채 칸을 열면 그 키 반복이 글로 들어온다 - 여기서 새로 누를 때까지 막는다
  const suggest = usePickSuggest(field, draft.text, setDraft);
  const hasList = (suggest.suggestions?.items.length ?? 0) > 0;
  const label = t(field === "change_summary" ? "assign.card.summary" : "assign.extra.title");

  useImperativeHandle(ref, () => ({
    put: (item) => {
      flushSync(() => setDraft({ text: item.text, picked: item }));
      area.current?.focus();
      if (area.current !== null) selectBlank(area.current);
    },
    close: () => leave("close"),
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
      <div ref={fitToCell} className="sv-ed-box">
        <textarea
          ref={area}
          className="sv-ed-area"
          rows={1}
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
      </div>
      <div ref={revealBelow} className="sv-ed-panel">
        <div className="sv-ed-bar">
          <div className="sv-ed-line">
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
          </div>
          <div className="sv-ed-line">
            <TranslateButton suggest={suggest} testId={`${testId}-suggest`} />
          </div>
          <button type="button" data-next="" aria-label={t("export.cell.nextTip")} data-tip={t("export.cell.nextTip")} data-testid={`${testId}-next`} onClick={() => leave("next")}>
            <svg width={KEY_SIZE.width} height={KEY_SIZE.height} aria-hidden>
              <path className="sv-key-side" d={KEY_PATH} transform="translate(0 3)" />
              <g className="sv-key-top">
                <path d={KEY_PATH} />
                <CornerDownLeft x={21.5} y={5} width={15} height={15} strokeWidth={2} />
                <text x={29} y={34}>{t("export.cell.next")}</text>
              </g>
            </svg>
          </button>
        </div>
      </div>
      <div key={String(hasList)} ref={revealBelow} className="sv-ed-sug">
        <PickSuggestList suggest={suggest} testId={`${testId}-suggest`} />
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

/** 칸에 올리면 뜨는 단추 셋 - 칸을 여는 길은 이것뿐이다. 글이 있으면 오른쪽 위에 아이콘으로, 빈 칸이면 가운데에(사용자 결정 2026-12-29) */
export function CellTools({ column, header, isEmpty, testId, onOpen }: CellToolsProps) {
  const { t } = useI18n();
  const editLabel = t(isEmpty ? "export.edit.write" : "assign.card.edit");
  return (
    // 누르는 순간 포커스가 옮겨 가면 쓰던 칸이 닫히며 행 높이가 바뀌어, 단추가 포인터 밑에서 빠져나간다 - 닫는 것은 click에서(use-sheet-writer.tsx onOpen)
    <span className="sv-tools" data-mid={isEmpty ? "" : undefined} onMouseDown={(event) => event.preventDefault()}>
      <button type="button" className="sv-tool" data-tip={t("assign.card.pickList")} aria-label={`${t("assign.card.pickList")} - ${header}`} data-testid={`${testId}-list-${column}`} onClick={() => onOpen("list")}>
        <ListChecks size={12} strokeWidth={1.75} aria-hidden />
      </button>
      <button type="button" className="sv-tool" data-wide={isEmpty ? "" : undefined} data-tip={isEmpty ? undefined : editLabel} aria-label={`${editLabel} - ${header}`} data-testid={`${testId}-edit-${column}`} onClick={() => onOpen("write")}>
        <PenLine size={12} strokeWidth={1.75} aria-hidden />
        {isEmpty && editLabel}
      </button>
      <button type="button" className="sv-tool" data-tip={t("export.cell.window")} aria-label={`${t("export.cell.window")} - ${header}`} data-testid={`${testId}-window-${column}`} onClick={() => onOpen("window")}>
        <Columns2 size={12} strokeWidth={1.75} aria-hidden />
      </button>
    </span>
  );
}
