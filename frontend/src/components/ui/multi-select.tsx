// 여러 값을 고르는 드롭다운 - Select와 같은 트리거 모양에 떠 있는 목록(Menu listbox)을 쓰고, 항목을 눌러도 닫히지 않는다(여럿을 이어 고른다).
// 아무것도 고르지 않은 것이 "전부"다. 글자를 치면 그 글자로 시작하는 항목으로 간다(Menu의 타이프어헤드). 항목 testid는 `${testId}-option-${value}`.
"use client";

import { Check, ChevronDown, X } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { Menu } from "@/components/ui/menu";

export interface MultiSelectOption<V extends string> {
  value: V;
  label: ReactNode;
}

interface MultiSelectProps<V extends string> {
  /** 고른 값들 - 비어 있으면 전부 */
  values: readonly V[];
  options: readonly MultiSelectOption<V>[];
  onChange: (values: V[]) => void;
  testId: string;
  ariaLabel: string;
  /** 아무것도 고르지 않았을 때 트리거의 글("All documents") */
  allLabel: string;
  /** 고른 것을 모두 푸는 항목의 글 */
  clearLabel: string;
  /** 주면 목록 맨 위에 "공통" 항목이 늘 있다 - 아무것도 고르지 않은 채 비어 있음을 뜻으로 저장할 때 쓴다(고른 것이 없으면 이것만 눌러 닫는다). 항목 testid는 `${testId}-common` */
  commonLabel?: string;
  /** 공통을 이미 골랐다(값이 비어 있고 그것이 사람의 선택이다) - 항목에 체크가 선다 */
  isCommonPicked?: boolean;
  disabled?: boolean;
  className?: string;
  /** "field" = 편집 칸 모양(평소 글만, 호버 때 테두리 + ▾ — `edit-field.tsx`). 기본은 Select와 같은 트리거 */
  appearance?: "select" | "field";
  /** field 모양에서 비어 있음이 아직 안 정한 칸이다 - 흐린 글(예: "+ Plant") */
  isPlaceholder?: boolean;
}

export function MultiSelect<V extends string>({ values, options, onChange, testId, ariaLabel, allLabel, clearLabel, commonLabel, isCommonPicked = false, disabled = false, className = "", appearance = "select", isPlaceholder = false }: MultiSelectProps<V>) {
  const isField = appearance === "field";
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const picked = options.filter((option) => values.includes(option.value));

  function toggle(value: V) {
    // 목록 차례를 지킨다 - 고른 차례가 아니라
    onChange(options.filter((option) => (option.value === value ? !values.includes(value) : values.includes(option.value))).map((option) => option.value));
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        data-testid={testId}
        data-count={picked.length}
        disabled={disabled}
        className={isField ? `ef ef-pick ${className}` : `select-trigger sm ${className}`}
        data-edit-field={isField ? "" : undefined}
        data-empty={isField && picked.length === 0 && isPlaceholder ? "" : undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={isField ? "ef-text" : "select-value"}>
          {picked.length === 0 ? allLabel : picked[0].label}
          {picked.length > 1 && <span className="ml-1 tabular-nums text-ink-3">+{picked.length - 1}</span>}
        </span>
        <ChevronDown size={14} strokeWidth={1.5} className={isField ? "ef-caret" : "select-chevron"} aria-hidden />
      </button>
      {open && (
        <Menu anchorRef={triggerRef} onClose={() => setOpen(false)} testId={`${testId}-list`} role="listbox" matchAnchorWidth id={listId} label={ariaLabel}>
          <div aria-multiselectable="true" className="contents">
            {commonLabel !== undefined && (
              <button
                type="button"
                role="option"
                aria-selected={isCommonPicked && values.length === 0}
                data-testid={`${testId}-common`}
                className="menu-item opt"
                onClick={() => {
                  onChange([]);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1">{commonLabel}</span>
                {isCommonPicked && values.length === 0 && <Check size={14} strokeWidth={1.5} className="check" aria-hidden />}
              </button>
            )}
            {options.map((option) => {
              const isSelected = values.includes(option.value);
              return (
                <button key={option.value} type="button" role="option" aria-selected={isSelected} data-testid={`${testId}-option-${option.value}`} className="menu-item opt" onClick={() => toggle(option.value)}>
                  <span className="min-w-0 flex-1">{option.label}</span>
                  {isSelected && <Check size={14} strokeWidth={1.5} className="check" aria-hidden />}
                </button>
              );
            })}
            {picked.length > 0 && commonLabel === undefined && (
              <>
                <div className="menu-sep" role="separator" />
                <button type="button" role="option" aria-selected={false} data-testid={`${testId}-clear`} className="menu-item" onClick={() => onChange([])}>
                  <X size={14} strokeWidth={1.5} aria-hidden />
                  {clearLabel}
                </button>
              </>
            )}
          </div>
        </Menu>
      )}
    </>
  );
}
