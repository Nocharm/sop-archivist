// 사유(Justification) - Send 탭 인스펙터 머리 줄의 ▾(JustificationToggle, D18)로 펼치는 칸(JustificationBox)은 다음에 보내는 대상의 행에 실린다. 보낸 곳 카드의 사유와
// 같은 모양으로 읽고(text-block.tsx), 고르기는 Pick list 플라이아웃 · 쓰기는 창이다(사용자 결정 2026-12-11). 적어 둔 글이 있으면 접혀 있어도 펼쳐 보인다(부르는 쪽이 shown을 정한다).
// JustificationText는 줄 수대로 자라는 여러 줄 칸(Enter 저장 · Shift+Enter 줄바꿈) - Batch 탭 사유 갈래가 쓴다.
"use client";

import { ChevronDown } from "lucide-react";
import type { KeyboardEvent } from "react";

import { TextBlock } from "@/components/assign/text-block";
import { Collapse } from "@/components/ui/motion";
import { JUSTIFICATION_EXTRA_MAX } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { countJustificationRows } from "@/lib/justification-model";
import type { CardPanel } from "@/lib/row-card-model";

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

/** 사유 칸 - 줄 수대로 자라는 textarea(Batch 사유 갈래) */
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

interface JustificationBoxProps {
  shown: boolean;
  draft: string;
  canWrite: boolean;
  panel: CardPanel | null;
  onPick: () => void;
  onEdit: () => void;
}

/** 머리 칸 - 다음에 보내는 대상의 행에 실을 사유. 보낸 곳 카드의 칸과 같은 모양이다(읽는 글 + Pick list · Edit) */
export function JustificationBox({ shown, draft, canWrite, panel, onPick, onEdit }: JustificationBoxProps) {
  const { t } = useI18n();
  return (
    <Collapse open={shown}>
      <div className="grid gap-1 pt-1" data-testid="assign-extra">
        <TextBlock
          card="next"
          field="justification"
          label={t("assign.extra.next")}
          emptyText={t("assign.card.notWritten")}
          canWrite={canWrite}
          hasKeys={false}
          panel={panel}
          onPick={onPick}
          onEdit={onEdit}
          testId="assign-extra-next"
        >
          {draft === "" ? null : draft}
        </TextBlock>
        <p className="text-xs text-ink-3">{t("assign.extra.hint")}</p>
      </div>
    </Collapse>
  );
}
