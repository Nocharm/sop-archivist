// 배정 상태 칩 - 묶음 · 줄 · 문서 줄 · 가운데 판 · 도움말이 같이 쓴다. 무엇을 보일지(색 · 글 · 물려받음 · 기다림 · 차례)는 lib/assign-model.ts가 서버 풀이에서 정하고, 여기는 그리기만 한다.
// 칩 글은 화면 언어와 상관없이 영어(D7). 줄에 칩이 여럿이면 첫 칩(CHIP_ORDER 차례) 하나와 +n - +n에 올리거나 누르거나 포커스가 가면 칩 전부와 할 일이 팝오버로 뜬다(D8).
// 팝오버는 열 때만 그린다(긴 문서의 줄마다 붙지 않게).
"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";

import type { Chip, ChipTone } from "@/lib/assign-model";
import type { TFunc } from "@/lib/api-errors";

const TONE_LABEL: Partial<Record<ChipTone, string>> = {
  unassigned: "assign.chip.unassigned",
  deleted: "assign.chip.deleted",
  na: "assign.chip.na",
  split: "assign.chip.split",
  partial: "assign.chip.partial",
  empty: "assign.chip.empty",
  noSummary: "assign.chip.noSummary",
  targetRemoved: "assign.chip.targetRemoved",
};

export function StatusChip({ chip, testId, t }: { chip: Chip; testId: string; t: TFunc }) {
  const labelKey = TONE_LABEL[chip.tone];
  return (
    <span
      className="asg-chip"
      data-testid={testId}
      data-tone={chip.tone}
      data-inherited={chip.inherited ?? undefined}
      data-pending={chip.isPending ? "" : undefined}
    >
      {chip.tone === "node" && <ArrowRight size={11} strokeWidth={1.5} className="asg-chip-arrow" aria-hidden />}
      <span className="asg-chip-text">{labelKey ? t(labelKey) : chip.label}</span>
      {chip.more > 0 && <span className="tabular-nums">+{chip.more}</span>}
      {chip.inherited !== null && <span className="asg-chip-from">{t(`assign.chip.from.${chip.inherited}`)}</span>}
    </span>
  );
}

/**
 * 줄 하나의 칩들(이미 D8 차례) - 첫 칩은 testId 그대로, 나머지는 +n(`<testId>-more`) 뒤의 팝오버(`<testId>-pop`).
 * 칩이 없으면(미배정, D7) 아무것도 그리지 않는다
 */
export function StatusChips({ chips, testId, t }: { chips: readonly Chip[]; testId: string; t: TFunc }) {
  const [isOpen, setOpen] = useState(false);
  const first = chips[0];
  if (first === undefined) return null;
  const nMore = chips.length - 1;
  return (
    <span className="asg-chips">
      <StatusChip chip={first} testId={testId} t={t} />
      {nMore > 0 && (
        <span className="asg-chip-more-wrap" onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)}>
          <button
            type="button"
            className="asg-chip-more"
            aria-expanded={isOpen}
            aria-label={t("assign.chip.more", { n: nMore })}
            data-testid={`${testId}-more`}
            // 줄을 누른 것(고르기)으로 번지지 않는다 - 칩을 읽으려고 누른 것이다
            onClick={(event) => {
              event.stopPropagation();
              setOpen(true);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && isOpen) {
                event.stopPropagation();
                setOpen(false);
              }
            }}
          >
            +{nMore}
          </button>
          {isOpen && (
            <span className="asg-chip-pop" role="tooltip" data-testid={`${testId}-pop`} onClick={(event) => event.stopPropagation()}>
              {chips.map((chip, index) => (
                <span key={`${chip.tone}-${index}`} className="asg-chip-pop-row">
                  <StatusChip chip={chip} testId={`${testId}-pop-${index}`} t={t} />
                  <span>{t(`assign.chip.tip.${chip.tone}`)}</span>
                </span>
              ))}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
