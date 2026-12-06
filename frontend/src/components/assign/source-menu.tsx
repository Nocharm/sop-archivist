// As-is 줄 · 묶음 · 문서의 메뉴(오른쪽 클릭 또는 줄 끝 ⋯) - 그 대상을 오른쪽에서 고른 섹션으로 보내거나 Mark Deleted · N/A · Unassign(판단 단추와 같은 말 · 아이콘).
// As-is 손질 도구(나누기 · 붙이기 · 언어 · 잡음 · 표 읽기 · 묶음 열쇠)는 그 모듈이 extra 자리에 항목을 더한다.
"use client";

import { Ban, CornerDownRight, Plus, Trash2, Unlink } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Menu } from "@/components/ui/menu";
import type { SourceRef } from "@/lib/api-assign";
import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";

export type SourceAction = "assign" | "also" | "deleted" | "na" | "clear";

interface SourceMenuProps {
  /** 메뉴를 연 단추(줄 끝 ⋯) - 닫히면 포커스가 돌아간다 */
  anchor: HTMLElement;
  source: SourceRef;
  /** 오른쪽 나무에서 고른 섹션이 있다 - 없으면 보내기 항목은 꺼져 있다 */
  hasNode: boolean;
  onAction: (source: SourceRef, action: SourceAction) => void;
  onClose: () => void;
  /** 다른 모듈이 더하는 항목(As-is 손질 도구) - `.menu-item` 단추들 */
  extra?: ReactNode;
}

export function SourceMenu({ anchor, source, hasNode, onAction, onClose, extra }: SourceMenuProps) {
  const { t } = useI18n();
  // Menu는 ref를 받는다 - 이미 붙어 있는 단추를 한 번 감싼다
  const [anchorRef] = useState(() => ({ current: anchor }));
  const testId = `assign-menu-${source.kind}-${source.id}`;
  const run = (action: SourceAction) => {
    onClose();
    onAction(source, action);
  };
  // 문서 줄은 글쇠의 대상이 아니다(글쇠는 고른 묶음 · 줄에 듣는다) - 글쇠 표시는 묶음 · 줄 메뉴에만
  const showKeys = source.kind !== "document";
  return (
    <Menu anchorRef={anchorRef} onClose={onClose} testId={testId} align="end" label={t(`assign.menu.${source.kind}`)}>
      <div className="menu-label">{t(`assign.menu.${source.kind}`)}</div>
      <button type="button" role="menuitem" className="menu-item" disabled={!hasNode} data-testid={`${testId}-assign`} onClick={() => run("assign")}>
        <CornerDownRight size={14} strokeWidth={1.5} aria-hidden />
        <span className="flex-1">{t("assign.menu.assign")}</span>
        {showKeys && <kbd>{formatAssignKey("assign")}</kbd>}
      </button>
      <button type="button" role="menuitem" className="menu-item" disabled={!hasNode} data-testid={`${testId}-also`} onClick={() => run("also")}>
        <Plus size={14} strokeWidth={1.5} aria-hidden />
        <span className="flex-1">{t("assign.menu.also")}</span>
        {showKeys && <kbd>{formatAssignKey("also")}</kbd>}
      </button>
      <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-deleted`} onClick={() => run("deleted")}>
        <Trash2 size={14} strokeWidth={1.5} aria-hidden />
        <span className="flex-1">{t("assign.markDeleted")}</span>
        {showKeys && <kbd>{formatAssignKey("deleted")}</kbd>}
      </button>
      <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-na`} onClick={() => run("na")}>
        <Ban size={14} strokeWidth={1.5} aria-hidden />
        <span className="flex-1">{t("assign.na")}</span>
        {showKeys && <kbd>{formatAssignKey("na")}</kbd>}
      </button>
      <div className="menu-sep" role="separator" />
      <button type="button" role="menuitem" className="menu-item" data-testid={`${testId}-clear`} onClick={() => run("clear")}>
        <Unlink size={14} strokeWidth={1.5} aria-hidden />
        <span className="flex-1">{t("assign.clear")}</span>
      </button>
      {extra}
    </Menu>
  );
}
