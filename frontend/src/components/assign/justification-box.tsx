// 사유(Justification) 입력(2026-12-06 명세 §3 - 사람이 쓰는 칸은 이것 하나, Change summary는 결과 Excel이 기계로 계산한다).
// Send 탭 인스펙터 머리 줄의 ▾(JustificationToggle, D18)로 펼치는 칸(JustificationBox)은 다음에 보내는 대상의 행에 실리고, 보낸 곳 카드의 칸(JustificationField)은
// 그 행의 사유를 고친다 - 묶음 행에 쓰면 그 묶음의 줄이 물려받고(Excel이 잇는다), 줄만 따로 보낸 행은 따로 쓴다. 바뀌지 않음 · 바뀜과 상관없이 쓸 수 있다.
// 다시 쓰기(v1처럼): 칸 아래에 이 묶음에서 쓴 사유와 전사 사유 목록 가운데 친 글이 든 것을 제안하고, 고르면 글이 복사된다(목록 항목을 가리키지 않는다 -
// lib/justification-model.ts listJustificationSuggestions). 저장되면 사유 목록 사용 수에 반영된다(서버). 적어 둔 글이 있으면 머리 칸은 접혀 있어도 펼쳐 보인다(부르는 쪽이 shown을 정한다).
"use client";

import { ChevronDown } from "lucide-react";
import { useState, type FocusEvent, type KeyboardEvent } from "react";

import { Collapse } from "@/components/ui/motion";
import { JUSTIFICATION_EXTRA_MAX, type BundleJustification, type Phrase } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { listJustificationSuggestions, type JustificationSuggestion } from "@/lib/justification-model";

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
        <input
          type="text"
          className="asg-field w-full"
          value={draft}
          maxLength={JUSTIFICATION_EXTRA_MAX}
          disabled={disabled}
          placeholder={t("assign.extra.placeholder")}
          aria-label={t("assign.extra.title")}
          data-testid="assign-extra-input"
          onChange={(event) => onDraft(event.target.value)}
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
 * 칸에 초점이 있는 동안만 아래에 다시 쓰기 제안이 뜨고, 고르면 그 글로 바로 저장한다. 초점이 칸과 제안 사이를 오가는 동안은 떠난 것이 아니다
 */
export function JustificationField({ value, testId, own, phrases, disabled, onCommit }: JustificationFieldProps) {
  const { t } = useI18n();
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const [isOpen, setIsOpen] = useState(false);
  // 저장된 값이 바뀌면 그 값으로 - 렌더 중 상태 맞추기
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }

  function commit(next: string) {
    const trimmed = next.trim();
    setText(trimmed);
    if (trimmed !== value) onCommit(trimmed);
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    setIsOpen(false);
    commit(text);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      setIsOpen(false);
      commit(text);
    } else if (event.key === "Escape" && text !== value) {
      // 고친 것만 버린다 - 그대로면 Esc는 바깥(창 닫기 등)의 것이다
      event.stopPropagation();
      setText(value);
    }
  }

  const matches = isOpen && !disabled ? listJustificationSuggestions(own, phrases, text) : [];
  return (
    <div className="grid gap-1" onFocus={() => setIsOpen(true)} onBlur={handleBlur}>
      <input
        className="asg-field w-full"
        data-testid={testId}
        value={text}
        placeholder={t("assign.extra.placeholder")}
        aria-label={t("assign.extra.title")}
        maxLength={JUSTIFICATION_EXTRA_MAX}
        disabled={disabled}
        onChange={(event) => {
          setText(event.target.value);
          setIsOpen(true);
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
