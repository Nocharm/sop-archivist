// 시험용 합성 문단 자료 - 두 쪽 문서(SideDocument)를 짧게 짓는다. 시험 파일만 읽는다(글은 모두 합성).
import type { Paragraph, ParagraphLine, Side, SideDocument } from "./api-paragraphs";

export interface ParagraphSpec {
  id: number;
  /** 1부터 - 깊이는 이 값으로 정해진다 */
  level: number;
  label: string;
  title?: string;
  /** 문단의 줄 id(첫 줄이 대표 줄) - 없으면 id * 10 하나 */
  lines?: readonly number[];
  extra?: Partial<Paragraph>;
}

export function makeParagraph(spec: ParagraphSpec): Paragraph {
  const lines = spec.lines ?? [spec.id * 10];
  return {
    id: spec.id,
    order_index: spec.id,
    level: spec.level,
    label: spec.label,
    label_kind: spec.label === "" ? "none" : spec.label.startsWith("Chapter") ? "chapter" : "clause",
    title: spec.title ?? spec.label,
    head_line_id: lines[0] ?? null,
    hidden: false,
    order_break: false,
    order_break_from: "",
    counts: { lines: lines.length, hidden_lines: 0 },
    can_attach_up: false,
    can_send_down: false,
    can_start: false,
    ...spec.extra,
  };
}

export function makeLine(id: number, paragraphId: number, extra: Partial<ParagraphLine> = {}): ParagraphLine {
  const kind = extra.kind ?? "sentence";
  const text = extra.text ?? `Synthetic line ${id}.`;
  return {
    // 서버 is_content_line의 보통 문단 꼴(시험 자료만 - 화면은 서버 값을 읽는다)
    is_content: text.trim() !== "" && (kind === "heading" || kind === "sentence" || kind === "cell"),
    marker: "",
    id,
    paragraph_id: paragraphId,
    order_index: id,
    part: "body",
    kind: "sentence",
    lang: "en",
    text: `Synthetic line ${id}.`,
    number: null,
    number_hidden_len: 0,
    hidden: false,
    is_head: false,
    is_ref: false,
    block_seq: id,
    xml_path: "",
    table_index: null,
    row_index: null,
    col_index: null,
    icon_tokens: [],
    edited: false,
    ...extra,
  };
}

/** 문서 하나 - 문단 차례대로, 줄은 문단마다 spec.lines(첫 줄이 대표 줄) */
export function makeDocument(id: number, side: Side, docNo: string, specs: readonly ParagraphSpec[]): SideDocument {
  const paragraphs = specs.map(makeParagraph);
  const lines = specs.flatMap((spec) => (spec.lines ?? [spec.id * 10]).map((lineId, at) => makeLine(lineId, spec.id, { is_head: at === 0 })));
  return { id, side, doc_no: docNo, title: `Synthetic ${docNo}`, paragraphs, lines };
}
