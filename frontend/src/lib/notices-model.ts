// 상단 바 공지의 판정 - 안 읽음 점, 저절로 열기(어느 공지인지는 서버 auto_open_id, 언제 여는지만 여기), 읽음을 응답 전에 화면에.
import type { NoticeFeed } from "./api-notices";

export const REFRESH_AFTER_MS = 5 * 60_000; // 탭이 다시 보일 때 마지막 받기에서 이만큼 지났으면 다시 받는다 - 늘리면 새 공지가 늦게 뜬다

// 로그인 화면과 설명서(새 탭으로 연 읽을거리) 위에는 창을 띄우지 않는다
const NO_AUTO_OPEN = /^\/(login|manual)(\/|$)/;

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
