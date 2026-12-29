// 사람이 정하는 글 한 칸(Change summary · Justification)을 읽는 모양으로 보인다 - 이름과 글, 그 위에 단추 셋(text-tools.tsx - 결과 표의 칸과 같다).
// 칸 안에서 바로 치지 않는다 - 입력 칸이 글쇠(J · K · 1~9)를 먹고 카드를 길게 하던 것을 걷었다(사용자 결정 2026-12-11). 고르기는 단추 아래 플라이아웃, 쓰기는 창이다.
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
  /** 비었으면 null - 한 줄과 늘 보이는 단추만 */
  children: ReactNode | null;
  emptyText: string;
  /** 이름 옆 작은 표시(AI 등) */
  badge?: ReactNode;
  /** 글 아래 한 줄(⚠ 등) */
  note?: ReactNode;
  canWrite: boolean;
  /** 글쇠가 이 칸의 것이다 - 단추에 글쇠를 적는다 */
  hasKeys: boolean;
  /** 열린 플라이아웃 */
  panel: CardPanel | null;
  onPick: () => void;
  onEdit: () => void;
  /** 견줄 As-is가 있는 카드만 - 읽기만 하는 사람에게도 보인다 */
  onCompare?: () => void;
  testId: string;
  compareTestId?: string;
}

export function TextBlock({ card, field, label, children, emptyText, badge, note, canWrite, hasKeys, panel, onPick, onEdit, onCompare, testId, compareTestId }: TextBlockProps) {
  const [pickKey, editKey] = FIELD_KEYS[field];
  const isOpen = panel !== null && panel.card === card && panel.kind === field;
  const isEmpty = children === null;
  const tools: TextTool[] = [...(canWrite ? (["list", "write"] as const) : []), ...(onCompare === undefined ? [] : (["compare"] as const))];
  const runs = { list: onPick, write: onEdit, compare: onCompare ?? onEdit };
  return (
    <div className="asg-tf" role="group" aria-label={label} data-empty={isEmpty ? "" : undefined} data-open={isOpen ? "" : undefined} data-testid={testId}>
      <div className="asg-tf-h">
        <span className="asg-tf-name">{label}</span>
        {badge}
        {isEmpty && (
          <span className="asg-tf-none" data-testid={`${testId}-empty`}>
            {emptyText}
          </span>
        )}
      </div>
      {!isEmpty && (
        <div className="asg-tf-v" data-testid={`${testId}-text`}>
          {children}
        </div>
      )}
      {tools.length > 0 && (
        <TextTools
          field={label}
          isEmpty={isEmpty}
          tools={tools}
          keys={hasKeys ? { list: formatShortKey(pickKey), write: formatShortKey(editKey), ...(field === "change_summary" ? { compare: formatShortKey("compare") } : {}) } : {}}
          testIds={{ list: `${testId}-pick`, write: `${testId}-edit`, compare: compareTestId ?? `${testId}-compare` }}
          anchors={{ list: getFlyAnchor(card, field), ...(field === "change_summary" ? { compare: getFlyAnchor(card, "compare") } : {}) }}
          isListOpen={isOpen}
          onTool={(tool) => runs[tool]()}
        />
      )}
      {note}
    </div>
  );
}
