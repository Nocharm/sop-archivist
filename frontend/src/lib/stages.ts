// 묶음 안 화면 목록 - 단계 띠와 상단 막대가 같은 순서와 주소를 쓴다: Documents → Assign → Export.

export type StageKey = "documents" | "assign" | "export";

export interface Stage {
  key: StageKey;
  /** 묶음 주소 뒤에 붙는 경로. 첫 화면(Documents)은 빈 문자열 */
  path: string;
  /** 단계 번호 칸에 쓰는 숫자 */
  step: number;
}

export const STAGES: readonly Stage[] = [
  // 1단계 - As-is · To-be 문서를 올리고 쪼갠 결과를 본다
  { key: "documents", path: "", step: 1 },
  // 2단계 - As-is 번호 묶음마다 To-be 섹션을 고른다
  { key: "assign", path: "/assign", step: 2 },
  // 3단계 - 남은 일을 보고 결과 Excel을 받는다
  { key: "export", path: "/export", step: 3 },
];

const BUNDLE_PATH = /^\/bundles\/(\d+)(\/[a-z-]+)?\/?$/;

/** 주소에서 묶음 ID와 현재 단계를 읽는다. 묶음 밖이면 null, 묶음 안이지만 없는 화면이면 stage가 null */
export function parseBundlePath(pathname: string): { bundleId: number; stage: StageKey | null } | null {
  const match = BUNDLE_PATH.exec(pathname);
  if (!match) return null;
  const sub = match[2] ?? "";
  const stage = STAGES.find((item) => item.path === sub)?.key ?? null;
  return { bundleId: Number(match[1]), stage };
}

export function getStageHref(bundleId: number, key: StageKey): string {
  const stage = STAGES.find((item) => item.key === key);
  return `/bundles/${bundleId}${stage?.path ?? ""}`;
}

/** Documents 행에서 그 문서를 연 Assign(`?doc=` - 배정 화면이 lib/assign-model.ts `readStartView`로 읽는다) */
export function getAssignDocHref(bundleId: number, documentId: number): string {
  return `${getStageHref(bundleId, "assign")}?doc=${documentId}`;
}
