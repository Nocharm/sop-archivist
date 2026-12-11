// Preview의 To-be 판(아래, 사용자 결정 2026-12-05 UI-D21 · UI-D22, 제품 명세 §2.3 U-g) - 짚은 To-be 문단이 든 To-be 문서의 원본을 As-is 판과 같은 그리개(components/original/original-view.tsx)로 그리고,
// 커서 문단이 보낸 To-be 문단은 진하게 · 가리킨 추천과 나무에서 고른 문단은 옅게 칠해 짚은 문단으로 간다(lib/tobe-original-model.ts). 짚을 문단은 서버가 푼 값에서 고른다(lib/preview-model.ts readTobePreviewTarget).
// 자리 · 자동 번호는 이미 받은 To-be 줄의 값(xml_path · number)이다 - As-is 판과 같이 따로 묻지 않는다(original-place-model readSidePaper).
// 원본에서 그 문단을 못 찾으면 문서 맨 위로 가고 판 머리에 흐리게 알린다. 그림 · 표 줄을 눌러 짚었으면(paint.jump, 사용자 요청 2026-12-06) 칠은 그대로 두고 그 자리로 간다.
// 호버 연결: 종이 문단에 올리면 그 To-be 문단을 짚고(누르면 To-be Tree가 그 문단을 고른다 - As-is 판과 같은 길, lib/use-hover-links.ts), 다른 판에서 짚은 To-be 문단의 원본 문단은 점선 테.
"use client";

import { FileText } from "lucide-react";
import { useMemo } from "react";

import { PreviewPaneHead } from "@/components/assign/preview-pane-head";
import { OriginalView, type HiddenSpot } from "@/components/original/original-view";
import { EmptyState } from "@/components/ui/empty-state";
import { useI18n } from "@/lib/i18n";
import { findPlaceId, readSidePaper } from "@/lib/original-place-model";
import type { TobePreviewTarget } from "@/lib/preview-model";
import type { TobePaint } from "@/lib/tobe-original-model";

interface TobePreviewPaneProps {
  target: TobePreviewTarget | null;
  /** 칠할 줄과 굴려 갈 줄(lib/tobe-original-model readTobePaint) - 짚은 문단이 없으면 null */
  paint: TobePaint | null;
  /** 커서 문단 번호 - 알약의 "1.2 ← 7.2.1" */
  fromKey: string;
  /** 글쇠를 꾹 눌러 옮기는 중 - 움직임 없이 바로 간다 */
  repeating: boolean;
  isSingle: boolean;
  onToggle: () => void;
  /** 다른 판에서 짚은 To-be 문단(호버 연결) - 이 문서의 그 문단 줄들을 칠한다 */
  linked?: ReadonlySet<number>;
  /** 이 판의 종이에서 누른 숨은 줄 - 점선 상자와 "Hidden · Show" */
  hiddenSpot?: HiddenSpot | null;
}

const NO_IDS: ReadonlySet<number> = new Set();

export function TobePreviewPane({ target, paint, fromKey, repeating, isSingle, onToggle, linked = NO_IDS, hiddenSpot = null }: TobePreviewPaneProps) {
  const { t } = useI18n();
  const document = paint?.document ?? null;
  // 문서 객체가 같으면 같은 자리 배열이다 - 고름을 옮길 때마다 자리 서명을 다시 짓지 않는다
  const paper = useMemo(() => (document === null ? null : readSidePaper(document)), [document]);
  const point = target === null ? null : fromKey === "" ? target.paragraphLabel : `${target.paragraphLabel} ← ${fromKey}`;
  // 짚은 그림 · 표 줄의 자리 - 그 경로 하나만 가진 자리가 있을 때만, 없으면 문단으로
  const jumpId = paint?.jump === undefined || paper === null ? undefined : findPlaceId(paper.places, paint.jump.path);
  const linkedLines = useMemo(() => (document === null || linked.size === 0 ? [] : document.lines.filter((line) => linked.has(line.paragraph_id)).map((line) => line.id)), [document, linked]);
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
    <section className="asg-pvpane" data-side="tobe" data-testid="assign-preview-tobe" data-node={target?.paragraphId} aria-label={t("assign.preview.tobePane")} data-hv-pane="tobepaper">
      {paint === null || paper === null ? (
        <>
          {renderHead(false)}
          <div className="asg-pvpane-wait">
            <EmptyState icon={FileText} compact testId="assign-preview-tobe-empty" title={t("assign.preview.tobeNone")} />
          </div>
        </>
      ) : (
        <OriginalView
          docId={paint.documentId}
          follow={{ places: paper.places, numbers: paper.numbers, pickedIds: paint.strongIds, softIds: paint.softIds, leadId: jumpId ?? paint.leadId, nonce: jumpId === undefined ? undefined : paint.jump?.seq, repeating }}
          linked={linkedLines}
          hiddenSpot={hiddenSpot}
          renderHead={({ isMissed }) => renderHead(isMissed)}
          shelf="tobe"
          testId="assign-preview-tobe-original"
        />
      )}
    </section>
  );
}
