// 문서 줄의 공장 · 기기 칸(N07) - 두 고르기(공장 · 기기)와 출처 아이콘(표 · 제목 · 사람), As-is의 "제목에서 찾음 - 확인" 표시,
// To-be의 "목록에 없음" 안내(관리자에게만 목록에 더하기 단추). 고르는 즉시 저장하고(사람이 저장하면 출처가 human), 값은 서버가 보낸 그대로 그린다.
// 두 칸은 편집 칸 모양(D26 - 평소 글만, 빈 칸은 흐린 "+ Plant")이고 열 폭이 고정이다(D27). 확인 · 목록에 없음 안내는 주황 경고가 아니라 흐린 ⓘ다.
"use client";

import { FileText, Info, Layers, Plus, Table, User, type LucideIcon } from "lucide-react";

import { Truncate } from "@/components/ui/motion";
import { MultiSelect } from "@/components/ui/multi-select";
import { Tooltip } from "@/components/ui/tooltip";
import type { AxisKind, AxisValue } from "@/lib/api-axis";
import type { DocumentUpdateInput, SopDocument } from "@/lib/api-documents";
import {
  buildAddValueHref,
  buildAxisOptions,
  getSourceIcon,
  hasUnlistedRaw,
  isCommonChosen,
  isCommonPicked,
  parseIdStrings,
  toIdStrings,
  type AxisSourceIcon,
} from "@/lib/axis-model";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";

const SOURCE_ICONS: Record<AxisSourceIcon, LucideIcon> = { table: Table, title: FileText, both: Layers, human: User };

interface AxisCellProps {
  document: SopDocument;
  /** 고르는 목록 - 아직 읽지 못했으면 null */
  values: readonly AxisValue[] | null;
  canWrite: boolean;
  /** 관리자(`reference.manage`) - "목록에 더하기"가 보인다 */
  canManage: boolean;
  onSave: (change: Pick<DocumentUpdateInput, "axis_plants" | "axis_instruments">) => Promise<boolean>;
}

export function AxisCell({ document, values, canWrite, canManage, onSave }: AxisCellProps) {
  const { t } = useI18n();
  const id = document.id;
  const axis = document.axis;
  if (axis === null) return null;
  const SourceIcon = getSourceIcon(axis) === null ? null : SOURCE_ICONS[getSourceIcon(axis)!];
  const sourceKey = axis.source ?? "none";

  function renderPicker(kind: AxisKind) {
    const picked = kind === "plant" ? axis!.plants : axis!.instruments;
    const pickedIds = picked.map((item) => item.id);
    const isChosen = isCommonChosen(axis!, kind);
    const field = kind === "plant" ? "axis_plants" : "axis_instruments";
    return (
      <MultiSelect<string>
        testId={`documents-row-${id}-axis-${kind === "plant" ? "plants" : "instruments"}`}
        ariaLabel={t(`documents.axis.${kind}`)}
        values={toIdStrings(pickedIds)}
        options={buildAxisOptions(values ?? [], kind, pickedIds)}
        allLabel={isChosen ? t("documents.axis.commonShort") : t(kind === "plant" ? "documents.axis.addPlant" : "documents.axis.addInstrument")}
        appearance="field"
        isPlaceholder={!isChosen}
        clearLabel={t("documents.axis.clear")}
        commonLabel={t("documents.axis.commonItem")}
        isCommonPicked={isCommonPicked(document, axis!, kind)}
        disabled={values === null}
        onChange={(next) => void onSave({ [field]: parseIdStrings(next) })}
      />
    );
  }

  function renderStatic(kind: AxisKind) {
    const picked = kind === "plant" ? axis!.plants : axis!.instruments;
    return (
      <span className="ef-static" data-empty={picked.length === 0 && !isCommonChosen(axis!, kind) ? "" : undefined} data-testid={`documents-row-${id}-axis-${kind === "plant" ? "plants" : "instruments"}`} data-count={picked.length}>
        {picked.length === 0 ? (isCommonChosen(axis!, kind) ? t("documents.axis.commonShort") : "–") : picked.map((item) => item.name).join(", ")}
      </span>
    );
  }

  return (
    <div className="doc-axis" data-testid={`documents-row-${id}-axis`} data-source={sourceKey}>
      {canWrite ? renderPicker("plant") : renderStatic("plant")}
      {canWrite ? renderPicker("instrument") : renderStatic("instrument")}
      <div className="doc-axis-notes">
        {SourceIcon !== null && (
          <Tooltip label={t(`documents.axis.source.${sourceKey}`)}>
            <span className="doc-quiet inline-flex text-ink-3" tabIndex={0} data-testid={`documents-row-${id}-axis-source`} data-source={sourceKey}>
              <SourceIcon size={14} strokeWidth={1.5} aria-hidden />
              <span className="sr-only">{t(`documents.axis.source.${sourceKey}`)}</span>
            </span>
          </Tooltip>
        )}
        {axis.needs_review && (
          <Tooltip label={t("documents.axis.reviewTip")}>
            <span className="doc-axis-review inline-flex items-center gap-1 text-xs text-ink-3" tabIndex={0} data-testid={`documents-row-${id}-axis-review`}>
              <Info size={12} strokeWidth={1.5} aria-hidden />
              {t("documents.axis.review")}
            </span>
          </Tooltip>
        )}
        {hasUnlistedRaw(document, axis) && (
          <span className="doc-axis-raw inline-flex min-w-0 items-center gap-1" data-testid={`documents-row-${id}-axis-raw`}>
            <span className="inline-flex min-w-0 items-center gap-1 text-xs text-ink-3">
              <Info size={12} strokeWidth={1.5} className="flex-none" aria-hidden />
              {/* 원문은 한 글자로 줄지 않게 최소 6em, 잘리면 툴팁(WI-QA-8003의 "N…") */}
              <Truncate className="min-w-[6em]" text={t("documents.axis.unlisted", { raw: axis.raw ?? "" })} />
            </span>
            {canManage && (
              <button type="button" className="btn ghost" data-testid={`documents-row-${id}-axis-add`} onClick={() => navigate(buildAddValueHref(axis.raw ?? ""))}>
                <Plus size={14} strokeWidth={1.5} aria-hidden />
                {t("documents.axis.addToList")}
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
