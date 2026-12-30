// To-be Tree의 Unassigned 거름(사용자 결정 2026-12-30) - 받지 않은 문단과 새 줄이 있는 문단. New 탭 · Export와 같은 목록(GET /to-be-only)이라 수가 늘 같다.
// 서버가 묶음 전체를 맺어 보는 읽기라 저장마다 부르지 않는다: 거름을 켠 동안은 바로, 꺼 둔 동안은 손을 멈춘 뒤에(칩의 수만 쓴다). New 탭이 이미 받은 것이 지금 것이면 그것을 쓴다.
"use client";

import { useMemo, useState } from "react";

import { getToBeOnly, type ToBeOnly } from "./api-tobe-only";
import { useDelayedFlag } from "./use-delayed-flag";
import { useLoaded } from "./use-loaded";

const REST_MS = 3000; // 저장이 이만큼 없으면 손을 멈춘 것으로 본다 - 줄이면 이어서 보내는 동안에도 수를 다시 센다

const NO_NEW_LINES: ReadonlyMap<number, ReadonlySet<number>> = new Map();

export interface TobeLeftInput {
  bundleId: number;
  /** 화면이 보고 있는 매핑의 revision */
  revision: number;
  /** 이 목록은 구성원만 읽는다 */
  canRead: boolean;
  isOn: boolean;
  /** 보내는 중이거나 줄 선 저장이 있다 */
  isBusy: boolean;
  /** New 탭이 받아 둔 것 */
  known: ToBeOnly | null;
}

export interface TobeLeft {
  /** 남은 문단 - 아직 받지 못했으면 null */
  ids: ReadonlySet<number> | null;
  /** 받은 문단의 새 줄 */
  newLines: ReadonlyMap<number, ReadonlySet<number>>;
  /** 지금 매핑의 것이 아직 아니다 - 수를 흐리게 */
  isStale: boolean;
  hasFailed: boolean;
  retry: () => void;
}

function pickNewer(a: ToBeOnly | null, b: ToBeOnly | null): ToBeOnly | null {
  if (a === null || b === null) return a ?? b;
  return a.revision > b.revision ? a : b;
}

export function useTobeLeft({ bundleId, revision, canRead, isOn, isBusy, known }: TobeLeftInput): TobeLeft {
  const key = `${bundleId}:${revision}`;
  const isKnown = known !== null && known.revision >= revision;
  const isRested = useDelayedFlag(canRead && !isBusy, REST_MS, key);
  const isWanted = canRead && !isKnown && (isOn || isRested);
  // 마지막으로 청한 열쇠 - 저장이 이어지는 동안 받던 것과 받아 둔 수를 버리지 않는다
  const [heldKey, setHeldKey] = useState<string | null>(null);
  if (isWanted && heldKey !== key) setHeldKey(key);
  const loaded = useLoaded((signal) => getToBeOnly(bundleId, signal), isWanted ? key : heldKey);
  const data = pickNewer(known, loaded.data);
  const ids = useMemo(() => (data === null ? null : new Set(data.remaining.map((item) => item.paragraph_id))), [data]);
  const newLines = useMemo(
    () => (data === null ? NO_NEW_LINES : new Map(data.remaining.flatMap((item) => (item.kind === "lines" ? [[item.paragraph_id, new Set(item.new_line_ids)] as const] : [])))),
    [data],
  );
  return { ids, newLines, isStale: data === null || data.revision < revision, hasFailed: loaded.error !== null, retry: loaded.reload };
}
