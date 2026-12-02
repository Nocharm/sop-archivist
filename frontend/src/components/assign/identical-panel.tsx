// 같은 글 모아 확정 판(F6-R4, 사용자 결정 D8 ③) - 오른쪽 칸(인스펙터) 자리에 뜬다: 머리(건수) · 문서마다 묶은 줄 목록 · 아래 확정 단추(결정 단추 자리).
// 줄마다 체크(문장 줄은 켜짐, 표 칸 줄은 꺼짐 - D5)와 그 자리 미리보기가 붙고, 줄을 누르면 양쪽 용지가 그 자리로 간다. 용지는 가리지 않는다.
// 무엇을 켰는지 · 저장은 use-assign-page가 쥔다(lib/match-model) - 이 부품은 받은 것을 그리기만 한다. 비모달이라 role="dialog"를 쓰지 않는다.
"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";

import { PlacePreview } from "@/components/assign/place-preview";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip } from "@/components/ui/tooltip";
import type { IdenticalShape } from "@/lib/api-sop";
import { formatAssignKey } from "@/lib/assign-keymap";
import { useI18n } from "@/lib/i18n";
import type { IdenticalCounts, IdenticalGroupView } from "@/lib/match-model";

interface IdenticalPanelProps {
  groups: readonly IdenticalGroupView[];
  counts: IdenticalCounts;
  canEdit: boolean;
  busy: boolean;
  /** 마지막에 누른 줄 - 왼쪽 띠로 알린다 */
  currentKey: string | null;
  headEnd: ReactNode;
  onToggleLine: (rowKey: string) => void;
  onToggleGroup: (groupKey: string) => void;
  onShow: (rowKey: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

const SHAPE_KEYS: Record<Exclude<IdenticalShape, "one_to_one">, string> = { one_to_many: "assign.identical.oneToMany", many_to_one: "assign.identical.manyToOne" };

export function IdenticalPanel({ groups, counts, canEdit, busy, currentKey, headEnd, onToggleLine, onToggleGroup, onShow, onConfirm, onClose }: IdenticalPanelProps) {
  const { t } = useI18n();
  const closeLabel = t("assign.identical.close", { key: formatAssignKey("escape") });
  return (
    <div
      className="assign-side-body"
      data-testid="assign-identical-panel"
      // 체크 네모에 포커스가 있으면 화면 단축키가 입력 칸으로 보아 받지 않는다 - 판의 Enter(확정) · Esc(닫기)를 여기서 받는다
      onKeyDown={(event) => {
        if (!(event.target instanceof HTMLInputElement) || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        if (event.key === "Escape") onClose();
        else if (canEdit && !busy && counts.on > 0) onConfirm();
      }}
    >
      <div className="assign-side-head">
        <div className="flex items-center gap-2">
          <b className="min-w-0 flex-1 text-sm font-semibold" data-testid="assign-identical-title">{t("assign.identical.title", { n: counts.total, on: counts.on })}</b>
          <span className="flex flex-none gap-0.5">
            <Tooltip label={closeLabel} align="end">
              <button type="button" className="btn ghost icon h-6 w-6" aria-label={closeLabel} data-testid="assign-identical-close" onClick={onClose}>
                <X size={13} strokeWidth={1.6} aria-hidden />
              </button>
            </Tooltip>
            {headEnd}
          </span>
        </div>
        <span className="text-xs text-ink-3">{t("assign.identical.rule")}</span>
        <span className="idn-counts" data-testid="assign-identical-counts">
          <span>{t("assign.identical.oneToOne")} <b>{counts.oneToOne}</b></span>
          <span>{t("assign.identical.oneToMany")} <b>{counts.oneToMany}</b></span>
          <span>{t("assign.identical.manyToOne")} <b>{counts.manyToOne}</b></span>
        </span>
      </div>
      <div className="assign-pick" data-testid="assign-identical-list">
        {groups.length === 0 && <p className="px-[var(--pad)] py-3 text-[13px] text-ink-3" data-testid="assign-identical-none">{t("assign.identical.none")}</p>}
        {groups.map((group) => {
          // 묶음 머리의 체크는 켤 수 있는 줄만 본다 - 잠긴 줄(지금 확정할 수 없는 줄)은 켜지지 않는다
          const open = group.lines.filter((line) => line.blockKey === null).length;
          const on = group.lines.filter((line) => line.isOn).length;
          return (
            <section key={group.key} aria-label={group.label}>
              <div className="idn-group">
                <Checkbox
                  checked={open > 0 && on === open}
                  indeterminate={on > 0 && on < open}
                  disabled={!canEdit || open === 0}
                  onChange={() => onToggleGroup(group.key)}
                  testId={`assign-identical-group-${group.key}`}
                  label={
                    <>
                      <b className="font-mono">{group.label}</b> <span className="text-ink-3">· {t("assign.identical.groupCount", { n: group.lines.length })}</span>
                    </>
                  }
                />
              </div>
              {group.lines.map((line) => (
                <div key={line.rowKey} className="idn-line" data-on={line.isOn ? "" : undefined} data-current={line.rowKey === currentKey ? "" : undefined} data-testid={`assign-identical-line-${line.rowKey}`}>
                  <Checkbox checked={line.isOn} disabled={!canEdit || line.blockKey !== null} onChange={() => onToggleLine(line.rowKey)} testId={`assign-identical-check-${line.rowKey}`} ariaLabel={t("assign.identical.check", { text: line.oldText })} />
                  {/* 줄을 누르면 양쪽 용지가 그 자리로 간다 - 체크는 왼쪽 네모만 바꾼다 */}
                  <button type="button" className="idn-body" data-testid={`assign-identical-show-${line.rowKey}`} onClick={() => onShow(line.rowKey)}>
                    <span className="idn-old" lang={line.lang === "neutral" ? undefined : line.lang}>{line.oldText}</span>
                    <span className="idn-to">
                      <span aria-hidden>→</span>
                      {line.places.map((place, index) => (
                        <span key={index} className="idn-place">{place}</span>
                      ))}
                      {line.shape !== "one_to_one" && <span className="idn-chip">{t(SHAPE_KEYS[line.shape])}</span>}
                      {line.hasCell && <span className="idn-chip">{t("assign.identical.cell")}</span>}
                      {line.isLoose && <span className="idn-chip" data-testid={`assign-identical-loose-${line.rowKey}`}>{t("assign.identical.loose")}</span>}
                      {line.mate !== null && <span className="idn-chip">{t("assign.identical.mate", { lang: line.mate })}</span>}
                    </span>
                    {line.blockKey !== null && <span className="idn-why" data-testid={`assign-identical-blocked-${line.rowKey}`}>{t(line.blockKey)}</span>}
                    {/* 갈 곳마다 하나 - 1:다는 그 New 글을 모두 보인다(자리 이름으로 가른다) */}
                    {line.previews.map((item, index) => (
                      <PlacePreview key={index} preview={item.preview} label={line.previews.length > 1 ? item.place : undefined} testId={`assign-identical-preview-${line.rowKey}${index === 0 ? "" : `-${index}`}`} />
                    ))}
                  </button>
                </div>
              ))}
            </section>
          );
        })}
      </div>
      <div className="assign-decide idn-foot">
        <span className="text-xs text-ink-3">{t("assign.identical.footNote")}</span>
        <button type="button" className="btn pri assign-confirm" data-testid="assign-identical-confirm" disabled={!canEdit || busy || counts.on === 0} onClick={onConfirm}>
          <span className="min-w-0 truncate">{t("assign.identical.confirm", { n: counts.on })}</span>
          <kbd>{formatAssignKey("confirm")}</kbd>
        </button>
      </div>
    </div>
  );
}
