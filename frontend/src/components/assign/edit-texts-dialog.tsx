// 두 칸 고치기 창 - 왼쪽에 비교를 두고 오른쪽에서 Change summary · Justification을 쓴다. 칸마다 Pick list 단추가 같은 플라이아웃을 열어 글을 칸에 넣는다.
// Save를 누를 때까지 아무것도 저장하지 않고, 저장은 바뀐 칸만 한 번에(되돌리기 한 번). 누른 칸에 초점이 가고 빈칸(`__`)이 있으면 그 자리를 고른 채 연다.
// card가 null이면 다음에 보낼 것에 실을 사유 한 칸만이다(비교가 없다).
"use client";

import { Check, ListChecks, X } from "lucide-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";

import { CompareView } from "@/components/assign/compare-view";
import { PickFlyout, type PickAi } from "@/components/assign/pick-flyout";
import { PickSuggestList, usePickSuggest } from "@/components/assign/pick-suggest";
import { Modal } from "@/components/modal";
import { useDiscardGuard } from "@/components/ui/discard-guard";
import { CHANGE_SUMMARY_MAX, JUSTIFICATION_EXTRA_MAX, type PickField, type RowCard, type RowEditOp, type TextLang } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { buildDialogChange, findBlank, getFlyAnchor, hasAsisLines, type PickSources, type TextDraft, readPickedBase } from "@/lib/row-card-model";

/** 창을 여는 때의 글 - Pick list의 빈칸 문구나 거절된 저장의 글이면 그 칸에 미리 넣는다 */
export interface EditStart {
  field: PickField;
  drafts: Partial<Record<PickField, TextDraft>>;
}

interface EditTextsDialogProps {
  bundleId: number;
  revision: number;
  card: RowCard | null;
  /** 사유가 함께 들어갈 고른 카드(card도 든다) - New 탭의 정한 것, 없으면 빈 목록 */
  together: readonly RowCard[];
  /** 제목 아래 한 줄 - 어디에서 어디로 */
  path: string;
  /** card가 null일 때 적어 둔 사유 */
  nextText: string;
  start: EditStart;
  sources: Omit<PickSources, "suggestion">;
  ai: PickAi | null;
  lang: TextLang;
  onLang: (lang: TextLang) => void;
  onSave: (change: Omit<RowEditOp, "op" | "mapping_id"> | null, drafts: Record<PickField, TextDraft>) => void;
  onSaveNext: (text: string, base: string | null) => void;
  onClose: () => void;
}

export function EditTextsDialog(props: EditTextsDialogProps) {
  const { card, start, sources, ai, lang } = props;
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<Record<PickField, TextDraft>>(() => ({
    change_summary: start.drafts.change_summary ?? { text: card?.change_summary?.text ?? "", picked: null },
    justification: start.drafts.justification ?? { text: card === null ? props.nextText : card.justification, picked: null },
  }));
  const [openList, setOpenList] = useState<PickField | null>(null);
  const areas = useRef<Partial<Record<PickField, HTMLTextAreaElement | null>>>({});
  const hasSummary = card !== null && card.state !== null; // 글이 같은 행도 쓴다(사용자 결정 2026-12-29) - Deleted만 없다
  const fields: PickField[] = hasSummary ? ["change_summary", "justification"] : ["justification"];
  // 문구를 골라 연 글(빈칸)은 아직 쓴 글이 아니다. 거절된 저장의 글로 다시 열었으면 저장된 값과 달라 쓴 글이다
  const savedText = { change_summary: card?.change_summary?.text ?? "", justification: card === null ? props.nextText : card.justification };
  const isDirty = fields.some((field) => drafts[field].text !== savedText[field] && drafts[field].text !== start.drafts[field]?.picked?.text);
  const guard = useDiscardGuard(isDirty, props.onClose);
  const hasCompare = card !== null && card.state !== null && hasAsisLines(card);

  function setDraft(field: PickField, draft: TextDraft) {
    setDrafts((prev) => ({ ...prev, [field]: draft }));
  }

  function updateDraft(field: PickField, update: (draft: TextDraft) => TextDraft) {
    setDrafts((prev) => ({ ...prev, [field]: update(prev[field]) }));
  }

  const suggests = {
    change_summary: usePickSuggest("change_summary", hasSummary ? drafts.change_summary.text : "", (update) => updateDraft("change_summary", update)),
    justification: usePickSuggest("justification", drafts.justification.text, (update) => updateDraft("justification", update)),
  };

  function save() {
    if (card === null) props.onSaveNext(drafts.justification.text.trim(), readPickedBase(drafts.justification.picked));
    else props.onSave(buildDialogChange(card, { summary: hasSummary ? drafts.change_summary : null, justification: drafts.justification }, props.together), drafts);
  }

  /** 첫 빈칸을 고른 채로 - 바로 치면 채워진다 */
  function selectBlank(area: HTMLTextAreaElement) {
    const blank = findBlank(area.value);
    if (blank === null) area.setSelectionRange(area.value.length, area.value.length);
    else area.setSelectionRange(blank.start, blank.end);
  }

  function renderField(field: PickField) {
    const label = t(field === "change_summary" ? "assign.card.summary" : "assign.extra.title");
    const draft = drafts[field];
    return (
      <div key={field} className="edt-field">
        <div className="edt-h">
          <label htmlFor={`assign-edit-${field}`}>{label}</label>
          {field === "justification" && props.together.length > 1 && (
            <span className="mr-auto text-xs font-normal text-ink-3" data-testid="assign-edit-justification-rows">
              {t("assign.edit.forSelected", { n: props.together.length })}
            </span>
          )}
          <button
            type="button"
            className="btn asg-mini"
            aria-expanded={openList === field}
            aria-haspopup="dialog"
            data-fly={getFlyAnchor("dialog", field)}
            data-testid={`assign-edit-${field}-pick`}
            onClick={() => setOpenList(openList === field ? null : field)}
          >
            <ListChecks size={13} strokeWidth={1.75} aria-hidden />
            {t("assign.card.pickList")}
          </button>
        </div>
        <textarea
          id={`assign-edit-${field}`}
          ref={(area) => {
            areas.current[field] = area;
          }}
          className="asg-field edt-area"
          rows={field === "change_summary" ? 8 : 4}
          value={draft.text}
          maxLength={field === "change_summary" ? CHANGE_SUMMARY_MAX : JUSTIFICATION_EXTRA_MAX}
          placeholder={field === "justification" ? t("assign.extra.placeholder") : t("assign.edit.summaryPlaceholder")}
          autoFocus={field === start.field}
          data-testid={`assign-edit-${field}`}
          // 창이 열리며 초점이 올 때 한 번 - 빈칸이 있으면 그 자리를 고른다
          onFocus={(event) => {
            if (event.currentTarget.dataset.seen === undefined) selectBlank(event.currentTarget);
            event.currentTarget.dataset.seen = "";
          }}
          onChange={(event) => setDraft(field, { text: event.target.value, picked: draft.picked })}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
              event.preventDefault();
              save();
              return;
            }
            if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
            const { selectionStart, selectionEnd, value } = event.currentTarget;
            if (suggests[field].handleKey({ key: event.key, atEnd: selectionStart === value.length && selectionEnd === value.length })) event.preventDefault();
          }}
        />
        <PickSuggestList suggest={suggests[field]} testId={`assign-edit-${field}-suggest`} />
        {findBlank(draft.text) !== null && (
          <p className="text-xs text-ink-3" data-testid={`assign-edit-${field}-blank`}>
            {t("assign.edit.blankLeft")}
          </p>
        )}
      </div>
    );
  }

  return (
    <>
      <Modal
        title={t("assign.edit.texts")}
        subtitle={<span className="asg-ellipsis block">{props.path}</span>}
        size={hasCompare ? "board" : "lg"}
        testId="assign-edit-texts"
        onClose={guard.requestClose}
        footer={
          <>
            <button type="button" className="btn" data-testid="assign-edit-cancel" onClick={guard.requestClose}>
              <X size={16} strokeWidth={1.5} aria-hidden />
              {t("common.cancel")}
            </button>
            <button type="button" className="btn pri" data-testid="assign-edit-save" onClick={save}>
              <Check size={16} strokeWidth={1.5} aria-hidden />
              {t("common.save")}
              <kbd>Ctrl+Enter</kbd>
            </button>
          </>
        }
      >
        <div className="edt" data-compare={hasCompare ? "" : undefined}>
          {hasCompare && (
            <div className="edt-compare">
              <CompareView bundleId={props.bundleId} cardId={card.id} revision={props.revision} />
            </div>
          )}
          <div className="edt-fields">{fields.map(renderField)}</div>
        </div>
        {openList !== null && (
          <PickFlyout
            anchor={getFlyAnchor("dialog", openList)}
            field={openList}
            sources={sources}
            ai={ai}
            lang={lang}
            onLang={props.onLang}
            onPick={(item) => {
              const field = openList;
              // 고른 글이 칸에 들어간 뒤에 그 칸으로 - 이어서 고칠 수 있게
              flushSync(() => {
                setDraft(field, { text: item.text, picked: item });
                setOpenList(null);
              });
              const area = areas.current[field];
              if (!area) return;
              area.focus();
              selectBlank(area);
            }}
            onClose={() => setOpenList(null)}
          />
        )}
      </Modal>
      {guard.confirm}
    </>
  );
}
