// 사유(Justification) 입력(2026-12-06 명세 §3 - 사람이 쓰는 칸은 이것 하나, Change summary는 결과 Excel이 기계로 계산한다).
// Send 탭 인스펙터 머리 줄의 ▾(JustificationToggle, D18)로 펼치는 칸(JustificationBox)은 다음에 보내는 대상의 행에 실리고, 보낸 곳 카드의 칸(JustificationField)은
// 그 행의 사유를 고친다 - 묶음 행에 쓰면 그 묶음의 줄이 물려받고(Excel이 잇는다), 줄만 따로 보낸 행은 따로 쓴다. 바뀌지 않음 · 바뀜과 상관없이 쓸 수 있다.
// 다시 쓰기(v1처럼): 칸 아래에 이 묶음에서 쓴 사유와 전사 사유 목록 가운데 친 글이 든 것을 제안하고, 고르면 글이 복사된다(목록 항목을 가리키지 않는다 -
// lib/justification-model.ts listJustificationSuggestions). 저장되면 사유 목록 사용 수에 반영된다(서버). 적어 둔 글이 있으면 머리 칸은 접혀 있어도 펼쳐 보인다(부르는 쪽이 shown을 정한다).
// 사유는 여러 줄일 수 있다(Excel 칸도 줄을 바꾼다) - 칸은 줄 수대로 자라는 textarea(JustificationText)이고 Enter는 저장 · Shift+Enter는 줄바꿈이다.
"use client";

import { ChevronDown } from "lucide-react";
import { useState, type FocusEvent, type KeyboardEvent } from "react";

import { Collapse } from "@/components/ui/motion";
import { JUSTIFICATION_EXTRA_MAX, type BundleJustification, type Phrase } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { countJustificationRows, listJustificationSuggestions, type JustificationSuggestion } from "@/lib/justification-model";

/** 머리 줄의 ▾ - 사유 칸을 여닫는다 */
export function JustificationToggle({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="asg-fold-head" aria-expanded={shown} data-testid="assign-extra-toggle" onClick={onToggle}>
      {t("assign.extra.title")}
      <ChevronDown size={14} strokeWidth={1.5} className="asg-fold-chev" aria-hidden />
    </button>
  );
}

interface JustificationTextProps {
  value: string;
  testId: string;
  ariaLabel: string;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  onChange: (text: string) => void;
  /** Enter(Shift 없이, 한글 조합이 끝난 뒤) - 줄은 바꾸지 않는다. Shift+Enter는 칸이 줄을 바꾼다 */
  onEnter: (field: HTMLTextAreaElement) => void;
  /** Enter 밖의 글쇠(Esc 등) */
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}

/** 사유 칸 - 줄 수대로 자라는 textarea(Send 탭 머리 칸 · 보낸 곳 카드 · Batch 사유 갈래가 함께 쓴다) */
export function JustificationText({ value, testId, ariaLabel, placeholder, disabled, autoFocus, onChange, onEnter, onKeyDown }: JustificationTextProps) {
  return (
    <textarea
      className="asg-field asg-field-area w-full"
      rows={countJustificationRows(value)}
      value={value}
      maxLength={JUSTIFICATION_EXTRA_MAX}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      data-testid={testId}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        // 조합 중 Enter는 한글 글자를 끝낼 뿐이다 - 저장하지 않는다
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onEnter(event.currentTarget);
          return;
        }
        onKeyDown?.(event);
      }}
    />
  );
}

interface SuggestionListProps {
  items: readonly JustificationSuggestion[];
  testId: string;
  /** 항목 testid 앞부분 - `${itemTestId}-${n}`(보이는 차례) */
  itemTestId: string;
  disabled: boolean;
  onPick: (text: string) => void;
}

/** 다시 쓰기 제안 목록 - 이 묶음에서 쓴 것은 "This bundle"과 행 수, 사유 목록의 것은 쓴 수. 누르면 그 글을 칸에 복사한다 */
function SuggestionList({ items, testId, itemTestId, disabled, onPick }: SuggestionListProps) {
  const { t } = useI18n();
  if (items.length === 0) return null;
  return (
    <ul className="grid gap-0.5" aria-label={t("assign.extra.recent")} data-testid={testId}>
      {items.map((item, at) => (
        <li key={item.text}>
          <button
            type="button"
            className="asg-phrase"
            disabled={disabled}
            data-source={item.source}
            data-testid={`${itemTestId}-${at}`}
            // 칸의 초점을 뺏지 않는다 - 눌러 고르는 동안 칸이 떠난 것으로 저장되지 않게(JustificationField)
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(item.text)}
          >
            <span className="asg-ellipsis">{item.text}</span>
            {item.source === "bundle" && <span className="asg-phrase-tag flex-none">{t("assign.extra.inBundle")}</span>}
            <span className="count flex-none">{item.source === "bundle" ? t("assign.extra.rows", { n: item.count }) : `×${item.count}`}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

interface JustificationBoxProps {
  shown: boolean;
  draft: string;
  onDraft: (text: string) => void;
  /** 이 묶음에서 쓴 사유(GET /justifications) */
  own: readonly BundleJustification[];
  phrases: readonly Phrase[];
  disabled: boolean;
}

/** 머리 칸 - 다음에 보내는 대상의 행에 실을 사유 */
export function JustificationBox({ shown, draft, onDraft, own, phrases, disabled }: JustificationBoxProps) {
  const { t } = useI18n();
  const matches = listJustificationSuggestions(own, phrases, draft);
  return (
    <Collapse open={shown}>
      <div className="grid gap-1.5 pt-1" data-testid="assign-extra">
        <JustificationText
          value={draft}
          testId="assign-extra-input"
          ariaLabel={t("assign.extra.title")}
          placeholder={t("assign.extra.placeholder")}
          disabled={disabled}
          onChange={onDraft}
          // 머리 칸은 저장할 것이 없다(다음 보내기에 실린다) - Enter도 Esc처럼 칸을 떠난다
          onEnter={(field) => field.blur()}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.blur();
          }}
        />
        <SuggestionList items={matches} testId="assign-extra-phrases" itemTestId="assign-extra-phrase" disabled={disabled} onPick={onDraft} />
        <p className="text-xs text-ink-3">{t("assign.extra.hint")}</p>
      </div>
    </Collapse>
  );
}

interface JustificationFieldProps {
  /** 저장된 그 행의 사유 */
  value: string;
  testId: string;
  own: readonly BundleJustification[];
  phrases: readonly Phrase[];
  disabled: boolean;
  /** 떠나거나 Enter · 제안을 고름 - 값이 바뀌었을 때만(앞뒤 공백을 걷은 값, 빈 값 = 지우기) */
  onCommit: (text: string) => void;
}

/**
 * 보낸 곳 카드의 사유 칸 - 떠나거나 Enter면 저장(CommitInput과 같은 규칙: Esc는 고친 것을 버린다, 저장된 값이 밖에서 바뀌면 따라간다).
 * 칸에 초점이 있는 동안만 아래에 다시 쓰기 제안이 뜨고, 고르면 그 글로 바로 저장한다. 초점이 칸과 제안 사이를 오가는 동안은 떠난 것이 아니다.
 * Enter · 고르기 뒤에도 초점은 칸에 남는다 - 응답이 오기 전에 떠나도 방금 보낸 글을 또 보내지 않게 보낸 글을 기억한다(sent)
 */
export function JustificationField({ value, testId, own, phrases, disabled, onCommit }: JustificationFieldProps) {
  const { t } = useI18n();
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const [isOpen, setIsOpen] = useState(false);
  // Enter · 고르기로 보낸 글 - 저장된 값이 그 글로 바뀌기 전에 떠나도 떠나기 저장이 같은 글을 또 보내지 않는다
  const [sent, setSent] = useState<string | null>(null);
  // 저장된 값이 바뀌면 그 값으로 - 렌더 중 상태 맞추기
  if (seen !== value) {
    setSeen(value);
    setText(value);
    setSent(null);
  }

  function commit(next: string) {
    const trimmed = next.trim();
    setText(trimmed);
    if (trimmed === value) return;
    setSent(trimmed);
    onCommit(trimmed);
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    setIsOpen(false);
    if (text.trim() !== sent) commit(text);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape" && text !== value) {
      // 고친 것만 버린다 - 그대로면 Esc는 바깥(창 닫기 등)의 것이다
      event.stopPropagation();
      setText(value);
    }
  }

  const matches = isOpen && !disabled ? listJustificationSuggestions(own, phrases, text) : [];
  return (
    <div className="grid gap-1" onFocus={() => setIsOpen(true)} onBlur={handleBlur}>
      <JustificationText
        value={text}
        testId={testId}
        ariaLabel={t("assign.extra.title")}
        placeholder={t("assign.extra.placeholder")}
        disabled={disabled}
        onChange={(next) => {
          setText(next);
          setIsOpen(true);
        }}
        onEnter={() => {
          setIsOpen(false);
          commit(text);
        }}
        onKeyDown={handleKeyDown}
      />
      <SuggestionList
        items={matches}
        testId={`${testId}-phrases`}
        itemTestId={`${testId}-phrase`}
        disabled={disabled}
        onPick={(picked) => {
          setIsOpen(false);
          commit(picked);
        }}
      />
    </div>
  );
}
