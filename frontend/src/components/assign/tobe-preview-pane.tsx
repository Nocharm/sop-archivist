// Preview의 To-be 판(아래, 사용자 결정 2026-12-05 UI-D21 · UI-D22, 제품 명세 §2.3 U-g) - 짚은 섹션이 든 To-be 문서의 원본을 As-is 판과 같은 그리개(components/original/original-view.tsx)로 그리고,
// 커서 묶음이 보낸 섹션은 진하게 · 가리킨 추천과 나무에서 고른 섹션은 옅게 칠해 짚은 섹션으로 간다(lib/tobe-original-model.ts). 짚을 섹션은 서버가 푼 값에서 고른다(lib/preview-model.ts readTobePreviewTarget).
// 자리 · 자동 번호는 서버가 읽을 때 셈한 값(GET /documents/{id}/tobe-places)을 문서마다 한 번 받아 쓴다(lib/use-tobe-places.ts) - 받기 전에는 그리지 않는다(자리 없이 그리면 다시 그려야 한다).
// 원본에서 그 섹션을 못 찾으면 문서 맨 위로 가고 판 머리에 흐리게 알린다. 그림 · 표 줄을 눌러 짚었으면(paint.jump, 사용자 요청 2026-12-06) 칠은 그대로 두고 그 자리로 간다.
"use client";

import { FileText, RefreshCw } from "lucide-react";

import { PreviewPaneHead } from "@/components/assign/preview-pane-head";
import { OriginalView } from "@/components/original/original-view";
import { EmptyState } from "@/components/ui/empty-state";
import { useI18n } from "@/lib/i18n";
import { findPlaceId } from "@/lib/original-place-model";
import type { TobePreviewTarget } from "@/lib/preview-model";
import type { TobePaint } from "@/lib/tobe-original-model";
import { useTobePlaces } from "@/lib/use-tobe-places";

interface TobePreviewPaneProps {
  target: TobePreviewTarget | null;
  /** 칠할 마디와 굴려 갈 마디(lib/tobe-original-model readTobePaint) - 짚은 섹션이 없으면 null */
  paint: TobePaint | null;
  /** 커서 묶음 번호 - 알약의 "1.2 ← 7.2.1" */
  fromKey: string;
  /** 글쇠를 꾹 눌러 옮기는 중 - 움직임 없이 바로 간다 */
  repeating: boolean;
  isSingle: boolean;
  onToggle: () => void;
}

export function TobePreviewPane({ target, paint, fromKey, repeating, isSingle, onToggle }: TobePreviewPaneProps) {
  const { t } = useI18n();
  const places = useTobePlaces(paint?.documentId ?? null);
  const point = target === null ? null : fromKey === "" ? target.nodeLabel : `${target.nodeLabel} ← ${fromKey}`;
  // 짚은 그림 · 표 줄의 자리 - 받은 자리(line_paths)에 있을 때만, 없으면 섹션으로
  const jumpId = paint?.jump === undefined || places.data === null ? undefined : findPlaceId(places.data.places, paint.jump.path);
  const renderHead = (isMissed: boolean) => (
    <PreviewPaneHead
      label={t("assign.preview.tobe")}
      doc={target?.documentLabel ?? ""}
      docTestId="assign-preview-tobe-doc"
      point={point}
      note={isMissed ? t("assign.preview.tobeMissed") : null}
      isAccent
      isSingle={isSingle}
      onToggle={onToggle}
      testId="assign-preview-tobe"
    />
  );

  return (
    <section className="asg-pvpane" data-side="tobe" data-testid="assign-preview-tobe" data-node={target?.nodeId} aria-label={t("assign.preview.tobePane")}>
      {paint === null ? (
        <>
          {renderHead(false)}
          <div className="asg-pvpane-wait">
            <EmptyState icon={FileText} compact testId="assign-preview-tobe-empty" title={t("assign.preview.tobeNone")} />
          </div>
        </>
      ) : places.data === null ? (
        <>
          {renderHead(false)}
          {/* 자리를 받는 동안 · 못 받았을 때 - 원본 칸과 같은 쉬머 · 다시 시도 */}
          <div className="ov" data-testid="assign-preview-tobe-wait" data-state={places.failed ? "error" : "loading"}>
            {places.failed ? (
              <div className="ov-empty" role="alert">
                {t("original.failed")}
                <div className="ov-empty-actions">
                  <button type="button" className="btn" data-testid="assign-preview-tobe-retry" onClick={places.retry}>
                    <RefreshCw size={14} strokeWidth={1.5} aria-hidden />
                    {t("common.retry")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="ov-shimmer" role="status" aria-label={t("original.loading")}>
                <span className="sk" />
              </div>
            )}
          </div>
        </>
      ) : (
        <OriginalView
          docId={paint.documentId}
          follow={{ places: places.data.places, numbers: places.data.numbers, pickedIds: paint.strongIds, softIds: paint.softIds, leadId: jumpId ?? paint.leadId, nonce: jumpId === undefined ? undefined : paint.jump?.seq, repeating }}
          renderHead={({ isMissed }) => renderHead(isMissed)}
          shelf="tobe"
          testId="assign-preview-tobe-original"
        />
      )}
    </section>
  );
}
