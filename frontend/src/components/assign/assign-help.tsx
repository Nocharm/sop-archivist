// 배정 화면의 도움말 판 - 글쇠 탭은 글쇠 표(lib/assign-keys.ts)를 그대로 그리고, 표시 탭은 상태 칩의 뜻을 보인다. 접힘과 탭은 이 브라우저에 남는다(? 글쇠로 여닫는다). 머리 줄의 연습 단추는 접혀 있어도 보인다.
"use client";

import { Play, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { StatusChip } from "@/components/assign/status-chip";
import { HelpPanel } from "@/components/ui/help-panel";
import { HELP_ONLY, listKeyHelpRows } from "@/lib/assign-keys";
import type { Chip } from "@/lib/assign-model";
import { useI18n } from "@/lib/i18n";
import { getPracticeHref, PRACTICE_BUNDLE_ID } from "@/lib/practice-prefs";

const BASE: Omit<Chip, "tone"> = { label: "", more: 0, inherited: null, isPending: false };
const MARKS: readonly { chip: Chip; textKey: string }[] = [
  { chip: { ...BASE, tone: "node", label: "Chapter 2 › 2.1" }, textKey: "assign.mark.node" },
  { chip: { ...BASE, tone: "node", label: "2.1", more: 1 }, textKey: "assign.mark.more" },
  { chip: { ...BASE, tone: "node", label: "Chapter 2", inherited: "document" }, textKey: "assign.mark.inherited" },
  { chip: { ...BASE, tone: "node", label: "2.1", todos: ["noJustification"] }, textKey: "assign.mark.noJustification" },
  { chip: { ...BASE, tone: "split" }, textKey: "assign.mark.split" },
  { chip: { ...BASE, tone: "partial" }, textKey: "assign.mark.partial" },
  { chip: { ...BASE, tone: "deleted" }, textKey: "assign.mark.deleted" },
];

export function AssignHelp({ bundleId }: { bundleId: number }) {
  const { t } = useI18n();
  const gestures = { click: t("assign.key.click"), doubleClick: t("assign.key.doubleClick") };
  const keys: [string, React.ReactNode][] = [
    ...listKeyHelpRows().map((row): [string, React.ReactNode] => [t(row.labelKey), <kbd key={row.labelKey}>{row.presses}</kbd>]),
    ...HELP_ONLY.map((entry): [string, React.ReactNode] => [t(entry.labelKey), <kbd key={entry.id}>{entry.press.replace("{click}", gestures.click).replace("{doubleClick}", gestures.doubleClick)}</kbd>]),
  ];
  return (
    <HelpPanel
      screen="assign"
      keys={keys}
      headerTool={bundleId !== PRACTICE_BUNDLE_ID && (
        <Link href={getPracticeHref(bundleId)} className="btn ghost asg-mini flex-none" data-testid="assign-help-practice">
          <Play size={13} strokeWidth={1.5} aria-hidden />
          {t("practice.title")}
        </Link>
      )}
      marks={
        <>
          {MARKS.map((mark, index) => (
            <div key={mark.textKey} className="help-panel-row">
              <StatusChip chip={mark.chip} testId={`assign-help-mark-${index}`} t={t} />
              <span className="min-w-0">{t(mark.textKey)}</span>
            </div>
          ))}
          {/* 번호 튐 ⚠(P6) - 상태 칩이 아니라 줄 머리의 단추라 따로 그린다(As-is Tree의 ⚠와 같은 pill warn) */}
          <div className="help-panel-row">
            <span className="pill warn" data-testid="assign-help-mark-break">
              <TriangleAlert size={12} strokeWidth={1.5} aria-hidden />
            </span>
            <span className="min-w-0">{t("assign.mark.break")}</span>
          </div>
        </>
      }
    />
  );
}
