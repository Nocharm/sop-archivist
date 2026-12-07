// Preview 옆 칸(사용자 결정 2026-12-05 D21, 시안 3-6) - 창 폭 2240px부터 배치 B의 다섯째 칸(minmax(560px, 1.2fr), styles/assign.css)에 서서 Send 탭과 Preview를 함께 본다.
// 머리(40px)는 Preview 이름 · 글쇠, 보기 고르기, ⧉ · ▥(켜짐 - 다시 누르면 탭으로). 창을 2240px 아래로 줄이면 저절로 탭으로 돌아간다(lib/preview-model.ts readShownDock).
"use client";

import { FileText } from "lucide-react";
import type { ReactNode } from "react";

import { formatAssignKey } from "@/lib/assign-keys";
import { useI18n } from "@/lib/i18n";

export function PreviewSide({ modes, tools, children }: { modes: ReactNode; tools: ReactNode; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="asg-pvside" aria-label={t("assign.preview.label")} data-testid="assign-preview-side">
      <div className="asg-rtabs">
        <span className="asg-rtab" data-on="">
          <FileText size={16} strokeWidth={1.5} aria-hidden />
          <span>{t("assign.tab.preview")}</span>
          <kbd>{formatAssignKey("preview_mode")}</kbd>
        </span>
        <span className="flex-1" />
        {modes}
        {tools}
      </div>
      <div className="asg-pvside-body">{children}</div>
    </section>
  );
}
