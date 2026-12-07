// Preview의 As-is 판(위, 사용자 결정 2026-12-05 D21) - 커서 묶음이 든 As-is 문서의 원본을 종이 모양으로 보이고, 고른 묶음(또는 줄)의 문단 · 표 칸을 칠해 그 자리로 간다.
// 자리와 번호는 이미 받은 /asis 응답의 줄 값(xml_path · number)이다 - 따로 묻지 않고 화면이 셈하지 않는다. 그리기 · 따라가기는 components/original/original-view.tsx.
// 머리(30px)는 판 이름 · 문서 이름 · 짚은 번호 · ⤢(components/assign/preview-pane-head.tsx), 판을 나누는 것은 components/assign/preview-split.tsx.
// 호버 연결(hv1 · hv5 · hv6): 종이 문단에 올리면 그 묶음을 짚고(누르면 커서가 그 묶음으로), 다른 판에서 짚은 묶음의 문단은 점선 테 - 판 밖이면 가장자리에 수만.
// 그림 · 표 줄 짚기(사용자 요청 2026-12-06): Tree의 그림 줄 · 표 머리 줄을 누르면 고른 칠은 그대로 두고 그 그림 · 표로 굴려 가 번쩍인다(lib/preview-jump-model applyAsisJump).
"use client";

import { FileText } from "lucide-react";
import { useMemo } from "react";

import { HoverEdge } from "@/components/assign/hover-edge";
import { PreviewPaneHead } from "@/components/assign/preview-pane-head";
import { OriginalView } from "@/components/original/original-view";
import { EmptyState } from "@/components/ui/empty-state";
import { downloadDocumentFile } from "@/lib/download-document";
import { useI18n } from "@/lib/i18n";
import { readLineNumbers } from "@/lib/original-numbering-model";
import { findPlaceId, listLinePlaces } from "@/lib/original-place-model";
import type { AsisPreviewSubject } from "@/lib/preview-jump-model";

interface OriginalPaneProps {
  /** 보일 문서와 칠할 줄들(lib/assign-model readOriginalPick)과 그림 · 표 줄 짚기(lib/preview-jump-model applyAsisJump) - 고른 것이 없으면 null */
  subject: AsisPreviewSubject | null;
  /** 짚은 번호(커서 묶음의 번호) - 없으면 "" */
  point: string;
  /** 글쇠를 꾹 눌러 옮기는 중 - 움직임 없이 바로 간다 */
  repeating: boolean;
  /** 이 판만 보이는 중(As-is만) */
  isSingle: boolean;
  onToggle: () => void;
  /** 다른 판에서 짚은 것과 이어진 묶음(호버 연결) - 이 문서의 그 묶음 줄들을 칠한다 */
  linked?: ReadonlySet<number>;
}

const NO_GROUPS: ReadonlySet<number> = new Set();

export function OriginalPane({ subject, point, repeating, isSingle, onToggle, linked = NO_GROUPS }: OriginalPaneProps) {
  const { t } = useI18n();
  const document = subject?.document ?? null;
  // 문서 객체가 같으면 같은 배열 · 표다 - 커서를 옮길 때마다 자리 서명을 다시 짓지 않는다(손질로 문서가 갈리면 새로 짓는다)
  const places = useMemo(() => (document === null ? [] : listLinePlaces(document)), [document]);
  const numbers = useMemo(() => (document === null ? new Map<number, string | null>() : readLineNumbers(document)), [document]);
  const leadId = subject?.jump == null ? undefined : findPlaceId(places, subject.jump.path);
  const linkedLines = useMemo(() => (document === null || linked.size === 0 ? [] : document.groups.filter((group) => linked.has(group.id)).flatMap((group) => group.lines.map((line) => line.id))), [document, linked]);

  return (
    <section className="asg-pvpane" data-side="asis" data-testid="assign-original-pane" aria-label={t("assign.preview.asisPane")} data-hv-pane="paper">
      <PreviewPaneHead
        label={t("assign.preview.asis")}
        doc={document === null ? "" : document.doc_no || document.title}
        docTestId="assign-original-doc"
        point={document === null || point === "" ? null : point}
        isSingle={isSingle}
        onToggle={onToggle}
        onDownload={document === null ? undefined : () => void downloadDocumentFile(document.id, t)}
        testId="assign-original-pane"
      />
      {subject === null || document === null ? (
        <div className="grid place-items-center overflow-auto">
          <EmptyState icon={FileText} compact testId="assign-original-empty" title={t("original.pickFirst")} />
        </div>
      ) : (
        <OriginalView docId={document.id} follow={{ places, numbers, pickedIds: subject.lineIds, leadId, nonce: leadId === undefined ? undefined : subject.jump?.seq, repeating }} linked={linkedLines} testId="assign-original" />
      )}
      <HoverEdge scroller=".ov-scroll" links={linked} testId="assign-original-hover" />
    </section>
  );
}
