// Tree의 그림 · 표 줄을 누르면 Preview가 원본의 그 자리로 가는 짚기(사용자 요청 2026-12-06)의 순수 셈 - 언제 끝나는지 · 어느 판에 얹는지.
// 자리는 서버 값만 쓴다(두 쪽 줄의 xml_path - 무엇을 짚을지는 문단 나무 components/assign/paragraph-tree.tsx readJump) - 화면은 그림 · 표를 판정하지 않는다.
// 경로를 원본 표지로 옮기는 것은 lib/original-place-model.ts. 굴림 · 번쩍임은 따라가기(lib/use-original-follow.ts)의 굴려 갈 자리(lead)로 한다 - 새 이펙트가 없다.
import type { SideDocument } from "./api-paragraphs";
import type { ParagraphIndex } from "./paragraph-model";
import type { TobePreviewTarget } from "./preview-model";
import { buildTobePaint, type TobePaint } from "./tobe-original-model";

export type JumpSide = "asis" | "tobe";

/** 줄이 요청한 짚기 - path는 서버가 보낸 원본 자리, nodeId는 To-be 줄이 든 To-be 문단(판 머리 · 다른 문서일 때 그 문단으로 - As-is 줄이면 null) */
export interface JumpRequest {
  side: JumpSide;
  documentId: number;
  path: string;
  nodeId: number | null;
}

/** 걸어 둔 짚기 - seq는 누를 때마다 하나씩(같은 자리를 다시 눌러도 다시 간다), basis는 누를 때의 고름(바뀌면 끝난다) */
export interface PreviewJump extends JumpRequest {
  seq: number;
  basis: string;
}

/** 판이 받는 짚기 - 굴려 갈 경로와 다시 갈지 가르는 수 */
export interface JumpLead {
  path: string;
  seq: number;
}

/** 짚기가 끝나는 열쇠 - 커서 문단 · 고른 줄 · 고른 To-be 문단 · 가리킨 To-be 문단이 바뀌면 판은 다시 고름을 따른다 */
export function formatJumpBasis(pick: { cursor: number | null; lines: readonly number[] }, pickedTargetId: number | null, pointedTargetId: number | null): string {
  return [pick.cursor ?? "-", pick.lines.join(","), pickedTargetId ?? "-", pointedTargetId ?? "-"].join("|");
}

/** 지금도 살아 있는 그 판의 짚기 - 고름이 바뀌었거나 다른 판의 것이면 null */
export function pickActiveJump(jump: PreviewJump | null, side: JumpSide, basis: string): PreviewJump | null {
  return jump !== null && jump.side === side && jump.basis === basis ? jump : null;
}

export interface AsisPreviewSubject {
  document: SideDocument;
  lineIds: readonly number[];
  jump: JumpLead | null;
}

/** As-is 판에 짚기를 얹는다 - 같은 문서면 고른 줄 칠은 그대로 두고 그 자리로 가고, 다른 문서(펼쳐 본 다른 문서의 그림)면 그 문서를 연다(칠 없이) */
export function applyAsisJump(subject: { document: SideDocument; lineIds: readonly number[] } | null, jump: PreviewJump | null, documents: readonly SideDocument[]): AsisPreviewSubject | null {
  if (jump === null) return subject === null ? null : { ...subject, jump: null };
  const lead = { path: jump.path, seq: jump.seq };
  if (subject !== null && subject.document.id === jump.documentId) return { ...subject, jump: lead };
  const document = documents.find((one) => one.id === jump.documentId);
  if (document === undefined) return subject === null ? null : { ...subject, jump: null };
  return { document, lineIds: [], jump: lead };
}

/** To-be 판에 짚기를 얹는다 - 같은 문서면 칠은 그대로 두고 그 자리로, 다른 문서면 그 줄의 문단을 머리에 두고 그 문서를 연다(칠 없이). index는 To-be 문단 색인 */
export function applyTobeJump(target: TobePreviewTarget | null, paint: TobePaint | null, jump: PreviewJump | null, index: ParagraphIndex): { target: TobePreviewTarget | null; paint: TobePaint | null } {
  if (jump === null) return { target, paint };
  const lead = { path: jump.path, seq: jump.seq };
  if (paint !== null && paint.documentId === jump.documentId) return { target, paint: { ...paint, jump: lead } };
  const info = jump.nodeId === null ? undefined : index.get(jump.nodeId);
  if (info === undefined || info.document.id !== jump.documentId) return { target, paint };
  return {
    target: { paragraphId: info.paragraph.id, documentLabel: info.document.doc_no || info.document.title, paragraphLabel: info.paragraph.label || info.paragraph.title, isSent: false },
    paint: { ...buildTobePaint(info), jump: lead },
  };
}
