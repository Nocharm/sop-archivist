// Preview의 To-be 판(아래, 사용자 결정 2026-12-05 D21 · D22) - 커서 묶음이 보낸 섹션(없으면 가리킨 추천)의 문서 이름과 번호를 머리에 짚는다.
// 원본을 그려 그 섹션을 칠하고 따라가는 일은 다음 스텝(U7 장부 A4)이다 - 그때까지 판 몸은 자리 문구다. 짚을 섹션은 서버가 푼 값에서 고른다(lib/preview-model.ts readTobePreviewTarget).
"use client";

import { FileText } from "lucide-react";

import { PreviewPaneHead } from "@/components/assign/preview-pane-head";
import { EmptyState } from "@/components/ui/empty-state";
import { useI18n } from "@/lib/i18n";
import type { TobePreviewTarget } from "@/lib/preview-model";

interface TobePreviewPaneProps {
  target: TobePreviewTarget | null;
  /** 커서 묶음 번호 - 알약의 "1.2 ← 7.2.1" */
  fromKey: string;
  isSingle: boolean;
  onToggle: () => void;
}

export function TobePreviewPane({ target, fromKey, isSingle, onToggle }: TobePreviewPaneProps) {
  const { t } = useI18n();
  const point = target === null ? null : fromKey === "" ? target.nodeLabel : `${target.nodeLabel} ← ${fromKey}`;
  return (
    <section className="asg-pvpane" data-side="tobe" data-testid="assign-preview-tobe" data-node={target?.nodeId} aria-label={t("assign.preview.tobePane")}>
      <PreviewPaneHead
        label={t("assign.preview.tobe")}
        doc={target?.documentLabel ?? ""}
        docTestId="assign-preview-tobe-doc"
        point={point}
        isAccent
        isSingle={isSingle}
        onToggle={onToggle}
        testId="assign-preview-tobe"
      />
      <div className="asg-pvpane-wait">
        <EmptyState icon={FileText} compact testId="assign-preview-tobe-next" title={t("assign.preview.tobeNext")} />
      </div>
    </section>
  );
}
