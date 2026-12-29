// Export 표의 두 칸 고치기(사용자 결정 2026-12-29) - 칸의 단추를 누르면 그 행의 카드를 읽어 Assign과 같은 글 고치기 창을 연다. 저장은 매핑 저장 하나(edit_row)라
// 되돌리기도 한 번이고, 저장하면 표를 다시 읽는다. 표는 카드의 글 전부(비교 · AI 제안의 상태)를 싣지 않아 누를 때 읽는다.
"use client";

import { useState, type ReactNode } from "react";

import { EditTextsDialog } from "@/components/assign/edit-texts-dialog";
import type { PickAi } from "@/components/assign/pick-flyout";
import { dismissToast, listToasts, showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import {
  getBundleMappings,
  getPickLists,
  listBundleJustifications,
  saveMappings,
  undoMappings,
  type BundleJustification,
  type PickField,
  type PickLists,
  type RowCard,
  type RowEditOp,
  type TextLang,
} from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import type { PreviewRow, PreviewSheet } from "@/lib/api-export";
import { getToBeOnly } from "@/lib/api-tobe-only";
import { REVISION_CONFLICT } from "@/lib/command-queue";
import { useI18n } from "@/lib/i18n";
import { hasAsisLines, listBundleSummaries, readTextLang, saveTextLang, type BundleText } from "@/lib/row-card-model";
import { useAiModelChoice } from "@/lib/use-ai-model-choice";
import { useSummaryAi } from "@/lib/use-summary-ai";

interface Opened {
  card: RowCard;
  revision: number;
  lists: PickLists;
  justifications: readonly BundleJustification[];
  summaries: readonly BundleText[];
  field: PickField;
  path: string;
}

/** 이 행의 한 줄 - As-is 문서 · 단계 → To-be 문서 · 단계 */
function describeRow(sheet: PreviewSheet, row: PreviewRow): string {
  const read = (key: string) => row.cells[sheet.column_keys?.indexOf(key) ?? -1] ?? "";
  const join = (...parts: string[]) => parts.filter((part) => part !== "" && part !== "-").join(" ");
  return [join(read("sop_no"), read("step_no")), join(read("doc_no"), read("to_step_no"))].filter((part) => part !== "").join(" → ");
}

export interface TextEdit {
  open: (sheet: PreviewSheet, row: PreviewRow, field: PickField) => void;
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

export function useTextEdit(bundleId: number, outputLang: TextLang, onChanged: () => void): TextEdit {
  const { t } = useI18n();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [isBusy, setBusy] = useState(false);
  const [langChoice, setLangChoice] = useState<TextLang | null>(null);
  const showSaved = useSavedToast(bundleId, onChanged);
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

  async function readCard(cardId: number, isAdded: boolean) {
    const [mappings, added] = await Promise.all([getBundleMappings(bundleId), isAdded ? getToBeOnly(bundleId) : null]);
    const cards = added === null ? mappings.paragraphs.flatMap((paragraph) => paragraph.cards) : added.added.map((item) => item.card);
    return { card: cards.find((card) => card.id === cardId) ?? null, revision: mappings.revision, summaries: listBundleSummaries(mappings.paragraphs) };
  }

  async function open(sheet: PreviewSheet, row: PreviewRow, field: PickField) {
    const cardId = row.meta?.card_id ?? null;
    if (cardId === null || isBusy) return;
    setBusy(true);
    try {
      const [read, lists, own] = await Promise.all([readCard(cardId, row.meta?.paragraph_id === null), getPickLists(), listBundleJustifications(bundleId)]);
      if (read.card === null) {
        // 표를 읽은 뒤 다른 곳에서 이 행이 바뀌었다
        showToast(t("export.edit.gone"), "info");
        onChanged();
        return;
      }
      setOpened({ card: read.card, revision: read.revision, summaries: read.summaries, lists, justifications: own.items, field, path: describeRow(sheet, row) });
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setBusy(false);
    }
  }

  async function save(target: Opened, change: Omit<RowEditOp, "op" | "mapping_id"> | null) {
    if (isBusy) return;
    if (change === null) {
      setOpened(null);
      return;
    }
    setBusy(true);
    try {
      const write = await saveMappings(bundleId, { revision: target.revision, ops: [{ op: "edit_row", mapping_id: target.card.id, ...change }] });
      setOpened(null);
      showSaved(t("export.edit.saved"), write.revision);
      onChanged();
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
      // 다른 사람이 먼저 바꿨다 - 창과 쓴 글은 그대로 두고 새 revision만 받아 다시 저장할 수 있게
      if (error instanceof ApiError && error.rule?.code === REVISION_CONFLICT) {
        const read = await readCard(target.card.id, !hasAsisLines(target.card)).catch(() => null);
        if (read !== null && read.card !== null) setOpened({ ...target, card: read.card, revision: read.revision });
        onChanged();
      }
    } finally {
      setBusy(false);
    }
  }

  return {
    open: (sheet, row, field) => void open(sheet, row, field),
    node: opened !== null && (
      <EditTextsDialog
        bundleId={bundleId}
        revision={opened.revision}
        card={opened.card}
        together={[]}
        path={opened.path}
        nextText=""
        start={{ field: opened.field, drafts: {} }}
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
