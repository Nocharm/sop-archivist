// 남은 일 - 맨 위에는 수가 있는 종류마다 카드 하나(RemainingCards: 큰 수 · 짧은 이름 · 가는 곳, 카드 전체가 단추 - 사용자 요청 2026-12-11 "아이템별 카드식 알림을 가로로"),
// 그 아래 접어 둔 목록에는 문단 항목(미배정 · 일부 · 번호 튐 · 사유 없음)의 Tree 줄(ui/tree-row.tsx)과 0인 항목 ✓ 한 줄 · 알림(변경 추적 수락) ⓘ. 어느 것도 받기를 막지 않는다.
// 항목 · 수 · 묶음 · 주소는 서버가 보낸다(api-contract 6절) - 화면은 놓을 자리만 정한다. 모르는 항목 열쇠도 문구 열쇠 그대로 보인다.

import { Check, Info } from "lucide-react";

import { RemainingRows } from "@/components/export/remaining-rows";
import { Tooltip } from "@/components/ui/tooltip";
import { translateOrRaw } from "@/lib/admin-format";
import type { PickField } from "@/lib/api-assign";
import type { MissingTexts, UnresolvedItem } from "@/lib/api-export";
import { groupUnresolved } from "@/lib/export-model";
import { useI18n } from "@/lib/i18n";
import { openIconNames } from "@/lib/use-icon-names";
import { navigate } from "@/lib/nav-buffer";

/** 접은 목록에 펼칠 것이 있는가 - 문단 줄 · ✓ 줄 · 알림 중 하나라도(문단이 없는 항목은 카드가 맡는다) */
export function hasUnresolvedList(items: readonly UnresolvedItem[]): boolean {
  return items.some((item) => item.notice || item.count === 0 || item.paragraphs.length > 0);
}

/** 맨 위 머리 글 - "N left before the file is complete", 없으면 "Nothing left to check." */
export function RemainingHeadline({ remaining }: { remaining: number }) {
  const { t } = useI18n();
  return remaining === 0 ? (
    <b className="exp-top-head" data-testid="export-unresolved-none">
      {t("export.remaining.none")}
    </b>
  ) : (
    <b className="exp-top-head" data-testid="export-remaining-hint">
      {t("export.remaining.headline", { n: remaining })}
    </b>
  );
}

/** 표에서 바로 쓰는 항목 - 카드가 Assign으로 떠나지 않고 아래 표의 첫 빈 칸을 연다(사용자 결정 2026-12-29) */
const WRITE_FIELD: Readonly<Record<string, PickField>> = { changedNoSummary: "change_summary", changedNoJustification: "justification" };

/** 여기서 쓸 빈 칸이 남은 글인가 - 문서째 보낸 행만 남았으면 null(Assign으로 간다) */
function readWriteField(item: UnresolvedItem, missing: MissingTexts | null): PickField | null {
  const field = WRITE_FIELD[item.key];
  return field !== undefined && missing !== null && missing[field] > 0 ? field : null;
}

/** 카드를 누르면 할 일 - 이름 없는 아이콘은 이름 창(페이지가 아니라 창, 사용자 요청 2026-12-11), 나머지는 서버 주소(href). 할 일이 없으면 null */
function readCardAction(bundleId: number, item: UnresolvedItem): (() => void) | null {
  if (item.key === "unnamedIcons") return () => openIconNames(bundleId);
  const { href } = item;
  return href === null ? null : () => navigate(href);
}

interface RemainingCardsProps {
  bundleId: number;
  items: readonly UnresolvedItem[];
  /** 아래 표에서 바로 쓸 빈 칸 - 읽기만 하는 사람이면 null */
  missing: MissingTexts | null;
  onWrite: (field: PickField) => void;
}

/** 수가 있는 종류마다 카드 - 큰 수 · 짧은 이름(긴 이름은 툴팁) · 가는 곳. 할 일이 없으면 누를 수 없는 카드 */
export function RemainingCards({ bundleId, items, missing, onWrite }: RemainingCardsProps) {
  const { t } = useI18n();
  const counted = items.filter((item) => !item.notice && item.count > 0);
  if (counted.length === 0) return null;
  return (
    <ul className="exp-cards" data-testid="export-cards">
      {counted.map((item) => {
        const field = readWriteField(item, missing);
        const action = field === null ? readCardAction(bundleId, item) : () => onWrite(field);
        const body = (
          <>
            <b className="exp-card-n">{item.count}</b>
            <span className="exp-card-text">
              <span className="exp-card-name">{translateOrRaw(t, `export.kind.${item.key}`, t(`export.unresolved.${item.key}`))}</span>
              {action !== null && <span className="exp-card-go">{field !== null ? t("export.card.writeHere") : translateOrRaw(t, `export.card.${item.key}`, t("export.card.go"))}</span>}
            </span>
          </>
        );
        const common = { className: "exp-card", "data-testid": `export-remaining-kind-${item.key}`, "data-count": item.count };
        return (
          <li key={item.key}>
            <Tooltip label={t(`export.unresolved.${item.key}`)}>
              {action === null ? (
                <span {...common} tabIndex={0}>
                  {body}
                </span>
              ) : (
                <button type="button" {...common} onClick={action}>
                  {body}
                </button>
              )}
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}

export function UnresolvedList({ bundleId, items, remaining }: { bundleId: number; items: readonly UnresolvedItem[]; remaining: number }) {
  const { t } = useI18n();
  const { done, notices } = groupUnresolved(items);
  const label = (item: UnresolvedItem) => `${t(`export.unresolved.${item.key}`)} · ${item.count}`;
  return (
    <div className="grid gap-1" data-testid="export-unresolved">
      {remaining > 0 && <RemainingRows bundleId={bundleId} items={items} />}
      {(done.length > 0 || notices.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-ink-2">
          {done.length > 0 && (
            <span className="inline-flex items-center gap-1" data-testid="export-unresolved-done">
              <Check size={13} strokeWidth={2} className="text-accent" aria-hidden />
              {done.map(label).join(" · ")}
            </span>
          )}
          {notices.map((item) => (
            <span key={item.key} className="inline-flex items-center gap-1" data-testid={`export-unresolved-${item.key}`} data-count={item.count}>
              <Info size={13} strokeWidth={1.75} aria-hidden />
              {label(item)}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
