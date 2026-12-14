// 상단 바 공지의 판정 - 안 읽음 점, 저절로 열기(어느 공지인지는 서버 auto_open_id, 언제 여는지만 여기), 읽음을 응답 전에 화면에, 첫 받기 실패 뒤 다시 묻기.
import type { NoticeFeed } from "./api-notices";

export const REFRESH_AFTER_MS = 5 * 60_000; // 탭이 다시 보일 때 마지막 받기에서 이만큼 지났으면 다시 받는다 - 늘리면 새 공지가 늦게 뜬다
// 첫 받기가 서버에 닿지 못했을 때 n번째 다시 묻기까지 기다릴 ms - 합 약 52초로 배포 중 backend 재시작을 넘긴다. 늘리면 그만큼 더 묻고, 다 쓰면 탭 복귀(REFRESH_AFTER_MS)까지 확성기가 꺼져 있다
export const FIRST_LOAD_RETRY_MS: readonly number[] = [2_000, 5_000, 15_000, 30_000];

// 로그인 화면과 설명서(새 탭으로 연 읽을거리) 위에는 창을 띄우지 않는다
const NO_AUTO_OPEN = /^\/(login|manual)(\/|$)/;

// 한글 자모 · 호환 자모 · 음절
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;

/** 공지 본문의 언어 - 본문은 쓴 언어 하나다. 한글이 있으면 ko(어절 단위 줄바꿈), 없으면 en. 공지 창과 관리 미리 보기가 같이 쓴다 */
export function getNoticeLang(body: string): "ko" | "en" {
  return HANGUL.test(body) ? "ko" : "en";
}

export function hasUnread(feed: NoticeFeed | null): boolean {
  return feed !== null && feed.notices.some((notice) => !notice.is_read);
}

/** 페이지를 열고 처음 받은 응답에서만 - 다시 받기(탭 복귀)로는 열지 않는다 */
export function readAutoOpenId(feed: NoticeFeed, isFirstLoad: boolean, pathname: string): number | null {
  if (!isFirstLoad || NO_AUTO_OPEN.test(pathname)) return null;
  return feed.auto_open_id;
}

export function markReadLocally(feed: NoticeFeed, id: number): NoticeFeed {
  return { ...feed, notices: feed.notices.map((notice) => (notice.id === id ? { ...notice, is_read: true } : notice)) };
}

export interface FeedFailure {
  /** 이 탭(이 사람)에서 이미 한 번 받았는가 - 받았으면 다시 받기 실패는 받아 둔 목록으로 버틴다 */
  hasAnswer: boolean;
  /** 지금까지 실패한 횟수(이번 것 포함, 1부터) */
  failedCount: number;
  /** ApiError.status - 0은 서버에 닿지 못함, null은 ApiError가 아닌 실패 */
  status: number | null;
  /** 서버가 붙인 요청 번호 - 5xx인데 없으면 backend가 아니라 앞의 프록시가 대신 답했다(배포 중 재시작) */
  requestId: string | null;
}

/** 첫 받기 실패 뒤 다시 물을 때까지의 ms, 다시 묻지 않으면 null.
 *  닿지 못한 것(끊김 · 프록시의 5xx)만 정해진 횟수만큼 묻는다 - 4xx와 backend가 직접 낸 오류는 몇 초 뒤에도 같다(5xx면 오류 번호 알림이 되풀이된다) */
export function readFeedRetryMs(failure: FeedFailure): number | null {
  if (failure.hasAnswer || failure.failedCount < 1) return null;
  const { status, requestId } = failure;
  const isUnreached = status === 0 || (status !== null && status >= 500 && requestId === null);
  if (!isUnreached) return null;
  return FIRST_LOAD_RETRY_MS[failure.failedCount - 1] ?? null;
}
