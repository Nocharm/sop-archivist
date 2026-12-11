// New 탭의 목록(GET /to-be-only)을 언제 받고 언제 훑는 띠를 켜는지 - 탭이 보이고 As-is를 다 정했을 때(또는 [지금 훑기]) 매핑 revision마다 한 번 받는다.
// 들어올 때 받아 둔 것이 낡았으면 띠가 돌고, 한 바퀴가 끝날 때 응답이 와 있으면 멈춘다(타이머 없이 CSS 애니메이션의 iteration 알림으로). 탭이 열린 동안의
// 다시 받기는 보던 목록을 둔 채 조용히 한다. 떠나면 띠만 멈추고 나간 요청은 끝까지 받는다(받던 열쇠를 붙든다).
"use client";

import { useState } from "react";

import { getToBeOnly, type ToBeOnly } from "./api-tobe-only";
import { readScanPhase, type ScanPhase } from "./tobe-only-model";
import { isReducedMotion } from "./use-advance-motion";
import { useLoaded } from "./use-loaded";

export interface ToBeOnlyInput {
  /** New 탭이 화면에 보인다(접은 칸은 아니다) */
  isShown: boolean;
  /** "정한 것" 갈래 - As-is가 남았어도 받고, 띠는 돌지 않는다 */
  isDecided: boolean;
  /** 정하지 않은 As-is 문단 */
  undecided: number;
}

export interface ToBeOnlyScan {
  phase: ScanPhase;
  /** 마지막으로 받은 목록 - 다시 받는 동안에는 앞의 것 */
  data: ToBeOnly | null;
  hasError: boolean;
  /** data가 지금 revision의 것이 아직 아니다 */
  isStale: boolean;
  /** 띠가 지나는 중 - 두 판에 같은 표시 */
  isSweeping: boolean;
  /** 방금 띠가 끝나고 나온 목록이다 - 수가 올라가고 줄이 차례로 나타난다 */
  isRevealing: boolean;
  scanNow: () => void;
  retry: () => void;
  /** 띠가 한 바퀴를 마쳤다(onAnimationIteration) */
  endRound: () => void;
}

interface Sweep {
  isActive: boolean;
  isOn: boolean;
  /** 띠가 끝날 때의 목록 - 그 뒤에 받은 목록에는 나타나는 움직임이 없다 */
  revealed: ToBeOnly | null;
}

const NO_SWEEP: Sweep = { isActive: false, isOn: false, revealed: null };

export function useTobeOnly(bundleId: number, revision: number, { isShown, isDecided, undecided }: ToBeOnlyInput): ToBeOnlyScan {
  const [isForced, setForced] = useState(false);
  const [sweep, setSweep] = useState<Sweep>(NO_SWEEP);
  const isBlocked = undecided > 0 && !isForced;
  const isWanted = isShown && (isDecided || !isBlocked);
  const currentKey = `${bundleId}:${revision}`;
  // 마지막으로 청한 열쇠 - 떠난 뒤에도 그 요청을 끊지 않게 그대로 둔다
  const [heldKey, setHeldKey] = useState<string | null>(null);
  if (isWanted && heldKey !== currentKey) setHeldKey(currentKey);
  const loaded = useLoaded((signal) => getToBeOnly(bundleId, signal), isWanted ? currentKey : heldKey);
  const isCurrent = (isWanted || heldKey === currentKey) && !loaded.isLoading && loaded.error === null && loaded.data !== null;

  const isActive = isShown && !isDecided && !isBlocked;
  if (sweep.isActive !== isActive) setSweep({ isActive, isOn: isActive && !isCurrent, revealed: null });
  // 움직임 줄이기 - 돌 띠가 없으니 응답이 오면 바로 끝난다
  else if (sweep.isOn && !loaded.isLoading && isReducedMotion()) setSweep({ ...sweep, isOn: false });

  return {
    phase: readScanPhase({ undecided, isForced, hasData: loaded.data !== null, isLoading: loaded.isLoading, hasError: loaded.error !== null, isSweeping: sweep.isOn }),
    data: loaded.data,
    hasError: loaded.error !== null,
    isStale: !isCurrent,
    isSweeping: sweep.isOn && loaded.error === null,
    isRevealing: sweep.revealed !== null && sweep.revealed === loaded.data,
    scanNow: () => setForced(true),
    retry() {
      setSweep({ isActive, isOn: isActive, revealed: null });
      loaded.reload();
    },
    endRound() {
      if (sweep.isOn && !loaded.isLoading) setSweep({ ...sweep, isOn: false, revealed: loaded.data });
    },
  };
}
