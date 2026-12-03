// 옛 꼴 물음(N5-R6)의 차례 - 올린 문서 가운데 서버가 물으라고 한 것(ask_side)만, 문서마다 한 번, 하나씩 차례로 묻는다.
// 판정(옛 꼴 점수 · 아직 묻지 않음)은 서버가 했다. 화면은 이 세션에서 이미 연 문서를 다시 열지 않는 것과, 올리는 줄이 다 빈 뒤에
// 여는 것만 지킨다(뒤 파일의 업로드가 revision을 올리는 동안 답하면 409가 난다).
import type { SopDocument } from "./api-documents";
import type { UploadState } from "./upload-model";

/** 아직 끝나지 않은 처리 중 줄 - 이 줄이 하나라도 있으면 묻지 않는다 */
const BUSY_UPLOAD_STATES: ReadonlySet<UploadState> = new Set(["reading", "waiting", "sending"]);

export function isUploading(uploads: readonly { state: UploadState }[]): boolean {
  return uploads.some((item) => BUSY_UPLOAD_STATES.has(item.state));
}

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

/** 지금 물을 문서 - 올리는 줄이 다 빈 뒤에, 차례 맨 앞의 아직 목록에 있는 문서(그 사이 지워졌으면 건너뛴다) */
export function pickSideQuestion<T extends Pick<SopDocument, "id">>(state: SideQuestionState, documents: readonly T[], uploading = false): T | null {
  if (uploading) return null;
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

/** 답 보내기 - 그 사이 다른 쓰기가 revision을 올려 409면 묶음을 다시 읽어 새 revision으로 한 번 더 보낸다(답을 잃지 않게).
 *  그 밖의 거절이나 두 번째 409는 그대로 던진다 */
export async function sendWithConflictRetry<T>(
  send: (revision: number) => Promise<T>,
  readRevision: () => number | null,
  reload: () => Promise<void>,
  isConflict: (error: unknown) => boolean,
): Promise<T> {
  const first = readRevision();
  if (first === null) throw new Error("bundle revision is not loaded");
  try {
    return await send(first);
  } catch (error) {
    if (!isConflict(error)) throw error;
    await reload();
    const next = readRevision();
    if (next === null) throw error;
    return send(next);
  }
}
