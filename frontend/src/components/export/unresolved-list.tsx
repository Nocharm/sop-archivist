// 남은 일 - 묶음 단위 항목(미배정 · 일부 · 번호 튐 · 사유 없음)은 Tree 줄(ui/tree-row.tsx)로 묶음마다 한 줄, 문서 · 아이콘 같은 나머지 항목은 수와 Go 한 줄,
// 0인 항목은 한 줄에 ✓로 접고, 알림(변경 추적 수락)은 ⓘ로. 어느 것도 받기를 막지 않는다. 남은 수와 종류별 수 칩(RemainingSummary)은 맨 위 한 줄에, 이 목록은 그 아래 접혀 있다(Q7).
// 항목 · 수 · 묶음 · 주소는 서버가 보낸다(api-contract 6절) - 화면은 놓을 자리만 정한다. 모르는 항목 열쇠도 문구 열쇠 그대로 보인다.

import { Check, Info } from "lucide-react";

import { RemainingRows } from "@/components/export/remaining-rows";
import { Tooltip } from "@/components/ui/tooltip";
import { translateOrRaw } from "@/lib/admin-format";
import type { UnresolvedItem } from "@/lib/api-export";
import { groupUnresolved } from "@/lib/export-model";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";

/** 접은 목록에 펼칠 것이 있는가 - 남은 일 · ✓ 줄 · 알림 중 하나라도 */
export function hasUnresolvedList(items: readonly UnresolvedItem[], remaining: number): boolean {
  return remaining > 0 || items.length > 0;
}

/** 맨 위 한 줄의 앞 - "N left before the file is complete"와 수가 있는 종류마다 짧은 이름 + 수 칩(긴 이름은 펼친 목록과 툴팁에) */
export function RemainingSummary({ items, remaining }: { items: readonly UnresolvedItem[]; remaining: number }) {
  const { t } = useI18n();
  if (remaining === 0) {
    return (
      <b className="exp-top-head" data-testid="export-unresolved-none">
        {t("export.remaining.none")}
      </b>
    );
  }
  const counted = items.filter((item) => !item.notice && item.count > 0);
  return (
    <>
      <b className="exp-top-head" data-testid="export-remaining-hint">
        {t("export.remaining.headline", { n: remaining })}
      </b>
      <span className="exp-kinds">
        {counted.map((item) => (
          <Tooltip key={item.key} label={t(`export.unresolved.${item.key}`)}>
            <span className="exp-kind" tabIndex={0} data-testid={`export-remaining-kind-${item.key}`} data-count={item.count}>
              {translateOrRaw(t, `export.kind.${item.key}`, t(`export.unresolved.${item.key}`))} <b>{item.count}</b>
            </span>
          </Tooltip>
        ))}
      </span>
    </>
  );
}

export function UnresolvedList({ bundleId, items, remaining }: { bundleId: number; items: readonly UnresolvedItem[]; remaining: number }) {
  const { t } = useI18n();
  const { open, done, notices } = groupUnresolved(items);
  const label = (item: UnresolvedItem) => `${t(`export.unresolved.${item.key}`)} · ${item.count}`;
  const hasGroupRows = items.some((item) => !item.notice && item.paragraphs.length > 0);
  return (
    <div className="grid gap-1" data-testid="export-unresolved">
      {remaining > 0 && <RemainingRows bundleId={bundleId} items={items} />}
      {open.length > 0 && (
        <ul className={`grid divide-y divide-line border-line ${hasGroupRows ? "border-t" : "rounded-md border"} bg-surface`}>
          {open.map((item) => (
            <li key={item.key} className="flex items-center gap-3 px-3 py-1.5 text-[13px]" data-testid={`export-unresolved-${item.key}`} data-count={item.count}>
              <span className="min-w-0 flex-1">{label(item)}</span>
              {item.href !== null && (
                <button type="button" className="btn h-[26px] px-3 text-xs" data-testid={`export-unresolved-${item.key}-go`} onClick={() => navigate(item.href ?? "")}>
                  {t("export.go")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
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
