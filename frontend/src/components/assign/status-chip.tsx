// 배정 상태 칩 - 묶음 · 줄 · 문서 줄이 같이 쓴다. 무엇을 보일지(색 · 글 · 물려받음 · 기다림)는 lib/assign-model.ts가 서버 풀이에서 정하고, 여기는 그리기만 한다.
import { ArrowRight } from "lucide-react";

import type { Chip, ChipTone } from "@/lib/assign-model";
import type { TFunc } from "@/lib/api-errors";

/** 색은 무게로 나눈다 - 손볼 것(미배정 · 일부)은 연한 바탕, 정해진 대상은 테두리, 물려받은 것은 점선 */
const TONE_CLASS: Record<ChipTone, string> = {
  unassigned: "pill hold",
  node: "pill quiet",
  deleted: "pill muted",
  na: "pill muted",
  split: "pill active",
  partial: "pill warn",
  empty: "pill dash",
};

const TONE_LABEL: Partial<Record<ChipTone, string>> = {
  unassigned: "assign.chip.unassigned",
  deleted: "assign.chip.deleted",
  na: "assign.chip.na",
  split: "assign.chip.split",
  partial: "assign.chip.partial",
  empty: "assign.chip.empty",
};

export function StatusChip({ chip, testId, t }: { chip: Chip; testId: string; t: TFunc }) {
  const labelKey = TONE_LABEL[chip.tone];
  return (
    <span
      className={`asg-chip ${chip.inherited !== null ? "pill dash" : TONE_CLASS[chip.tone]}`}
      data-testid={testId}
      data-tone={chip.tone}
      data-inherited={chip.inherited ?? undefined}
      data-pending={chip.isPending ? "" : undefined}
    >
      {chip.tone === "node" && <ArrowRight size={12} strokeWidth={1.5} aria-hidden />}
      <span className="asg-chip-text">{labelKey ? t(labelKey) : chip.label}</span>
      {chip.more > 0 && <span className="tabular-nums">+{chip.more}</span>}
      {chip.inherited !== null && <span className="asg-chip-from">{t(`assign.chip.from.${chip.inherited}`)}</span>}
    </span>
  );
}
