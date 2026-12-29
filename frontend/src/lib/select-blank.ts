// 글 칸의 첫 빈칸(`__`)을 고른 채로 둔다 - 바로 치면 채워진다. 빈칸이 없으면 글 끝에. 글 수정 창과 결과 표의 칸이 함께 쓴다.
import { findBlank } from "./row-card-model";

export function selectBlank(area: HTMLTextAreaElement): void {
  const blank = findBlank(area.value);
  if (blank === null) area.setSelectionRange(area.value.length, area.value.length);
  else area.setSelectionRange(blank.start, blank.end);
}
