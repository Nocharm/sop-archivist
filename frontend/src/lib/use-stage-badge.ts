// 단계 띠 배지 - 지금 화면이 단계 띠의 한 단계에 붙일 알림 수와 풀이를 놓는 곳(사용자 결정 2026-12-11 Q1 - Assign의 알림(공장 미지정 · 이름 없는 아이콘)은
// 같은 항목이 남은 일로 서는 Export 단계의 배지로). 한 번에 한 화면만 놓고, 놓은 화면이 떠나면 지운다. 수는 서버가 센 값을 화면이 그대로 넘긴다.
import { useEffect, useSyncExternalStore } from "react";

import type { StageKey } from "@/lib/stages";

export interface StageBadge {
  bundleId: number;
  stage: StageKey;
  count: number;
  /** 툴팁에 실을 풀이 - 단계 이름 뒤에 붙는다 */
  label: string;
  /** 배지가 센 항목 - 단계를 누르면 뜨는 메뉴가 바로 가는 곳(이름 없는 아이콘 → 이름 창, 공장 미지정 → Documents) */
  items: readonly StageBadgeItem[];
}

export interface StageBadgeItem {
  key: "icons" | "plants";
  count: number;
}

const readItemsKey = (items: readonly StageBadgeItem[]) => items.map((item) => `${item.key}:${item.count}`).join(",");

let current: StageBadge | null = null;
const listeners = new Set<() => void>();

/** Export 단계의 알림 배지 - 공장 미지정 As-is 수와 이름 없는 아이콘 종류 수(서버 값). Assign과 Export가 같은 것을 놓는다. 둘 다 0이면 null */
export function buildExportNoticeBadge(bundleId: number, plants: number, icons: number, t: (key: string, vars?: Record<string, string | number>) => string): StageBadge | null {
  if (plants + icons <= 0) return null;
  const label = [plants > 0 ? t("assign.axisUndecided", { n: plants }) : null, icons > 0 ? t("assign.iconsUnnamed", { n: icons }) : null].filter((text) => text !== null).join(" · ");
  return { bundleId, stage: "export", count: plants + icons, label, items: [{ key: "icons", count: icons }, { key: "plants", count: plants }] };
}

/** 배지를 놓거나(null이면) 지운다 - 같은 값이면 알리지 않는다 */
export function setStageBadge(badge: StageBadge | null) {
  const isSame = badge === null ? current === null : current !== null && badge.bundleId === current.bundleId && badge.stage === current.stage && badge.count === current.count && badge.label === current.label && readItemsKey(badge.items) === readItemsKey(current.items);
  if (isSame) return;
  current = badge;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 그 묶음 · 단계의 배지 - 없으면 null */
export function useStageBadge(bundleId: number, stage: StageKey): StageBadge | null {
  const badge = useSyncExternalStore(subscribe, () => current, () => null);
  return badge !== null && badge.bundleId === bundleId && badge.stage === stage ? badge : null;
}

/** 화면이 배지를 놓는다 - 값이 바뀌면 바꾸고, 화면이 떠나면 지운다(null이면 지운 채) */
export function usePutStageBadge(badge: StageBadge | null) {
  // 값으로 본다 - 부르는 쪽이 그릴 때마다 새 객체를 넘겨도 같은 배지면 다시 놓지 않는다
  const bundleId = badge?.bundleId ?? null;
  const stage = badge?.stage ?? null;
  const count = badge?.count ?? 0;
  const label = badge?.label ?? "";
  const itemsKey = readItemsKey(badge?.items ?? []);
  useEffect(() => {
    const items = itemsKey === "" ? [] : itemsKey.split(",").map((part) => {
      const [key, n] = part.split(":");
      return { key: key === "plants" ? "plants" : "icons", count: Number(n) } satisfies StageBadgeItem;
    });
    setStageBadge(bundleId === null || stage === null ? null : { bundleId, stage, count, label, items });
  }, [bundleId, stage, count, label, itemsKey]);
  useEffect(() => () => setStageBadge(null), []);
}
