// 결과 표의 두 칸을 저장하고 창으로 고치기(사용자 결정 2026-12-29) - 창은 그 행의 카드를 읽어 Assign과 같은 글 고치기 창(비교 · AI 제안)을 연다.
// 저장은 매핑 저장 하나(edit_row)라 되돌리기도 한 번이다. Export는 useTextSaver가 차례로 보내고, 바닥 시트는 배정 화면의 쓰기 줄이 보낸다(SaveTexts).
// 표는 카드의 글 전부(비교 · AI 제안의 상태)를 싣지 않아 창은 누를 때 읽는다.
"use client";

import { useRef, useState, type ReactNode } from "react";

import { EditTextsDialog } from "@/components/assign/edit-texts-dialog";
import type { PickAi } from "@/components/assign/pick-flyout";
import { dismissToast, listToasts, showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import {
  getBundleMappings,
  getPickLists,
  listBundleJustifications,
  PICK_FIELDS,
  saveMappings,
  undoMappings,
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
import { useI18n } from "@/lib/i18n";
import { listBundleSummaries, readTextLang, saveTextLang, type BundleText, type RowTextChange, type TextDraft } from "@/lib/row-card-model";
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
  /** To-be에만 있는 행(새로 더함) */
  isAdded: boolean;
  /** 고치기 전에 표가 보이던 글 - 그사이 남이 고친 칸을 덮지 않게 견준다 */
  seen: Partial<Record<PickField, string>>;
}

/** 카드 하나에 쓴다 - 받아들여지면 그 뒤의 revision, 거절되면 null(까닭은 이미 알렸다) */
export type SaveTexts = (target: TextTarget, change: RowTextChange) => Promise<number | null>;

/** 이 행의 한 줄 - As-is 문서 · 단계 → To-be 문서 · 단계 */
function describeRow(sheet: PreviewSheet, row: PreviewRow): string {
  const read = (key: string) => row.cells[sheet.column_keys?.indexOf(key) ?? -1] ?? "";
  const join = (...parts: string[]) => parts.filter((part) => part !== "" && part !== "-").join(" ");
  return [join(read("sop_no"), read("step_no")), join(read("doc_no"), read("to_step_no"))].filter((part) => part !== "").join(" → ");
}

export interface TextEdit {
  open: (sheet: PreviewSheet, row: PreviewRow, field: PickField, draft?: TextDraft) => void;
  node: ReactNode;
}

/** 저장 알림 - Export에는 Ctrl+Z가 없어 알림의 단추가 되돌린다 */
export function useSavedToast(bundleId: number, onChanged: () => void): (text: string, revision: number) => void {
  const { t } = useI18n();
  return (text, revision) => {
    // 되돌리는 것은 마지막 저장 하나다 - 앞 저장의 알림이 남아 있으면 누를 때 충돌(409)만 나니 걷는다
    for (const toast of listToasts()) if (toast.action?.label === t("assign.undo")) dismissToast(toast.id);
    showToast(text, "ok", {
      action: {
        label: t("assign.undo"),
        run: () => {
          undoMappings(bundleId, revision)
            .catch((error: unknown) => showToast(humanizeApiError(error, t), "error"))
            .finally(onChanged);
        },
      },
    });
  };
}

async function readCard(bundleId: number, cardId: number, isAdded: boolean) {
  const [mappings, added] = await Promise.all([getBundleMappings(bundleId), isAdded ? getToBeOnly(bundleId) : null]);
  const cards = added === null ? mappings.paragraphs.flatMap((paragraph) => paragraph.cards) : added.added.map((item) => item.card);
  return { card: cards.find((card) => card.id === cardId) ?? null, revision: mappings.revision, summaries: listBundleSummaries(mappings.paragraphs) };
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
export function useTextSaver(bundleId: number, revision: number, onChanged: () => void): SaveTexts {
  const { t } = useI18n();
  const showSaved = useSavedToast(bundleId, onChanged);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const written = useRef(0); // 표를 다시 읽기 전에 이어 보내는 저장이 싣는 revision
  const readRevision = useLatestCallback(() => Math.max(written.current, revision));

  async function send(target: TextTarget, change: RowTextChange): Promise<number | null> {
    const post = (base: number) => saveMappings(bundleId, { revision: base, ops: [{ op: "edit_row", mapping_id: target.cardId, ...change }] });
    try {
      const write = await post(readRevision()).catch(async (error: unknown) => {
        if (!(error instanceof ApiError) || error.rule?.code !== REVISION_CONFLICT) throw error;
        const fresh = await readCard(bundleId, target.cardId, target.isAdded);
        written.current = fresh.revision;
        if (fresh.card === null || isTakenOver(fresh.card, target)) throw error;
        return post(fresh.revision);
      });
      written.current = write.revision;
      showSaved(t("export.edit.saved"), write.revision);
      return write.revision;
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
      return null;
    } finally {
      onChanged();
    }
  }

  return (target, change) => {
    const sent = line.current.then(() => send(target, change));
    line.current = sent;
    return sent;
  };
}

interface TextEditInput {
  bundleId: number;
  outputLang: TextLang;
  /** 창의 Save - 거절되면(null) 창과 쓴 글을 그대로 둔다 */
  onSave: (row: PreviewRow, change: RowTextChange) => Promise<number | null>;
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
    const cardId = row.meta?.card_id ?? null;
    if (cardId === null || isBusy) return;
    setBusy(true);
    try {
      const [read, lists, own] = await Promise.all([readCard(bundleId, cardId, row.meta?.paragraph_id === null), getPickLists(), listBundleJustifications(bundleId)]);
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
      if ((await onSave(target.row, change)) !== null) {
        setOpened(null);
        return;
      }
      // 거절됐다 - 쓴 글은 창에 그대로 두고 비교만 지금 것으로
      const read = await readCard(bundleId, target.card.id, target.row.meta?.paragraph_id === null).catch(() => null);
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
