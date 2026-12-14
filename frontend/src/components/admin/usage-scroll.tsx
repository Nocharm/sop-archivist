// 관리 > Usage 판 안의 굴리는 칸 - 스크롤 막대는 숨기고(휠 · 터치 · 키보드로 굴린다) 아래에 더 있으면 끝이 옅어진다(admin.css .adm-usage-scroll).
"use client";

import type { ReactNode } from "react";

interface UsageScrollProps {
  /** 화면 읽기 프로그램 · 키보드 초점의 이름 */
  label: string;
  testId: string;
  /** 거름을 바꿔 다시 받는 중 - 지난 내용을 흐리게 둔다 */
  isStale?: boolean;
  children: ReactNode;
}

export function UsageScroll({ label, testId, isStale = false, children }: UsageScrollProps) {
  // 막대를 숨기므로 초점을 받아 화살표 · Page 글쇠로도 굴리게 한다
  return (
    <div className="adm-usage-scroll" tabIndex={0} role="region" aria-label={label} data-testid={testId} data-stale={isStale ? "" : undefined}>
      {children}
    </div>
  );
}
