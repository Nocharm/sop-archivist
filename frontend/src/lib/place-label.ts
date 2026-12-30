// 보낸 곳(To-be 문단 또는 그 문단의 줄) 하나를 부르는 말 - 인스펙터의 카드와 글쓰기 창이 함께 쓴다. 배정 화면은 문단 색인에서, 결과 표는 서버가 묶은 To-be(meta.groups)에서 읽는다.
import type { RowCard } from "./api-assign";
import type { TargetGroup } from "./api-export";
import { formatLineTargetLabel } from "./assign-model";
import { findLineOwner, formatParagraphLabel, formatParagraphLabelWithDoc, listBodyLines, type ParagraphIndex } from "./paragraph-model";

export interface PlaceLabel {
  cardId: number;
  /** Tree의 그 문단 - Deleted와 아직 받지 못한 문단은 null */
  paragraphId: number | null;
  /** 문서 번호부터 이은 경로 */
  path: string;
  docNo: string;
  docTitle: string;
  step: string;
  title: string;
  firstText: string;
}

/** 문단 대상은 그 문단, 줄 대상은 그 줄들의 지금 문단과 그 줄(경로 끝 ` · 1)`). 문단 표를 다시 읽는 사이 아직 없는 대상은 #id(Deleted로 읽히지 않게) */
export function readPlaceLabel(card: RowCard, tobeIndex: ParagraphIndex, deleted: string): PlaceLabel {
  const empty = { cardId: card.id, paragraphId: null, docNo: "", docTitle: "", title: "", firstText: "" };
  if (card.target_kind === "deleted") return { ...empty, path: deleted, step: deleted };
  const owned = card.target_line_ids.flatMap((id) => findLineOwner(tobeIndex, id) ?? []);
  const info = card.target_kind === "line" ? owned[0]?.info : card.target_paragraph_id === null ? undefined : tobeIndex.get(card.target_paragraph_id);
  if (info === undefined) {
    const name = `#${card.target_line_ids[0] ?? card.target_paragraph_id ?? ""}`;
    return { ...empty, paragraphId: card.target_paragraph_id, path: name, step: name };
  }
  const { id, title } = info.paragraph;
  const lines = owned.map((owner) => owner.line);
  const name = (label: string) => (card.target_kind === "line" ? formatLineTargetLabel(label, lines) : label);
  return {
    cardId: card.id,
    paragraphId: id,
    path: name(formatParagraphLabelWithDoc(id, tobeIndex)),
    docNo: info.document.doc_no || info.document.title,
    docTitle: info.document.doc_no === "" ? "" : info.document.title,
    step: name(formatParagraphLabel(id, tobeIndex)),
    title,
    firstText: lines[0]?.text ?? listBodyLines(info, false).find((line) => line.is_content)?.text ?? "",
  };
}

/** 결과 표의 행에서 - Doc No. · Title 칸과 같은 글이고, Step No.는 표에서 줄여 썼어도 전체 글이다(어디인지 가려야 하는 자리) */
export function readRowPlace(card: RowCard, groups: readonly TargetGroup[], deleted: string): PlaceLabel {
  const id = card.target_paragraph_id;
  const group = id === null ? undefined : groups.find((item) => item.docs.some((doc) => doc.paragraph_ids.includes(id)));
  const doc = group?.docs.find((item) => id !== null && item.paragraph_ids.includes(id));
  const place = groups.flatMap((item) => item.steps.flatMap((step) => step.places)).find((item) => item.card_id === card.id);
  const step = card.target_kind === "deleted" ? deleted : (place?.levels[0] ?? group?.steps.find((item) => id !== null && item.paragraph_ids.includes(id))?.text ?? "");
  return { cardId: card.id, paragraphId: id, path: [doc?.doc_no ?? "", step].filter((part) => part !== "").join(" › "), docNo: doc?.doc_no ?? "", docTitle: doc?.title ?? "", step, title: "", firstText: "" };
}
