// Export에서 한 저장(칸 쓰기 · 글이 같은 행 채우기)의 차례 기억 - 표 위의 Undo · Ctrl+Z · 저장 알림의 Undo가 함께 쓴다(사용자 요청 2026-12-29: 알림은 10초면 사라져
// N/A를 한꺼번에 채운 뒤 되돌릴 길이 없었다). 서버의 되돌리기는 "내 마지막 저장"이라, 기록 id를 함께 보내 Assign에서 한 다른 저장이 되돌려지지 않게 한다.
// 다른 단계에 다녀와도 남도록 화면 밖에 둔다. 새로 고치면 사라진다 - 그때는 Assign의 Ctrl+Z가 되돌린다.
"use client";

import { useState, useSyncExternalStore } from "react";

import { showToast } from "@/components/ui/toast";
import { ApiError } from "./api";
import { getBundleMappings, undoMappings, type MappingWrite } from "./api-assign";
import { humanizeApiError } from "./api-errors";
import { REVISION_CONFLICT } from "./command-queue";
import { useI18n } from "./i18n";

interface SavedWrite {
  eventId: number;
  revision: number;
}

const NONE: readonly SavedWrite[] = [];
const saves = new Map<number, readonly SavedWrite[]>();
const listeners = new Set<() => void>();

function put(bundleId: number, next: readonly SavedWrite[]) {
  saves.set(bundleId, next);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 받아들여진 저장 하나를 적는다 - 바뀐 것이 없는 저장(기록 없음)은 적지 않는다 */
export function noteExportSave(bundleId: number, write: Pick<MappingWrite, "event_id" | "revision">): void {
  if (write.event_id == null) return;
  put(bundleId, [...(saves.get(bundleId) ?? NONE), { eventId: write.event_id, revision: write.revision }]);
}

export interface ExportUndo {
  canUndo: boolean;
  /** 마지막 저장 하나를 되돌린다 */
  undo: () => Promise<void>;
}

export function useExportUndo(bundleId: number, revision: number, onChanged: () => void): ExportUndo {
  const { t } = useI18n();
  const list = useSyncExternalStore(subscribe, () => saves.get(bundleId) ?? NONE, () => NONE);
  const [isBusy, setBusy] = useState(false);

  async function undo() {
    const last = saves.get(bundleId)?.at(-1); // 알림이 쥔 함수는 옛 그리기의 것이라 list가 아니라 지금 기억을 읽는다
    if (last === undefined || isBusy) return;
    setBusy(true);
    const drop = () => put(bundleId, (saves.get(bundleId) ?? NONE).filter((item) => item.eventId !== last.eventId));
    try {
      await undoMappings(bundleId, Math.max(revision, last.revision), last.eventId).catch(async (error: unknown) => {
        // 그사이 다른 사람이 다른 행을 저장했다 - 같은 행을 고쳤는지는 서버가 본다
        if (!(error instanceof ApiError) || error.rule?.code !== REVISION_CONFLICT) throw error;
        return undoMappings(bundleId, (await getBundleMappings(bundleId)).revision, last.eventId);
      });
      drop();
      showToast(t("export.undo.done"));
    } catch (error) {
      // 더는 되돌릴 수 없는 저장이 맨 앞을 막지 않게 뺀다 - 연결이 끊긴 것이면 남겨 다시 누를 수 있다
      if (error instanceof ApiError && error.rule !== null && error.rule?.code !== REVISION_CONFLICT) drop();
      showToast(humanizeApiError(error, t), "error");
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  return { canUndo: list.length > 0 && !isBusy, undo };
}
