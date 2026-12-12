// 상단 바 공지 - 로그인한 사람의 게시 중 공지를 한 번 받고, 탭이 다시 보일 때 REFRESH_AFTER_MS가 지났으면 다시 받는다.
// 첫 응답에 서버가 고른 중요 공지(auto_open_id)가 있으면 창을 연다(notices-model readAutoOpenId). 고르거나 저절로 연 공지는 읽음으로 보낸다.
"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import { fetchNoticeFeed, markNoticeRead, type NoticeFeed } from "./api-notices";
import { markReadLocally, readAutoOpenId, REFRESH_AFTER_MS } from "./notices-model";
import { useSession } from "./session";

export interface NoticesState {
  feed: NoticeFeed | null;
  isOpen: boolean;
  selectedId: number | null;
  /** id 없이 부르면 첫 안 읽은 공지, 없으면 맨 위 */
  open: (id?: number) => void;
  close: () => void;
  select: (id: number) => void;
}

export function useNotices(pathname: string): NoticesState {
  const { me } = useSession();
  const loginId = me?.login_id ?? null;
  const [feed, setFeed] = useState<NoticeFeed | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // 이 사람의 첫 응답을 이미 받았는가 - 사람이 바뀌면(개발 사용자 바꾸기) 다시 처음
  const firstDoneFor = useRef<string | null>(null);

  // 처리기(open · select)와 첫 응답(receive) 둘 다 부른다 - 이펙트 이벤트가 아닌 보통 함수
  const showNotice = (current: NoticeFeed, id: number) => {
    setSelectedId(id);
    setIsOpen(true);
    const notice = current.notices.find((item) => item.id === id);
    if (notice === undefined || notice.is_read) return;
    setFeed(markReadLocally(current, id));
    // 실패는 알리지 않는다 - 다음 받기에서 점이 돌아오고, 5xx는 요청 래퍼가 오류 번호로 알린다
    markNoticeRead(id).catch(() => undefined);
  };

  const receive = useEffectEvent((next: NoticeFeed, forLogin: string) => {
    const isFirstLoad = firstDoneFor.current !== forLogin;
    firstDoneFor.current = forLogin;
    setFeed(next);
    const autoId = readAutoOpenId(next, isFirstLoad, pathname);
    if (autoId !== null) showNotice(next, autoId);
  });

  useEffect(() => {
    if (loginId === null) return;
    let controller = new AbortController();
    let loadedAt = 0;
    const load = () => {
      controller.abort();
      controller = new AbortController();
      const { signal } = controller;
      loadedAt = Date.now();
      fetchNoticeFeed(signal).then(
        (next) => {
          if (!signal.aborted) receive(next, loginId);
        },
        // 받기 실패는 확성기만 비운 채 둔다(다음 탭 복귀에 다시) - 공지가 없어도 앱은 돈다
        () => undefined,
      );
    };
    const handleVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - loadedAt >= REFRESH_AFTER_MS) load();
    };
    load();
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [loginId]);

  const open = (id?: number) => {
    if (feed === null) return;
    const target = id ?? feed.notices.find((item) => !item.is_read)?.id ?? feed.notices[0]?.id ?? null;
    if (target === null) {
      setSelectedId(null);
      setIsOpen(true);
      return;
    }
    showNotice(feed, target);
  };

  return {
    feed: loginId === null ? null : feed,
    isOpen,
    selectedId,
    open,
    close: () => setIsOpen(false),
    select: (id: number) => {
      if (feed !== null) showNotice(feed, id);
    },
  };
}
