// 공용 편집 칸(D26) - 평소 글만(테두리 없음, 빈 칸은 흐린 안내 글), 호버 때 테두리 + 커서 모양(글은 글자 커서 + 연필, 고르기는 손 + ▾),
// 누르거나 Tab으로 들어오면 그 자리에서 고친다. Enter = 저장하고 다음 편집 칸으로, Esc = 고친 것 되돌림, 떠나도 저장(CommitInput).
// 고르기 칸은 MultiSelect의 appearance="field"가 같은 모양을 쓴다. 다음 칸은 같은 `data-edit-scope` 안의 `data-edit-field` 차례다.
"use client";

import { Pencil } from "lucide-react";
import type { KeyboardEvent } from "react";

import { CommitInput } from "@/components/ui/commit-input";

interface EditTextProps {
  value: string;
  /** 떠나거나 Enter - 값이 바뀌었을 때만(앞뒤 공백을 걷어 낸 값). 거절되면 false - 칸이 저장된 값으로 돌아간다 */
  onCommit: (next: string) => void | Promise<boolean>;
  testId: string;
  /** 빈 칸에 흐리게 보이는 글 */
  placeholder: string;
  ariaLabel: string;
  maxLength?: number;
  disabled?: boolean;
  className?: string;
  /** 떠났는데 비어 있다 - 비어 있으면 안 되는 칸(CommitInput onEmpty, 없으면 빈 값도 저장) */
  onEmpty?: () => void;
  /** 그려질 때 바로 고친다 - 단추로 연 칸(관리 AI 모델 표의 이름 없는 줄). 없으면 누르거나 Tab으로 들어올 때 */
  autoFocus?: boolean;
}

/** from 다음의 편집 칸으로 포커스를 옮긴다 - 쓸 수 있는 칸이 없으면 false */
export function moveToNextEditField(from: HTMLElement): boolean {
  const scope = from.closest("[data-edit-scope]") ?? document;
  const fields = Array.from(scope.querySelectorAll<HTMLElement>("[data-edit-field]"));
  for (const field of fields.slice(fields.indexOf(from) + 1)) {
    const target = field.matches("input, button") ? field : field.querySelector<HTMLElement>("input:not(:disabled), button:not(:disabled)");
    if (target !== null && !target.hasAttribute("disabled")) {
      target.focus();
      return true;
    }
  }
  return false;
}

export function EditText({ value, onCommit, testId, placeholder, ariaLabel, maxLength, disabled = false, className = "", onEmpty, autoFocus = false }: EditTextProps) {
  function handleKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    // 입력 칸의 처리기가 먼저 저장(blur)한 뒤 여기로 올라온다
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) moveToNextEditField(event.currentTarget);
  }

  return (
    <span className={`ef ${className}`} data-edit-field="" data-disabled={disabled ? "" : undefined} onKeyDown={handleKeyDown}>
      <CommitInput value={value} testId={testId} className="ef-input" placeholder={placeholder} ariaLabel={ariaLabel} maxLength={maxLength} disabled={disabled} autoFocus={autoFocus} onCommit={onCommit} onEmpty={onEmpty} />
      {!disabled && <Pencil size={13} strokeWidth={1.5} className="ef-caret" aria-hidden />}
    </span>
  );
}
