// 결과 표의 연 칸에서 쓰던 글 - 표가 다시 와 그 줄의 자리가 옮겨지면 입력 칸은 새로 붙는다. 쓰던 글을 칸 밖에도 들고 있다가 이어받는다(components/export/use-sheet-writer.tsx).
"use client";

import { useEffect, useLayoutEffect, useState, type Dispatch, type SetStateAction } from "react";

import type { TextDraft } from "@/lib/row-card-model";
import { useLatestCallback } from "@/lib/use-latest-callback";

export interface OpenDraft {
  /** 칸을 열 때의 글(start)이 같은 객체면 같은 칸이다 - 거기서 쓰던 글, 없으면 start */
  read: (start: TextDraft) => TextDraft;
  keep: (start: TextDraft, draft: TextDraft) => void;
}

/** 연 칸은 하나라 하나만 든다 - 바뀌어도 다시 그리지 않는다 */
export function useOpenDraft(): OpenDraft {
  const [store] = useState<OpenDraft>(() => {
    let kept: { start: TextDraft; draft: TextDraft } | null = null;
    return {
      read: (start) => (kept?.start === start ? kept.draft : start),
      keep: (start, draft) => {
        kept = { start, draft };
      },
    };
  });
  return store;
}

/** 입력 칸의 글 - 쓰는 대로 store에도 남긴다 */
export function useDraft(start: TextDraft, store: OpenDraft): [TextDraft, Dispatch<SetStateAction<TextDraft>>] {
  const [draft, setDraft] = useState(() => store.read(start));
  useLayoutEffect(() => store.keep(start, draft), [store, start, draft]);
  return [draft, setDraft];
}

/** 쓰던 줄이 그 행을 떠났다(isAway) - 표가 다시 온 뒤 한 번 follow를 부른다 */
export function useFollowAway(isAway: boolean, follow: () => void): void {
  const run = useLatestCallback(follow);
  useEffect(() => {
    if (isAway) run();
  }, [isAway, run]);
}
