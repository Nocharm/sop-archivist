// 남은 일 목록 - 수가 있는 항목은 줄마다 수와 Go, 0인 항목은 한 줄에 ✓로 접고, 알림(변경 추적 수락)은 ⓘ로. 어느 것도 받기를 막지 않는다.
// 항목 · 수 · 주소는 서버가 보낸다(api-contract 6절) - 모르는 항목 열쇠도 문구 열쇠 그대로 보인다.

import { Check, Info } from "lucide-react";

import type { UnresolvedItem } from "@/lib/api-export";
import { groupUnresolved } from "@/lib/export-model";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/nav-buffer";

export function UnresolvedList({ items }: { items: readonly UnresolvedItem[] }) {
  const { t } = useI18n();
  const { open, done, notices } = groupUnresolved(items);
  const label = (item: UnresolvedItem) => `${t(`export.unresolved.${item.key}`)} · ${item.count}`;
  return (
    <div className="grid gap-1" data-testid="export-unresolved">
      {open.length === 0 && (
        <p className="py-1 text-[13px] text-ink-2" data-testid="export-unresolved-none">
          {t("export.remaining.none")}
        </p>
      )}
      {open.length > 0 && (
        <ul className="grid divide-y divide-line rounded-md border border-line bg-surface">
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
