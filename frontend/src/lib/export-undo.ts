// Export에서 한 저장(칸 쓰기 · 글이 같은 행 채우기)의 한 줄과 차례 기억 - 표 위의 Undo · Ctrl+Z · 저장 알림의 Undo가 함께 쓴다(사용자 요청 2026-12-29: 알림은 10초면 사라져
// N/A를 한꺼번에 채운 뒤 되돌릴 길이 없었다). 서버의 되돌리기는 "내 마지막 저장"이라, 기록 id를 함께 보내 Assign에서 한 다른 저장이 되돌려지지 않게 한다.
// 저장과 되돌리기는 한 줄로 하나씩 간다 - 따로 보내면 저장이 끝나기 전에 누른 Ctrl+Z가 방금 쓴 칸이 아니라 그 앞의 칸을 되돌린다(검토 2026-12-29).
// 다른 단계에 다녀와도 남도록 화면 밖에 둔다. 새로 고치면 사라진다 - 그때는 Assign의 Ctrl+Z가 되돌린다.
"use client";

import { useSyncExternalStore } from "react";

import { dismissToast, listToasts, showToast } from "@/components/ui/toast";
import { ApiError } from "./api";
import { getBundleMappings, undoMappings, type MappingWrite } from "./api-assign";
import { humanizeApiError } from "./api-errors";
import { REVISION_CONFLICT } from "./command-queue";
import { useI18n } from "./i18n";
import { useLatestCallback } from "./use-latest-callback";

interface SavedWrite {
  eventId: number;
  revision: number;
}

/** 저장 하나 - 보내는 중이거나 남긴 기록이 없으면 write가 null */
interface Entry {
  write: SavedWrite | null;
  /** 되돌리기를 눌렀다 - 줄에서 차례를 기다린다 */
  isClaimed: boolean;
}

interface Desk {
  entries: Entry[];
  line: Promise<unknown>;
  /** 이 화면의 마지막 쓰기 뒤의 revision - 표를 다시 읽기 전에 이어 보내는 쓰기가 싣는다 */
  revision: number;
}

const desks = new Map<number, Desk>();
const listeners = new Set<() => void>();

function readDesk(bundleId: number): Desk {
  const desk = desks.get(bundleId) ?? { entries: [], line: Promise.resolve(), revision: 0 };
  desks.set(bundleId, desk);
  return desk;
}

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function drop(desk: Desk, entry: Entry) {
  desk.entries = desk.entries.filter((item) => item !== entry);
  notify();
}

/** 저장 하나를 줄에 세운다 - 앞의 저장 · 되돌리기가 끝난 뒤의 revision으로 보낸다. 거절된 저장과 바뀐 것이 없는 저장은 되돌릴 것으로 남지 않는다 */
export function sendExportWrite(bundleId: number, readRevision: () => number, send: (revision: number) => Promise<MappingWrite>): Promise<MappingWrite> {
  const desk = readDesk(bundleId);
  const entry: Entry = { write: null, isClaimed: false };
  desk.entries = [...desk.entries, entry];
  notify();
  const sent = desk.line.then(async () => {
    try {
      const write = await send(Math.max(desk.revision, readRevision()));
      desk.revision = write.revision;
      if (write.event_id == null) drop(desk, entry);
      else entry.write = { eventId: write.event_id, revision: write.revision };
      return write;
    } catch (error) {
      drop(desk, entry);
      throw error;
    }
  });
  desk.line = sent.catch(() => undefined);
  return sent;
}

/** 저장이 아닌 쓰기(행 묶기)도 같은 줄에 세운다 - 끝나기 전에 받은 Excel이 표와 어긋나지 않게 */
export function joinExportLine<T>(bundleId: number, work: Promise<T>): Promise<T> {
  const desk = readDesk(bundleId);
  desk.line = Promise.all([desk.line, work.catch(() => undefined)]);
  return work;
}

/** 이 화면에서 보낸 쓰기가 모두 끝날 때까지 - 거절된 것도 끝난 것이다 */
export async function waitExportWrites(bundleId: number): Promise<void> {
  await readDesk(bundleId).line;
}

export interface ExportUndo {
  canUndo: boolean;
  /** 마지막 저장 하나를 되돌린다 - 이어 누르면 그 앞의 것도 차례로. 되돌릴 것이 없으면 false */
  undo: () => boolean;
}

export function useExportUndo(bundleId: number, revision: number, onChanged: () => void): ExportUndo {
  const { t } = useI18n();
  const canUndo = useSyncExternalStore(subscribe, () => desks.get(bundleId)?.entries.some((entry) => !entry.isClaimed) === true, () => false);
  const readRevision = useLatestCallback(() => revision);

  async function send(desk: Desk, entry: Entry) {
    const { write } = entry;
    if (write === null) return; // 그 저장이 거절됐다 - 까닭은 이미 알렸고, 그 앞의 저장을 대신 되돌리지 않는다
    dismissUndoToasts(t("assign.undo"));
    try {
      const undone = await undoMappings(bundleId, Math.max(readRevision(), desk.revision), write.eventId).catch(async (error: unknown) => {
        // 그사이 다른 사람이 다른 행을 저장했다 - 같은 행을 고쳤는지는 서버가 본다
        if (!(error instanceof ApiError) || error.rule?.code !== REVISION_CONFLICT) throw error;
        return undoMappings(bundleId, (await getBundleMappings(bundleId)).revision, write.eventId);
      });
      desk.revision = undone.revision;
      drop(desk, entry);
      showToast(t("export.undo.done"));
    } catch (error) {
      // 더는 되돌릴 수 없는 저장이 맨 앞을 막지 않게 뺀다 - 연결이 끊긴 것이면 남겨 다시 누를 수 있다
      if (error instanceof ApiError && error.rule !== null && error.rule?.code !== REVISION_CONFLICT) drop(desk, entry);
      else {
        entry.isClaimed = false;
        notify();
      }
      showToast(humanizeApiError(error, t), "error");
    } finally {
      onChanged();
    }
  }

  function undo(): boolean {
    const desk = readDesk(bundleId); // 알림이 쥔 함수는 옛 그리기의 것이라 지금 기억을 읽는다
    const last = desk.entries.findLast((entry) => !entry.isClaimed);
    if (last === undefined) return false;
    last.isClaimed = true;
    notify();
    desk.line = desk.line.then(() => send(desk, last));
    return true;
  }

  return { canUndo, undo };
}

/** 되돌리는 것은 마지막 저장 하나다 - 앞 저장의 알림이 남아 있으면 그 Undo가 다른 저장을 되돌리니 걷는다 */
export function dismissUndoToasts(label: string): void {
  for (const toast of listToasts()) if (toast.action?.label === label) dismissToast(toast.id);
}
