// 결과 표의 To-be Step No. 줄여 쓰기(사용자 결정 2026-12-29 · 2026-12-30) - Export 표와 배정 화면 바닥 시트가 함께 쓴다. 고른 단계는 묶음의 값이라 표 · 바닥 시트 · Excel이 같은 글이다.
// 고르면 표에는 바로 겹쳐 보이고, 저장은 화면이 준 save가 매핑 저장 한 번으로 보낸다(되돌리기도 한 번). 문서끼리 다시 묶는 것은 서버라 다시 받은 표가 그린다.
"use client";

import { useMemo, useState, type ReactNode } from "react";

import type { SheetSteps } from "@/components/export/step-pills";
import { StepWindow, type StepPick } from "@/components/export/step-window";
import { useSavedToast } from "@/components/export/use-text-edit";
import { showToast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { getBundleMappings, saveMappings, type MappingOp, type MappingWrite } from "@/lib/api-assign";
import { humanizeApiError } from "@/lib/api-errors";
import { setStepLevels, type PreviewSheet, type StepCounts, type StepRule } from "@/lib/api-export";
import { REVISION_CONFLICT } from "@/lib/command-queue";
import { sendExportWrite } from "@/lib/export-undo";
import { useI18n } from "@/lib/i18n";
import { applyLevels, buildLevelOps, canPickStep, createStepStore, listStepPills, type LevelMap } from "@/lib/step-level-model";
import { useLatestCallback } from "@/lib/use-latest-callback";

/** 저장 하나 - 받아들여지면 그 뒤의 revision, 거절되면 null(까닭은 이미 알렸다). rule이면 표에 안 실린 행까지 전부 */
export type SaveLevels = (ops: MappingOp[], rule: StepRule | null) => Promise<number | null>;

interface StepLevelsInput {
  /** 그릴 표 - 쓴 글을 겹친 것 */
  sheet: PreviewSheet | null;
  /** 그 표를 지은 revision */
  revision: number;
  canWrite: boolean;
  save: SaveLevels;
  /** 표가 앞 500행뿐이면 묶음 전부의 필 수 - 머리 단추가 전부를 바꾼다. 다 실렸으면(바닥 시트는 늘) null */
  all: StepCounts | null;
  /** 창을 연다 - 바닥 시트를 열어 둔다 */
  onEnter?: () => void;
}

export interface StepLevels {
  /** 방금 고른 단계를 겹친 표 */
  sheet: PreviewSheet | null;
  /** 고를 수 없으면(읽기만 · Step No. 칸이 없는 시트) undefined */
  steps: SheetSteps | undefined;
  /** 고른 단계가 아직 겹쳐 보인다 - 다시 받는 동안에도 낡은 표가 아니다 */
  isAhead: boolean;
  node: ReactNode;
}

interface Chosen {
  map: LevelMap;
  /** 이 revision부터는 서버의 표에 들어 있다 - 저장하는 중이면 null */
  since: number | null;
}

export function useStepLevels(input: StepLevelsInput): StepLevels {
  const { revision, canWrite } = input;
  const [store] = useState(createStepStore);
  const [chosen, setChosen] = useState<readonly Chosen[]>([]);
  const [opened, setOpened] = useState<{ pick: StepPick; sheet: PreviewSheet } | null>(null);
  const live = chosen.filter((item) => item.since === null || item.since > revision);
  if (live.length !== chosen.length) setChosen(live); // 서버의 표에 들어왔다

  const sheet = useMemo(() => (input.sheet === null ? null : applyLevels(input.sheet, new Map(chosen.flatMap((item) => [...item.map])))), [input.sheet, chosen]);
  const pills = useMemo(() => (sheet === null ? [] : listStepPills(sheet)), [sheet]);
  const ids = useMemo(() => pills.map((pill) => pill.id), [pills]);
  const documents = useMemo(
    () => new Map((sheet?.rows ?? []).flatMap((row) => (row.meta?.groups ?? []).flatMap((group) => group.docs.map((doc) => [doc.document_id, { docNo: doc.doc_no, title: doc.title }] as const)))),
    [sheet],
  );
  if (opened !== null && opened.sheet !== sheet) setOpened(null); // 표가 바뀌었다 - 고른 자리가 다른 행일 수 있다

  function open(wanted: readonly string[], all: StepCounts | null = null) {
    if (sheet === null) return;
    const found = new Set(wanted);
    const picked = pills.filter((pill) => found.has(pill.id));
    if (picked.length === 0) return;
    input.onEnter?.();
    setOpened({ sheet, pick: { ids: wanted, steps: picked.map((pill) => pill.step), all } });
  }

  function close() {
    store.clear();
    setOpened(null);
  }

  async function choose(pick: StepPick, map: LevelMap, rule: StepRule | null) {
    close();
    const isAll = pick.all !== null && rule !== null;
    const ops = buildLevelOps(pick.steps, map);
    if (ops.length === 0 && !isAll) return;
    const item: Chosen = { map, since: null };
    setChosen((prev) => [...prev, item]);
    const since = await input.save(ops, isAll ? rule : null);
    setChosen((prev) => prev.flatMap((one) => (one !== item ? [one] : since === null ? [] : [{ ...item, since }])));
  }

  const canPick = canWrite && pills.some((pill) => canPickStep(pill.step));
  return {
    sheet,
    steps: canPick ? { store, ids, onOpen: open, onOpenAll: () => open(ids, input.all), onClose: close } : undefined,
    isAhead: live.length > 0,
    node: canPick && opened !== null && (
      <StepWindow
        key={opened.pick.ids.join(",")}
        pick={opened.pick}
        documents={documents}
        onPreview={store.preview}
        onChoose={(map, rule) => void choose(opened.pick, map, rule)}
        onClose={close}
        onShown={() => store.pick(opened.pick.ids)}
        onGone={store.clear}
      />
    ),
  };
}

/** Export의 저장 - 칸 쓰기와 같은 줄에 선다(lib/export-undo.ts). 다른 곳의 저장과 어긋나면 지금 revision으로 한 번 더 보낸다 - 보낸 곳과 글은 그대로라 남의 것을 덮지 않는다 */
export function useLevelSaver(bundleId: number, revision: number, onChanged: () => void, undo: () => void): SaveLevels {
  const { t } = useI18n();
  const showSaved = useSavedToast(undo);
  const readRevision = useLatestCallback(() => revision);

  return async (ops, rule) => {
    const post = (base: number): Promise<MappingWrite> => (rule === null ? saveMappings(bundleId, { revision: base, ops }) : setStepLevels(bundleId, base, rule));
    try {
      const write = await sendExportWrite(bundleId, readRevision, (base) =>
        post(base).catch(async (error: unknown) => {
          if (!(error instanceof ApiError) || error.rule?.code !== REVISION_CONFLICT) throw error;
          return post((await getBundleMappings(bundleId)).revision);
        }),
      );
      showSaved(t("export.step.saved"));
      return write.revision;
    } catch (error) {
      showToast(humanizeApiError(error, t), "error");
      return null;
    } finally {
      onChanged();
    }
  };
}
