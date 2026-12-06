// Preview의 To-be 판(U7, 사용자 결정 2026-12-05 UI-D22 · 제품 명세 §2.3 U-g)의 순수 셈 - 서버가 셈한 마디 자리 · 자동 번호(GET /documents/{id}/tobe-places)를
// 원본 그리개의 자리로 옮기고, 칠할 마디(보낸 곳 진하게 · 가리킨 추천과 나무에서 고른 마디 옅게)와 굴려 갈 마디를 고른다.
// 자리를 화면이 찾지 않는다(서버 tobe_places.build_node_places) - 보낸 곳도 서버가 푼 값(listSentNodeIds)에서 고르기만 한다.
import type { GroupState, TobePlaces } from "./api-assign";
import type { NodeIndex } from "./assign-model";
import { listSentNodeIds } from "./link-lines";
import type { OriginalPlace } from "./original-place-model";
import type { TobePreviewTarget } from "./preview-model";

export interface TobeOriginalPlaces {
  /** 자동 번호 문단(id가 0보다 작다)이 먼저, 마디(id = 마디 id)가 뒤 - 그리개는 번호를 앞 자리부터 짝짓는다(original-render applyServerNumbers) */
  places: readonly OriginalPlace[];
  /** 자리 id → 서버가 읽은 번호 - 번호 자리만 있다 */
  numbers: ReadonlyMap<number, string | null>;
}

/** 받은 자리 · 번호 → 원본 그리개의 자리 · 번호. 문서마다 한 번 짓고 같은 객체를 다시 쓴다(lib/use-tobe-places.ts) - 그리개가 배열이 바뀌면 표지를 다시 짝짓는다 */
export function readTobeOriginalPlaces(response: TobePlaces): TobeOriginalPlaces {
  const numberId = (index: number) => -(index + 1);
  const numbered = response.numbers.map((row, index): OriginalPlace => ({ id: numberId(index), paths: [row.xml_path] }));
  const sections = response.places.filter((place) => place.xml_paths.length > 0).map((place): OriginalPlace => ({ id: place.node_id, paths: place.xml_paths }));
  // 그림 · 표 줄의 자리(사용자 요청 2026-12-06) - 번호 자리 뒤의 음수 id, 마디 뒤에 둔다(번호는 앞 자리부터 짝짓는다). 짚기는 경로로 찾는다(original-place-model findPlaceId)
  const lines = response.line_paths.map((path, index): OriginalPlace => ({ id: numberId(response.numbers.length + index), paths: [path] }));
  return { places: [...numbered, ...sections, ...lines], numbers: new Map(response.numbers.map((row, index) => [numberId(index), row.number])) };
}

/** To-be 판이 칠하고 굴릴 마디 - 모두 짚은 섹션(target)의 문서 안 마디다 */
export interface TobePaint {
  documentId: number;
  /** 굴려 갈 마디(lib/preview-model readTobePreviewTarget이 고른 것 - 고른 마디 → 보낸 곳 → 가리킨 추천) */
  leadId: number;
  /** 진하게 - 커서 묶음이 보낸 마디(서버가 푼 값) */
  strongIds: number[];
  /** 옅게 - 가리킨 추천 · 나무에서 고른 마디(보낸 곳이면 진한 쪽만) */
  softIds: number[];
  /** 그림 · 표 줄을 눌러 짚은 자리(lib/preview-jump-model applyTobeJump) - 있으면 leadId 대신 그 자리로 간다 */
  jump?: { path: string; seq: number };
}

/** pickedNodeId는 지금 고름의 것일 때만 넘긴다(readTobePreviewTarget과 같다). 짚은 섹션이 없거나 나무에 없으면 null */
export function readTobePaint(target: TobePreviewTarget | null, state: GroupState | undefined, pointedNodeId: number | null, pickedNodeId: number | null, index: NodeIndex): TobePaint | null {
  const documentId = target === null ? undefined : index.get(target.nodeId)?.document.id;
  if (target === null || documentId === undefined) return null;
  const isInDocument = (nodeId: number) => index.get(nodeId)?.document.id === documentId;
  const strongIds = listSentNodeIds(state).filter(isInDocument);
  const softIds: number[] = [];
  for (const nodeId of [pointedNodeId, pickedNodeId]) {
    if (nodeId !== null && isInDocument(nodeId) && !strongIds.includes(nodeId) && !softIds.includes(nodeId)) softIds.push(nodeId);
  }
  return { documentId, leadId: target.nodeId, strongIds, softIds };
}
