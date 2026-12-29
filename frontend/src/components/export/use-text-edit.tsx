// 결과 표의 두 칸을 저장하고 창으로 고치기(사용자 결정 2026-12-29) - 창은 그 행의 카드를 읽어 Assign과 같은 글 고치기 창(비교 · AI 제안)을 연다.
// 저장은 매핑 저장 하나(edit_row)라 되돌리기도 한 번이다. Export는 useTextSaver가 차례로 보내고, 바닥 시트는 배정 화면의 쓰기 줄이 보낸다(SaveTexts).
// 표는 카드의 글 전부(비교 · AI 제안의 상태)를 싣지 않아 창은 누를 때 읽는다.
"use client";

import { useState, type ReactNode } from "react";

import { EditTextsDialog } from "@/components/assign/edit-texts-dialog";
import type { PickAi } from "@/components/assign/pick-flyout";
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
import { REVISION_CONFLICT } from "@/lib/command-queue";
import { dismissUndoToasts, sendExportWrite } from "@/lib/export-undo";
import { useI18n } from "@/lib/i18n";
import { buildRowEditOp, listBundleSummaries, mergeRowCards, readTextLang, saveTextLang, type BundleText, type RowTextChange, type TextDraft } from "@/lib/row-card-model";
import { listRowCards } from "@/lib/sheet-edit-model";
import { useAiModelChoice } from "@/lib/use-ai-model-choice";
import { useLatestCallback } from "@/lib/use-latest-callback";
import { useSummaryAi } from "@/lib/use-summary-ai";

interface Opened {
  card: RowCard;
  revision: number;
  lists: PickLists;
  justifications: readonly BundleJustification[];
  summaries: readonly BundleText[];
  row: PreviewRow;
  field: PickField;
  /** 표의 칸에서 쓰다 연 창 - 쓰던 글 */
  draft: TextDraft | null;
  path: string;
}

export interface TextTarget {
  cardId: number;
  /** 한 행에 모인 다른 To-be의 카드 - 같은 글을 쓴다 */
  alsoIds: readonly number[];
  /** To-be에만 있는 행(새로 더함) */
  isAdded: boolean;
  /** 고치기 전에 표가 보이던 글 - 그사이 남이 고친 칸을 덮지 않게 견준다 */
  seen: Partial<Record<PickField, string>>;
}

/** 행 하나(카드 하나, 한 행에 모인 것이면 그 카드 전부)에 쓴다 - 받아들여지면 그 뒤의 revision, 거절되면 null(까닭은 이미 알렸다) */
export type SaveTexts = (target: TextTarget, change: RowTextChange) => Promise<number | null>;

/** 이 행의 한 줄 - As-is 문서 · 단계 → To-be 문서 · 단계 */
function describeRow(sheet: PreviewSheet, row: PreviewRow): string {
  const read = (key: string) => row.cells[sheet.column_keys?.indexOf(key) ?? -1] ?? "";
  const join = (...parts: string[]) => parts.filter((part) => part !== "" && part !== "-").join(" ");
  const places = (row.meta?.groups ?? []).map((group) => join(group.docs.map((doc) => doc.doc_no).join(", "), group.steps.map((step) => step.text).join(", "))).join(" · ");
  return [join(read("sop_no"), read("step_no")), places || join(read("doc_no"), read("to_step_no"))].filter((part) => part !== "").join(" → ");
}

export interface TextEdit {
  open: (sheet: PreviewSheet, row: PreviewRow, field: PickField, draft?: TextDraft) => void;
  node: ReactNode;
}

/** 저장을 알린다 - 알림의 Undo는 표 위의 Undo와 같은 것이다(lib/export-undo.ts) */
export function useSavedToast(undo: () => void): (text: string) => void {
  const { t } = useI18n();
  return (text) => {
    dismissUndoToasts(t("assign.undo"));
    showToast(text, "ok", { action: { label: t("assign.undo"), run: undo } });
  };
}

/** 행의 카드 - 여럿이면 하나로 합친 것(mergeRowCards). 하나라도 사라졌으면 null */
async function readCard(bundleId: number, cardIds: readonly number[], isAdded: boolean) {
  const [mappings, added] = await Promise.all([getBundleMappings(bundleId), isAdded ? getToBeOnly(bundleId) : null]);
  const cards = added === null ? mappings.paragraphs.flatMap((paragraph) => paragraph.cards) : added.added.map((item) => item.card);
  const found = cardIds.flatMap((id) => cards.find((card) => card.id === id) ?? []);
  return { card: found.length === cardIds.length ? mergeRowCards(found) : null, revision: mappings.revision, summaries: listBundleSummaries(mappings.paragraphs) };
}

/** 이 묶음에서 고를 글 - Pick list와 이미 쓴 글 */
export async function readTextSources(bundleId: number, signal?: AbortSignal) {
  const [mappings, lists, own] = await Promise.all([getBundleMappings(bundleId, signal), getPickLists(signal), listBundleJustifications(bundleId, signal)]);
  return { lists, justifications: own.items, summaries: listBundleSummaries(mappings.paragraphs) };
}

/** 고치려는 칸을 그사이 남이 바꿨나 */
function isTakenOver(card: RowCard, { seen }: TextTarget): boolean {
  const now = { change_summary: card.change_summary?.text ?? "", justification: card.justification };
  return PICK_FIELDS.some((field) => seen[field] !== undefined && seen[field] !== now[field]);
}

/** Export의 저장 - 빨리 이어 써도 한 번에 하나씩 보낸다. 다른 곳의 저장과 어긋나면 새로 읽어, 이 칸이 그대로일 때만 한 번 더 보낸다 */
export function useTextSaver(bundleId: number, revision: number, onChanged: () => void, undo: () => void): SaveTexts {
  const { t } = useI18n();
  const showSaved = useSavedToast(undo);
  const readRevision = useLatestCallback(() => revision);

  return async (target, change) => {
    const post = (base: number) => saveMappings(bundleId, { revision: base, ops: [buildRowEditOp(target.cardId, target.alsoIds, change)] });
    try {
      const write = await sendExportWrite(bundleId, readRevision, (base) =>
        post(base).catch(async (error: unknown) => {
          if (!(error instanceof ApiError) || error.rule?.code !== REVISION_CONFLICT) throw error;
          const fresh = await readCard(bundleId, [target.cardId, ...target.alsoIds], target.isAdded);
          if (fresh.card === null || isTakenOver(fresh.card, target)) throw error;
          return post(fresh.revision);
        }),
      );
      showSaved(t("export.edit.saved"));
      return write.revision;
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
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
  onSave: (row: PreviewRow, change: RowTextChange, cardId: number) => Promise<number | null>;
  /** 표를 다시 읽는다 - 연 행이 그사이 사라졌다 */
  onChanged: () => void;
}

export function useTextEdit({ bundleId, outputLang, onSave, onChanged }: TextEditInput): TextEdit {
  const { t } = useI18n();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [isBusy, setBusy] = useState(false);
  const [langChoice, setLangChoice] = useState<TextLang | null>(null);
  // AI 제안은 바뀐 카드만(배정 화면의 창과 같다)
  const askedId = opened?.card.state === "changed" ? opened.card.id : null;
  const summaryAi = useSummaryAi(bundleId, askedId, opened?.revision ?? 0);
  const model = useAiModelChoice("change_summary");
  const ai: PickAi | null =
    askedId === null
      ? null
      : {
          state: summaryAi.state,
          isStarting: summaryAi.isStarting,
          model,
          onStart: (force) => {
            summaryAi.start(askedId, force, model.requestModel).catch((error: unknown) => {
              if (error instanceof ApiError && error.rule?.code === "ai_model_unavailable") model.forget();
              showToast(humanizeApiError(error, t), "error");
            });
          },
        };

  async function open(sheet: PreviewSheet, row: PreviewRow, field: PickField, draft: TextDraft | null) {
    const cardIds = listRowCards(row);
    if (cardIds.length === 0 || isBusy) return;
    setBusy(true);
    try {
      const [read, lists, own] = await Promise.all([readCard(bundleId, cardIds, row.meta?.paragraph_id === null), getPickLists(), listBundleJustifications(bundleId)]);
      if (read.card === null) {
        // 표를 읽은 뒤 다른 곳에서 이 행이 바뀌었다
        showToast(t("export.edit.gone"), "info");
        onChanged();
        return;
      }
      setOpened({ card: read.card, revision: read.revision, summaries: read.summaries, lists, justifications: own.items, row, field, draft, path: describeRow(sheet, row) });
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setBusy(false);
    }
  }

  async function save(target: Opened, change: RowTextChange | null) {
    if (isBusy) return;
    if (change === null) {
      setOpened(null);
      return;
    }
    setBusy(true);
    try {
      if ((await onSave(target.row, change, target.card.id)) !== null) {
        setOpened(null);
        return;
      }
      // 거절됐다 - 쓴 글은 창에 그대로 두고 비교만 지금 것으로
      const read = await readCard(bundleId, listRowCards(target.row), target.row.meta?.paragraph_id === null).catch(() => null);
      if (read !== null && read.card !== null) setOpened({ ...target, card: read.card, revision: read.revision });
    } finally {
      setBusy(false);
    }
  }

  return {
    open: (sheet, row, field, draft) => void open(sheet, row, field, draft ?? null),
    node: opened !== null && (
      <EditTextsDialog
        bundleId={bundleId}
        revision={opened.revision}
        card={opened.card}
        together={[]}
        path={opened.path}
        nextText=""
        start={{ field: opened.field, drafts: opened.draft === null ? {} : { [opened.field]: opened.draft } }}
        sources={opened}
        ai={ai}
        lang={langChoice ?? readTextLang(bundleId, outputLang)}
        onLang={(next) => {
          setLangChoice(next);
          saveTextLang(bundleId, next);
        }}
        onSave={(change) => void save(opened, change)}
        onSaveNext={() => setOpened(null)}
        onClose={() => setOpened(null)}
      />
    ),
  };
}
