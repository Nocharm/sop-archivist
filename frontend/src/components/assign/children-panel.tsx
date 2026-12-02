// 하위 따라 잇기 판(F18, 사용자 결정 D8 ③) - 오른쪽 칸(인스펙터) 자리에 뜬다: 머리(이은 두 줄 · 두 수) · 하위 줄 목록 · 아래 [n줄 잇기](결정 단추 자리). 같은 글 판과 한 자리라 하나만 열린다.
// 줄마다 근거 칩(번호 · 같은 글 · 비슷 · 차례)과 체크가 붙고 이미 이은 줄은 회색으로 잠긴다. Old 글을 누르면 양쪽 용지가 그 자리로, New 글을 누르면 그 줄의 짝을 바꿀 자리가 펼쳐진다. 용지는 가리지 않는다.
// New 제목이 이을 대상이 아닌 문서는 절 목록에서 고른다(F18-R2). 무엇을 켰는지 · 저장은 use-assign-page가 쥔다(lib/children-plan-model) - 이 부품은 받은 것을 그리기만 한다. 비모달이라 role="dialog"를 쓰지 않는다.
"use client";

import { ArrowLeftRight, ListTree, X } from "lucide-react";
import type { ReactNode } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip } from "@/components/ui/tooltip";
import type { ChildBasis } from "@/lib/api-sop";
import { formatAssignKey } from "@/lib/assign-keymap";
import type { ChildrenView } from "@/lib/children-plan-model";
import { useI18n } from "@/lib/i18n";

/** 고를 New 절 하나 - 제목 단위와 그 글 */
export interface ChildrenSection {
  unitId: number;
  text: string;
}

interface ChildrenPanelProps {
  /** 그릴 줄 - 계획을 읽는 중이면 null */
  view: ChildrenView | null;
  hasError: boolean;
  /** 머리의 두 줄 - 이은 Old 번호 줄과 New 줄(절을 아직 고르지 않았으면 null) */
  oldLabel: string;
  newLabel: string | null;
  /** 절 고르기가 열려 있으면 줄 목록 대신 이 목록(보이는 New 문서의 제목) - 닫혀 있으면 null */
  sections: readonly ChildrenSection[] | null;
  canEdit: boolean;
  busy: boolean;
  /** 마지막에 누른 줄 - 왼쪽 띠로 알린다 */
  currentKey: string | null;
  /** 짝을 바꾸려고 펼친 줄 */
  swapKey: string | null;
  headEnd: ReactNode;
  onToggleLine: (rowKey: string) => void;
  onShow: (rowKey: string) => void;
  onOpenSwap: (rowKey: string) => void;
  onSwap: (rowKey: string, targetIds: readonly number[]) => void;
  onOpenSections: () => void;
  onPickSection: (section: ChildrenSection) => void;
  onConfirm: () => void;
  onClose: () => void;
}

const BASIS_KEYS: Record<ChildBasis, string> = { number: "assign.children.basis.number", identical: "assign.children.basis.identical", similar: "assign.children.basis.similar", order: "assign.children.basis.order" };

export function ChildrenPanel({ view, hasError, oldLabel, newLabel, sections, canEdit, busy, currentKey, swapKey, headEnd, onToggleLine, onShow, onOpenSwap, onSwap, onOpenSections, onPickSection, onConfirm, onClose }: ChildrenPanelProps) {
  const { t } = useI18n();
  const closeLabel = t("assign.children.close", { key: formatAssignKey("escape") });
  const on = sections === null ? (view?.counts.on ?? 0) : 0;
  return (
    <div
      className="assign-side-body"
      data-testid="assign-children-panel"
      // 체크 네모에 포커스가 있으면 화면 단축키가 입력 칸으로 보아 받지 않는다 - 판의 Enter(잇기) · Esc(닫기)를 여기서 받는다
      onKeyDown={(event) => {
        if (!(event.target instanceof HTMLInputElement) || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        if (event.key === "Escape") onClose();
        else if (canEdit && !busy && on > 0) onConfirm();
      }}
    >
      <div className="assign-side-head">
        <div className="flex items-center gap-2">
          <b className="min-w-0 flex-1 text-sm font-semibold" data-testid="assign-children-title">{t("assign.children.title")}</b>
          <span className="flex flex-none gap-0.5">
            <Tooltip label={closeLabel} align="end">
              <button type="button" className="btn ghost icon h-6 w-6" aria-label={closeLabel} data-testid="assign-children-close" onClick={onClose}>
                <X size={13} strokeWidth={1.6} aria-hidden />
              </button>
            </Tooltip>
            {headEnd}
          </span>
        </div>
        <span className="chd-pair text-xs text-ink-3" data-testid="assign-children-parents">
          <span className="chd-clip">Old {oldLabel}</span>
          {newLabel !== null && <span className="chd-clip">→ New {newLabel}</span>}
        </span>
        {sections === null && view !== null && (
          <span className="idn-counts" data-testid="assign-children-counts" data-old={view.counts.oldCount} data-new={view.counts.newCount}>
            <span>{t("assign.children.counts", { old: view.counts.oldCount, new: view.counts.newCount })}</span>
          </span>
        )}
        {sections === null && (
          <button type="button" className="btn ghost h-6 justify-self-start px-1.5 text-xs" data-testid="assign-children-sections-open" onClick={onOpenSections}>
            <ListTree size={12} strokeWidth={1.6} aria-hidden /> {t("assign.children.sections.open")}
          </button>
        )}
      </div>
      {sections !== null ? (
        <div className="assign-pick" data-testid="assign-children-sections">
          <p className="px-[var(--pad)] py-2 text-xs text-ink-3">{t("assign.children.sections.hint")}</p>
          {sections.length === 0 && <p className="px-[var(--pad)] py-3 text-[13px] text-ink-3" data-testid="assign-children-sections-none">{t("assign.children.sections.none")}</p>}
          {sections.map((section) => (
            <button key={section.unitId} type="button" className="chd-section" data-testid={`assign-children-section-${section.unitId}`} onClick={() => onPickSection(section)}>
              {section.text}
            </button>
          ))}
        </div>
      ) : (
        <div className="assign-pick" data-testid="assign-children-list" aria-busy={view === null && !hasError ? "true" : undefined}>
          {view === null && <p className="px-[var(--pad)] py-3 text-[13px] text-ink-3" data-testid={hasError ? "assign-children-error" : "assign-children-loading"}>{t(hasError ? "assign.children.error" : "assign.children.loading")}</p>}
          {view !== null && view.lines.length === 0 && <p className="px-[var(--pad)] py-3 text-[13px] text-ink-3" data-testid="assign-children-none">{t("assign.children.none")}</p>}
          {view?.lines.map((line) => (
            <div key={line.rowKey} className="idn-line" data-on={line.isOn ? "" : undefined} data-linked={line.isLinked ? "" : undefined} data-current={line.rowKey === currentKey ? "" : undefined} data-testid={`assign-children-line-${line.rowKey}`}>
              <Checkbox checked={line.isOn} disabled={!canEdit || line.isLinked || line.blockKey !== null || line.mates.length === 0} onChange={() => onToggleLine(line.rowKey)} testId={`assign-children-check-${line.rowKey}`} ariaLabel={t("assign.children.check", { text: line.oldText })} />
              <div className="chd-body">
                <span className="idn-to">
                  {line.isLinked && <span className="idn-chip" data-testid={`assign-children-linked-${line.rowKey}`}>{t("assign.children.linked")}</span>}
                  {line.basis !== null && <span className="idn-chip chd-basis" data-basis={line.basis} data-testid={`assign-children-basis-${line.rowKey}`}>{t(BASIS_KEYS[line.basis])}</span>}
                  {line.basis === "order" && !line.isOn && <span>{t("assign.children.weak")}</span>}
                  {line.isManual && <span className="idn-chip" data-testid={`assign-children-manual-${line.rowKey}`}>{t("assign.children.manual")}</span>}
                  {/* 표 칸으로 가는 짝은 근거가 있어도 꺼진 채 온다(같은 글 판의 D5) - 까닭을 같은 말로 적는다 */}
                  {!line.isLinked && line.mates.some((mate) => mate.isCell) && <span className="idn-chip" data-testid={`assign-children-cell-${line.rowKey}`}>{t("assign.identical.cell")}</span>}
                  {line.mate !== null && <span className="idn-chip">{t("assign.identical.mate", { lang: line.mate })}</span>}
                </span>
                {/* Old 글을 누르면 양쪽 용지가 그 자리로 간다 - 체크는 왼쪽 네모만 바꾼다 */}
                <button type="button" className="chd-old" data-testid={`assign-children-show-${line.rowKey}`} onClick={() => onShow(line.rowKey)}>
                  <span className="idn-old" lang={line.lang === "neutral" ? undefined : line.lang}>{line.oldText}</span>
                </button>
                {/* New 글을 누르면 그 줄의 짝을 바꿀 자리가 펼쳐진다(F18-R4) - 이미 이은 줄은 지금 이음만 보인다 */}
                {line.isLinked ? (
                  <span className="chd-new" data-testid={`assign-children-mate-${line.rowKey}`}>
                    <span aria-hidden>→</span>
                    <span className="idn-place">{line.mates.map((mate) => mate.place || mate.text).join(", ")}</span>
                  </span>
                ) : (
                  <button type="button" className="chd-new" aria-expanded={line.rowKey === swapKey} aria-label={t("assign.children.swap")} disabled={!canEdit || line.choices.length === 0} data-testid={`assign-children-mate-${line.rowKey}`} onClick={() => onOpenSwap(line.rowKey)}>
                    <span aria-hidden>→</span>
                    {line.mates.length === 0 ? <span className="text-ink-3">{t("assign.children.noMate")}</span> : <span className="chd-new-text">{line.mates.map((mate) => mate.text).join(" · ")}</span>}
                  </button>
                )}
                {/* 표 칸으로 가는 짝은 글만으로 어느 표 어느 행인지 모른다 - 자리 이름을 적는다(F5) */}
                {!line.isLinked && line.mates.filter((mate) => mate.isCell).map((mate) => (
                  <span key={mate.targetId} className="idn-to" data-testid={`assign-children-place-${line.rowKey}`}>
                    <span className="idn-place">{mate.place}</span>
                  </span>
                ))}
                {line.blockKey !== null && <span className="idn-why" data-testid={`assign-children-blocked-${line.rowKey}`}>{t(line.blockKey)}</span>}
                {line.rowKey === swapKey && (
                  <div className="chd-choices" role="listbox" aria-label={t("assign.children.swap")} data-testid={`assign-children-choices-${line.rowKey}`}>
                    {line.choices.map((choice) => (
                      <button key={choice.targetIds[0]} type="button" role="option" aria-selected="false" className="chd-choice" data-testid={`assign-children-choice-${line.rowKey}-${choice.targetIds[0]}`} onClick={() => onSwap(line.rowKey, choice.targetIds)}>
                        <span className="chd-new-text">{choice.text}</span>
                        {choice.heldBy !== null && (
                          <span className="idn-chip flex-none">
                            <ArrowLeftRight size={10} strokeWidth={1.8} className="inline align-[-1px]" aria-hidden /> {t("assign.children.swapHeld")}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {view !== null && view.lines.length > 0 && <p className="px-[var(--pad)] py-2 text-xs text-ink-3">{t("assign.children.swapHint")}</p>}
        </div>
      )}
      <div className="assign-decide idn-foot">
        <span className="text-xs text-ink-3">{t("assign.identical.footNote")}</span>
        <button type="button" className="btn pri assign-confirm" data-testid="assign-children-confirm" disabled={!canEdit || busy || on === 0} onClick={onConfirm}>
          <span className="min-w-0 truncate">{t("assign.children.confirm", { n: on })}</span>
          <kbd>{formatAssignKey("confirm")}</kbd>
        </button>
      </div>
    </div>
  );
}
