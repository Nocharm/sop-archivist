// To-be 줄 하나의 긴 칸 접기 - 칸 안 줄바꿈으로 나뉜 조각이 아주 많으면 앞 조각만 보인다(넘김 A1, 사용자 결정 Q01-3).
// 글로만 정한다(화면 폭을 재지 않는다). 판정이 아니라 보이기라 서버 사본이 아니다.

import type { IconToken } from "./api-icons";

export const FOLD_MIN_PIECES = 9; // 조각 - 이만큼부터 접는다(실사례 To-be 줄의 0.3%). 낮추면 접히는 칸이 늘어난다
export const FOLD_SHOW_PIECES = 6; // 조각 - 접었을 때 보이는 앞 조각 수. FOLD_MIN_PIECES보다 작아야 접은 뜻이 있다

export interface FoldedLine {
  /** 여섯째 조각 끝까지의 원문 앞부분(줄바꿈 그대로) */
  text: string;
  /** 보이는 글 안(at이 그 길이까지)의 아이콘만 */
  tokens: IconToken[];
  /** 숨은 조각 수 - "+ n more"의 n */
  more: number;
}

/** 접을 칸이면 앞 조각과 숨은 조각 수, 아니면 null. 조각 = 줄바꿈으로 나눈 덩이 가운데 빈칸뿐이 아닌 것 */
export function foldLongLine(text: string, tokens: readonly IconToken[]): FoldedLine | null {
  const segments = text.split("\n");
  let pieces = 0;
  let start = 0;
  let end = -1;
  for (const segment of segments) {
    if (segment.trim() !== "") {
      pieces += 1;
      if (pieces === FOLD_SHOW_PIECES) end = start + segment.length;
    }
    start += segment.length + 1;
  }
  if (pieces < FOLD_MIN_PIECES) return null;
  return { text: text.slice(0, end), tokens: tokens.filter((token) => token.at <= end), more: pieces - FOLD_SHOW_PIECES };
}
