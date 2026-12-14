// DB backups 상자의 목록 - 지금 백업이 기다리거나 뜨는 동안 몇 초마다 다시 받는다(덤프가 끝나 요청 줄이 사라지면 멈추고, 그 응답에 새 덤프가 있다).
"use client";

import { useEffect, useEffectEvent } from "react";

import { listBackups, type BackupList } from "./api-backups";
import { useLoaded } from "./use-loaded";

const POLL_MS = 3_000; // 사이드카가 5초마다 집으니 그보다 조금 짧게 - 요청 뒤 새 줄이 늦지 않게 보인다

export interface BackupsState {
  data: BackupList | null;
  error: unknown;
  reload: () => void;
}

export function useBackups(): BackupsState {
  const loaded = useLoaded(listBackups);
  const isPending = loaded.data?.pending != null;
  // 받는 중이면 이번 바퀴는 건너뛴다 - reload는 진행 중 요청을 끊으니, 매 바퀴 부르면 3초보다 느린 응답은 끝내 닿지 않는다(Backing up…이 풀리지 않는다)
  const tick = useEffectEvent(() => {
    if (!loaded.isLoading) loaded.reload();
  });

  // 받기가 한 번 실패해도 다음 바퀴가 다시 받는다(응답마다 거는 타이머는 실패 때 data가 그대로라 멈춘다)
  useEffect(() => {
    if (!isPending) return;
    const timer = setInterval(tick, POLL_MS);
    return () => clearInterval(timer);
  }, [isPending]);

  return { data: loaded.data, error: loaded.error, reload: loaded.reload };
}
