// 사람이 정하는 글 한 칸(Change summary · Justification)을 읽는 모양으로 보인다 - 이름 줄과 글, 오른쪽에 Pick list · Edit 단추(아이콘 + 이름 + 글쇠).
// 칸 안에서 바로 치지 않는다 - 입력 칸이 글쇠(J · K · 1~9)를 먹고 카드를 길게 하던 것을 걷었다(사용자 결정 2026-12-11). 고르기는 단추 아래 플라이아웃, 쓰기는 창이다.
// 단추는 칸에 올리거나 초점이 가면 보이고, 비어 있으면 늘 보인다. 보낸 곳 카드(sent-card.tsx)와 다음에 실을 사유(justification-box.tsx)가 함께 쓴다.
"use client";

import { ListChecks, PenLine } from "lucide-react";
import type { ReactNode } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import type { PickField, TextSegment } from "@/lib/api-assign";
import { formatShortKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";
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
  testId: string;
}

export function TextBlock({ card, field, label, children, emptyText, badge, note, canWrite, hasKeys, panel, onPick, onEdit, testId }: TextBlockProps) {
  const { t } = useI18n();
  const [pickKey, editKey] = FIELD_KEYS[field];
  const isOpen = panel !== null && panel.card === card && panel.kind === field;
  const isEmpty = children === null;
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
        {canWrite && (
          <span className="asg-tf-acts">
            {/* 좁은 카드에서 글이 든 칸은 이름을 접고 아이콘 + 글쇠만(.asg-tf) - 접혔을 때만 이름이 툴팁으로 뜬다 */}
            <Tooltip label={t("assign.card.pickList")} whenClipped>
              <button type="button" className="btn asg-mini" aria-label={t("assign.card.pickList")} aria-expanded={isOpen} aria-haspopup="dialog" data-fly={getFlyAnchor(card, field)} data-testid={`${testId}-pick`} onClick={onPick}>
                <ListChecks size={13} strokeWidth={1.75} aria-hidden />
                <span data-clip>{t("assign.card.pickList")}</span>
                {hasKeys && <kbd>{formatShortKey(pickKey)}</kbd>}
              </button>
            </Tooltip>
            <Tooltip label={t("assign.card.edit")} whenClipped>
              <button type="button" className="btn asg-mini" aria-label={t("assign.card.edit")} data-testid={`${testId}-edit`} onClick={onEdit}>
                <PenLine size={13} strokeWidth={1.75} aria-hidden />
                <span data-clip>{t("assign.card.edit")}</span>
                {hasKeys && <kbd>{formatShortKey(editKey)}</kbd>}
              </button>
            </Tooltip>
          </span>
        )}
      </div>
      {!isEmpty && (
        <div className="asg-tf-v" data-testid={`${testId}-text`}>
          {children}
        </div>
      )}
      {note}
    </div>
  );
}
