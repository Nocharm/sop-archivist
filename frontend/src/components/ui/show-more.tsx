// 고칠 때 읽어야 하는 긴 글(실패 메모 · 문구 · 원문 줄) - N줄까지만 보이고, 실제로 잘렸을 때만 "Show more"로 펼친다(극단 자료 점검 2026-12-12).
// 정보성 글은 ClampText(툴팁)를 쓴다 - 읽어야 하는 글을 호버에만 두면 고르거나 옮겨 적을 수 없다.
"use client";

import { useCallback, useState, type CSSProperties, type ReactNode, type SyntheticEvent } from "react";

import { useI18n } from "@/lib/i18n";

/** 이 길이(글자)보다 짧은 글은 6줄을 넘지 않는다(1080 폭 Tree 줄 약 45자/줄) - 긴 목록의 줄마다 ResizeObserver를 달지 않게 이보다 길 때만 감싼다 */
export const LONG_TEXT_CHARS = 240;

interface ShowMoreProps {
  /** 접었을 때 보이는 줄 수 */
  lines: number;
  /** 펼쳤을 때 최대 높이(px) - 넘으면 상자 안에서 굴린다. 없으면 다 펼친다 */
  openMaxHeight?: number;
  children: ReactNode;
  className?: string;
  testId?: string;
}

const DOUBLE_CLICK_MS = 600; // 운영체제 두 번 누르기 간격(기본 500ms 안팎)보다 조금 길게

/** 펴고 접으면 단추가 제자리를 떠나 두 번 누르기의 둘째 누름이 다른 줄에 떨어진다 - 그 두 번 누르기는 어느 줄의 Preview 열기로도 보내지 않는다(창 capture에서 막아 React 뿌리까지 가지 않는다) */
function swallowNextDoubleClick(toggledAt: number) {
  // 다음 두 번 누르기 한 번만 듣고 떨어진다 - 한참 뒤의 두 번 누르기는 그대로 보낸다
  const swallow = (event: MouseEvent) => {
    if (event.timeStamp - toggledAt < DOUBLE_CLICK_MS) event.stopPropagation();
  };
  window.addEventListener("dblclick", swallow, { capture: true, once: true });
}

// 줄 · 표 행이 누르기 · 두 번 누르기(Preview) · 끌기를 듣는 자리에 놓여도 단추만 반응한다.
// 글쇠는 막지 않는다 - React의 stopPropagation은 창의 글쇠 처리(use-key-handler)까지 막아, 마우스로 누른 뒤 포커스가 남은 단추가 배정 글쇠를 먹었다.
// 마우스 포커스의 Enter · Space는 배정 화면이 포커스를 떼고 제 것으로 쓰고, Tab으로 간 단추의 Enter · Space는 단추를 편다(assign-keys hasKeyboardFocus)
const stopRowEvent = (event: SyntheticEvent) => event.stopPropagation();

export function ShowMore({ lines, openMaxHeight, children, className = "", testId }: ShowMoreProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);

  // 폭(창 크기 · 열 폭)이나 글이 바뀌면 다시 잰다. 펼친 동안은 재지 않는다 - 다 보이니 잘림이 사라져 단추가 없어진다.
  // 잘림은 상태가 아니라 겉 상자의 data-clipped로 바로 단다(단추는 CSS가 보인다) - 상태로 두면 단추가 한 번 더 그린 뒤에 붙어,
  // 그 사이 굴린 자리(바닥 시트가 커서 행으로 굴림)가 위 행들이 단추만큼 자라며 밀렸다(2026-12-13)
  const measureRef = useCallback((element: HTMLDivElement | null) => {
    if (element === null) return;
    const check = () => {
      if (!element.hasAttribute("data-open")) element.parentElement?.toggleAttribute("data-clipped", element.scrollHeight > element.clientHeight + 1);
    };
    check();
    // 시험의 jsdom에는 ResizeObserver가 없다(브라우저는 모두 있다) - 그때는 글이 바뀔 때만 다시 잰다
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    resize?.observe(element);
    const mutation = new MutationObserver(check);
    mutation.observe(element, { childList: true, subtree: true, characterData: true });
    return () => {
      resize?.disconnect();
      mutation.disconnect();
    };
  }, []);

  const style = { "--sm-lines": lines, "--sm-open-max": openMaxHeight === undefined ? undefined : `${openMaxHeight}px` } as CSSProperties;
  return (
    <div className={`show-more ${className}`} data-testid={testId}>
      <div ref={measureRef} className="show-more-body" style={style} data-open={isOpen ? "" : undefined} data-scroll={isOpen && openMaxHeight !== undefined ? "" : undefined}>
        {children}
      </div>
      <button
        type="button"
        className="show-more-btn"
        aria-expanded={isOpen}
        data-testid={testId === undefined ? undefined : `${testId}-toggle`}
        onPointerDown={stopRowEvent}
        onMouseDown={stopRowEvent}
        onDoubleClick={stopRowEvent}
        onClick={(event) => {
          event.stopPropagation();
          swallowNextDoubleClick(event.timeStamp);
          setIsOpen((prev) => !prev);
        }}
      >
        {isOpen ? t("common.showLess") : t("common.showMore")}
      </button>
    </div>
  );
}
