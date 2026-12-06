// Tree의 그림 · 표 줄을 누르면 Preview가 원본의 그 자리로 가는 짚기(사용자 요청 2026-12-06)의 순수 셈 - 무엇을 짚을지 · 언제 끝나는지 · 어느 판에 얹는지.
// 자리는 서버 값만 쓴다(As-is 그림 줄 · 표의 xml_path, To-be 줄의 place) - 화면은 그림 · 표를 판정하지 않는다. 경로를 원본 표지로 옮기는 것은 lib/original-place-model.ts.
// 굴림 · 번쩍임은 따라가기(lib/use-original-follow.ts)의 굴려 갈 자리(lead)로 한다 - 새 이펙트가 없다.
import type { AsisDocument, AsisLine, AsisTable, TobeLine } from "./api-assign";
import type { NodeIndex } from "./assign-model";
import type { TobePreviewTarget } from "./preview-model";
import type { TobePaint } from "./tobe-original-model";

export type JumpSide = "asis" | "tobe";

/** 줄이 요청한 짚기 - path는 서버가 보낸 원본 자리, nodeId는 To-be 줄이 보이는 섹션(판 머리 · 다른 문서일 때 그 섹션으로) */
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

/** As-is 그림 줄의 자리 - 그림 줄이고 서버가 자리를 보냈을 때만(아니면 null - 표지도 누르기도 없다) */
export function readAsisFigurePath(line: Pick<AsisLine, "kind" | "xml_path">): string | null {
  return line.kind === "figure" && line.xml_path !== "" ? line.xml_path : null;
}

/** As-is 표 머리 줄의 자리 - 서버가 표 자리를 보냈을 때만 */
export function readAsisTablePath(table: Pick<AsisTable, "xml_path">): string | null {
  return table.xml_path === undefined || table.xml_path === "" ? null : table.xml_path;
}

/** To-be 줄의 자리 - 서버가 그림 · 표 줄에만 place를 싣는다 */
export function readTobeLinePath(line: Pick<TobeLine, "place">): string | null {
  return line.place === undefined || line.place === null || line.place.xml_path === "" ? null : line.place.xml_path;
}

/** To-be 펼친 글에서 보일 줄 - 글이 있는 줄과 자리가 있는 그림 줄(글이 빈 그림 줄은 자리가 있을 때만 "Figure"로 선다) */
export function isShownTobeLine(line: Pick<TobeLine, "text" | "place">): boolean {
  return line.text !== "" || line.place?.kind === "figure";
}

/**
 * To-be 줄 가운데 표지(그림 · 표 아이콘 단추)를 달 줄 - 그림 줄은 모두, 표 줄은 같은 표가 이어지는 동안 첫 줄만(표 하나에 표지 하나 - 칸마다 달면 SOP 표가 아이콘으로 덮인다).
 * 표의 다른 칸 줄도 누르면 같은 표로 간다(readTobeLinePath)
 */
export function listTobeJumpMarks(lines: readonly Pick<TobeLine, "id" | "place">[]): Set<number> {
  const marks = new Set<number>();
  let lastTable: string | null = null;
  for (const line of lines) {
    const place = line.place ?? null;
    if (place === null || place.xml_path === "") {
      lastTable = null;
      continue;
    }
    if (place.kind === "figure") {
      marks.add(line.id);
      lastTable = null;
    } else if (place.xml_path !== lastTable) {
      marks.add(line.id);
      lastTable = place.xml_path;
    }
  }
  return marks;
}

/** 짚기가 끝나는 열쇠 - 커서 묶음 · 고른 줄 · 고른 섹션 · 가리킨 섹션이 바뀌면 판은 다시 고름을 따른다 */
export function formatJumpBasis(pick: { cursor: number | null; lines: readonly number[] }, pickedNodeId: number | null, pointedNodeId: number | null): string {
  return [pick.cursor ?? "-", pick.lines.join(","), pickedNodeId ?? "-", pointedNodeId ?? "-"].join("|");
}

/** 지금도 살아 있는 그 판의 짚기 - 고름이 바뀌었거나 다른 판의 것이면 null */
export function pickActiveJump(jump: PreviewJump | null, side: JumpSide, basis: string): PreviewJump | null {
  return jump !== null && jump.side === side && jump.basis === basis ? jump : null;
}

export interface AsisPreviewSubject {
  document: AsisDocument;
  lineIds: readonly number[];
  jump: JumpLead | null;
}

/** As-is 판에 짚기를 얹는다 - 같은 문서면 고른 줄 칠은 그대로 두고 그 자리로 가고, 다른 문서(펼쳐 본 다른 문서의 그림)면 그 문서를 연다(칠 없이) */
export function applyAsisJump(subject: { document: AsisDocument; lineIds: readonly number[] } | null, jump: PreviewJump | null, documents: readonly AsisDocument[]): AsisPreviewSubject | null {
  if (jump === null) return subject === null ? null : { ...subject, jump: null };
  const lead = { path: jump.path, seq: jump.seq };
  if (subject !== null && subject.document.id === jump.documentId) return { ...subject, jump: lead };
  const document = documents.find((one) => one.id === jump.documentId);
  if (document === undefined) return subject === null ? null : { ...subject, jump: null };
  return { document, lineIds: [], jump: lead };
}

/** To-be 판에 짚기를 얹는다 - 같은 문서면 칠은 그대로 두고 그 자리로, 다른 문서면 그 줄의 섹션을 머리에 두고 그 문서를 연다(칠 없이) */
export function applyTobeJump(target: TobePreviewTarget | null, paint: TobePaint | null, jump: PreviewJump | null, index: NodeIndex): { target: TobePreviewTarget | null; paint: TobePaint | null } {
  if (jump === null) return { target, paint };
  const lead = { path: jump.path, seq: jump.seq };
  if (paint !== null && paint.documentId === jump.documentId) return { target, paint: { ...paint, jump: lead } };
  const info = jump.nodeId === null ? undefined : index.get(jump.nodeId);
  if (jump.nodeId === null || info === undefined || info.document.id !== jump.documentId) return { target, paint };
  return {
    target: { nodeId: jump.nodeId, documentLabel: info.document.doc_no || info.document.title, nodeLabel: info.node.label, isSent: false },
    paint: { documentId: jump.documentId, leadId: jump.nodeId, strongIds: [], softIds: [], jump: lead },
  };
}
