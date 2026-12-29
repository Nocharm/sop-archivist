// 글이 같은 행 채우기(사용자 결정 2026-12-29) - 표 머리 바로 아래 줄에서 두 칸에 넣을 글을 정하고, 들어갈 글을 표의 그 자리에 미리 보인다(sheet-preview.tsx).
// 넣기를 눌러야 저장하고, 이미 쓴 칸은 건드리지 않는다. 대상과 수는 서버가 정한다(미리보기 응답의 fillable · fill_cols) - 비운 칸은 채우지 않는다.
"use client";

import { ListChecks, Loader2 } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { PickFlyout } from "@/components/assign/pick-flyout";
import { useSavedToast } from "@/components/export/use-text-edit";
import { showToast } from "@/components/ui/toast";
import { fillUnchanged, getPickLists, PICK_FIELDS, type PickField, type TextLang } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import type { Fillable, PreviewSheet } from "@/lib/api-export";
import { sendExportWrite } from "@/lib/export-undo";
import { useI18n } from "@/lib/i18n";
import { getFlyAnchor } from "@/lib/row-card-model";
import { readTextField } from "@/lib/sheet-edit-model";
import { useLatestCallback } from "@/lib/use-latest-callback";
import { useLoaded } from "@/lib/use-loaded";

const FILL_TEXT = "N/A"; // 처음 들어 있는 글(사용자 결정 2026-12-29) - backend constants.NOT_APPLICABLE_TEXT와 같다
const FILL_MAX = 1000; // Pick list 문구 하나의 상한과 같다

/** 표가 그릴 것 - 칸마다 들어갈 글과 머리 아래 줄 */
export interface SheetFill {
  texts: Record<PickField, string>;
  /** lead는 두 글 칸 앞의 열 수 - 숨긴 열은 뺀다 */
  renderRow: (lead: number) => ReactNode;
}

interface FillUnchangedInput {
  bundleId: number;
  revision: number;
  fillable: Fillable;
  sheet: PreviewSheet | null;
  onChanged: () => void;
  undo: () => void;
}

export interface FillUnchanged {
  /** 열려 있지 않으면 undefined */
  fill: SheetFill | undefined;
  open: () => void;
  close: () => void;
  /** Pick list - 표 밖에 그린다 */
  node: ReactNode;
}

/** 채울 행 수 - 두 칸을 다 채우면 하나라도 빈 행, 한 칸만이면 그 칸이 빈 행 */
function countRows(fillable: Fillable, texts: Record<PickField, string>): number {
  const filled = PICK_FIELDS.filter((field) => texts[field].trim() !== "");
  if (filled.length === PICK_FIELDS.length) return fillable.rows;
  return filled.length === 0 ? 0 : fillable[filled[0]];
}

export function useFillUnchanged({ bundleId, revision, fillable, sheet, onChanged, undo }: FillUnchangedInput): FillUnchanged {
  const { t } = useI18n();
  const [isOpen, setOpen] = useState(false);
  const [texts, setTexts] = useState<Record<PickField, string>>({ change_summary: FILL_TEXT, justification: FILL_TEXT });
  const [openList, setOpenList] = useState<PickField | null>(null);
  const [lang, setLang] = useState<TextLang>("en"); // 두 칸은 영어로 내는 자리라 영문 문구부터
  const [isSaving, setSaving] = useState(false);
  const inputs = useRef<Partial<Record<PickField, HTMLInputElement | null>>>({});
  const lists = useLoaded((signal) => getPickLists(signal), isOpen ? "" : null);
  const showSaved = useSavedToast(undo);
  const readRevision = useLatestCallback(() => revision);
  const n = countRows(fillable, texts);

  function close() {
    setOpen(false);
    setOpenList(null);
  }

  async function save() {
    if (n === 0 || isSaving) return;
    setSaving(true);
    try {
      await sendExportWrite(bundleId, readRevision, (base) =>
        fillUnchanged(bundleId, { revision: base, change_summary: texts.change_summary.trim(), justification: texts.justification.trim() }),
      );
      showSaved(t("export.fill.done", { n }));
      close();
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setSaving(false);
      onChanged();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTableRowElement>) {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return;
    if (event.key === "Escape" && openList === null) {
      event.preventDefault();
      close();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      void save();
    }
  }

  function renderInput(field: PickField) {
    const name = t(field === "change_summary" ? "assign.card.summary" : "assign.extra.title");
    return (
      <span className="sv-fill-field">
        <input
          ref={(input) => {
            inputs.current[field] = input;
          }}
          value={texts[field]}
          maxLength={FILL_MAX}
          autoFocus={field === "change_summary"}
          aria-label={t("export.fill.input", { field: name })}
          placeholder={t("export.fill.placeholder")}
          data-testid={`export-fill-${field}`}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setTexts((prev) => ({ ...prev, [field]: event.target.value }))}
        />
        <button
          type="button"
          aria-expanded={openList === field}
          aria-haspopup="dialog"
          aria-label={`${name} ${t("assign.card.pickList")}`}
          data-tip={t("assign.card.pickList")}
          data-fly={getFlyAnchor("fill", field)}
          data-testid={`export-fill-${field}-pick`}
          onClick={() => setOpenList(openList === field ? null : field)}
        >
          <ListChecks size={14} strokeWidth={1.75} aria-hidden />
        </button>
      </span>
    );
  }

  const fields = sheet === null ? [] : sheet.headers.map((_, column) => readTextField(sheet, column));
  const lead = fields.findIndex((field) => field !== null);
  return {
    open: () => setOpen(true),
    close,
    fill: !isOpen || fillable.rows === 0 || lead <= 0 ? undefined : {
      texts,
      renderRow: (shownLead) => (
        <tr className="sv-fill" data-testid="export-fill-bar" onKeyDown={handleKeyDown}>
          <td colSpan={shownLead}>
            <span className="sv-fill-lead">
              <b>{t("export.fill.rows", { n: fillable.rows })}</b>
              <span>{t("export.fill.note")}</span>
              <span className="flex-1" />
              <button type="button" className="btn asg-mini" data-testid="export-fill-cancel" onClick={close}>
                {t("common.cancel")}
              </button>
              <button type="button" className="btn pri asg-mini" disabled={n === 0 || isSaving} data-testid="export-fill-save" onClick={() => void save()}>
                {isSaving && <Loader2 size={13} strokeWidth={1.75} className="animate-spin" aria-hidden />}
                {t("export.fill.save", { n })}
              </button>
            </span>
          </td>
          {fields.slice(lead).map((field, at) => (
            <td key={at}>{field !== null && renderInput(field)}</td>
          ))}
        </tr>
      ),
    },
    node: openList !== null && (
      <PickFlyout
        anchor={getFlyAnchor("fill", openList)}
        field={openList}
        sources={{ lists: lists.data, justifications: [], summaries: [] }}
        ai={null}
        lang={lang}
        onLang={setLang}
        onPick={(item) => {
          const field = openList;
          flushSync(() => {
            setTexts((prev) => ({ ...prev, [field]: item.text }));
            setOpenList(null);
          });
          inputs.current[field]?.focus();
        }}
        onClose={() => setOpenList(null)}
      />
    ),
  };
}
