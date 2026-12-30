// 보낸 곳 카드(Excel 행 하나)의 순수 모델 - 고른 줄이 든 카드 고르기, 카드를 고치는 명령, 비교 줄 접기, Pick list 플라이아웃의 항목과 번호.
// 어느 줄이 한 카드인지 · 바뀌었는지 · 칸이 비었는지는 서버가 정해 보낸다(RowCard - backend app/sop/row_cards.py, G15). 여기는 고르기와 글 짓기뿐이다.
import type {
  BundleJustification,
  CompareLine,
  EnteredTexts,
  MappingCompare,
  MappingRow,
  ParagraphState,
  PickField,
  PickLists,
  PickText,
  RowCard,
  RowEditOp,
  SummaryInput,
  SummaryStyle,
  SummarySuggestion,
  TextLang,
  TextSegment,
} from "./api-assign";
import { CHANGE_SUMMARY_MAX, JUSTIFICATION_EXTRA_MAX, PICK_FIELDS, SUMMARY_STYLES } from "./api-assign";
import type { AssignCommand } from "./assign-model";

/** 무엇의 칸인가 - 카드 하나, 또는 다음에 보낼 것에 실을 사유("next") */
export type CardRef = number | "next";

export interface CardPanel {
  card: CardRef;
  kind: PickField;
}

/** 플라이아웃이 붙는 단추를 찾는 이름 - 단추의 data-fly 값 */
export function getFlyAnchor(card: CardRef | "dialog" | "fill" | "cell", kind: PickField): string {
  return `${card}:${kind}`;
}

// --- 카드 고르기 ---

/** 고른 것의 카드 - 줄을 골랐으면 그 줄이 하나라도 든 카드, 문단이면 그 문단의 카드 전부. 문서째 보낸 카드는 고치지 못해 뺀다(물려받은 칩이 말한다) */
export function listPickedCards(state: ParagraphState | undefined, lineIds: readonly number[]): RowCard[] {
  const cards = (state?.cards ?? []).filter((card) => card.editable);
  if (lineIds.length === 0) return cards;
  const picked = new Set(lineIds);
  return cards.filter((card) => card.line_ids.some((id) => picked.has(id)));
}

/** 한 행에 모이는 카드들 - 인스펙터는 이것 하나를 카드 하나로 그리고, 글도 여기에 함께 쓴다(사용자 결정 2026-12-30). 카드가 하나면 그 카드 그대로다 */
export interface CardGroup {
  /** 첫 카드의 id - 화면이 이 카드를 부르는 이름 */
  id: number;
  cards: readonly RowCard[];
  merged: RowCard;
}

/** 같은 As-is 줄이 간 To-be끼리 - 어느 카드가 한 행인지는 서버가 정한다(row_id) */
export function groupRowCards(cards: readonly RowCard[]): CardGroup[] {
  const byRow = new Map<number, RowCard[]>();
  for (const card of cards) byRow.set(card.row_id, [...(byRow.get(card.row_id) ?? []), card]);
  return [...byRow.values()].flatMap((items) => {
    const merged = mergeRowCards(items);
    return merged === null ? [] : [{ id: items[0].id, cards: items, merged }];
  });
}

/** 글쇠가 듣는 카드 - 마지막으로 만진 카드, 없으면 맨 위 */
export function pickActiveGroup(groups: readonly CardGroup[], touchedId: number | null): CardGroup | null {
  return groups.find((group) => group.id === touchedId) ?? groups[0] ?? null;
}

/** 저장 op에 싣는 차례 - 바뀐 카드가 먼저다(비교 글 · AI 글은 첫 카드의 것으로 읽는다) */
export function listWriteIds(cards: readonly RowCard[]): number[] {
  return [...cards.filter((card) => card.state === "changed"), ...cards.filter((card) => card.state !== "changed")].map((card) => card.id);
}

/** To-be마다 글이 다른가 - 쓰지 않은 곳도 다른 것으로 친다(서버의 나누기 판정과 같다) */
export function isWrittenApart(cards: readonly RowCard[], field: PickField): boolean {
  return new Set(cards.map((card) => readSavedTexts(card)[field].text.trim())).size > 1;
}

export interface PlaceText {
  text: string;
  segments: readonly TextSegment[] | null;
  cardIds: number[];
}

/** 그 칸에 쓴 글들 - 같은 글은 하나로, 빈 글은 뺀다. 둘 이상이면 To-be마다 글이 다르다 */
export function listPlaceTexts(cards: readonly RowCard[], field: PickField): PlaceText[] {
  const found = new Map<string, PlaceText>();
  for (const card of cards) {
    const text = (field === "justification" ? card.justification : (card.change_summary?.text ?? "")).trim();
    if (text === "") continue;
    const same = found.get(text);
    if (same !== undefined) same.cardIds.push(card.id);
    else found.set(text, { text, segments: field === "change_summary" ? (card.change_summary?.segments ?? null) : null, cardIds: [card.id] });
  }
  return [...found.values()];
}

/** × 빼기가 지울 매핑 행 - 문단을 골랐으면 그 문단과 안 줄의 행, 줄을 골랐으면 그 줄들의 행만(문단째 보낸 카드는 줄에서 뺄 수 없다 - 빈 목록) */
export function listRemovableIds(card: RowCard, rows: ReadonlyMap<number, MappingRow>, lineIds: readonly number[]): number[] {
  const picked = new Set(lineIds);
  return card.mapping_ids.filter((id) => {
    const row = rows.get(id);
    if (row === undefined || row.source_kind === "document") return false;
    return picked.size === 0 || (row.source_kind === "line" && picked.has(row.source_id));
  });
}

export interface CardStateChip {
  tone: "same" | "changed";
  labelKey: "assign.unchanged.same" | "assign.unchanged.changed";
  /** 사람이 판정을 뒤집었다 */
  byHuman: boolean;
}

/** 견줄 As-is가 있는 카드인가 - New 탭에서 실은 카드(새로 더함)는 As-is 줄이 없다. Compare와 바뀜 칩이 이것을 본다 */
export function hasAsisLines(card: RowCard): boolean {
  return card.line_ids.length > 0;
}

/** 카드의 바뀌지 않음 칩 - 판정하지 않는 카드(Deleted)와 As-is가 없는 카드는 null */
export function describeCardState(card: RowCard): CardStateChip | null {
  if (card.state === null || !hasAsisLines(card)) return null;
  return { tone: card.state, labelKey: card.state === "same" ? "assign.unchanged.same" : "assign.unchanged.changed", byHuman: card.override !== null };
}

// --- 명령 ---

/** 카드의 칸을 고친다 - 칩은 그대로라 낙관 표시가 없다. 저장 한 번 = 되돌리기 한 번 */
export function buildRowEditCommand(cardId: number, change: Omit<RowEditOp, "op" | "mapping_id">, alsoIds: readonly number[] = []): AssignCommand {
  return { type: "save", ops: [buildRowEditOp(cardId, alsoIds, change)], sources: [], pick: null };
}

/** 행 하나를 고치는 op - alsoIds는 한 행에 모인 다른 To-be의 카드(같은 글, 되돌리기 한 번) */
export function buildRowEditOp(cardId: number, alsoIds: readonly number[], change: Omit<RowEditOp, "op" | "mapping_id">): RowEditOp {
  return { op: "edit_row", mapping_id: cardId, ...(alsoIds.length === 0 ? {} : { also_ids: [...alsoIds] }), ...change };
}

/** 그 칸을 써야 하는데 빈 카드들(서버 판정) - 글이 같은(Same text) 카드의 빈 칸은 두어도 된다 */
export function listBlankCards(cards: readonly RowCard[], field: PickField): RowCard[] {
  return cards.filter((card) => (field === "justification" ? card.no_justification : card.no_change_summary));
}

/** 한 행에 모인 카드들을 창이 읽을 카드 하나로 - 견줄 것이 있는(바뀐) 카드가 먼저고, 글이 다르면 표와 같이 줄바꿈으로 잇는다. 빈 칸 표시는 한 곳이라도 비었으면 */
export function mergeRowCards(cards: readonly RowCard[]): RowCard | null {
  const lead = cards.find((card) => card.state === "changed") ?? cards[0];
  if (lead === undefined || cards.length === 1) return lead ?? null;
  const text = joinDistinct(cards.map((card) => card.change_summary?.text ?? ""));
  const summary = lead.change_summary ?? cards.find((card) => card.change_summary !== null)?.change_summary ?? null;
  const justification = joinDistinct(cards.map((card) => card.justification));
  const stale = cards.some((card) => card.change_summary?.stale === true);
  return {
    ...lead,
    override: cards.find((card) => card.override !== null)?.override ?? null,
    justification,
    no_justification: listBlankCards(cards, "justification").length > 0,
    change_summary: summary === null ? null : { ...summary, stale, text, segments: summary.text === text ? summary.segments : null },
    no_change_summary: listBlankCards(cards, "change_summary").length > 0,
  };
}

/** 같은 글은 한 번만 - 서버가 한 칸으로 잇는 것과 같은 차례 */
function joinDistinct(texts: readonly string[]): string {
  return [...new Set(texts.map((text) => text.trim()).filter((text) => text !== ""))].join("\n");
}

const EDIT_OPS_MAX = 10; // 저장 하나의 op 상한(서버 MappingSaveIn) - 넘는 카드는 다음 저장으로

/**
 * 카드를 고친다 - 여럿을 골랐으면(together) 사유는 고른 카드 모두에, Change summary는 그 카드에만. 그 카드가 고른 것에 없으면 하나만 고친다.
 * 카드마다 edit_row 하나라 많으면 저장을 나눈다(되돌리기도 그만큼)
 */
export function buildCardEditCommands(cardId: number, together: readonly number[], change: Omit<RowEditOp, "op" | "mapping_id">): AssignCommand[] {
  const { justification_extra, justification_base, justification_from } = change;
  if (justification_extra === undefined || !together.includes(cardId)) return [buildRowEditCommand(cardId, change)];
  // AI가 쓴 사유라는 표도 함께 간다 - 빠지면 다른 카드에는 사람의 글로 남아 Pick list 후보에 오른다
  const shared = {
    justification_extra,
    ...(justification_base === undefined ? {} : { justification_base }),
    ...(justification_from === undefined ? {} : { justification_from }),
  };
  const ops: RowEditOp[] = together.map((id) => ({ op: "edit_row", mapping_id: id, ...(id === cardId ? change : shared) }));
  const commands: AssignCommand[] = [];
  for (let at = 0; at < ops.length; at += EDIT_OPS_MAX) commands.push({ type: "save", ops: ops.slice(at, at + EDIT_OPS_MAX), sources: [], pick: null });
  return commands;
}

/** 창이 저장할 것 하나 - 그 카드들에 같은 글. cardIds의 첫째가 비교 글 · AI 글이 온 카드다 */
export interface RowEdit {
  cardIds: readonly number[];
  change: RowTextChange;
  /** 사람이 고친 글이 아니라 빈 To-be에 이미 있는 글을 채우는 것 - 있던 글을 바꾸지 않는다(서버가 쓸 때 다시 본다, only_blank) */
  isFill?: true;
}

/** 저장 하나에 들어가는 만큼씩 나눈 op들 - To-be마다 따로 쓴 글도 되도록 저장 한 번 = 되돌리기 한 번 */
export function chunkRowEdits(edits: readonly RowEdit[]): RowEditOp[][] {
  const ops = edits.map(({ cardIds, change, isFill }) => buildRowEditOp(cardIds[0], cardIds.slice(1), isFill === true ? { ...change, only_blank: true } : change));
  return Array.from({ length: Math.ceil(ops.length / EDIT_OPS_MAX) }, (_, at) => ops.slice(at * EDIT_OPS_MAX, (at + 1) * EDIT_OPS_MAX));
}

export function buildRowEditCommands(edits: readonly RowEdit[]): AssignCommand[] {
  return chunkRowEdits(edits).map((ops) => ({ type: "save", ops, sources: [], pick: null }));
}

export function buildRemoveCommand(mappingIds: readonly number[]): AssignCommand {
  return { type: "save", ops: [{ op: "remove", mapping_ids: [...mappingIds] }], sources: [], pick: null };
}

// --- 비교 ---

const FOLD_MIN = 3; // 이만큼 이어진 같은 줄은 "같은 줄 n개" 한 줄로 접는다 - 줄이면 긴 문단의 비교가 짧아진다

export type CompareItem =
  | { type: "line"; kind: CompareLine["kind"]; segments: readonly TextSegment[]; at: number }
  /** 이어진 같은 줄 - at은 첫 줄의 자리(펼친 것을 기억하는 열쇠) */
  | { type: "fold"; at: number; n: number };

/** 비교에 그릴 줄 - 바뀐 것만이면 바뀐 곳 둘레만 남긴 조각, 전부면 온 글에 긴 같은 줄은 접어서 */
export function listCompareItems(lines: readonly CompareLine[], showAll: boolean, opened: ReadonlySet<number>): CompareItem[] {
  const items: CompareItem[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at];
    if (line.kind !== "same") {
      items.push({ type: "line", kind: line.kind, segments: showAll || line.short.length === 0 ? line.segments : line.short, at });
      at += 1;
      continue;
    }
    let end = at;
    while (end < lines.length && lines[end].kind === "same") end += 1;
    if (showAll) {
      if (end - at >= FOLD_MIN && !opened.has(at)) items.push({ type: "fold", at, n: end - at });
      else for (let index = at; index < end; index += 1) items.push({ type: "line", kind: "same", segments: lines[index].segments, at: index });
    }
    at = end;
  }
  return items;
}

// --- Pick list ---

const BLANK = /_{2,}/; // 채울 빈칸 - 밑줄 둘 이상

/** 빈칸(`__`)의 자리 - 없으면 null. 든 문구는 바로 넣지 않고 창을 열어 첫 빈칸을 고른 채 둔다 */
export function findBlank(text: string): { start: number; end: number } | null {
  const found = BLANK.exec(text);
  return found === null ? null : { start: found.index, end: found.index + found[0].length };
}

/** 빈칸을 밑줄 자리로 그리게 나눈 조각 */
export function splitBlanks(text: string): { text: string; isBlank: boolean }[] {
  return text
    .split(/(_{2,})/)
    .filter((part) => part !== "")
    .map((part) => ({ text: part, isBlank: BLANK.test(part) }));
}

/** compare는 목록에 없다 - 창의 [Enter as Change summary]가 넣은 글이다 */
export type PickSection = "ai" | "list" | "bundle" | "compare";

export interface PickItem {
  section: PickSection;
  text: string;
  /** AI 요약의 쓰는 법 */
  style: SummaryStyle | null;
  lang: TextLang | null;
  /** 이 묶음에서 그 글을 쓴 행 수 - bundle만 */
  rows: number;
  /** 원문에 없는 숫자(서버 판정) - 한 줄로 알린다 */
  numbers: readonly string[];
  /** 다른 언어로 쓴 이 묶음의 사유에서 옮긴 AI 사유 */
  isFromOther: boolean;
  isBlank: boolean;
}

export interface BundleText {
  text: string;
  lang: TextLang | "";
  rows: number;
}

/** 이 묶음에서 쓴 Change summary - 비교에서 넣은 글은 그 행만의 것이라 뺀다. 많이 쓴 것부터 */
export function listBundleSummaries(states: Iterable<ParagraphState>): BundleText[] {
  const byText = new Map<string, BundleText>();
  for (const state of states) {
    for (const { change_summary: summary } of state.cards) {
      if (summary === null || summary.source === "compare") continue;
      const same = byText.get(summary.text);
      if (same !== undefined) same.rows += 1;
      else byText.set(summary.text, { text: summary.text, lang: summary.lang, rows: 1 });
    }
  }
  return [...byText.values()].sort((a, b) => b.rows - a.rows);
}

const BUNDLE_LIMIT = 8; // "이 묶음에서 쓴 글"에 보이는 수 - 늘리면 플라이아웃이 길어진다

const NO_TAGS = { style: null, lang: null, rows: 0, numbers: [], isFromOther: false } as const;

function listAiItems(field: PickField, suggestion: SummarySuggestion | null, lang: TextLang): PickItem[] {
  if (suggestion === null) return [];
  if (field === "justification") {
    const pick = suggestion.justification[lang] ?? null;
    if (pick === null) return [];
    return [{ ...NO_TAGS, section: "ai", text: pick.text, lang, numbers: pick.numbers, isFromOther: pick.origin === "bundle_other", isBlank: false }];
  }
  return SUMMARY_STYLES.flatMap((style) => {
    const text = suggestion.texts[style]?.[lang] ?? "";
    return text === "" ? [] : [{ ...NO_TAGS, section: "ai" as const, text, style, lang, numbers: suggestion.numbers[style]?.[lang] ?? [], isBlank: false }];
  });
}

export interface PickSources {
  suggestion: SummarySuggestion | null;
  lists: PickLists | null;
  /** 이 묶음의 사유(GET /justifications) */
  justifications: readonly BundleJustification[];
  /** 이 묶음의 Change summary(listBundleSummaries) */
  summaries: readonly BundleText[];
}

/** 플라이아웃의 항목 - AI 제안 · Pick list · 이 묶음에서 쓴 글 차례, 같은 글은 먼저 나온 것 하나만. 1~9는 이 차례다 */
export function listPickItems(field: PickField, sources: PickSources, lang: TextLang): PickItem[] {
  const listed: PickItem[] = (sources.lists?.[field] ?? [])
    .filter((item) => item.lang === lang)
    .map(buildListItem);
  const own: readonly BundleText[] = field === "justification" ? [...sources.justifications].sort((a, b) => b.rows - a.rows).map((item) => ({ text: item.text, lang: "", rows: item.rows })) : sources.summaries;
  const seen = new Set<string>();
  const keepFirst = (items: PickItem[]) =>
    items.filter((item) => {
      if (seen.has(item.text)) return false;
      seen.add(item.text);
      return true;
    });
  const head = keepFirst([...listAiItems(field, sources.suggestion, lang), ...listed]);
  const bundle = keepFirst(
    own.filter((item) => item.lang === "" || item.lang === lang).map((item) => ({ ...NO_TAGS, section: "bundle", text: item.text, rows: item.rows, isBlank: false })),
  );
  return [...head, ...bundle.slice(0, BUNDLE_LIMIT)];
}

/** 관리자가 정한 문구 하나 - 플라이아웃에서 고른 것과 같은 꼴 */
export function buildListItem(pick: PickText): PickItem {
  return { ...NO_TAGS, section: "list", text: pick.text, lang: pick.lang, isBlank: findBlank(pick.text) !== null };
}

const QUOTED = /\([^()]*\)|\[[^[\]]*\]|"[^"]*"|“[^”]*”|‘[^’]*’|'[^']*'|「[^」]*」/g; // backend pick_lists._QUOTED와 같다
const HANGUL = /[가-힣]/;
const KO_MIN_CHARS = 2; // 이보다 짧은 한글("수")은 아직 치는 중이다 - 묻지 않는다

/** 한글로 쓴 글인가 - 따옴표 · 괄호 안의 한글 용어를 인용한 영어 글은 아니다(서버 detect_written_lang과 같은 규칙). 추천을 보일지만 정한다 */
export function isWrittenInKorean(text: string): boolean {
  const frame = text.replace(QUOTED, " ").trim();
  return frame.length >= KO_MIN_CHARS && HANGUL.test(frame);
}

/** 고른 항목을 저장할 꼴로 - AI 글은 쓰는 법 · 언어를 함께 적고, 나머지는 Pick list에서 고른 글이다 */
export function buildPickChange(field: PickField, item: PickItem): Omit<RowEditOp, "op" | "mapping_id"> {
  if (field === "justification") {
    const base = readPickedBase(item);
    return { justification_extra: item.text, ...(item.section === "ai" ? { justification_from: "ai" as const } : {}), ...(base === null ? {} : { justification_base: base }) };
  }
  return { change_summary: buildSummaryInput(item) };
}

export function buildSummaryInput(item: PickItem): SummaryInput {
  if (item.section === "compare") return { source: "compare" }; // 글과 색은 서버가 채운다
  if (item.section === "ai" && item.style !== null && item.lang !== null) return { source: "ai", text: item.text, style: item.style, lang: item.lang };
  const base = readPickedBase(item);
  return { source: "picklist", text: item.text, ...(item.lang === null ? {} : { lang: item.lang }), ...(base === null ? {} : { base }) };
}

export interface TextDraft {
  text: string;
  /** 창 안에서 고른 항목 - 그 글 그대로 저장하면 어디서 온 글인지 남긴다 */
  picked: PickItem | null;
  /** 색 있는 비교 글이면 그 조각 - 고치지 않은 동안 창이 색으로 보인다(고치면 글만 남는다) */
  segments?: readonly TextSegment[];
}

/** 이 묶음에서 쓴 글을 골랐으면(고친 것까지) 고르기 전의 글 - 그 글이 AI · 비교에서 왔거나 그새 없어졌으면 서버가 Pick list 후보로 모으지 않는다 */
export function readPickedBase(picked: PickItem | null): string | null {
  return picked !== null && picked.section === "bundle" ? picked.text : null;
}

function buildTypedSummary(draft: TextDraft): SummaryInput {
  const { picked } = draft;
  const text = draft.text.trim();
  if (text !== "" && picked?.section === "compare") return { source: "edited", text }; // 원문이 남아 있을 수 있다 - Pick list 후보가 아니다
  if (text !== "" && picked?.section === "ai" && picked.style !== null && picked.lang !== null) return { source: "edited", text, style: picked.style, lang: picked.lang };
  const base = readPickedBase(picked);
  return { source: "manual", text, ...(text === "" || base === null ? {} : { base }) };
}

export type RowTextChange = Omit<RowEditOp, "op" | "mapping_id">;

/** 이 저장이 그 칸의 글을 쓰나 */
export function isFieldWritten(change: RowTextChange, field: PickField): boolean {
  return (field === "justification" ? change.justification_extra : change.change_summary) !== undefined;
}

/** 한 칸에 쓴 글을 저장할 꼴로 - 고른 글 그대로면 어디서 온 글인지, 고쳤으면 고친 글로(창과 표의 칸이 함께 쓴다) */
export function buildTextChange(field: PickField, draft: TextDraft): RowTextChange {
  const { text, picked } = draft;
  if (field === "change_summary") return { change_summary: picked !== null && picked.text === text ? buildSummaryInput(picked) : buildTypedSummary(draft) };
  const base = readPickedBase(picked);
  return {
    justification_extra: text.trim(),
    ...(picked !== null && picked.section === "ai" ? { justification_from: "ai" as const } : {}), // 고쳤어도 - 원문이 남아 있을 수 있어 Pick list 후보로 모으지 않는다
    ...(base === null ? {} : { justification_base: base }),
  };
}

// --- 글쓰기 창 ---

export type TextDrafts = Record<PickField, TextDraft>;

/** 창에서 쓰는 중인 것 - one은 모든 To-be에 한 글, each는 To-be(카드)마다 */
export interface DialogDraft {
  mode: "one" | "each";
  one: TextDrafts;
  each: Record<number, TextDrafts>;
  /** 바뀜 표시를 뒤집었다 - 저장할 때 함께 */
  override: "changed" | "unchanged" | null;
  /** 창에서 한 글을 골랐다 - 써야 하는 곳만이 아니라 빈 곳 모두에 그 글을 쓴다 */
  isJoined?: boolean;
  /** 저장되지 않고 남아 있던 내 글 가운데, To-be마다 글이 달라 한 글 쪽에만 둔 것 - isIn은 지금 보이는 글이 그 글에서 왔는가 */
  kept?: { field: PickField; draft: TextDraft; isIn: boolean };
}

export function readSavedTexts(card: RowCard): TextDrafts {
  const summary = card.change_summary;
  return { change_summary: { text: summary?.text ?? "", picked: null, ...(summary?.segments ? { segments: summary.segments } : {}) }, justification: { text: card.justification, picked: null } };
}

/** 창을 열 때 - To-be마다 글이 다르면 따로 쓰기로. 비교 글은 그 To-be의 것이라 다른 빈 곳에 채우지 않으니, 빈 칸이 보이게 이때도 따로다. given은 들고 온 글(Pick list의 빈칸 문구 · 표의 칸에서 쓰던 글)이라 모두에 쓰는 글이다. mine은 저장되지 않고 남아 있던 내 글 - 그 칸의 글이 To-be마다 다르면 따로 쓰기에 저마다의 글을 두고, 내 글은 한 글을 고를 때 보인다 */
export function openDialogDraft(cards: readonly RowCard[], given: Partial<TextDrafts>, mine: Partial<TextDrafts> = {}): DialogDraft {
  const merged = mergeRowCards(cards);
  const parked = PICK_FIELDS.find((field) => mine[field] !== undefined && isWrittenApart(cards, field));
  const parkedDraft = parked === undefined ? undefined : mine[parked];
  const drafts = { ...given, ...mine };
  if (parked !== undefined) delete drafts[parked];
  const isSplit =
    parked !== undefined ||
    (["change_summary", "justification"] as const).some((field) => drafts[field] === undefined && listPlaceTexts(cards, field).length > 1) ||
    (drafts.change_summary === undefined && merged?.change_summary?.segments != null && merged.no_change_summary);
  const each = Object.fromEntries(cards.map((card) => [card.id, { ...readSavedTexts(card), ...drafts }]));
  const saved = merged === null ? { change_summary: { text: "", picked: null }, justification: { text: "", picked: null } } : readSavedTexts(merged);
  const opened: DialogDraft = { mode: isSplit ? "each" : "one", one: { ...saved, ...drafts }, each, override: null };
  return parked === undefined || parkedDraft === undefined ? opened : { ...opened, one: { ...opened.one, [parked]: parkedDraft }, kept: { field: parked, draft: parkedDraft, isIn: false } };
}

/** 저장이 거절돼 카드를 다시 읽었다 - 고치지 않은 칸은 새로 저장된 글로 바꾼다(다시 누른 Save가 옛 글을 내가 쓴 글로 보내지 않게). 한 글로 쓰던 중 고치지 않은 칸의 글이 To-be마다 달라졌으면 따로 쓰기로 */
export function rebaseDialogDraft(draft: DialogDraft, before: readonly RowCard[], after: readonly RowCard[], compare: MappingCompare | null): DialogDraft {
  const [was, now] = [mergeRowCards(before), mergeRowCards(after)];
  if (was === null || now === null) return draft;
  const isUntouched = (drafts: TextDrafts, card: RowCard, field: PickField) => drafts[field].text === readSavedTexts(card)[field].text;
  const rebase = (drafts: TextDrafts, old: RowCard, fresh: RowCard): TextDrafts => ({
    change_summary: isUntouched(drafts, old, "change_summary") ? readSavedTexts(fresh).change_summary : drafts.change_summary,
    justification: isUntouched(drafts, old, "justification") ? readSavedTexts(fresh).justification : drafts.justification,
  });
  const each = after.map((card) => {
    const old = before.find((item) => item.id === card.id);
    return [card.id, old === undefined ? readSavedTexts(card) : rebase(draft.each[card.id], old, card)] as const;
  });
  const next: DialogDraft = { ...draft, one: rebase(draft.one, was, now), each: Object.fromEntries(each) };
  const isSplit = PICK_FIELDS.some((field) => isUntouched(draft.one, was, field) && listPlaceTexts(before, field).length <= 1 && listPlaceTexts(after, field).length > 1);
  return draft.mode === "one" && isSplit ? switchDialogMode(next, "each", after, compare) : next;
}

/** 비교에서 넣은 글 - 고치지 않고 저장하면 서버가 같은 글을 색과 함께 채운다 */
export function buildCompareDraft(segments: readonly TextSegment[]): TextDraft {
  const text = segments.map((segment) => segment.text).join("");
  return { text, picked: { ...NO_TAGS, section: "compare", text, isBlank: false }, segments };
}

function isCompareDraft({ text, picked }: TextDraft): boolean {
  return picked?.section === "compare" && picked.text === text;
}

/** 바뀌지 않은 행 채우기의 기본 글(사용자 결정 2026-12-29) - backend constants.NOT_APPLICABLE_TEXT와 같다. 말이 아니라 표시라 AI에 보내지 않는다 */
export const NOT_APPLICABLE = "N/A";

/** 칸에 쓰여 있는 글 - AI에 함께 보내고, AI 글을 함께 펼칠 빈 칸인지도 이것으로 본다. 비교를 그대로 넣은 글은 두 문서를 이은 것이라 치지 않는다 */
export function readWrittenText(draft: TextDraft): string {
  const text = draft.text.trim();
  return draft.segments !== undefined || isCompareDraft(draft) || text === NOT_APPLICABLE ? "" : text;
}

const ENTERED_MAX: Record<PickField, number> = { change_summary: CHANGE_SUMMARY_MAX, justification: JUSTIFICATION_EXTRA_MAX };

/** AI에 참고로 보낼 두 칸의 글 - 쓴 것이 없으면 undefined. 여러 To-be의 글을 이은 칸은 상한을 넘을 수 있어 자른다 */
export function buildEntered(drafts: TextDrafts): EnteredTexts | undefined {
  const texts = PICK_FIELDS.flatMap((field) => {
    const text = readWrittenText(drafts[field]).slice(0, ENTERED_MAX[field]).trim();
    return text === "" ? [] : [[field, text] as const];
  });
  return texts.length === 0 ? undefined : Object.fromEntries(texts);
}

/** 이 제안이 참고하지 못한 글이 칸에 있나 - 받은 뒤에 썼다. 이 제안에서 고른 글은 치지 않는다 */
export function hasUnusedText(drafts: TextDrafts, suggestion: SummarySuggestion): boolean {
  return PICK_FIELDS.some((field) => {
    const text = readWrittenText(drafts[field]);
    return text !== "" && !suggestion.entered.includes(field) && !(["en", "ko"] as const).some((lang) => listAiItems(field, suggestion, lang).some((item) => item.text.trim() === text));
  });
}

/** 한 글 ↔ 따로 쓰기 - 쓰던 글을 잃지 않는다. 따로로 가면 손대지 않은 칸은 제 글, 비교 글은 그 To-be의 비교, 나머지는 쓴 글 그대로. 한 글로 가면 잇는다. 한 글 쪽에만 둔 내 글(kept)은 따로 쓴 글을 고치지 않은 동안 한 글을 고를 때마다 그대로 보인다 */
export function switchDialogMode(draft: DialogDraft, mode: DialogDraft["mode"], cards: readonly RowCard[], compare: MappingCompare | null): DialogDraft {
  const merged = mergeRowCards(cards);
  if (mode === draft.mode || merged === null) return draft;
  const fields = ["change_summary", "justification"] as const;
  const { kept } = draft;
  if (mode === "each") {
    const saved = readSavedTexts(merged);
    const isKeptIdle = kept?.isIn === true && draft.one[kept.field].text === kept.draft.text;
    const each = cards.map((card) => {
      const own = readSavedTexts(card);
      const texts = fields.map((field): [PickField, TextDraft] => {
        const one = draft.one[field];
        if (one.text === saved[field].text || (isKeptIdle && field === kept.field)) return [field, own[field]];
        const place = compare?.places.find((item) => item.card_id === card.id);
        return [field, isCompareDraft(one) && place !== undefined ? (place.summary.length === 0 ? own[field] : buildCompareDraft(place.summary)) : one];
      });
      return [card.id, Object.fromEntries(texts) as TextDrafts] as const;
    });
    return { ...draft, mode, isJoined: false, each: Object.fromEntries(each), ...(isKeptIdle ? { kept: { ...kept, isIn: false } } : {}) };
  }
  const isKeptNext = kept?.isIn === false && cards.every((card) => draft.each[card.id][kept.field].text === readSavedTexts(card)[kept.field].text);
  const one = fields.map((field): [PickField, TextDraft] => {
    if (isKeptNext && field === kept.field) return [field, kept.draft];
    const drafts = cards.map((card) => draft.each[card.id][field]).filter((item) => item.text.trim() !== "");
    if (drafts.length > 0 && drafts.every((item) => item.text === drafts[0].text)) return [field, drafts[0]];
    if (drafts.length > 0 && drafts.every(isCompareDraft) && compare !== null && compare.summary.length > 0) return [field, buildCompareDraft(compare.summary)];
    // 이은 글에 비교 · AI 글이 섞였으면 그 출처를 남긴다
    return [field, { text: joinDistinct(drafts.map((item) => item.text)), picked: drafts.find((item) => item.picked?.section === "ai" || item.picked?.section === "compare")?.picked ?? null }];
  });
  return { ...draft, mode, isJoined: true, one: Object.fromEntries(one) as TextDrafts, ...(isKeptNext ? { kept: { ...kept, isIn: true } } : {}) };
}

/** 창의 Save - 바뀐 칸만 싣는다. 한 글이면 고치지 않은 글도 써야 하는데 빈 곳에는 채운다(색 있는 비교 글은 빼고, 사용자 결정 2026-12-30). 나뉜 칸에서 한 글을 골랐으면(isJoined) 바뀌지 않은 빈 곳에도 - 아니면 칸이 나뉜 채 남는다. 바뀐 것이 없으면 빈 목록. 사유가 함께 들어갈 카드(together) 가운데 하나라도 다른 글이면 싣는다 */
export function buildDialogEdits(cards: readonly RowCard[], draft: DialogDraft, together: readonly RowCard[] = []): RowEdit[] {
  const build = (items: readonly RowCard[], drafts: TextDrafts): RowEdit[] => {
    const merged = mergeRowCards(items);
    if (merged === null) return [];
    const listBlanks = (field: PickField) => (draft.override === "unchanged" ? [] : listBlankCards(items, field)); // 바뀌지 않음으로 뒤집으면 쓸 일이 없다
    const isNew = (field: PickField) =>
      drafts[field].text.trim() !== readSavedTexts(merged)[field].text || listPlaceTexts(items, field).length > 1 || (isCompareDraft(drafts[field]) && listBlanks(field).length > 0);
    const change: RowTextChange = {
      ...(draft.override === null ? {} : { unchanged_override: draft.override }),
      ...(merged.state !== null && isNew("change_summary") ? buildTextChange("change_summary", drafts.change_summary) : {}),
      ...(isNew("justification") || together.some((item) => drafts.justification.text.trim() !== item.justification) ? buildTextChange("justification", drafts.justification) : {}),
    };
    const fills = PICK_FIELDS.flatMap((field): RowEdit[] => {
      if (isFieldWritten(change, field) || drafts[field].text.trim() === "" || drafts[field].segments !== undefined) return [];
      const blanks = listBlanks(field);
      const rest = draft.isJoined !== true ? [] : items.filter((card) => !blanks.includes(card) && readSavedTexts(card)[field].text.trim() === "" && (field === "justification" || card.state !== null));
      const write = (cards: readonly RowCard[]) => ({ cardIds: listWriteIds(cards), change: buildTextChange(field, drafts[field]) });
      return [...(blanks.length === 0 ? [] : [{ ...write(blanks), isFill: true as const }]), ...(rest.length === 0 ? [] : [write(rest)])];
    });
    return [...(Object.keys(change).length === 0 ? [] : [{ cardIds: listWriteIds(items), change }]), ...fills];
  };
  return draft.mode === "one" ? build(cards, draft.one) : cards.flatMap((card) => build([card], draft.each[card.id]));
}

// --- 쓰는 언어(묶음마다 기억) ---

const LANG_KEY = "sopa.assign.textLang.";

/** 이 묶음에서 마지막으로 고른 쓰는 언어 - 없으면 묶음의 출력 언어 */
export function readTextLang(bundleId: number, fallback: TextLang): TextLang {
  try {
    const saved = window.localStorage.getItem(`${LANG_KEY}${bundleId}`);
    return saved === "ko" || saved === "en" ? saved : fallback;
  } catch {
    return fallback; // 저장이 막힌 브라우저
  }
}

export function saveTextLang(bundleId: number, lang: TextLang): void {
  try {
    window.localStorage.setItem(`${LANG_KEY}${bundleId}`, lang);
  } catch (err) {
    console.warn("text language not saved", err); // 사생활 보호 모드 - 이번 화면에서만 바뀐다
  }
}
