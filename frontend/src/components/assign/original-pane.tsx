// Preview의 As-is 판(위, 사용자 결정 2026-12-05 D21) - 커서 문단이 든 As-is 문서의 원본을 종이 모양으로 보이고, 고른 문단(또는 줄)의 원본 문단 · 표 칸을 칠해 그 자리로 간다.
// 자리와 번호는 이미 받은 문단 응답(/paragraphs?side=asis)의 줄 값(xml_path · number)이다 - 따로 묻지 않고 화면이 셈하지 않는다(To-be 판과 같은 readSidePaper). 그리기 · 따라가기는 components/original/original-view.tsx.
// 머리(30px)는 판 이름 · 문서 이름 · 짚은 번호 · ⤢(components/assign/preview-pane-head.tsx), 판을 나누는 것은 components/assign/preview-split.tsx.
// 호버 연결(hv1 · hv5 · hv6): 종이 문단에 올리면 그 As-is 문단을 짚고(누르면 커서가 그 문단으로), 다른 판에서 짚은 문단의 원본 문단은 점선 테 - 판 밖이면 가장자리에 수만.
// 그림 · 표 줄 짚기(사용자 요청 2026-12-06): Tree의 그림 줄 · 표 머리 줄을 누르면 고른 칠은 그대로 두고 그 그림 · 표로 굴려 가 번쩍인다(lib/preview-jump-model applyAsisJump).
"use client";

import { FileText } from "lucide-react";
import { useMemo } from "react";

import { HoverEdge } from "@/components/assign/hover-edge";
import { PreviewPaneHead } from "@/components/assign/preview-pane-head";
import { OriginalView, type HiddenSpot } from "@/components/original/original-view";
import { EmptyState } from "@/components/ui/empty-state";
import { useI18n } from "@/lib/i18n";
import { findPlaceId, readSidePaper } from "@/lib/original-place-model";
import type { AsisPreviewSubject } from "@/lib/preview-jump-model";

interface OriginalPaneProps {
  /** 보일 문서와 칠할 줄들(lib/assign-model readOriginalPick)과 그림 · 표 줄 짚기(lib/preview-jump-model applyAsisJump) - 고른 것이 없으면 null */
  subject: AsisPreviewSubject | null;
  /** 짚은 번호(커서 문단의 번호) - 없으면 "" */
  point: string;
  /** 글쇠를 꾹 눌러 옮기는 중 - 움직임 없이 바로 간다 */
  repeating: boolean;
  /** 이 판만 보이는 중(As-is만) */
  isSingle: boolean;
  onToggle: () => void;
  /** 다른 판에서 짚은 것과 이어진 As-is 문단(호버 연결) - 이 문서의 그 문단 줄들을 칠한다 */
  linked?: ReadonlySet<number>;
  /** 이 판의 종이에서 누른 숨은 줄 - 점선 상자와 "Hidden · Show" */
  hiddenSpot?: HiddenSpot | null;
}

const NO_IDS: ReadonlySet<number> = new Set();

export function OriginalPane({ subject, point, repeating, isSingle, onToggle, linked = NO_IDS, hiddenSpot = null }: OriginalPaneProps) {
  const { t } = useI18n();
  const document = subject?.document ?? null;
  // 문서 객체가 같으면 같은 배열 · 표다 - 커서를 옮길 때마다 자리 서명을 다시 짓지 않는다(손질로 문서가 갈리면 새로 짓는다)
  const { places, numbers } = useMemo(() => (document === null ? { places: [], numbers: new Map<number, string | null>() } : readSidePaper(document)), [document]);
  const leadId = subject?.jump == null ? undefined : findPlaceId(places, subject.jump.path);
  const linkedLines = useMemo(() => (document === null || linked.size === 0 ? [] : document.lines.filter((line) => linked.has(line.paragraph_id)).map((line) => line.id)), [document, linked]);

  return (
    <section className="asg-pvpane" data-side="asis" data-testid="assign-original-pane" aria-label={t("assign.preview.asisPane")} data-hv-pane="paper">
      <PreviewPaneHead
        label={t("assign.preview.asis")}
        doc={document === null ? "" : document.doc_no || document.title}
        docTestId="assign-original-doc"
        point={document === null || point === "" ? null : point}
        isSingle={isSingle}
        onToggle={onToggle}
        testId="assign-original-pane"
      />
      {subject === null || document === null ? (
        <div className="grid place-items-center overflow-auto">
          <EmptyState icon={FileText} compact testId="assign-original-empty" title={t("original.pickFirst")} />
        </div>
      ) : (
        <OriginalView docId={document.id} follow={{ places, numbers, pickedIds: subject.lineIds, leadId, nonce: leadId === undefined ? undefined : subject.jump?.seq, repeating }} linked={linkedLines} hiddenSpot={hiddenSpot} testId="assign-original" />
      )}
      <HoverEdge scroller=".ov-scroll" links={linked} testId="assign-original-hover" />
    </section>
  );
}
