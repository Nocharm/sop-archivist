// 창 폭의 단계(narrow · base · large)를 읽는 훅 - 판정은 lib/width-stage.ts 하나다. 모양은 CSS(@media)가 바꾸고, 이 훅은 화면이 단계에 따라 달리 굴어야 할 때만 쓴다(좁은 레일의 이름 툴팁).
"use client";

import { useWindowSize } from "@/lib/use-window-size";
import { getWidthStage, type WidthStage } from "@/lib/width-stage";

/** 서버 그림과 첫 그림은 base(1440px로 본다) */
export function useWidthStage(): WidthStage {
  return getWidthStage(useWindowSize().w);
}
