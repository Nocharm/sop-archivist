// 결과 표의 두 칸을 저장하고 창으로 고치기(사용자 결정 2026-12-29) - 창은 그 행의 카드를 읽어 Assign과 같은 글 고치기 창(비교 · AI 제안)을 연다.
// 저장은 매핑 저장 하나(edit_row)라 되돌리기도 한 번이다. Export는 useTextSaver가 차례로 보내고, 바닥 시트는 배정 화면의 쓰기 줄이 보낸다(SaveTexts).
// 표는 카드의 글 전부(비교 · AI 제안의 상태)를 싣지 않아 창은 누를 때 읽는다.
"use client";

import { useState, type ReactNode } from "react";

import { EditTextsDialog } from "@/components/assign/edit-texts-dialog";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import {
  getBundleMappings,
  getPickLists,
  listBundleJustifications,
  PICK_FIELDS,
  saveMappings,
  type BundleJustification,
  type PickField,
  type PickLists,
  type RowCard,
  type TextLang,
} from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import type { PreviewRow, PreviewSheet } from "@/lib/api-export";
import { getToBeOnly } from "@/lib/api-tobe-only";
import { copyText } from "@/lib/clipboard";
import { REVISION_CONFLICT } from "@/lib/command-queue";
import { dismissUndoToasts, sendExportWrite } from "@/lib/export-undo";
import { useI18n } from "@/lib/i18n";
import { readRowPlace } from "@/lib/place-label";
import { chunkRowEdits, isFieldWritten, isWrittenApart, listBundleSummaries, mergeRowCards, readSavedTexts, readTextLang, saveTextLang, type BundleText, type DialogDraft, type RowEdit, type TextDraft } from "@/lib/row-card-model";
import { isSplitCell, listRowCards, readTextField } from "@/lib/sheet-edit-model";
import { useLatestCallback } from "@/lib/use-latest-callback";

interface Opened {
  cards: RowCard[];
  revision: number;
  lists: PickLists;
  justifications: readonly BundleJustification[];
  summaries: readonly BundleText[];
  row: PreviewRow;
  field: PickField;
  /** 표의 칸에서 쓰다 연 창 - 쓰던 글 */
  draft: TextDraft | null;
  /** 그 글이 저장되지 않고 칸에 남아 있던 내 글인가 */
  isKept: boolean;
  /** 알림에서 연 창 - 이 카드에 청해 둔 AI 글을 보인다 */
  asksCard: number | null;
  /** 나뉜 칸에서 누른 줄의 카드 */
  atCard: number | null;
  /** draft는 그 줄(atCard)의 To-be에 쓰던 글이다 - 아니면 모두에 쓰던 글 */
  isLine: boolean;
  from: string;
}

export interface TextTarget {
  /** 그 행의 카드 - 한 행에 모인 To-be 전부 */
  cardIds: readonly number[];
  /** To-be에만 있는 행(새로 더함) */
  isAdded: boolean;
  /** 고치기 전에 표가 보이던 글 - 그사이 남이 고친 칸을 덮지 않게 견준다 */
  seen: Partial<Record<PickField, string>>;
  /** 창에서 한 저장이면 창이 견주던 카드들 - 있으면 표의 글(seen) 대신 고친 카드마다 이것과 견준다 */
  opened?: readonly RowCard[];
}

/** 창에서 한 저장 */
export interface WindowSave {
  cards: readonly RowCard[];
  /** 표의 칸에서 들고 간 글이 저장한 글에 들어간 칸 - 그 칸에 남은 내 글 표시를 걷는다 */
  mine: PickField | null;
  /** 나뉜 칸의 한 줄에서 들고 간 글이면 그 To-be */
  mineCard?: number;
}

/** 행 하나에 쓴다(카드 전부에 한 글, 또는 To-be마다 따로) - 받아들여지면 그 뒤의 revision, 거절되면 null(까닭은 이미 알렸다) */
export type SaveTexts = (target: TextTarget, edits: readonly RowEdit[]) => Promise<number | null>;

/** 이 행의 As-is 문서 · 단계 - 새로 더한 행은 없다 */
function describeAsis(sheet: PreviewSheet, row: PreviewRow): string {
  const read = (key: string) => row.cells[sheet.column_keys?.indexOf(key) ?? -1] ?? "";
  return [read("sop_no"), read("step_no")].filter((part) => part !== "" && part !== "-").join(" ");
}

interface OpenOptions {
  draft?: TextDraft;
  /** draft가 저장되지 않고 칸에 남아 있던 내 글이다 */
  isKept?: boolean;
  /** 나뉜 칸에서 누른 줄의 To-be - 없으면 To-be 차례로 첫 곳 */
  cardId?: number;
  /** draft는 그 줄에 쓰던 글이다 - 창에서도 그 To-be에만 넣는다 */
  isLine?: boolean;
  /** 칸에서 쓰던 draft가 To-be마다 다른 글 뒤로 물러났다 - 창을 닫으면 잃으니 부른 쪽이 남긴다 */
  onParked?: () => void;
}

export interface TextEdit {
  open: (sheet: PreviewSheet, row: PreviewRow, field: PickField, options?: OpenOptions) => void;
  /** 청해 둔 AI 글을 보이며 연다 */
  openAsked: (sheet: PreviewSheet, row: PreviewRow, cardId: number) => void;
  node: ReactNode;
}

/** 저장을 알린다 - 알림의 Undo는 표 위의 Undo와 같은 것이다(lib/export-undo.ts). 바뀐 것이 없는 저장(isChanged false)에는 Undo가 없다 - 그 앞의 저장을 되돌린다 */
export function useSavedToast(undo: () => void): (text: string, isChanged?: boolean) => void {
  const { t } = useI18n();
  return (text, isChanged = true) => {
    if (!isChanged) {
      showToast(text, "ok");
      return;
    }
    dismissUndoToasts(t("assign.undo"));
    showToast(text, "ok", { action: { label: t("assign.undo"), run: undo } });
  };
}

/** 행의 카드들 - 하나라도 사라졌으면 null */
async function readCards(bundleId: number, cardIds: readonly number[], isAdded: boolean) {
  const [mappings, added] = await Promise.all([getBundleMappings(bundleId), isAdded ? getToBeOnly(bundleId) : null]);
  const cards = added === null ? mappings.paragraphs.flatMap((paragraph) => paragraph.cards) : added.added.map((item) => item.card);
  const found = cardIds.flatMap((id) => cards.find((card) => card.id === id) ?? []);
  return { cards: found.length === cardIds.length ? found : null, revision: mappings.revision, summaries: listBundleSummaries(mappings.paragraphs) };
}

/** 이 묶음에서 고를 글 - Pick list와 이미 쓴 글 */
export async function readTextSources(bundleId: number, signal?: AbortSignal) {
  const [mappings, lists, own] = await Promise.all([getBundleMappings(bundleId, signal), getPickLists(signal), listBundleJustifications(bundleId, signal)]);
  return { lists, justifications: own.items, summaries: listBundleSummaries(mappings.paragraphs) };
}

/** 고치려는 칸을 그사이 남이 바꿨나 - 빈 곳을 채우는 글은 보지 않는다(서버가 아직 빈 곳에만 쓴다, only_blank) */
function isTakenOver(cards: readonly RowCard[], { seen, opened }: TextTarget, edits: readonly RowEdit[]): boolean {
  if (opened !== undefined) {
    const read = (list: readonly RowCard[], id: number, field: PickField) => list.flatMap((item) => (item.id === id ? [readSavedTexts(item)[field].text] : []))[0];
    return edits.some(({ cardIds, change, isFill }) => isFill !== true && PICK_FIELDS.some((field) => isFieldWritten(change, field) && cardIds.some((id) => read(opened, id, field) !== read(cards, id, field))));
  }
  const card = mergeRowCards(cards);
  const now = { change_summary: card?.change_summary?.text ?? "", justification: card?.justification ?? "" };
  return PICK_FIELDS.some((field) => seen[field] !== undefined && seen[field].trim() !== now[field].trim());
}

/** 표가 보이던 이 칸의 글이 지금 저장된 글과 다른가 - 나뉜 칸은 To-be마다(줄에서 왔으면 그 줄만) 견준다(칸 글에는 To-be 이름이 붙어 있다). Excel 한계에서 잘린 칸은 견줄 수 없다 */
function isCellMoved(sheet: PreviewSheet, row: PreviewRow, field: PickField, cards: readonly RowCard[], line: number | null): boolean {
  const column = row.cells.findIndex((_, index) => readTextField(sheet, index) === field);
  const card = mergeRowCards(cards);
  if (column < 0 || card === null || row.over_limit?.includes(column) === true) return false;
  if (isSplitCell(row, column)) {
    const shown = new Map(row.meta?.places?.map((place) => [place.card_id, place.texts[column] ?? ""]));
    return cards.some((item) => (line === null || item.id === line) && readSavedTexts(item)[field].text.trim() !== (shown.get(item.id) ?? "").trim());
  }
  return readSavedTexts(card)[field].text.trim() !== row.cells[column].trim();
}

/** 쓴 글만 - 행이 사라져 저장할 곳이 없을 때 복사해 갈 수 있게 */
function joinTexts(edits: readonly RowEdit[]): string {
  return edits.flatMap(({ change }) => [change.change_summary?.text, change.justification_extra]).filter((text) => text !== undefined && text !== "").join("\n\n");
}

/** Export의 저장 - 빨리 이어 써도 한 번에 하나씩 보낸다. 다른 곳의 저장과 어긋나면 새로 읽어, 이 칸이 그대로일 때만 한 번 더 보낸다 */
export function useTextSaver(bundleId: number, revision: number, onChanged: () => void, undo: () => void): SaveTexts {
  const { t } = useI18n();
  const showSaved = useSavedToast(undo);
  const readRevision = useLatestCallback(() => revision);

  return async (target, edits) => {
    // 한 저장에 다 들어가지 않으면(To-be가 아주 많은 행을 따로 썼다) 이어서 보낸다
    const post = async (base: number) => {
      const [first, ...rest] = chunkRowEdits(edits);
      let write = await saveMappings(bundleId, { revision: base, ops: first });
      for (const ops of rest) write = await saveMappings(bundleId, { revision: write.revision, ops });
      return write;
    };
    let clash: "taken" | "gone" | null = null; // 다시 보내지 않은 까닭 - 남이 그 칸을 먼저 바꿨다 · 그 행이 없어졌다
    try {
      const write = await sendExportWrite(bundleId, readRevision, (base) =>
        post(base).catch(async (error: unknown) => {
          if (!(error instanceof ApiError) || error.rule?.code !== REVISION_CONFLICT) throw error;
          const fresh = await readCards(bundleId, target.cardIds, target.isAdded);
          clash = fresh.cards === null ? "gone" : isTakenOver(fresh.cards, target, edits) ? "taken" : null;
          if (clash !== null) throw error;
          return post(fresh.revision);
        }),
      );
      showSaved(t("export.edit.saved"), write.event_id != null);
      return write.revision;
    } catch (error) {
      if (clash === "gone") showToast(t("export.edit.gone"), "info", { action: { label: t("common.copy"), run: () => void copyText(joinTexts(edits)) } });
      else showToast(clash === "taken" ? t("export.edit.takenOver") : humanizeApiError(error, t), "error");
      return null;
    } finally {
      onChanged();
    }
  };
}

interface TextEditInput {
  bundleId: number;
  outputLang: TextLang;
  /** 창의 Save - 거절되면(null) 창과 쓴 글을 그대로 둔다 */
  onSave: (row: PreviewRow, edits: readonly RowEdit[], from: WindowSave) => Promise<number | null>;
  /** 표를 다시 읽는다 - 연 행이 그사이 사라졌다 */
  onChanged: () => void;
  onRepick: (paragraphId: number) => void;
}

export function useTextEdit({ bundleId, outputLang, onSave, onChanged, onRepick }: TextEditInput): TextEdit {
  const { t } = useI18n();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [isBusy, setBusy] = useState(false);
  const [langChoice, setLangChoice] = useState<TextLang | null>(null);

  async function open(sheet: PreviewSheet, row: PreviewRow, field: PickField, { draft = null, isKept = false, cardId, isLine = false, onParked, asksCard = null }: Omit<OpenOptions, "draft"> & { draft?: TextDraft | null; asksCard?: number | null }) {
    const cardIds = listRowCards(row);
    if (cardIds.length === 0 || isBusy) return;
    setBusy(true);
    try {
      const [read, lists, own] = await Promise.all([readCards(bundleId, cardIds, row.meta?.paragraph_id === null), getPickLists(), listBundleJustifications(bundleId)]);
      if (read.cards === null) {
        // 표를 읽은 뒤 다른 곳에서 이 행이 바뀌었다
        showToast(t("export.edit.gone"), "info");
        onChanged();
        return;
      }
      // 칸에서 글을 들고 왔는데 표가 보이던 글이 그새 바뀌었다 - 창은 지금 글을 읽어 저장 때 어긋나지 않으니 여기서 알린다. To-be마다 달라졌으면 남은 내 글처럼 따로 쓰기로 연다
      const isMoved = draft !== null && isCellMoved(sheet, row, field, read.cards, isLine ? (cardId ?? null) : null);
      const isParked = draft !== null && !isLine && onParked !== undefined && (isKept || isMoved) && isWrittenApart(read.cards, field);
      if (isParked) onParked();
      if (isMoved || isParked) showToast(t("export.edit.takenOver"), "error");
      if (isMoved) onChanged();
      setOpened({ cards: read.cards, revision: read.revision, summaries: read.summaries, lists, justifications: own.items, row, field, draft, isKept: isKept || isMoved, isLine, asksCard, atCard: cardId ?? row.meta?.places?.find((place) => place.card_id !== null)?.card_id ?? null, from: describeAsis(sheet, row) });
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setBusy(false);
    }
  }

  async function save(target: Opened, edits: readonly RowEdit[], draft: DialogDraft) {
    if (isBusy) return;
    if (edits.length === 0) {
      setOpened(null);
      return;
    }
    setBusy(true);
    try {
      const isMineIn = target.draft !== null && draft.kept?.isIn !== false; // 한 글 쪽에만 두어 보이지 않은 내 글은 저장한 것이 아니다
      if ((await onSave(target.row, edits, { cards: target.cards, mine: isMineIn ? target.field : null, ...(target.isLine && target.atCard !== null ? { mineCard: target.atCard } : {}) })) !== null) {
        setOpened(null);
        return;
      }
      // 거절됐다 - 쓴 글은 창에 그대로 두고 비교와 고치지 않은 글만 지금 것으로
      const read = await readCards(bundleId, listRowCards(target.row), target.row.meta?.paragraph_id === null).catch(() => null);
      if (read !== null && read.cards !== null) setOpened({ ...target, cards: read.cards, revision: read.revision });
    } finally {
      setBusy(false);
    }
  }

  const asisId = opened?.row.meta?.paragraph_id ?? null;
  return {
    open: (sheet, row, field, options = {}) => void open(sheet, row, field, options),
    openAsked: (sheet, row, cardId) => void open(sheet, row, "change_summary", { asksCard: cardId }),
    node: opened !== null && (
      <EditTextsDialog
        bundleId={bundleId}
        revision={opened.revision}
        cards={opened.cards}
        together={[]}
        from={opened.from}
        places={opened.cards.map((card) => readRowPlace(card, opened.row.meta?.groups ?? [], t("assign.deleted")))}
        nextText=""
        start={{ field: opened.field, drafts: {}, ...(opened.draft === null || opened.isLine ? {} : { [opened.isKept ? "kept" : "drafts"]: { [opened.field]: opened.draft } }), ...(opened.asksCard === null ? {} : { asksAi: true, asksCard: opened.asksCard }), ...(opened.isLine && opened.draft !== null && opened.atCard !== null ? { line: { card: opened.atCard, draft: opened.draft } } : {}), ...((opened.row.meta?.mixed_cols?.length ?? 0) === 0 ? {} : { isApart: true, atCard: opened.asksCard ?? opened.atCard ?? undefined }) }}
        sources={opened}
        lang={langChoice ?? readTextLang(bundleId, outputLang)}
        onLang={(next) => {
          setLangChoice(next);
          saveTextLang(bundleId, next);
        }}
        onSave={(edits, draft) => void save(opened, edits, draft)}
        onSaveNext={() => setOpened(null)}
        onRepick={asisId === null ? null : () => onRepick(asisId)}
        onClose={() => setOpened(null)}
      />
    ),
  };
}
