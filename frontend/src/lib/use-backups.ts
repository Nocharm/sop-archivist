// DB backups 상자의 목록 - 지금 백업 요청이 사이드카를 기다리는 동안만 몇 초마다 다시 받는다(사이드카가 집고 새 덤프가 생기면 멈춘다).
"use client";

import { useEffect, useEffectEvent, useState } from "react";

import { listBackups, type BackupList } from "./api-backups";
import { useLoaded } from "./use-loaded";

const POLL_MS = 3_000; // 사이드카가 5초마다 집으니 그보다 조금 짧게 - 요청 뒤 새 줄이 늦지 않게 보인다

export interface BackupsState {
  data: BackupList | null;
  error: unknown;
  /** 마지막으로 받은 시각(ms) - 요청 기다림이 긴지 재는 기준. 렌더 중 Date.now()를 읽지 않으려고 받을 때 남긴다 */
  checkedAt: number;
  reload: () => void;
}

export function useBackups(): BackupsState {
  const loaded = useLoaded(listBackups);
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  const isRequested = loaded.data?.requested_at != null;
  const { data } = loaded;
  const tick = useEffectEvent(() => {
    setCheckedAt(Date.now());
    loaded.reload();
  });

  // 받을 때마다(data가 바뀔 때마다) 다음 한 번을 건다 - 요청이 사라지면 멈춘다
  useEffect(() => {
    if (!isRequested) return;
    const timer = setTimeout(tick, POLL_MS);
    return () => clearTimeout(timer);
  }, [isRequested, data]);

  return { data: loaded.data, error: loaded.error, checkedAt, reload: loaded.reload };
}
