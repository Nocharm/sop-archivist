// Preview의 To-be 판이 원본을 그리기 전에 받는 마디 자리 · 자동 번호(GET /documents/{id}/tobe-places, U7) - 같은 문서는 이 창을 연 동안 다시 받지 않는다.
// 판이 떼어졌다 붙어도(탭 · 떠 있는 창 · 옆 칸) 같은 객체를 줘 그려 둔 원본(use-original-render keptRenders)을 그대로 다시 쓴다. 나무를 바꾸는 것은
// 구조 고침(2026-12-06 명세) 하나라, 고친 문서만 forgetTobePlaces로 잊고 다시 받는다.
"use client";

import { getTobePlaces } from "./api-assign";
import { readTobeOriginalPlaces, type TobeOriginalPlaces } from "./tobe-original-model";
import { useLoaded } from "./use-loaded";

const KEPT_LIMIT = 12; // 문서 수 - 자리 목록은 작다(마디마다 경로 몇 개). 넘치면 오래된 것부터 버리고 다시 보일 때 받는다
const kept = new Map<number, TobeOriginalPlaces>();

function keepPlaces(documentId: number, places: TobeOriginalPlaces): void {
  kept.delete(documentId);
  kept.set(documentId, places);
  while (kept.size > KEPT_LIMIT) kept.delete(kept.keys().next().value as number);
}

/** 그 문서의 받아 둔 자리를 잊는다 - 구조 고침으로 마디가 바뀌었다(다음에 보일 때 다시 받는다) */
export function forgetTobePlaces(documentId: number): void {
  kept.delete(documentId);
}

/** 받아 둔 자리를 모두 잊는다 - 시험이 문서마다 처음부터 받게 */
export function clearTobePlaces(): void {
  kept.clear();
}

/** 문서의 자리 · 번호 - 받기 전(또는 실패)에는 null. 문서 id가 null이면 받지 않는다 */
export function useTobePlaces(documentId: number | null): { data: TobeOriginalPlaces | null; failed: boolean; retry: () => void } {
  const cached = documentId === null ? undefined : kept.get(documentId);
  const loaded = useLoaded(
    async (signal) => {
      const id = documentId as number;
      const data = readTobeOriginalPlaces(await getTobePlaces(id, signal));
      keepPlaces(id, data);
      return { documentId: id, data };
    },
    documentId === null || cached !== undefined ? null : String(documentId),
  );
  const fresh = loaded.data !== null && loaded.data.documentId === documentId ? loaded.data.data : null;
  return { data: cached ?? fresh, failed: cached === undefined && fresh === null && loaded.error !== null, retry: loaded.reload };
}
