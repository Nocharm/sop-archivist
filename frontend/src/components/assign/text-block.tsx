// 사람이 정하는 글 한 칸(Change summary · Justification)을 결과 표의 칸처럼 보인다(사용자 결정 2026-12-30) - 이름 띠와 글, 써야 하는 빈 칸의 주황 점, 올리면 오른쪽 위에 단추(text-tools.tsx).
// 칸 안에서 바로 치지 않는다 - 입력 칸이 글쇠(J · K · 1~9)를 먹고 카드를 길게 하던 것을 걷었다(사용자 결정 2026-12-11). 고르기는 단추 아래 플라이아웃, 쓰기는 창이고 두 번 누르기도 창을 연다.
// 보낸 곳 카드(sent-card.tsx)와 다음에 실을 사유(justification-box.tsx)가 함께 쓴다.
"use client";

import type { ReactNode } from "react";

import { TextTools, type TextTool } from "@/components/assign/text-tools";
import type { PickField, TextSegment } from "@/lib/api-assign";
import { formatShortKey } from "@/lib/assign-keys";
import { getFlyAnchor, type CardPanel, type CardRef } from "@/lib/row-card-model";

/** 서버가 계산한 조각을 Excel 칸과 같은 색으로 - 빠진 글 빨강 취소선, 더한 글 초록 */
export function Segments({ segments }: { segments: readonly TextSegment[] }) {
  return segments.map((segment, at) => (
    <span key={at} className="sv-seg" data-kind={segment.kind}>
      {segment.text}
    </span>
  ));
}

const FIELD_KEYS = { change_summary: ["pick_summary", "edit_summary"], justification: ["pick_justification", "edit_justification"] } as const;

interface TextBlockProps {
  card: CardRef;
  field: PickField;
  label: string;
  /** 비었으면 null */
  children: ReactNode | null;
  emptyText: string;
  /** 써야 하는데 비었다(서버 판정) - 결과 표와 같은 주황 점 */
  isMissing?: boolean;
  /** 이름 옆 작은 표시(AI 등) */
  badge?: ReactNode;
  /** 글 아래 한 줄(⚠ 등) */
  note?: ReactNode;
  canWrite: boolean;
  /** 글쇠가 이 칸의 것이다 - 단추의 툴팁에 글쇠를 적는다 */
  hasKeys: boolean;
  /** 열린 플라이아웃 */
  panel: CardPanel | null;
  onPick: () => void;
  onEdit: () => void;
  /** 읽기만 하는 사람의 비교 창 - 견줄 As-is가 있는 카드만. 쓰는 사람에게는 쓰기 창이 곧 비교다 */
  onCompare?: () => void;
  testId: string;
  compareTestId?: string;
}

export function TextBlock({ card, field, label, children, emptyText, isMissing = false, badge, note, canWrite, hasKeys, panel, onPick, onEdit, onCompare, testId, compareTestId }: TextBlockProps) {
  const [pickKey, editKey] = FIELD_KEYS[field];
  const isOpen = panel !== null && panel.card === card && panel.kind === field;
  const isEmpty = children === null;
  const tools: TextTool[] = canWrite ? ["list", "write"] : onCompare === undefined ? [] : ["compare"];
  const runs = { list: onPick, write: onEdit, compare: onCompare ?? onEdit };
  const openWindow = canWrite ? onEdit : onCompare;
  return (
    <div
      className="asg-tf"
      role="group"
      aria-label={label}
      data-open={isOpen ? "" : undefined}
      data-testid={testId}
      onDoubleClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button") === null) openWindow?.();
      }}
    >
      <div className="asg-tf-h">
        <span className="asg-tf-name">{label}</span>
        {badge}
      </div>
      <div className="asg-tf-v" data-testid={isEmpty ? `${testId}-empty` : `${testId}-text`} data-none={isEmpty ? "" : undefined}>
        {isEmpty && isMissing && <i className="sv-todo" aria-hidden />}
        {isEmpty ? emptyText : children}
      </div>
      {note}
      {tools.length > 0 && (
        <TextTools
          field={label}
          tools={tools}
          keys={hasKeys ? { list: formatShortKey(pickKey), write: formatShortKey(editKey), compare: formatShortKey("compare") } : {}}
          testIds={{ list: `${testId}-pick`, write: `${testId}-edit`, compare: compareTestId ?? `${testId}-compare` }}
          anchors={{ list: getFlyAnchor(card, field) }}
          isListOpen={isOpen}
          onTool={(tool) => runs[tool]()}
        />
      )}
    </div>
  );
}
