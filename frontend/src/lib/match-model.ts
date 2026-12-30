// 바닥 시트 Match 탭의 순수 셈 - 서버가 보낸 카드(ParagraphState.cards)를 결과 표와 같은 행으로 편다(사용자 결정 2026-12-30): 한 행이 As-is 줄, 그 안의 줄이 간 To-be 문단 하나.
// 어느 카드가 한 행인지(row_id) · 바뀜 · 빈 칸은 서버가 정하고, To-be Step No.의 글은 결과 표의 것을 그대로 읽는다. 오른쪽 단추 메뉴가 갈 곳(Match · 문단 탭)도 여기서 센다.
import type { ParagraphState, Recheck, RowCard, TargetRemoved } from "./api-assign";
import type { PreviewSheet, RowLayout } from "./api-export";
import type { Side } from "./api-paragraphs";
import { formatLineTargetLabel, listCardTodos, type TodoTone } from "./assign-model";
import { listBodyLines, type ParagraphIndex, type ParagraphInfo } from "./paragraph-model";
import { describeCardState, groupRowCards, type CardStateChip } from "./row-card-model";
import type { SheetNav, SheetPlace, SheetSpot } from "./sheet-nav";

/** 열의 자리(data-c) - 머리 글은 결과 표처럼 화면 언어와 상관없이 영어다 */
export const MATCH_COLUMNS = { asisStep: 0, asisText: 1, doc: 2, step: 3, text: 4, state: 5 } as const;
export const MATCH_HEADERS = ["Step No.", "Text", "Doc No.", "Step No.", "Text", "State"] as const;
/** 결과 표의 Deleted 행과 같은 글 */
const DELETED_TEXT = "Deleted";

/** 행 안의 한 줄 = 간 To-be 문단 하나(카드 하나) */
export interface MatchPlace {
  cardId: number;
  /** Deleted로 보낸 카드는 null */
  targetId: number | null;
  documentId: number | null;
  docNo: string;
  /** 이 행에서 그 문서의 첫 줄 - 문서 번호는 여기에만 적고, 앞 문서와는 점선으로 가른다 */
  isDocStart: boolean;
  step: string;
  title: string;
  /** 문단 대상은 첫 내용 줄(대표 줄 다음), 줄 대상은 그 줄들의 글 */
  text: string;
  /** 바뀜 · 같음 - 문서째 물려받은 카드와 Deleted는 null */
  state: CardStateChip | null;
  /** 문서째 보내 물려받은 카드(서버 editable: false) */
  isInherited: boolean;
}

export interface MatchRow {
  paragraphId: number;
  /** 문단 안 차례(0부터) - 0이 문단의 첫 행 */
  at: number;
  /** 문단 번호(첫 행만) */
  label: string;
  /** 대표 줄의 제목 - 이 행이 대표 줄을 덮지 않으면 빈 글 */
  head: string;
  body: string;
  /** 윗행과 덮는 줄이 같다(To-be마다 한 행일 때) - 글을 되풀이하지 않는다 */
  isSameLines: boolean;
  /** 보내지 않은 행은 빈 목록 */
  places: MatchPlace[];
  /** 행의 빈 칸 - 결과 표의 그 행과 같다 */
  todos: readonly TodoTone[];
  /** 내용 줄이 없는 문단(그림뿐)이고 보낸 곳도 없다 */
  isEmpty: boolean;
  /** 보낸 곳의 To-be 문서가 지워진 까닭(D25) - 문단의 첫 행만 */
  removal: TargetRemoved | null;
  /** 파일이 바뀌어 다시 확인할 문단 - 문단의 첫 행만 */
  recheck?: Recheck;
}

/** 결과 표가 쓰는 To-be Step No. 글 - 줄여 쓴 것까지 그대로. 카드로 찾고, 문서째 보낸 곳(카드 없음)은 두 문단으로 찾는다 */
export interface StepTexts {
  byCard: ReadonlyMap<number, string>;
  byPair: ReadonlyMap<string, string>;
}

const pairKey = (asisId: number, tobeId: number) => `${asisId}|${tobeId}`;

export function readStepTexts(sheet: PreviewSheet | null | undefined): StepTexts {
  const byCard = new Map<number, string>();
  const byPair = new Map<string, string>();
  for (const { meta } of sheet?.rows ?? []) {
    for (const step of (meta?.groups ?? []).flatMap((group) => group.steps)) {
      for (const place of step.places) if (place.card_id !== null) byCard.set(place.card_id, place.levels[place.level] ?? step.text);
      if (meta?.paragraph_id != null) for (const id of step.paragraph_ids) byPair.set(pairKey(meta.paragraph_id, id), step.text);
    }
  }
  return { byCard, byPair };
}

/** 전체 Step No.(`Chapter 1, 1.2`) - 결과 표에 아직 없는 곳에 쓴다(받는 중이거나 실린 행 밖). 번호 없는 문단은 제목 */
function formatStepPath(info: ParagraphInfo, index: ParagraphIndex): string {
  const labels: string[] = [];
  let at: ParagraphInfo | undefined = info;
  while (at !== undefined) {
    labels.unshift(at.paragraph.label || at.paragraph.title);
    at = at.parentId === null ? undefined : index.get(at.parentId);
  }
  return labels.filter(Boolean).join(", ");
}

const formatDoc = (info: ParagraphInfo) => info.document.doc_no || info.document.title;

/** 펼친 줄 가운데 보이는 내용 줄의 글(대표 줄 뺌) */
function listBodyTexts(info: ParagraphInfo): string[] {
  return listBodyLines(info, false)
    .filter((line) => line.is_content)
    .map((line) => line.text.trim());
}

function describePlace(card: RowCard, asisId: number, index: ParagraphIndex, steps: StepTexts): MatchPlace {
  const isInherited = !card.editable;
  const base = { cardId: card.id, isDocStart: true, state: isInherited ? null : describeCardState(card), isInherited };
  if (card.target_kind === "deleted" || card.target_paragraph_id === null) return { ...base, targetId: null, documentId: null, docNo: DELETED_TEXT, step: DELETED_TEXT, title: "", text: "" };
  const targetId = card.target_paragraph_id;
  const info = index.get(targetId);
  // 문단 표를 다시 읽는 사이 아직 없는 대상 - 빈 칸(Deleted로 읽히지 않게)
  if (info === undefined) return { ...base, targetId, documentId: null, docNo: "", step: "", title: "", text: "" };
  const picked = new Set(card.target_line_ids);
  const lines = card.target_kind === "line" ? info.lines.filter((line) => picked.has(line.id)) : [];
  const path = formatStepPath(info, index);
  return {
    ...base, targetId, documentId: info.document.id, docNo: formatDoc(info), title: info.paragraph.title,
    step: steps.byCard.get(card.id) ?? steps.byPair.get(pairKey(asisId, targetId)) ?? (lines.length === 0 ? path : formatLineTargetLabel(path, lines)),
    text: lines.length > 0 ? lines.map((line) => line.text.trim()).join(" ") : (listBodyTexts(info)[0] ?? ""),
  };
}

/** 결과 표와 같은 차례(To-be 문서 · 문단)로 놓고 문서의 첫 줄을 표시한다 */
function sortPlaces(places: readonly MatchPlace[], order: ReadonlyMap<number, number>): MatchPlace[] {
  const rank = (place: MatchPlace) => (place.targetId === null ? Number.MAX_SAFE_INTEGER : (order.get(place.targetId) ?? Number.MAX_SAFE_INTEGER));
  return [...places].sort((a, b) => rank(a) - rank(b)).map((place, at, all) => ({ ...place, isDocStart: at === 0 || place.documentId === null || all[at - 1].documentId !== place.documentId }));
}

interface MatchPiece {
  lineIds: readonly number[];
  cards: readonly RowCard[];
  todos: readonly TodoTone[];
}

/**
 * 문단 하나의 행 조각 - 서버가 한 행이라 한 카드들(row_id)마다 하나(To-be마다 한 행이면 카드마다), 그리고 서버가 대상 없음으로 푼 줄(line_targets의
 * 빈 목록)이 이어진 덩어리마다 하나(Partial). 카드가 없는 문단은 문단째 한 조각. 줄 차례로 늘어놓는다
 */
function listMatchPieces(info: ParagraphInfo, state: ParagraphState | undefined, layout: RowLayout): MatchPiece[] {
  const cards = state?.cards ?? [];
  if (cards.length === 0) return [{ lineIds: [], cards: [], todos: [] }];
  const pieces: MatchPiece[] = layout === "one"
    ? groupRowCards(cards).map((group) => ({ lineIds: group.cards[0].line_ids, cards: group.cards, todos: listCardTodos(group.merged) }))
    : cards.map((card) => ({ lineIds: card.line_ids, cards: [card], todos: listCardTodos(card) }));
  const lineTargets = state?.line_targets ?? null;
  if (lineTargets !== null) {
    let run: number[] = [];
    for (const line of info.lines) {
      const resolved = lineTargets[String(line.id)];
      if (resolved === undefined) continue;
      if (resolved.length === 0) run.push(line.id);
      else if (run.length > 0) {
        pieces.push({ lineIds: run, cards: [], todos: [] });
        run = [];
      }
    }
    if (run.length > 0) pieces.push({ lineIds: run, cards: [], todos: [] });
  }
  const order = new Map(info.lines.map((line, at) => [line.id, at]));
  const firstAt = (piece: MatchPiece) => Math.min(...piece.lineIds.map((id) => order.get(id) ?? Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  // 줄 없는 카드(그림뿐 문단의 머리 카드)는 맨 앞 - 정렬은 안정적이라 같은 자리끼리는 서버 차례 그대로
  return pieces.map((piece) => ({ piece, at: piece.lineIds.length === 0 ? -1 : firstAt(piece) })).sort((a, b) => a.at - b.at).map(({ piece }) => piece);
}

/** 조각이 덮는 줄의 글 - 줄이 없으면(문단째) 문단 전체 */
function readPieceText(info: ParagraphInfo, lineIds: readonly number[]): { head: string; body: string } {
  const title = info.paragraph.title.trim();
  if (lineIds.length === 0) return { head: title, body: listBodyTexts(info).join(" ") };
  const picked = new Set(lineIds);
  const lines = info.lines.filter((line) => picked.has(line.id));
  return {
    head: lines.some((line) => line.id === info.paragraph.head_line_id) ? title : "",
    body: lines.filter((line) => line.id !== info.paragraph.head_line_id).map((line) => line.text.trim()).filter(Boolean).join(" "),
  };
}

const hasSameLines = (a: MatchPiece, b: MatchPiece) => a.lineIds.length === b.lineIds.length && a.lineIds.every((id) => b.lineIds.includes(id));

interface MatchSource {
  /** As-is 문단(문서 · 문단 차례) */
  infos: readonly ParagraphInfo[];
  documentId: number | null;
  states: ReadonlyMap<number, ParagraphState>;
  tobeIndex: ParagraphIndex;
  layout: RowLayout;
  steps: StepTexts;
}

/** Match 탭의 행 - 그 As-is 문서의 문단 차례로. 숨은 문단은 뺀다 */
export function buildMatchRows({ infos, documentId, states, tobeIndex, layout, steps }: MatchSource): MatchRow[] {
  const order = new Map([...tobeIndex.keys()].map((id, at) => [id, at]));
  return infos
    .filter((info) => info.document.id === documentId && !info.paragraph.hidden)
    .flatMap((info) => {
      const id = info.paragraph.id;
      const state = states.get(id);
      const pieces = listMatchPieces(info, state, layout);
      return pieces.map((piece, at): MatchRow => ({
        paragraphId: id,
        at,
        label: at === 0 ? info.paragraph.label : "",
        ...readPieceText(info, piece.lineIds),
        isSameLines: at > 0 && hasSameLines(piece, pieces[at - 1]),
        places: sortPlaces(piece.cards.map((card) => describePlace(card, id, tobeIndex, steps)), order),
        todos: piece.todos,
        isEmpty: piece.cards.length === 0 && state?.state === "empty",
        removal: at === 0 ? (state?.target_removed ?? null) : null,
        ...(at === 0 && state?.recheck ? { recheck: state.recheck } : {}),
      }));
    });
}

const TARGET_COLUMNS: ReadonlySet<number> = new Set([MATCH_COLUMNS.doc, MATCH_COLUMNS.step, MATCH_COLUMNS.text]);

/** Match의 오른쪽 단추 메뉴 - 결과 표와 같은 규칙: To-be 칸이면 짚은 줄의 문단만, 다른 칸이면 행의 To-be 전부 */
export function buildMatchNav(rows: readonly MatchRow[], asisDoc: string, asisIndex: ParagraphIndex, spot: SheetSpot): SheetNav | null {
  const row = rows[spot.row];
  if (row === undefined) return null;
  const readStep = (item: MatchRow) => asisIndex.get(item.paragraphId)?.paragraph.label ?? "";
  const placed = row.places.filter((place) => place.targetId !== null);
  const at = row.places[spot.line];
  const pointed = TARGET_COLUMNS.has(spot.column) && at !== undefined ? placed.filter((place) => place === at) : placed;
  const [documentId, ...others] = new Set(pointed.map((place) => place.documentId));
  const docNo = pointed[0]?.docNo ?? "";
  const found = documentId == null || others.length > 0 ? [] : rows.flatMap((item, index) =>
    item.places.some((place) => place.documentId === documentId) ? [{ index, doc: asisDoc, step: readStep(item), text: item.head || item.body, isHere: index === spot.row }] : [],
  );
  return {
    asis: [{ paragraphId: row.paragraphId, doc: asisDoc, step: readStep(row) }],
    tobe: pointed.flatMap(({ targetId, docNo: doc, step }) => (targetId === null ? [] : [{ paragraphId: targetId, doc, step }])),
    doc: found.length < 2 ? null : { docNo, rows: found },
  };
}

interface ParagraphNavSource {
  side: Side;
  states: ReadonlyMap<number, ParagraphState>;
  asisIndex: ParagraphIndex;
  tobeIndex: ParagraphIndex;
  steps: StepTexts;
}

/** 문단 탭의 오른쪽 단추 메뉴 - 그 문단과, As-is면 간 To-be들 · To-be면 거기로 온 As-is들 */
export function buildParagraphNav(paragraphId: number, { side, states, asisIndex, tobeIndex, steps }: ParagraphNavSource): SheetNav | null {
  const asisPlace = (id: number): SheetPlace[] => {
    const info = asisIndex.get(id);
    return info === undefined ? [] : [{ paragraphId: id, doc: formatDoc(info), step: info.paragraph.label || info.paragraph.title }];
  };
  const tobePlace = (id: number, step?: string): SheetPlace[] => {
    const info = tobeIndex.get(id);
    return info === undefined ? [] : [{ paragraphId: id, doc: formatDoc(info), step: step ?? formatStepPath(info, tobeIndex) }];
  };
  if (side === "tobe") {
    const tobe = tobePlace(paragraphId);
    const from = [...asisIndex.keys()].filter((id) => states.get(id)?.cards.some((card) => card.target_paragraph_id === paragraphId) === true);
    return tobe.length === 0 ? null : { asis: from.flatMap(asisPlace), tobe, doc: null };
  }
  const asis = asisPlace(paragraphId);
  const order = new Map([...tobeIndex.keys()].map((id, at) => [id, at]));
  const targets = [...new Set((states.get(paragraphId)?.cards ?? []).flatMap((card) => card.target_paragraph_id ?? []))].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  return asis.length === 0 ? null : { asis, tobe: targets.flatMap((id) => tobePlace(id, steps.byPair.get(pairKey(paragraphId, id)))), doc: null };
}
