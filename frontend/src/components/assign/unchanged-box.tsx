// 대상 행 하나의 "바뀌지 않음"(N10) - 상태 칩(Same text · Changed · 2/3 same), Compare(두 단 비교 - 맺은 쌍은 한 줄, 차례로 맺은 쌍은 단어 차이),
// 판정 뒤집기(Mark as unchanged · Mark as changed), Change summary 입력. 판정은 서버가 보낸 값(MappingRow.unchanged)을 그리고 화면이 다시 하지 않는다(G15).
// 같음인 행의 Change summary는 접혀 있다 - 펼쳐 쓰면 서버가 바뀜(사람이 고침)으로 함께 저장한다.
"use client";

import { ChevronDown, ChevronRight, Columns2, PenLine } from "lucide-react";
import { useState } from "react";

import { IconChip } from "@/components/assign/icon-chip";
import { Collapse } from "@/components/ui/motion";
import { CommitInput } from "@/components/ui/commit-input";
import { LoadError } from "@/components/ui/load-error";
import { CHANGE_SUMMARY_MAX, getMappingCompare, type MappingRow, type UnchangedOverride } from "@/lib/api-assign";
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
  onEditSummary: (mappingId: number, text: string) => void;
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

export function UnchangedBox({ bundleId, row, revision, canWrite, onOverride, onEditSummary }: UnchangedBoxProps) {
  const { t } = useI18n();
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const chip = describeUnchanged(row);
  if (chip === null) return null;
  const testId = `assign-target-${row.id}`;
  const isChanged = chip.tone === "changed";
  // 바뀐 행은 요약 칸이 늘 열려 있다. 같음인 행은 접혀 있고, 적어 둔 글이 있으면(사람이 같음으로 되돌렸다) 펼쳐 보인다
  const summaryShown = isChanged || isSummaryOpen || row.change_summary !== "";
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
      {!isChanged && (
        <button type="button" className="asg-fold-head" aria-expanded={summaryShown} data-testid={`${testId}-summary-toggle`} onClick={() => setIsSummaryOpen(!summaryShown)}>
          {summaryShown ? <ChevronDown size={14} strokeWidth={1.5} aria-hidden /> : <ChevronRight size={14} strokeWidth={1.5} aria-hidden />}
          {t("assign.summary.title")}
        </button>
      )}
      <Collapse open={summaryShown}>
        <div className="grid gap-1 pb-0.5">
          {isChanged && <span className="text-xs font-semibold text-ink-2">{t("assign.summary.title")}</span>}
          <CommitInput
            value={row.change_summary}
            testId={`${testId}-summary`}
            className="asg-field w-full"
            placeholder={t(isChanged ? "assign.summary.placeholderChanged" : "assign.summary.placeholderSame")}
            ariaLabel={t("assign.summary.title")}
            maxLength={CHANGE_SUMMARY_MAX}
            disabled={!canWrite}
            onCommit={(text) => onEditSummary(row.id, text)}
          />
        </div>
      </Collapse>
    </div>
  );
}
