// 글쓰기 창 - 왼쪽에 비교를 두고 오른쪽에서 Change summary · Justification을 쓴다. 인스펙터의 카드와 결과 표의 칸이 같은 창을 연다(사용자 결정 2026-12-30).
// 간 곳이 여럿이면 한 글을 모두에 쓰거나(처음) To-be마다 따로 쓴다 - 글이 이미 다르면 따로로 연다. 따로 쓰는 동안 초점이 있는 칸의 자리를 왼쪽 비교에서 짚는다.
// 문서 번호와 제목은 왼쪽 비교에 한 번만 적는다 - 머리는 As-is뿐이고, 오른쪽은 섹션 번호뿐이다(문서가 둘 이상일 때만 문서 번호로 나눈다).
// AI로 쓰기는 칸마다 있다(ai-texts.tsx) - 어느 쪽을 눌러도 한 번 청한 글이 빈 칸에도 함께 서고, 이미 쓴 글은 참고로 보낸다(사용자 결정 2026-12-30). 비교를 그대로 글로 넣는 것도, 바뀜 표시도 Save에서 함께 저장한다(되돌리기 한 번).
// 바뀌지 않은 행에서 AI로 쓰기를 누르면 먼저 묻는다(ai-gate.tsx). 바뀜 · 바뀌지 않음은 머리의 두 칸이고 누르는 대로 창에 반영된다(사용자 결정 2026-12-30).
// 누른 칸에 초점이 가고 빈칸(`__`)이 있으면 그 자리를 고른 채 연다. cards가 비면 다음에 보낼 것에 실을 사유 한 칸만이다. 읽기만 하는 사람에게는 비교만 보인다.
"use client";

import { ArrowDownToLine, ArrowRight, Check, ListChecks, Merge, Sparkles, Split, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { AiGate } from "@/components/assign/ai-gate";
import { AiTexts } from "@/components/assign/ai-texts";
import { CompareView } from "@/components/assign/compare-view";
import { Segments } from "@/components/assign/text-block";
import { PickFlyout } from "@/components/assign/pick-flyout";
import { PickSuggestList, TranslateButton, TranslationCard, usePickSuggest, type PickPlace } from "@/components/assign/pick-suggest";
import { Modal } from "@/components/modal";
import { useDiscardGuard } from "@/components/ui/discard-guard";
import { CHANGE_SUMMARY_MAX, getMappingCompare, JUSTIFICATION_EXTRA_MAX, PICK_FIELDS, type PickField, type RowCard, type TextLang } from "@/lib/api-assign";
import { useI18n } from "@/lib/i18n";
import { groupPlaces, type PlaceLabel } from "@/lib/place-label";
import {
  buildCompareDraft,
  buildDialogEdits,
  buildEntered,
  findBlank,
  hasAsisLines,
  hasUnusedText,
  mergeRowCards,
  NOT_APPLICABLE,
  openDialogDraft,
  readPickedBase,
  readWrittenText,
  rebaseDialogDraft,
  switchDialogMode,
  type DialogDraft,
  type PickItem,
  type PickSources,
  type RowEdit,
  type TextDraft,
} from "@/lib/row-card-model";
import { selectBlank } from "@/lib/select-blank";
import { dropTranslation, getTranslationKey, settleTranslation } from "@/lib/translations";
import { useLoaded } from "@/lib/use-loaded";
import { canAskAi, useTextAi } from "@/lib/use-text-ai";

/** 창을 여는 때의 글 - Pick list의 빈칸 문구나 표의 칸에서 쓰던 글이면 그 칸에 미리 넣는다. saved는 거절된 저장의 글(그대로 다시 연다) */
export interface EditStart {
  field: PickField;
  drafts: Partial<Record<PickField, TextDraft>>;
  /** 저장되지 않고 표의 칸에 남아 있던 내 글 - 그 칸의 글이 To-be마다 다르면 한 글을 고를 때만 보인다 */
  kept?: Partial<Record<PickField, TextDraft>>;
  /** 나뉜 칸의 한 줄에서 쓰던 글 - 그 To-be의 칸(field)에만 넣는다 */
  line?: { card: number; draft: TextDraft };
  saved?: DialogDraft;
  /** 열리자마자 AI에 Change summary를 청한다(Shift+C) */
  asksAi?: boolean;
  /** 물을 카드 - 청해 둔 글을 알림에서 다시 열 때. 없으면 행을 이끄는 카드 */
  asksCard?: number;
  /** 표에서 글 칸이 나뉜 행이다 - 따로 쓰기로 연다(한 글로 열면 빈 곳까지 채운다). 글이 To-be마다 다르지 않아도 */
  isApart?: boolean;
  /** 따로 쓰기에서 초점을 둘 카드 - 표에서 누른 줄. 없으면 첫 카드 */
  atCard?: number;
}

const MODE_ICONS = { one: Merge, each: Split } as const;

interface EditTextsDialogProps {
  bundleId: number;
  revision: number;
  /** 글을 쓸 카드들 - 한 행에 모이는 To-be 전부. 빈 목록이면 다음에 보낼 것에 실을 사유 */
  cards: readonly RowCard[];
  /** 사유가 함께 들어갈 고른 카드(cards도 든다) - New 탭의 정한 것, 없으면 빈 목록 */
  together: readonly RowCard[];
  /** 어디에서 어디로 - places는 cards와 같은 차례 */
  from: string;
  places: readonly PlaceLabel[];
  /** cards가 비었을 때 적어 둔 사유 */
  nextText: string;
  start: EditStart;
  sources: Omit<PickSources, "suggestion">;
  lang: TextLang;
  canWrite?: boolean;
  onLang: (lang: TextLang) => void;
  onSave: (edits: RowEdit[], draft: DialogDraft) => void;
  onSaveNext: (text: string, base: string | null) => void;
  /** AI가 다른 내용이라고 본 매핑을 고치러 - 창을 닫고 Assign에서 그 As-is를 고른다. 갈 As-is가 없으면 null */
  onRepick: (() => void) | null;
  onClose: () => void;
}

interface TextFieldProps {
  id: string;
  field: PickField;
  place: PickPlace;
  draft: TextDraft;
  label: string;
  note?: string;
  autoFocus: boolean;
  isListOpen: boolean;
  onList: () => void;
  /** AI로 쓰기 - 물을 수 없으면 null */
  onAskAi: (() => void) | null;
  /** AI가 쓰는 중 - 이 칸의 것이면 busy(고리), 다른 자리의 것이면 blocked. 그동안 누르지 못한다 */
  aiWait: "busy" | "blocked" | null;
  isGateOpen: boolean;
  /** 칸 아래에 선 AI 글 */
  aiTexts: ReactNode;
  onChange: (update: (draft: TextDraft) => TextDraft) => void;
  onSave: () => void;
}

function TextField({ id, field, place, draft, label, note, autoFocus, isListOpen, onList, onAskAi, aiWait, isGateOpen, aiTexts, onChange, onSave }: TextFieldProps) {
  const { t } = useI18n();
  const suggest = usePickSuggest(field, draft.text, place, onChange);
  const [opened, setOpened] = useState<TextDraft["segments"]>(undefined); // 눌러서 고치기 시작한 색 있는 글
  const segments = draft.segments === opened ? undefined : draft.segments;
  return (
    <div className="edt-field">
      <div className="edt-h">
        <label htmlFor={id}>{label}</label>
        {note !== undefined && (
          <span className="mr-auto text-xs font-normal text-ink-3" data-testid={`${id}-rows`}>
            {note}
          </span>
        )}
        {onAskAi !== null && (
          // 막아도 초점은 남긴다(aria-disabled) - 누른 자리에서 초점이 창 밖으로 빠지지 않게
          <button
            type="button"
            className="btn asg-mini edt-ask"
            aria-expanded={aiTexts !== null || isGateOpen}
            aria-disabled={aiWait !== null}
            aria-busy={aiWait === "busy"}
            data-fly={`${id}-ai`}
            data-modal-focus={isGateOpen ? "" : undefined}
            data-testid={`${id}-ai`}
            onClick={aiWait === null ? onAskAi : undefined}
          >
            {aiWait === "busy" ? <span className="edt-ring" aria-hidden /> : <Sparkles size={13} strokeWidth={1.75} aria-hidden />}
            {t("assign.fly.ask")}
          </button>
        )}
        <button type="button" className="btn asg-mini" aria-expanded={isListOpen} aria-haspopup="dialog" data-fly={id} data-testid={`${id}-pick`} onClick={onList}>
          <ListChecks size={13} strokeWidth={1.75} aria-hidden />
          {t("assign.card.pickList")}
        </button>
        <TranslateButton suggest={suggest} testId={`${id}-suggest`} />
      </div>
      {segments !== undefined ? (
        // 비교 글 - 지운 말과 새 말이 이어진 글이라 색이 없으면 읽을 수 없다. 누르면 글로 열린다
        <button
          type="button"
          id={id}
          className="asg-field edt-area edt-colored"
          autoFocus={autoFocus}
          data-testid={`${id}-colored`}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            onSave();
          }}
          onClick={() => {
            flushSync(() => setOpened(draft.segments));
            document.getElementById(id)?.focus();
          }}
        >
          <span>
            <Segments segments={segments} />
          </span>
        </button>
      ) : (
        <textarea
          id={id}
          className="asg-field edt-area"
          rows={field === "change_summary" ? 7 : 4}
          value={draft.text}
          maxLength={field === "change_summary" ? CHANGE_SUMMARY_MAX : JUSTIFICATION_EXTRA_MAX}
          placeholder={field === "justification" ? t("assign.extra.placeholder") : t("assign.edit.summaryPlaceholder")}
          autoFocus={autoFocus}
          data-testid={id}
          // 처음 초점이 올 때 한 번 - 빈칸이 있으면 그 자리를, 창이 연 칸이면 글 끝을. 그 밖에는 사람이 고른 범위를 두고 지나간다
          onFocus={(event) => {
            if (event.currentTarget.dataset.seen === undefined && (autoFocus || findBlank(draft.text) !== null)) selectBlank(event.currentTarget);
            event.currentTarget.dataset.seen = "";
          }}
          onChange={(event) => {
            const text = event.target.value;
            onChange((prev) => ({ text, picked: prev.picked }));
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onSave();
              return;
            }
            if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
            const { selectionStart, selectionEnd, value } = event.currentTarget;
            if (suggest.handleKey({ key: event.key, atEnd: selectionStart === value.length && selectionEnd === value.length })) event.preventDefault();
          }}
        />
      )}
      {aiTexts}
      {suggest.arrived !== null && <TranslationCard translation={suggest.arrived} isStale={suggest.isStale} testId={`${id}-english`} onPut={suggest.put} onDismiss={suggest.dismiss} />}
      <PickSuggestList suggest={suggest} testId={`${id}-suggest`} />
      {segments !== undefined && (
        <p className="text-xs text-ink-3" data-testid={`${id}-from-compare`}>
          {t("assign.compare.entered")}
        </p>
      )}
      {findBlank(draft.text) !== null && (
        <p className="text-xs text-ink-3" data-testid={`${id}-blank`}>
          {t("assign.edit.blankLeft")}
        </p>
      )}
    </div>
  );
}

/** 글 칸 하나 - card가 null이면 모든 To-be의 글이다 */
interface FieldRef {
  card: number | null;
  field: PickField;
}

/** AI 글을 펼친 칸들 - 한 자리(card)의 것만. 첫째가 이끄는 칸이다(누른 칸, 닫으면 남은 칸) */
interface AiOpen {
  card: number | null;
  fields: readonly PickField[];
}

const NO_DRAFTS: DialogDraft["one"] = { change_summary: { text: "", picked: null }, justification: { text: "", picked: null } };

/** 그 자리의 두 칸 - card가 null이면 모든 To-be의 글 */
function readDrafts(draft: DialogDraft, card: number | null): DialogDraft["one"] {
  return card === null ? draft.one : (draft.each[card] ?? NO_DRAFTS);
}

/** 누른 칸과 함께 AI 글을 펼칠 칸 - 비어 있을 때만. 이미 쓴 칸은 누를 때만 펼친다 */
function listAlsoFields(draft: DialogDraft, card: number | null, pressed: PickField): PickField[] {
  return PICK_FIELDS.filter((field) => field !== pressed && readWrittenText(readDrafts(draft, card)[field]) === "");
}

/** 창을 연 때의 글 - 표에서 나뉜 행이거나, 알림에서 다시 연 창이 행을 이끄는 카드가 아닌 것을 물었으면 따로 쓰기로 */
function openStartDraft({ cards, start, nextText }: EditTextsDialogProps, lead: RowCard | null): DialogDraft {
  if (start.saved !== undefined) return start.saved;
  const opened = openDialogDraft(cards, cards.length === 0 && start.drafts.justification === undefined ? { justification: { text: nextText, picked: null } } : start.drafts, start.kept);
  const isApart = cards.length > 1 && (start.isApart === true || (start.asksCard !== undefined && start.asksCard !== lead?.id));
  const { line } = start;
  if (line !== undefined && cards.length > 1) return { ...opened, mode: "each", each: { ...opened.each, [line.card]: { ...opened.each[line.card], [start.field]: line.draft } } };
  if (line !== undefined) return { ...opened, one: { ...opened.one, [start.field]: line.draft } };
  return isApart ? { ...opened, mode: "each" } : opened;
}

function getFieldId({ card, field }: FieldRef): string {
  return card === null ? `assign-edit-${field}` : `assign-edit-${field}-${card}`;
}

export function EditTextsDialog(props: EditTextsDialogProps) {
  const { cards, places, start, sources, lang, canWrite = true } = props;
  const { t } = useI18n();
  const merged = mergeRowCards(cards);
  const [initial] = useState<DialogDraft>(() => openStartDraft(props, merged));
  const [draft, setDraft] = useState(initial);
  const [openList, setOpenList] = useState<FieldRef | null>(null);
  // 초점이 있는(있었던) 자리 - 따로 쓰는 동안 왼쪽 비교에서 짚는다
  const [activeCard, setActiveCard] = useState<number | null>(null);
  const firstCard = (cards.find((card) => card.id === start.atCard) ?? cards[0])?.id ?? null; // 따로 쓰기에서 초점을 받는 자리
  const hasSummary = merged !== null && merged.state !== null; // 글이 같은 행도 쓴다(사용자 결정 2026-12-29) - Deleted만 없다
  const fields: PickField[] = hasSummary ? ["change_summary", "justification"] : ["justification"];
  const hasCompare = merged !== null && merged.state !== null && hasAsisLines(merged);
  const [base, setBase] = useState(cards); // 지금 draft가 견주는 카드
  const [isRebased, setRebased] = useState(false); // 거절된 뒤 따로 쓰기로 옮겨 쓰던 칸이 사라졌다 - 새 칸이 초점을 받는다
  const compare = useLoaded((signal) => getMappingCompare(props.bundleId, merged?.id ?? 0, signal), hasCompare ? `${merged.id}@${props.revision}` : null);
  const readAiCard = (card: number | null) => (card === null ? merged : (cards.find((item) => item.id === card) ?? null));
  /** 그 카드가 바뀐 행인가 - 머리에서 뒤집었으면 저장 전이라도 그 값 */
  const readChanged = (card: RowCard | null, override: DialogDraft["override"]) => (override === null ? card?.state === "changed" : override === "changed");
  // Shift+C로 연 창이 물을 자리 - 바뀌지 않은 행이면 청하지 않고 먼저 묻는다(알림에서 다시 연 것은 이미 청한 글이다)
  const [asked] = useState<FieldRef | null>(() => {
    if (start.asksAi !== true) return null;
    const card = initial.mode === "one" ? null : (cards.find((item) => item.id === start.asksCard) ?? cards.find((item) => item.state === "changed") ?? cards.find(canAskAi))?.id ?? null;
    return { card, field: "change_summary" };
  });
  const isGatedStart = asked !== null && start.asksCard === undefined && !readChanged(readAiCard(asked.card), initial.override);
  const [gate, setGate] = useState<FieldRef | null>(isGatedStart ? asked : null);
  // AI 글이 선 칸 - 한 글이면 한 행을 이끄는 카드에, 따로면 그 자리의 카드에 묻는다. undefined는 아직 손대지 않음 - 앞서 청해 둔 글을 쓰는 중이면 저절로 선다
  const [aiView, setAiView] = useState<AiOpen | null | undefined>(asked === null || isGatedStart ? undefined : { card: asked.card, fields: ["change_summary", ...listAlsoFields(initial, asked.card, "change_summary")] });
  const [shownAnyway, setShownAnyway] = useState<string | null>(null); // 다른 내용인데도 펼친 제안(created_at) - 다시 쓰면 다시 접힌다
  const aiOpen = aiView ?? null;
  const aiPlace = aiOpen !== null ? aiOpen.card : draft.mode === "one" ? null : (merged?.id ?? null);
  const ai = useTextAi({
    bundleId: props.bundleId,
    revision: props.revision,
    card: canWrite ? readAiCard(aiPlace) : null,
    shownIds: cards.map((card) => card.id),
    place: { isAdded: cards.length > 0 && !cards.some(hasAsisLines), from: props.from, label: props.from === "" ? (places[0]?.path ?? "") : props.from },
    atOnce: asked !== null && !isGatedStart ? { entered: buildEntered(readDrafts(initial, asked.card)) } : null,
  });
  // 거절된 저장 뒤 카드를 다시 읽었다 - 렌더 중 상태 맞추기
  if (base !== cards && cards.length > 0) {
    const next = rebaseDialogDraft(draft, base, cards, compare.data);
    setBase(cards);
    setDraft(next);
    if (next.mode !== draft.mode) {
      setAiView(undefined);
      setGate(null);
      setRebased(true);
    }
  }
  if (aiView === undefined && ai.isWaiting) setAiView({ card: aiPlace, fields: [fields[0], ...listAlsoFields(draft, aiPlace, fields[0])] });
  const edits = buildDialogEdits(cards, draft, props.together);
  // 문구를 골라 연 글(빈칸)과 빈 곳 채우기는 아직 쓴 글이 아니다. 거절된 저장의 글로 다시 열었으면 저장된 값과 달라 쓴 글이다
  const isUntouched = draft === initial && start.saved === undefined && start.kept === undefined && start.line === undefined && PICK_FIELDS.every((field) => start.drafts[field] === undefined || start.drafts[field].text === start.drafts[field].picked?.text);
  const isDirty = !isUntouched && (merged === null ? draft.one.justification.text !== props.nextText : edits.some((item) => item.isFill !== true));
  const listFieldCards = (card: number | null) => (card === null ? cards.map((item) => item.id) : [card]);

  /** 창을 닫는다 - 남는 글이 청한 글이 아닌 영문으로 바꾸기는 걷는다. 남는 글이 그대로면 결과 표의 그 칸에서 이어진다(To-be마다 다른 글로 남으면 모두에 한 글로 청한 것은 이어 붙인 글의 영문이라 걷는다) */
  function settle(left: DialogDraft) {
    if (left.mode === "each")
      for (const field of fields) if (new Set(cards.map((card) => left.each[card.id][field].text.trim())).size > 1) dropTranslation(getTranslationKey(props.bundleId, field, listFieldCards(null)));
    for (const card of left.mode === "one" ? [null] : cards.map((item) => item.id))
      for (const field of fields) settleTranslation(getTranslationKey(props.bundleId, field, listFieldCards(card)), (card === null ? left.one : left.each[card])[field].text);
  }

  const guard = useDiscardGuard(canWrite && isDirty, () => {
    settle(initial);
    props.onClose();
  });
  const repick = useDiscardGuard(canWrite && isDirty, () => {
    settle(initial);
    props.onClose();
    props.onRepick?.();
  });
  const isChanged = readChanged(merged, draft.override);
  // 비교에서 넣을 글 - 표를 To-be마다 한 행으로 두고 열었으면(카드 하나) 그 To-be의 것
  const whole = compare.data === null ? [] : cards.length === 1 ? (compare.data.places.find((place) => place.card_id === cards[0].id)?.summary ?? []) : compare.data.summary;

  function update(ref: FieldRef, change: (draft: TextDraft) => TextDraft) {
    setDraft((prev) =>
      ref.card === null
        ? { ...prev, one: { ...prev.one, [ref.field]: change(prev.one[ref.field]) } }
        : { ...prev, each: { ...prev.each, [ref.card]: { ...prev.each[ref.card], [ref.field]: change(prev.each[ref.card][ref.field]) } } },
    );
  }

  function save() {
    settle(draft);
    if (merged === null) props.onSaveNext(draft.one.justification.text.trim(), readPickedBase(draft.one.justification.picked));
    else props.onSave(edits, draft);
  }

  function focusField(ref: FieldRef) {
    const area = document.getElementById(getFieldId(ref));
    area?.focus();
    if (area instanceof HTMLTextAreaElement) selectBlank(area);
  }

  /** 비교를 그대로 Change summary로 - 따로 쓰는 중이면 To-be마다 제 바뀐 줄 */
  function enterCompare() {
    const data = compare.data;
    if (data === null) return;
    const filled = data.places.filter((place) => place.summary.length > 0 && draft.each[place.card_id] !== undefined && readChanged(readAiCard(place.card_id), draft.override));
    const target: FieldRef = { card: draft.mode === "one" ? null : (filled[0]?.card_id ?? null), field: "change_summary" };
    flushSync(() => {
      if (draft.mode === "one") update(target, () => buildCompareDraft(whole));
      else for (const place of filled) update({ card: place.card_id, field: "change_summary" }, () => buildCompareDraft(place.summary));
    });
    focusField(target);
  }

  function pick(ref: FieldRef, item: PickItem) {
    // 고른 글이 칸에 들어간 뒤에 그 칸으로 - 이어서 고칠 수 있게
    flushSync(() => {
      update(ref, () => ({ text: item.text, picked: item }));
      setOpenList(null);
      closeAi(ref);
    });
    focusField(ref);
  }

  /** AI로 쓰기를 눌렀다 - 열려 있으면 닫고, 바뀌지 않은 행이면 먼저 묻는다(이미 받은 글은 그대로 보인다) */
  function pressAi(ref: FieldRef, isOpen: boolean) {
    const hasTexts = aiPlace === ref.card && Boolean(ai.state?.suggestion);
    if (isOpen) closeAi(ref);
    else if (gate !== null && getFieldId(gate) === getFieldId(ref)) setGate(null);
    else if (!hasTexts && !readChanged(readAiCard(ref.card), draft.override)) setGate(ref);
    else openAi(ref);
  }

  /** 그 자리의 빈 칸에 N/A를 */
  function putNotApplicable(ref: FieldRef) {
    flushSync(() => {
      for (const field of listEmptyFields(ref.card)) update({ card: ref.card, field }, () => ({ text: NOT_APPLICABLE, picked: null }));
      setGate(null);
    });
    focusField(ref);
  }

  const listEmptyFields = (card: number | null) => fields.filter((field) => readDrafts(draft, card)[field].text.trim() === "");

  /** AI에 청한다 - 이미 쓴 글이 있으면 그것을 보인다 */
  function openAi(ref: FieldRef) {
    setGate(null);
    const card = readAiCard(ref.card);
    if (card === null) return;
    const isSamePlace = aiOpen !== null && aiOpen.card === ref.card;
    const also = isSamePlace ? aiOpen.fields.filter((field) => field !== ref.field) : listAlsoFields(draft, ref.card, ref.field);
    setAiView({ card: ref.card, fields: [ref.field, ...also] });
    if (isSamePlace && (ai.isWaiting || ai.state?.suggestion)) return; // 다른 칸이 이미 청했다
    ai.start(card.id, false, buildEntered(readDrafts(draft, ref.card)));
  }

  /** 그 칸의 AI 글만 닫는다 - 남은 칸이 이끈다. 글이 오기 전에 닫으면 모두 닫는다(기다림이 다른 칸으로 옮겨 가지 않게) */
  function closeAi(ref: FieldRef) {
    setAiView((prev) => {
      if (prev === null || prev === undefined || prev.card !== ref.card || !prev.fields.includes(ref.field)) return prev;
      const fields = prev.fields.filter((field) => field !== ref.field);
      return fields.length === 0 || (!ai.state?.suggestion && prev.fields[0] === ref.field) ? null : { ...prev, fields };
    });
  }

  function renderFields(card: number | null) {
    return fields.map((field) => {
      const ref = { card, field };
      const id = getFieldId(ref);
      const isOpen = openList !== null && getFieldId(openList) === id;
      const aiCard = readAiCard(card);
      const isLead = aiOpen?.card === card && aiOpen.fields[0] === field;
      const suggestion = ai.state?.suggestion ?? null;
      const isFolded = suggestion?.match?.verdict === "unrelated" && shownAnyway !== suggestion.created_at;
      // 이끌지 않는 칸은 고를 글이 온 뒤에만 선다 - 다른 내용이라 접어 둔 동안에도 서지 않는다
      const isAiOpen = ai.isOn && aiOpen !== null && aiOpen.card === card && aiOpen.fields.includes(field) && (isLead || (suggestion !== null && !isFolded));
      const drafts = readDrafts(draft, card);
      return (
        <TextField
          key={id}
          id={id}
          field={field}
          place={{ bundleId: props.bundleId, cardIds: listFieldCards(card) }}
          draft={drafts[field]}
          label={t(field === "change_summary" ? "assign.card.summary" : "assign.extra.title")}
          note={field === "justification" && props.together.length > 1 ? t("assign.edit.forSelected", { n: props.together.length }) : undefined}
          // 먼저 묻는 창은 글 칸에 초점을 두지 않는다 - 번호 글쇠가 칸에 써지지 않게
          autoFocus={(isRebased || (!isGatedStart && draft === initial)) && field === start.field && (card === null || card === firstCard)}
          isListOpen={isOpen}
          onList={() => setOpenList(isOpen ? null : ref)}
          onAskAi={ai.isOn && canAskAi(aiCard) ? () => pressAi(ref, isAiOpen) : null}
          aiWait={!ai.isWaiting ? null : aiPlace === card ? "busy" : "blocked"}
          isGateOpen={gate !== null && getFieldId(gate) === id}
          aiTexts={
            isAiOpen && aiCard !== null ? (
              <AiTexts
                field={field}
                isLead={isLead}
                hasUnused={suggestion !== null && hasUnusedText(drafts, suggestion)}
                step={cards.length > 1 ? (places.find((place) => place.cardId === aiCard.id)?.step ?? "") : ""}
                isFolded={isFolded}
                onFold={(folds) => setShownAnyway(folds ? null : (suggestion?.created_at ?? null))}
                onRepick={props.onRepick === null ? null : repick.requestClose}
                ai={ai}
                lang={lang}
                onLang={props.onLang}
                onAgain={() => ai.start(aiCard.id, true, buildEntered(drafts))}
                onPick={(item) => pick(ref, item)}
                onClose={() => closeAi(ref)}
              />
            ) : null
          }
          onChange={(change) => {
            update(ref, change);
            if (!isLead && suggestion === null) closeAi(ref); // 기다리는 동안 쓰기 시작한 칸은 펼치지 않는다
          }}
          onSave={save}
        />
      );
    });
  }

  const enterStop = !isChanged ? t("assign.compare.enterSame") : compare.data !== null && whole.length === 0 ? t("assign.compare.enterNone") : null;
  const docs = groupPlaces(places);
  // 간 곳은 왼쪽 비교가 말한다 - 비교가 없는 창(새로 더함 · Deleted)만 머리에 적는다
  const path = (
    <span className="edw-path">
      {props.from !== "" && <small>As-is</small>}
      {props.from !== "" && <span className="asg-ellipsis edw-from">{props.from}</span>}
      {!hasCompare && props.from !== "" && docs.length > 0 && <ArrowRight size={14} strokeWidth={1.75} aria-hidden />}
      {!hasCompare &&
        docs.map((doc) => (
          <span key={doc.places[0].cardId} className="edw-to">
            {doc.docNo !== "" && <b>{doc.docNo}</b>}
            <span>{doc.places.map((place) => place.step).join(", ")}</span>
          </span>
        ))}
    </span>
  );
  // 바뀜 · 바뀌지 않음 - 저장된 것과 다른 쪽을 누르면 저장 전이고, 다시 누르면 되돌아간다
  const subtitle =
    !hasCompare || !canWrite ? (
      path
    ) : (
      <div className="edw-head">
        {path}
        {draft.override !== null && (
          <span className="edw-unsaved" data-testid="assign-compare-mark-unsaved">
            {t("assign.unchanged.unsaved")}
          </span>
        )}
        <div className="view-seg edw-judge" role="group" aria-label={t("assign.unchanged.judge")}>
          {(["changed", "unchanged"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={isChanged === (value === "changed")}
              data-testid={`assign-compare-mark-${value}`}
              onClick={() => {
                setGate(null);
                setDraft({ ...draft, override: (merged.state === "changed") === (value === "changed") ? null : value });
              }}
            >
              {t(`assign.unchanged.${value}`)}
            </button>
          ))}
        </div>
      </div>
    );

  return (
    <>
      <Modal
        title={t(canWrite ? "assign.edit.texts" : "assign.compare.open")}
        subtitle={subtitle}
        size={hasCompare ? "desk" : "lg"}
        testId="assign-edit-texts"
        onClose={guard.requestClose}
        footer={
          !canWrite ? undefined : (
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
          )
        }
      >
        <div className="edw" data-compare={hasCompare ? "" : undefined} data-read={canWrite ? undefined : ""}>
          {hasCompare && (
            <section className="edw-l" aria-label={t("assign.compare.open")}>
              <div className="edw-scroll">
                <CompareView loaded={compare} places={places} activeCard={draft.mode === "each" ? activeCard : null} testId={`assign-compare-${merged.id}`} />
              </div>
              {canWrite && (
                <div className="edw-acts">
                  <button type="button" className="btn" disabled={compare.data === null || enterStop !== null} data-testid="assign-compare-enter" onClick={enterCompare}>
                    <ArrowDownToLine size={14} strokeWidth={1.5} aria-hidden />
                    {t("assign.compare.enter")}
                  </button>
                  {enterStop !== null && <span className="edw-why">{enterStop}</span>}
                </div>
              )}
            </section>
          )}
          {canWrite && (
            <section className="edw-r" aria-label={t("assign.edit.texts")}>
              {cards.length > 1 && (
                <div className="edw-mode" role="group" aria-label={t("assign.edit.mode")}>
                  {(["one", "each"] as const).map((mode) => {
                    const Icon = MODE_ICONS[mode];
                    return (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={draft.mode === mode}
                        data-testid={`assign-edit-mode-${mode}`}
                        onClick={() => {
                          setAiView(undefined);
                          setGate(null);
                          setDraft(switchDialogMode(draft, mode, cards, compare.data));
                        }}
                      >
                        <Icon size={16} strokeWidth={1.75} aria-hidden />
                        {t(`assign.edit.mode.${mode}`, { n: cards.length })}
                      </button>
                    );
                  })}
                </div>
              )}
              {draft.mode === "one"
                ? renderFields(null)
                : docs.map((doc) => (
                    <div key={doc.places[0].cardId} className="edw-doc">
                      {docs.length > 1 && <h4>{doc.docNo}</h4>}
                      {doc.places.map((place) => (
                        <section
                          key={place.cardId}
                          className="edw-place"
                          aria-label={place.path}
                          data-active={activeCard === place.cardId ? "" : undefined}
                          data-testid={`assign-edit-place-${place.cardId}`}
                          onFocus={() => setActiveCard(place.cardId)}
                        >
                          <h5>
                            <span className="edw-step">{place.step}</span>
                          </h5>
                          {renderFields(place.cardId)}
                        </section>
                      ))}
                    </div>
                  ))}
            </section>
          )}
        </div>
        {openList !== null && (
          <PickFlyout
            anchor={getFieldId(openList)}
            field={openList.field}
            sources={sources}
            lang={lang}
            onLang={props.onLang}
            onPick={(item) => pick(openList, item)}
            onClose={() => setOpenList(null)}
          />
        )}
        {gate !== null && ai.isOn && (
          <AiGate
            anchor={`${getFieldId(gate)}-ai`}
            isMarked={draft.override === "unchanged" || readAiCard(gate.card)?.override === "unchanged"}
            emptyFields={listEmptyFields(gate.card)}
            onPutNa={() => putNotApplicable(gate)}
            onAsk={() => openAi(gate)}
            onClose={() => setGate(null)}
          />
        )}
      </Modal>
      {guard.confirm}
      {repick.confirm}
    </>
  );
}
