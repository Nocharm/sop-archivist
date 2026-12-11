// 아이콘 이름 창 - 어느 단계에서든 연다(단계 띠 Export 메뉴 · Export 카드, 사용자 요청 2026-12-11 "페이지가 아닌 모달, 저장 단추로 끄기").
// 창은 묶음 화면의 틀(BundleStage)이 하나만 그리고, 여는 곳은 openIconNames만 부른다. 저장하면 지금 화면(Assign · Export)이 다시 읽도록 알린다.
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

let openBundleId: number | null = null;
const listeners = new Set<() => void>();
const savedListeners = new Set<(bundleId: number) => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of listeners) listener();
}

/** 그 묶음의 아이콘 이름 창을 연다 */
export function openIconNames(bundleId: number) {
  if (openBundleId === bundleId) return;
  openBundleId = bundleId;
  notify();
}

export function closeIconNames() {
  if (openBundleId === null) return;
  openBundleId = null;
  notify();
}

/** 그 묶음의 창이 열려 있나 */
export function useIconNamesOpen(bundleId: number): boolean {
  return useSyncExternalStore(subscribe, () => openBundleId === bundleId, () => false);
}

/** 이름을 저장했다 - 듣는 화면이 다시 읽는다 */
export function announceIconNamesSaved(bundleId: number) {
  for (const listener of savedListeners) listener(bundleId);
}

/** 그 묶음의 이름이 저장되면 부른다(배정 화면 줄 칩 · Export 남은 일을 다시 읽기) */
export function useOnIconNamesSaved(bundleId: number, onSaved: () => void) {
  const handleSaved = useEffectEvent((saved: number) => {
    if (saved === bundleId) onSaved();
  });
  useEffect(() => {
    const listener = (saved: number) => handleSaved(saved);
    savedListeners.add(listener);
    return () => {
      savedListeners.delete(listener);
    };
  }, []);
}
