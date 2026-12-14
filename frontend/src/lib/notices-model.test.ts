// 상단 바 공지 판정 - 안 읽음 점 · 저절로 열기(첫 불러오기만, 로그인 · 설명서 제외) · 읽음을 화면에 먼저 · 첫 받기 실패 뒤 다시 묻기
import { describe, expect, it } from "vitest";

import type { FeedNotice, NoticeFeed } from "./api-notices";
import { FIRST_LOAD_RETRY_MS, getNoticeLang, hasUnread, markReadLocally, readAutoOpenId, readFeedRetryMs, type FeedFailure } from "./notices-model";

function notice(id: number, isRead: boolean): FeedNotice {
  return { id, title: `공지 ${id}`, body_md: "", importance: "important", starts_at: "2026-12-12T00:00:00+09:00", ends_at: null, is_read: isRead };
}

const FEED: NoticeFeed = { notices: [notice(2, false), notice(1, true)], auto_open_id: 2 };

describe("hasUnread", () => {
  it("is false before the feed arrives", () => {
    expect(hasUnread(null)).toBe(false);
  });

  it("is false when everything is read", () => {
    expect(hasUnread({ notices: [notice(1, true)], auto_open_id: null })).toBe(false);
  });

  it("is true with one unread notice", () => {
    expect(hasUnread(FEED)).toBe(true);
  });
});

describe("readAutoOpenId", () => {
  it("first load returns auto_open_id", () => {
    expect(readAutoOpenId(FEED, true, "/")).toBe(2);
  });

  it("not on refetch", () => {
    expect(readAutoOpenId(FEED, false, "/")).toBeNull();
  });

  it("not on /login or /manual", () => {
    expect(readAutoOpenId(FEED, true, "/login")).toBeNull();
    expect(readAutoOpenId(FEED, true, "/manual")).toBeNull();
  });
});

describe("markReadLocally", () => {
  it("marks only that notice and leaves the original as it was", () => {
    const next = markReadLocally(FEED, 2);

    expect(next.notices.map((item) => item.is_read)).toEqual([true, true]);
    expect(FEED.notices[0].is_read).toBe(false);
    expect(next.auto_open_id).toBe(FEED.auto_open_id);
  });
});

describe("getNoticeLang", () => {
  it("reads Korean when the body has Hangul and English otherwise", () => {
    expect(getNoticeLang("## v2.4.25 업데이트\n\n- **Retry** 창이 바뀌었습니다")).toBe("ko");
    expect(getNoticeLang("ㅎ")).toBe("ko"); // 호환 자모만 있어도
    expect(getNoticeLang("## v2.4.25 update\n\n- The **Retry** window changed")).toBe("en");
    expect(getNoticeLang("")).toBe("en");
  });
});

describe("readFeedRetryMs", () => {
  const unreached = (failedCount: number): FeedFailure => ({ hasAnswer: false, failedCount, status: 0, requestId: null });

  it("waits longer after each failure that did not reach the server, then stops", () => {
    const delays = Array.from({ length: FIRST_LOAD_RETRY_MS.length + 1 }, (_, at) => readFeedRetryMs(unreached(at + 1)));

    expect(delays).toEqual([...FIRST_LOAD_RETRY_MS, null]);
    expect([...FIRST_LOAD_RETRY_MS].sort((a, b) => a - b)).toEqual([...FIRST_LOAD_RETRY_MS]);
  });

  it("retries a 5xx a proxy answered while the backend restarts", () => {
    expect(readFeedRetryMs({ hasAnswer: false, failedCount: 1, status: 502, requestId: null })).toBe(FIRST_LOAD_RETRY_MS[0]);
  });

  it("does not retry what the backend itself answered or a client error", () => {
    expect(readFeedRetryMs({ hasAnswer: false, failedCount: 1, status: 500, requestId: "req-1" })).toBeNull();
    expect(readFeedRetryMs({ hasAnswer: false, failedCount: 1, status: 401, requestId: null })).toBeNull();
    expect(readFeedRetryMs({ hasAnswer: false, failedCount: 1, status: null, requestId: null })).toBeNull();
  });

  it("keeps the feed it has when a later refresh fails", () => {
    expect(readFeedRetryMs({ hasAnswer: true, failedCount: 1, status: 0, requestId: null })).toBeNull();
  });
});
