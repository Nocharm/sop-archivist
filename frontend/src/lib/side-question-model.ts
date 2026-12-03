// 옛 꼴 물음(N5-R6)의 차례 - 올린 문서 가운데 서버가 물으라고 한 것(ask_side)만, 문서마다 한 번, 하나씩 차례로 묻는다.
// 판정(옛 꼴 점수 · 아직 묻지 않음)은 서버가 했다. 화면은 이 세션에서 이미 연 문서를 다시 열지 않는 것만 지킨다.
import type { SopDocument } from "./api-documents";

export interface SideQuestionState {
  /** 물을 차례의 문서 id */
  queue: readonly number[];
  /** 이 세션에서 이미 열었던 문서 id - 답이 실패해도 다시 열지 않는다(서버도 다시 묻지 않게 기록한다) */
  asked: ReadonlySet<number>;
}

export const EMPTY_SIDE_QUESTIONS: SideQuestionState = { queue: [], asked: new Set() };

/** 업로드가 끝난 문서를 차례에 넣는다 - 서버가 물으라고 했고 아직 열지도 줄 서지도 않았을 때만 */
export function enqueueSideQuestion(state: SideQuestionState, document: Pick<SopDocument, "id" | "ask_side">): SideQuestionState {
  if (!document.ask_side || state.asked.has(document.id) || state.queue.includes(document.id)) return state;
  return { ...state, queue: [...state.queue, document.id] };
}

/** 지금 물을 문서 - 차례 맨 앞의, 아직 목록에 있는 문서(그 사이 지워졌으면 건너뛴다) */
export function pickSideQuestion<T extends Pick<SopDocument, "id">>(state: SideQuestionState, documents: readonly T[]): T | null {
  for (const id of state.queue) {
    const found = documents.find((document) => document.id === id);
    if (found) return found;
  }
  return null;
}

/** 답했거나 닫았다 - 차례에서 빼고 다시 열지 않는다 */
export function finishSideQuestion(state: SideQuestionState, documentId: number): SideQuestionState {
  return { queue: state.queue.filter((id) => id !== documentId), asked: new Set(state.asked).add(documentId) };
}
