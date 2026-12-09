// 줄 숨기기 · 보이기 메뉴 항목 하나 - As-is 손질(asis-edit-tools)과 To-be 구조 고침(tobe-edit-tools)이 같은 말 · 같은 아이콘 · 같은 꺼짐 모양으로 쓴다
// (사용자 결정 2026-12-10 "두 고침 도구는 같아야 한다", 원칙 4 - 언어는 숨김/보임만, 언어 꼬리표 없음). 속은 둘 다 op lang: 보이기는 출력 언어로, 숨기기는 다른 언어로.
// 켜지는지는 두 쪽 다 서버 can_hide(line_hide.can_hide_lines 하나 - As-is /asis 줄 · To-be /lines 줄)를 모델이 읽어 넘긴다(asis-edit-model · tobe-edit-model readVisibilityItem) - 여기는 그리기만.
"use client";

import { Eye, EyeClosed } from "lucide-react";

import type { TFunc } from "@/lib/api-errors";

interface LineVisibilityItemProps {
  /** 항목 testid 앞머리 - 숨은 줄은 `<앞머리>-show`, 보이는 줄은 `<앞머리>-hide` */
  testId: string;
  /** 숨은 줄이면 Show line, 아니면 Hide line */
  isHidden: boolean;
  /** 숨기기가 꺼진 까닭(번역된 글) - 없으면 켜짐. 꺼진 항목은 aria-disabled(포커스를 받아 까닭 툴팁을 보인다 - 감싼 메뉴의 useDelegatedTip) */
  hideOff?: string;
  t: TFunc;
  onShow: () => void;
  onHide: () => void;
}

export function LineVisibilityItem({ testId, isHidden, hideOff, t, onShow, onHide }: LineVisibilityItemProps) {
  if (isHidden) {
    return (
      <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-show`} onClick={onShow}>
        <Eye size={14} strokeWidth={1.5} aria-hidden />
        <span className="flex-1">{t("assign.edit.showLine")}</span>
      </button>
    );
  }
  const label = t("assign.edit.hideLine");
  return (
    <button
      type="button"
      role="menuitem"
      className="menu-item"
      aria-disabled={hideOff === undefined ? undefined : "true"}
      aria-label={hideOff === undefined ? undefined : `${label} - ${hideOff}`}
      data-tip={hideOff}
      data-tip-side="right"
      data-testid={`${testId}-hide`}
      onClick={hideOff === undefined ? onHide : undefined}
    >
      <EyeClosed size={14} strokeWidth={1.5} aria-hidden />
      <span className="flex-1">{label}</span>
    </button>
  );
}
