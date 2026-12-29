// 보낸 곳 카드(Excel 행 하나)의 순수 모델 - 고른 줄이 든 카드 고르기, 카드를 고치는 명령, 비교 줄 접기, Pick list 플라이아웃의 항목과 번호.
// 어느 줄이 한 카드인지 · 바뀌었는지 · 칸이 비었는지는 서버가 정해 보낸다(RowCard - backend app/sop/row_cards.py, G15). 여기는 고르기와 글 짓기뿐이다.
import type {
  BundleJustification,
  CompareLine,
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
import { SUMMARY_STYLES } from "./api-assign";
import type { AssignCommand } from "./assign-model";

/** 카드 플라이아웃 셋 - 한 번에 하나만 열린다 */
export type CardPanelKind = "compare" | PickField;

/** 무엇의 칸인가 - 카드 하나, 또는 다음에 보낼 것에 실을 사유("next") */
export type CardRef = number | "next";

export interface CardPanel {
  card: CardRef;
  kind: CardPanelKind;
}

/** 플라이아웃이 붙는 단추를 찾는 이름 - 단추의 data-fly 값 */
export function getFlyAnchor(card: CardRef | "dialog" | "fill" | "cell", kind: CardPanelKind): string {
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

/** 글쇠가 듣는 카드 - 마지막으로 만진 카드, 없으면 맨 위 */
export function pickActiveCard(cards: readonly RowCard[], touchedId: number | null): RowCard | null {
  return cards.find((card) => card.id === touchedId) ?? cards[0] ?? null;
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

/** 한 행에 모인 카드들을 창이 읽을 카드 하나로 - 견줄 것이 있는(바뀐) 카드가 먼저고, 글이 다르면 표와 같이 줄바꿈으로 잇는다 */
export function mergeRowCards(cards: readonly RowCard[]): RowCard | null {
  const lead = cards.find((card) => card.state === "changed") ?? cards[0];
  if (lead === undefined || cards.length === 1) return lead ?? null;
  const text = joinDistinct(cards.map((card) => card.change_summary?.text ?? ""));
  const summary = lead.change_summary ?? cards.find((card) => card.change_summary !== null)?.change_summary ?? null;
  return {
    ...lead,
    justification: joinDistinct(cards.map((card) => card.justification)),
    change_summary: summary === null || summary.text === text ? summary : { ...summary, text, segments: null },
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

export type PickSection = "ai" | "list" | "bundle";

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
  if (item.section === "ai" && item.style !== null && item.lang !== null) return { source: "ai", text: item.text, style: item.style, lang: item.lang };
  const base = readPickedBase(item);
  return { source: "picklist", text: item.text, ...(item.lang === null ? {} : { lang: item.lang }), ...(base === null ? {} : { base }) };
}

export interface TextDraft {
  text: string;
  /** 창 안에서 고른 항목 - 그 글 그대로 저장하면 어디서 온 글인지 남긴다 */
  picked: PickItem | null;
}

/** 이 묶음에서 쓴 글을 골랐으면(고친 것까지) 고르기 전의 글 - 그 글이 AI · 비교에서 왔거나 그새 없어졌으면 서버가 Pick list 후보로 모으지 않는다 */
export function readPickedBase(picked: PickItem | null): string | null {
  return picked !== null && picked.section === "bundle" ? picked.text : null;
}

function buildTypedSummary(draft: TextDraft): SummaryInput {
  const { picked } = draft;
  const text = draft.text.trim();
  if (text !== "" && picked?.section === "ai" && picked.style !== null && picked.lang !== null) return { source: "edited", text, style: picked.style, lang: picked.lang };
  const base = readPickedBase(picked);
  return { source: "manual", text, ...(text === "" || base === null ? {} : { base }) };
}

export type RowTextChange = Omit<RowEditOp, "op" | "mapping_id">;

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

/** 창의 Save - 바뀐 칸만 싣는다. 둘 다 그대로면 null. 사유가 함께 들어갈 카드(together) 가운데 하나라도 다른 글이면 싣는다 */
export function buildDialogChange(card: RowCard, drafts: { summary: TextDraft | null; justification: TextDraft }, together: readonly RowCard[] = []): RowTextChange | null {
  const { summary, justification } = drafts;
  const change: RowTextChange = {
    ...(summary !== null && summary.text.trim() !== (card.change_summary?.text ?? "") ? buildTextChange("change_summary", summary) : {}),
    ...([card, ...together].some((item) => justification.text.trim() !== item.justification) ? buildTextChange("justification", justification) : {}),
  };
  return Object.keys(change).length === 0 ? null : change;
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
