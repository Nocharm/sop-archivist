// 대상 행 하나의 "바뀌지 않음"(N10) - 상태 칩(Same text · Changed · 2/3 same), Compare(두 단 비교 - 맺은 쌍은 한 줄, 차례로 맺은 쌍은 단어 차이),
// 판정 뒤집기(Mark as unchanged · Mark as changed). 판정은 서버가 보낸 값(MappingRow.unchanged)을 그리고 화면이 다시 하지 않는다(G15).
// Change summary는 사람이 쓰지 않는다 - 결과 Excel이 이 비교와 같은 줄 맞추기로 계산한다(2026-12-06 명세 §2). 사람이 쓰는 칸은 사유(Justification) 하나다(justification-box.tsx).
"use client";

import { Columns2, PenLine } from "lucide-react";
import { useState } from "react";

import { IconChip } from "@/components/assign/icon-chip";
import { LoadError } from "@/components/ui/load-error";
import { getMappingCompare, type MappingRow, type UnchangedOverride } from "@/lib/api-assign";
import { getDocumentImagePath } from "@/lib/api-icons";
import { buildCompareRows, describeUnchanged, type CompareIcons, type DiffPart } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { placeIconsInParts } from "@/lib/icon-model";
import { useLoaded } from "@/lib/use-loaded";

interface UnchangedBoxProps {
  bundleId: number;
  row: MappingRow;
  /** 매핑을 읽은(쓴) 때의 revision - 펼친 비교는 이 값이 바뀌면 다시 받는다 */
  revision: number;
  canWrite: boolean;
  onOverride: (mappingId: number, override: UnchangedOverride) => void;
}

/** 단어 차이 조각 - 아이콘이 든 줄은 판정이 견준 이름의 칩을 그 자리에 끼운다(N6-R8, 아이콘만 다른 줄이 같은 글로 보이지 않게) */
function Parts({ parts, icons }: { parts: readonly DiffPart[]; icons: CompareIcons | null }) {
  const placed = icons === null ? parts.map((part) => ({ kind: "text" as const, ...part })) : placeIconsInParts(parts, icons.tokens);
  return (
    <>
      {placed.map((part, at) =>
        part.kind === "icon" ? (
          <IconChip key={at} token={part.token} imagePath={getDocumentImagePath(icons?.documentId ?? 0, part.token.md5)} />
        ) : part.changed ? (
          <mark key={at} className="asg-diff">
            {part.text}
          </mark>
        ) : (
          <span key={at}>{part.text}</span>
        ),
      )}
    </>
  );
}

function ComparePanel({ bundleId, mappingId, revision }: { bundleId: number; mappingId: number; revision: number }) {
  const { t } = useI18n();
  const loaded = useLoaded((signal) => getMappingCompare(bundleId, mappingId, signal), `${mappingId}@${revision}`);
  const testId = `assign-compare-${mappingId}`;
  if (loaded.data === null) {
    if (loaded.error !== null) return <LoadError error={loaded.error} onRetry={loaded.reload} testId={testId} compact />;
    return <span className="sk h-12" aria-hidden data-testid={`${testId}-loading`} />;
  }
  const rows = buildCompareRows(loaded.data);
  return (
    <div className="asg-compare" role="table" aria-label={t("assign.compare.title")} data-testid={testId}>
      <div className="asg-cmp-row asg-cmp-head" role="row">
        <span role="columnheader">As-is</span>
        <span role="columnheader">To-be</span>
      </div>
      {rows.map((item, at) => (
        <div key={at} className="asg-cmp-row" role="row" data-basis={item.basis} data-testid={`${testId}-row-${at}`}>
          <span role="cell" className="asg-cmp-cell" data-empty={item.asis === null ? "" : undefined}>
            {item.asis === null ? "—" : <Parts parts={item.asis} icons={item.asisIcons} />}
          </span>
          <span role="cell" className="asg-cmp-cell" data-empty={item.tobe === null ? "" : undefined}>
            {item.tobeLabel !== null && <span className="asg-cmp-label">{item.tobeLabel}</span>}
            {item.tobe === null ? "—" : <Parts parts={item.tobe} icons={item.tobeIcons} />}
          </span>
        </div>
      ))}
      {rows.length === 0 && <p className="text-xs text-ink-3">{t("assign.compare.empty")}</p>}
    </div>
  );
}

export function UnchangedBox({ bundleId, row, revision, canWrite, onOverride }: UnchangedBoxProps) {
  const { t } = useI18n();
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const chip = describeUnchanged(row);
  if (chip === null) return null;
  const testId = `assign-target-${row.id}`;
  const isChanged = chip.tone === "changed";
  return (
    <div className="grid gap-1.5" data-testid={`${testId}-unchanged-box`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="asg-chip pill asg-same" data-state={chip.tone} data-testid={`${testId}-unchanged`}>
          <span className="asg-chip-text">{t(chip.labelKey, chip.params)}</span>
          {chip.byHuman && <span className="asg-chip-from" data-testid={`${testId}-unchanged-human`}>{t("assign.unchanged.byHuman")}</span>}
        </span>
        <span className="flex-1" />
        <button type="button" className="btn ghost" aria-expanded={isCompareOpen} data-testid={`${testId}-compare`} onClick={() => setIsCompareOpen(!isCompareOpen)}>
          <Columns2 size={14} strokeWidth={1.5} aria-hidden />
          {t("assign.compare.open")}
        </button>
        {canWrite && (
          <button
            type="button"
            className="btn ghost"
            data-testid={isChanged ? `${testId}-mark-unchanged` : `${testId}-mark-changed`}
            onClick={() => onOverride(row.id, isChanged ? "unchanged" : "changed")}
          >
            <PenLine size={14} strokeWidth={1.5} aria-hidden />
            {t(isChanged ? "assign.unchanged.markUnchanged" : "assign.unchanged.markChanged")}
          </button>
        )}
      </div>
      {isCompareOpen && <ComparePanel bundleId={bundleId} mappingId={row.id} revision={revision} />}
    </div>
  );
}
