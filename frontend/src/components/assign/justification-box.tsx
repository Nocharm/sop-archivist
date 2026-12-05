// Send 탭의 사유 칸 - 묶음 사유(모든 행에 들어간다)를 흐리게 보이고, 그 아래 접힌 "덧붙일 사유"에서 목록의 글을 고르거나 새로 쓴다.
// 여기 적은 글은 다음에 보내는 대상의 행에 실린다. 저장되면 목록에 쌓여 다른 묶음에서도 고를 수 있다(전사 공용).
"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import { Collapse } from "@/components/ui/motion";
import { JUSTIFICATION_EXTRA_MAX, type Phrase } from "@/lib/api-assign";
import { filterPhrases } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";

interface JustificationBoxProps {
  /** 묶음 사유 - 비어 있으면 그 줄을 그리지 않는다 */
  bundleJustification: string;
  draft: string;
  onDraft: (text: string) => void;
  phrases: readonly Phrase[];
  disabled: boolean;
}

export function JustificationBox({ bundleJustification, draft, onDraft, phrases, disabled }: JustificationBoxProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  // 적어 둔 글이 있으면 접혀 있어도 펼쳐 보인다 - 모르는 새 사유가 실려 가지 않게
  const shown = isOpen || draft !== "";
  const matches = filterPhrases(phrases, draft);
  return (
    <div className="grid gap-1.5" data-testid="assign-extra">
      {bundleJustification !== "" && (
        <p className="text-xs text-ink-3" data-testid="assign-extra-bundle">
          <span className="font-semibold">{t("assign.extra.bundle")}</span> {bundleJustification}
        </p>
      )}
      <button type="button" className="asg-fold-head" aria-expanded={shown} data-testid="assign-extra-toggle" onClick={() => setIsOpen(!shown)}>
        {shown ? <ChevronDown size={14} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={14} strokeWidth={1.5} aria-hidden />}
        {t("assign.extra.title")}
      </button>
      <Collapse open={shown}>
        <div className="grid gap-1.5 pb-1">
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
          {matches.length > 0 && (
            <ul className="grid gap-0.5" aria-label={t("assign.extra.recent")} data-testid="assign-extra-phrases">
              {matches.map((phrase) => (
                <li key={phrase.id}>
                  <button type="button" className="asg-phrase" disabled={disabled} data-testid={`assign-extra-phrase-${phrase.id}`} onClick={() => onDraft(phrase.text)}>
                    <span className="asg-ellipsis">{phrase.text}</span>
                    <span className="count flex-none">×{phrase.use_count}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-3">{t("assign.extra.hint")}</p>
        </div>
      </Collapse>
    </div>
  );
}
