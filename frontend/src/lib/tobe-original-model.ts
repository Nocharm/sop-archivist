// Preview의 To-be 판(U7, 사용자 결정 2026-12-05 UI-D22 · 제품 명세 §2.3 U-g)의 순수 셈 - 칠할 To-be 문단(보낸 곳 진하게 · 가리킨 추천과 나무에서 고른 문단 옅게)과
// 굴려 갈 문단을 고르고, 그 문단들의 줄로 옮긴다. 자리는 받은 To-be 줄의 xml_path(As-is 판과 같은 줄 자리 - original-place-model readSidePaper)라 따로 묻지 않는다.
// 보낸 곳은 서버가 푼 값(listSentTargetIds)에서 고르기만 한다.
import type { ParagraphState } from "./api-assign";
import type { SideDocument } from "./api-paragraphs";
import { listSentTargetIds } from "./link-lines";
import type { ParagraphIndex, ParagraphInfo } from "./paragraph-model";
import type { TobePreviewTarget } from "./preview-model";

/** To-be 판이 칠하고 굴릴 줄 - 모두 짚은 To-be 문단(target)의 문서 안 줄이다(자리 id = 줄 id) */
export interface TobePaint {
  documentId: number;
  /** 그릴 문서 - 자리 · 번호를 이 줄들에서 짓는다 */
  document: SideDocument;
  /** 굴려 갈 줄 - 짚은 문단(lib/preview-model readTobePreviewTarget이 고른 것)의 대표 줄(자리가 없으면 자리가 있는 첫 줄) */
  leadId: number;
  /** 진하게 - 커서 문단이 보낸 To-be 문단(서버가 푼 값)의 줄 */
  strongIds: number[];
  /** 옅게 - 가리킨 추천 · 나무에서 고른 문단의 줄(보낸 곳이면 진한 쪽만) */
  softIds: number[];
  /** 그림 · 표 줄을 눌러 짚은 자리(lib/preview-jump-model applyTobeJump) - 있으면 leadId 대신 그 자리로 간다 */
  jump?: { path: string; seq: number };
}

/** 문단의 굴려 갈 줄 - 대표 줄, 그 줄에 자리가 없으면 자리가 있는 첫 줄, 그것도 없으면 대표 줄(없으면 첫 줄) */
export function readLeadLineId(info: Pick<ParagraphInfo, "head" | "lines">): number | undefined {
  if (info.head !== undefined && info.head.xml_path !== "") return info.head.id;
  return (info.lines.find((line) => line.xml_path !== "") ?? info.head ?? info.lines[0])?.id;
}

/** 짚은 문단 하나의 칠 - 그 문서 · 굴려 갈 줄. 짚기(applyTobeJump)가 다른 문서를 열 때도 쓴다 */
export function buildTobePaint(info: ParagraphInfo, strongIds: number[] = [], softIds: number[] = []): TobePaint {
  return { documentId: info.document.id, document: info.document, leadId: readLeadLineId(info) ?? info.paragraph.id, strongIds, softIds };
}

/** pickedTargetId는 지금 고름의 것일 때만 넘긴다(readTobePreviewTarget과 같다). 짚은 문단이 없거나 나무에 없으면 null. index는 To-be 문단 색인.
 *  pointedLineIds - 가리킨 추천의 근거 줄(사용자 결정 2026-12-15 줄 추천 Q2): 있으면 가리킨 문단은 문단 전체 대신 그 줄만 옅게, 짚은 문단이 그 문단이면 그 줄로 굴린다 */
export function readTobePaint(
  target: TobePreviewTarget | null, state: ParagraphState | undefined, pointedTargetId: number | null, pickedTargetId: number | null, index: ParagraphIndex,
  pointedLineIds: readonly number[] = [],
): TobePaint | null {
  const info = target === null ? undefined : index.get(target.paragraphId);
  if (info === undefined) return null;
  const documentId = info.document.id;
  const isInDocument = (id: number) => index.get(id)?.document.id === documentId;
  const strong = listSentTargetIds(state).filter(isInDocument);
  const soft: number[] = [];
  for (const id of [pointedTargetId, pickedTargetId]) {
    if (id !== null && isInDocument(id) && !strong.includes(id) && !soft.includes(id)) soft.push(id);
  }
  const reasonOf = (id: number) => (id === pointedTargetId ? (index.get(id)?.lines.filter((line) => pointedLineIds.includes(line.id)) ?? []) : []);
  const linesOf = (ids: readonly number[], isNarrow: boolean) =>
    ids.flatMap((id) => (isNarrow && reasonOf(id).length > 0 ? reasonOf(id) : (index.get(id)?.lines ?? [])).map((line) => line.id));
  // 보낸 곳(진하게)은 문단째 - 근거 줄로 좁히는 것은 아직 보내지 않은 가리킨 추천뿐이다
  const paint = buildTobePaint(info, linesOf(strong, false), linesOf(soft, true));
  const lead = reasonOf(info.paragraph.id).find((line) => line.xml_path !== "");
  return lead === undefined || strong.includes(info.paragraph.id) ? paint : { ...paint, leadId: lead.id };
}
