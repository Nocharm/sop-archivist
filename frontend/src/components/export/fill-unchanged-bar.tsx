// 글이 같은 행 채우기의 띠(사용자 결정 2026-12-29) - 대상 칸을 표에서 노랗게 보인 채 넣을 글 둘을 정한다. 넣기를 눌러야 저장하고, 이미 쓴 칸은 건드리지 않는다.
// 대상과 수는 서버가 정한다(미리보기 응답의 fillable · fill_cols) - 비운 칸은 채우지 않는다.
"use client";

import { ListChecks, Loader2, TableRowsSplit, X } from "lucide-react";
import { useState } from "react";

import { PickFlyout } from "@/components/assign/pick-flyout";
import { useSavedToast } from "@/components/export/use-text-edit";
import { showToast } from "@/components/ui/toast";
import { fillUnchanged, getPickLists, PICK_FIELDS, type PickField, type TextLang } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import type { Fillable } from "@/lib/api-export";
import { useI18n } from "@/lib/i18n";
import { getFlyAnchor } from "@/lib/row-card-model";
import { useLoaded } from "@/lib/use-loaded";

const FILL_TEXT = "N/A"; // 처음 들어 있는 글(사용자 결정 2026-12-29) - backend constants.NOT_APPLICABLE_TEXT와 같다
const FILL_MAX = 1000; // Pick list 문구 하나의 상한과 같다

interface FillUnchangedBarProps {
  bundleId: number;
  revision: number;
  fillable: Fillable;
  onChanged: () => void;
  onClose: () => void;
}

/** 채울 행 수 - 두 칸을 다 채우면 하나라도 빈 행, 한 칸만이면 그 칸이 빈 행 */
function countRows(fillable: Fillable, texts: Record<PickField, string>): number {
  const filled = PICK_FIELDS.filter((field) => texts[field].trim() !== "");
  if (filled.length === PICK_FIELDS.length) return fillable.rows;
  return filled.length === 0 ? 0 : fillable[filled[0]];
}

export function FillUnchangedBar({ bundleId, revision, fillable, onChanged, onClose }: FillUnchangedBarProps) {
  const { t } = useI18n();
  const [texts, setTexts] = useState<Record<PickField, string>>({ change_summary: FILL_TEXT, justification: FILL_TEXT });
  const [openList, setOpenList] = useState<PickField | null>(null);
  const [lang, setLang] = useState<TextLang>("en"); // 두 칸은 영어로 내는 자리라 영문 문구부터
  const [isSaving, setSaving] = useState(false);
  const lists = useLoaded((signal) => getPickLists(signal));
  const showSaved = useSavedToast(bundleId, onChanged);
  const n = countRows(fillable, texts);

  async function fill() {
    setSaving(true);
    try {
      const write = await fillUnchanged(bundleId, { revision, change_summary: texts.change_summary.trim(), justification: texts.justification.trim() });
      showSaved(t("export.fill.done", { n }), write.revision);
      onClose();
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setSaving(false);
      onChanged();
    }
  }

  return (
    <form
      className="exp-fill"
      aria-label={t("export.fill.open")}
      data-testid="export-fill-bar"
      onSubmit={(event) => {
        event.preventDefault();
        if (n > 0 && !isSaving) void fill();
      }}
    >
      <p className="exp-fill-note">
        <i aria-hidden />
        {t("export.fill.note")}
      </p>
      {PICK_FIELDS.map((field) => (
        <label key={field} className="exp-fill-field">
          <span>{t(field === "change_summary" ? "assign.card.summary" : "assign.extra.title")}</span>
          <input
            className="asg-field"
            value={texts[field]}
            maxLength={FILL_MAX}
            data-testid={`export-fill-${field}`}
            onChange={(event) => setTexts((prev) => ({ ...prev, [field]: event.target.value }))}
          />
          <button
            type="button"
            className="btn asg-mini"
            aria-expanded={openList === field}
            aria-haspopup="dialog"
            data-fly={getFlyAnchor("fill", field)}
            data-testid={`export-fill-${field}-pick`}
            onClick={() => setOpenList(openList === field ? null : field)}
          >
            <ListChecks size={13} strokeWidth={1.75} aria-hidden />
            {t("assign.card.pickList")}
          </button>
        </label>
      ))}
      <span className="exp-fill-acts">
        <button type="button" className="btn" data-testid="export-fill-cancel" onClick={onClose}>
          <X size={14} strokeWidth={1.75} aria-hidden />
          {t("common.cancel")}
        </button>
        <button type="submit" className="btn pri" disabled={n === 0 || isSaving} data-testid="export-fill-save">
          {isSaving ? <Loader2 size={14} strokeWidth={1.75} className="animate-spin" aria-hidden /> : <TableRowsSplit size={14} strokeWidth={1.75} aria-hidden />}
          {t("export.fill.save", { n })}
        </button>
      </span>
      {openList !== null && (
        <PickFlyout
          anchor={getFlyAnchor("fill", openList)}
          field={openList}
          sources={{ lists: lists.data, justifications: [], summaries: [] }}
          ai={null}
          lang={lang}
          onLang={setLang}
          onPick={(item) => {
            setTexts((prev) => ({ ...prev, [openList]: item.text }));
            setOpenList(null);
          }}
          onClose={() => setOpenList(null)}
        />
      )}
    </form>
  );
}
