// 설명서에 묻기에 함께 보내는 "지금 화면"(사용자 결정 2026-12-16, 제품 명세 §2.3 "설명서에 묻기") - 화면마다 사람에게 보일 글 줄,
// 절 고르기에 쓰는 부호, 눌러 바로 묻는 질문을 짓는다. 값은 모두 서버가 보낸 판정(문단 상태 · 카드의 빈 칸 · 남은 일 수)을 옮긴 것이고 여기서 다시 판정하지 않는다(G15).
// 본문은 싣지 않는다 - 번호 · 제목 · 상태까지만. 펼쳐 보이는 글(lines)이 그대로 서버로 간다.
import type { ParagraphState, RecommendCandidate, RowCard } from "./api-assign";
import type { SopDocument } from "./api-documents";
import type { TFunc } from "./api-errors";
import type { ExportPreview } from "./api-export";
import { listCardTodos, readTargetParagraph } from "./assign-model";
import { listSentTargetIds } from "./link-lines";
import type { ManualAskSubject } from "./use-manual-chat";
import { formatParagraphLabel, formatParagraphLabelWithDoc, type ParagraphIndex, type ParagraphInfo } from "./paragraph-model";

/** 상한 - backend app/manual_chat.py MAX_SITUATION_*와 같은 값. 넘는 글은 여기서 잘라 422가 나지 않게(보이는 글도 잘린 글이다) */
export const SITUATION_LIMITS = { lines: 12, label: 20, text: 400, total: 2000 } as const;
const TITLE_MAX = 60; // 자 - 제목 하나의 길이. 제목 없는 문단은 첫 줄이 제목 자리라 길다
const FIND_MAX = 40; // 자 - 찾는 글
const NOTICE_MAX = 120; // 자 - 질문 안에 옮기는 알림 글. 질문에 들어가야 그 말로 설명서 절을 찾는다
const LISTED = 3; // 보낸 곳 · 추천에서 이름을 적는 수

/** 상황 부호 - 서버 SITUATION_SECTIONS의 열쇠 가운데 화면이 쓰는 것 */
export type SituationCode =
  | "notice" | "unassigned" | "partial" | "split" | "assigned" | "deleted" | "empty" | "texts_to_write"
  | "nothing_picked" | "tobe_picked" | "many_picked" | "filtered"
  | "tab_batch" | "tab_new" | "tab_preview" | "read_only"
  | "documents" | "no_documents" | "no_plant" | "old_format" | "failed_documents"
  | "export" | "remaining" | "tobe_only";

export interface SituationLine {
  label: string;
  text: string;
}

export interface ManualSituation {
  /** 접은 줄과 보낸 질문 밑에 보일 한 마디 */
  summary: string;
  lines: SituationLine[];
  codes: SituationCode[];
  /** 눌러 바로 묻는 질문(셋까지) - 부호마다 정해 둔 문구 */
  questions: string[];
  /** 문단 메뉴 · 막힘 알림에서 연 상황이면 그 물음의 id(use-manual-chat ManualAsk) */
  askedId?: number;
}

// 부호 → 질문 문구 열쇠(manualChat.q.*). 앞 부호의 것부터 셋까지. 답이 설명서에 있는 질문만 둔다
export const CODE_QUESTIONS: Record<SituationCode, readonly string[]> = {
  notice: ["whyNotice"],
  read_only: ["readOnly"],
  tab_batch: ["batch"],
  tab_new: ["newTab"],
  tab_preview: [],
  unassigned: ["howSend", "noPlace", "suggested"],
  partial: ["whyPartial", "sendRest"],
  split: ["whySplit", "changeTarget"],
  assigned: ["changeTarget", "alsoSend"],
  deleted: ["unmarkDeleted"],
  empty: ["whyEmpty"],
  texts_to_write: ["orangeDot"],
  many_picked: ["sendMany", "mixedSent"],
  nothing_picked: ["whereStart", "pickMany"],
  tobe_picked: ["sendHere", "tobeOnly"],
  filtered: ["whyHidden"],
  no_documents: ["upload"],
  documents: ["docNext"],
  no_plant: ["plant"],
  old_format: ["oldFormat"],
  failed_documents: ["failedDoc"],
  remaining: ["exportAll"],
  tobe_only: ["tobeOnlyWhat"],
  export: ["exportSheets"],
};
const MAX_QUESTIONS = 3;
// 구성원이 아니면 하지 못하는 일을 묻는 질문 - 읽기 전용에는 내지 않는다
const WRITE_QUESTIONS: ReadonlySet<string> = new Set(["howSend", "noPlace", "suggested", "sendRest", "changeTarget", "alsoSend", "unmarkDeleted", "sendMany", "mixedSent", "sendHere", "whereStart", "pickMany", "upload", "docNext"]);

/** 한 줄로 - 줄바꿈 · 제어 문자는 빈칸(서버 _ONE_LINE은 한 줄 글만 받는다), 길면 …. 글자(코드 포인트)로 자른다 - 짝 글자 반쪽이 남으면 서버가 422로 거절한다 */
export function cleanText(text: string, max: number): string {
  const chars = Array.from(text.replace(/[\p{Cc}\p{Cs}\s]+/gu, " ").trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
}

type SituationRow = readonly [key: string, text: string];

function finishSituation(t: TFunc, summary: string, rows: readonly SituationRow[], codes: readonly SituationCode[], notice = ""): ManualSituation {
  const lines: SituationLine[] = [];
  let total = 0;
  for (const [key, raw] of rows) {
    const label = cleanText(t(`manualChat.sit.${key}`), SITUATION_LIMITS.label);
    const text = cleanText(raw, SITUATION_LIMITS.text);
    const size = label.length + text.length;
    if (text === "" || lines.length >= SITUATION_LIMITS.lines || total + size > SITUATION_LIMITS.total) continue;
    total += size;
    lines.push({ label, text });
  }
  const isReadOnly = codes.includes("read_only");
  const questions = [...new Set(codes.flatMap((code) => CODE_QUESTIONS[code]))].filter((key) => !isReadOnly || !WRITE_QUESTIONS.has(key)).slice(0, MAX_QUESTIONS);
  return { summary: cleanText(summary, TITLE_MAX), lines, codes: [...new Set(codes)], questions: questions.map((key) => t(`manualChat.q.${key}`, { notice: cleanText(notice, NOTICE_MAX) })) };
}

// --- Assign ---

/** "SOP-QA-1001 › 7.3 수평" - 번호 뒤에 제목(번호 없는 문단은 제목이 이름이라 한 번만) */
function describeParagraph(info: ParagraphInfo, index: ParagraphIndex, withDoc: boolean): string {
  const id = info.paragraph.id;
  const name = withDoc ? formatParagraphLabelWithDoc(id, index) : formatParagraphLabel(id, index);
  const title = cleanText(info.paragraph.title, TITLE_MAX);
  return info.paragraph.label === "" || title === "" || title === info.paragraph.label ? cleanText(name, TITLE_MAX * 2) : `${name} ${title}`;
}

/** 문단 상태의 부호 - 서버 상태 그대로, Deleted로만 보낸 문단은 할 수 있는 일이 달라 따로 */
function readStateCode(state: ParagraphState | undefined) {
  if (state === undefined) return "unassigned";
  return state.state === "assigned" && state.cards.length > 0 && state.cards.every((card) => card.target_kind === "deleted") ? "deleted" : state.state;
}

function describeState(state: ParagraphState | undefined, t: TFunc): string {
  const code = readStateCode(state);
  return t(code === "assigned" ? "manualChat.sit.assigned" : `assign.chip.${code}`);
}

function describeCard(card: RowCard, tobe: ParagraphIndex, t: TFunc): string {
  if (card.target_kind === "deleted") return t("assign.chip.deleted");
  const id = card.target_paragraph_id;
  const info = id === null ? undefined : tobe.get(id);
  const name = info === undefined ? `#${id ?? "?"}` : describeParagraph(info, tobe, true);
  const todos = listCardTodos(card);
  const notes = [
    card.state === null ? null : t(`assign.unchanged.${card.state}`),
    todos.length === 0 ? null : t("manualChat.sit.emptyTexts", { names: todos.map((todo) => (todo === "noSummary" ? "Change summary" : "Justification")).join(" · ") }),
  ].filter((note) => note !== null);
  return notes.length === 0 ? name : `${name} (${notes.join(", ")})`;
}

function listWithMore(names: readonly string[], t: TFunc): string {
  const shown = names.slice(0, LISTED).join(" · ");
  return names.length > LISTED ? `${shown} · ${t("manualChat.sit.more", { n: names.length - LISTED })}` : shown;
}

export interface AssignSituationInput {
  /** 오른쪽 칸의 탭 - 접혀 있으면 null */
  tab: "send" | "preview" | "batch" | "new" | null;
  canWrite: boolean;
  /** 걸린 상태 필터의 이름 - 없으면 "" */
  filterName: string;
  findText: string;
  /** 고른 As-is 문단 수 · To-be 섹션 수 */
  nAsis: number;
  nTobe: number;
  /** 고른 줄 수(문단과 섞거나 여러 문단에서 골랐으면 모두 더한 수) */
  nAsisLines: number;
  nTobeLines: number;
  /** 고른 As-is 문단(여럿이면 첫 문단) */
  asis: ParagraphInfo | undefined;
  /** 고른 To-be 문단 */
  tobe: ParagraphInfo | undefined;
  states: ReadonlyMap<number, ParagraphState>;
  asisIndex: ParagraphIndex;
  tobeIndex: ParagraphIndex;
  candidates: readonly RecommendCandidate[];
  /** 막힘 알림에서 열었으면 그 글 */
  notice?: string;
}

/** 문단 메뉴에서 연 문단 하나로 좁힌다 - 여럿을 고른 채 그 위에서 열었어도 묻는 것은 그 문단이다. 다른 쪽 고름은 하나까지만 남긴다 */
export function narrowToSubject(input: AssignSituationInput, subject: ManualAskSubject): AssignSituationInput {
  const info = (subject.side === "asis" ? input.asisIndex : input.tobeIndex).get(subject.paragraphId);
  if (info === undefined) return input;
  if (subject.side === "tobe") return { ...input, asis: undefined, nAsis: Math.min(input.nAsis, 1), nAsisLines: 0, tobe: info, nTobe: 1, nTobeLines: subject.nLines, candidates: [] };
  // 추천은 커서 문단의 것이다 - 다른 문단에서 열었으면 싣지 않는다
  const isHead = input.asis?.paragraph.id === info.paragraph.id;
  return { ...input, asis: info, nAsis: 1, nAsisLines: subject.nLines, nTobe: Math.min(input.nTobe, 1), nTobeLines: 0, candidates: isHead ? input.candidates : [] };
}

/** 위 · 아래 문단(같은 문서, 숨은 문단은 건너뛴다) */
function listNeighbours(info: ParagraphInfo, index: ParagraphIndex): ParagraphInfo[] {
  const shown = info.document.paragraphs.filter((paragraph) => !paragraph.hidden || paragraph.id === info.paragraph.id);
  const at = shown.findIndex((paragraph) => paragraph.id === info.paragraph.id);
  return [shown[at - 1], shown[at + 1]].flatMap((paragraph) => (paragraph === undefined ? [] : (index.get(paragraph.id) ?? [])));
}

/** To-be 문단이 받은 As-is 문단 - 서버가 푼 대상(줄마다의 것도, Tree의 ←n과 같은 읽기)을 거꾸로 읽는다(문서 차례) */
function describeReceived(tobeId: number, input: AssignSituationInput, t: TFunc): string {
  const names = [...input.asisIndex.values()].flatMap((info) => (listSentTargetIds(input.states.get(info.paragraph.id)).includes(tobeId) ? [describeParagraph(info, input.asisIndex, true)] : []));
  return listWithMore(names, t);
}

/** 보낸 곳 - 카드마다 이름 · 같은 글/바뀜 · 빈 칸. 카드가 없는 대상(문서째)은 이름만 */
function describeSentTo(state: ParagraphState | undefined, tobe: ParagraphIndex, t: TFunc): string {
  if (state === undefined) return "";
  if (state.cards.length > 0) return listWithMore(state.cards.map((card) => describeCard(card, tobe, t)), t);
  const names = state.targets.map((target) => {
    const id = readTargetParagraph(target, tobe);
    return id === null ? t("assign.chip.deleted") : formatParagraphLabelWithDoc(id, tobe);
  });
  return listWithMore(names, t);
}

export function buildAssignSituation(input: AssignSituationInput, t: TFunc): ManualSituation {
  const { asis, tobe, states, asisIndex, tobeIndex } = input;
  const state = asis === undefined ? undefined : states.get(asis.paragraph.id);
  const rows: SituationRow[] = [["screen", input.tab === null ? "Assign" : t("manualChat.sit.assignTab", { tab: t(`assign.tab.${input.tab}`) })]];
  const codes: SituationCode[] = [];
  const notice = input.notice ?? "";
  if (notice !== "") {
    rows.push(["notice", notice]);
    codes.push("notice");
  }
  if (!input.canWrite) {
    rows.push(["access", t("manualChat.sit.readOnly")]);
    codes.push("read_only");
  }
  if (input.tab === "batch" || input.tab === "new" || input.tab === "preview") codes.push(`tab_${input.tab}`);

  const isMany = input.nAsis > 1 || input.nTobe > 1;
  const countPicks = (n: number, nLines: number) => (nLines === 0 ? String(n) : n > 1 ? t("manualChat.sit.mixed", { p: n, n: nLines }) : t("manualChat.sit.lines", { n: nLines }));
  if (isMany || input.nAsisLines > 0 || input.nTobeLines > 0) rows.push(["picked", `As-is ${countPicks(input.nAsis, input.nAsisLines)} · To-be ${countPicks(input.nTobe, input.nTobeLines)}`]);
  if (isMany) codes.push("many_picked");

  if (asis !== undefined) {
    const notes = [describeState(state, t), asis.paragraph.hidden ? t("manualChat.sit.hidden") : null, state?.target_removed ? t("assign.chip.targetRemoved") : null].filter((note) => note !== null);
    const around = listNeighbours(asis, asisIndex).map((info) => `${describeParagraph(info, asisIndex, false)} (${describeState(states.get(info.paragraph.id), t)})`);
    const suggested = input.candidates.slice(0, LISTED).flatMap((candidate) => {
      const info = tobeIndex.get(candidate.paragraph_id);
      return info === undefined ? [] : [describeParagraph(info, tobeIndex, true)];
    });
    rows.push(["paragraph", `${describeParagraph(asis, asisIndex, true)} - ${notes.join(", ")}`], ["around", around.join(" · ")], ["sentTo", describeSentTo(state, tobeIndex, t)], ["suggested", suggested.join(" · ")]);
    if (!isMany) codes.push(readStateCode(state)); // 여럿을 고르면 첫 문단의 상태로 묻지 않는다
    if (state?.cards.some((card) => listCardTodos(card).length > 0)) codes.push("texts_to_write");
  } else {
    if (input.nAsis === 0) rows.push(["paragraph", t("manualChat.sit.noAsis")]);
    codes.push(tobe === undefined ? "nothing_picked" : "tobe_picked");
  }
  if (tobe !== undefined) {
    rows.push(["section", describeParagraph(tobe, tobeIndex, true)]);
    // To-be만 볼 때는 그 섹션의 위 · 아래와 무엇이 왔는지를 - As-is를 골랐으면 그 문단 쪽이 이미 있다
    if (asis === undefined) {
      const around = listNeighbours(tobe, tobeIndex).map((info) => describeParagraph(info, tobeIndex, false));
      rows.push(["around", around.join(" · ")], ["received", describeReceived(tobe.paragraph.id, input, t)]);
    }
  }

  const findText = cleanText(input.findText, FIND_MAX);
  rows.push(["filter", input.filterName], ["find", findText]);
  if (input.filterName !== "" || findText !== "") codes.push("filtered");

  return finishSituation(t, summarizeAssign(input, isMany, state, t), rows, codes, notice);
}

function summarizeAssign(input: AssignSituationInput, isMany: boolean, state: ParagraphState | undefined, t: TFunc): string {
  if (isMany) return `As-is ${input.nAsis} · To-be ${input.nTobe}`;
  if (input.asis !== undefined) return `${cleanText(describeParagraph(input.asis, input.asisIndex, false), TITLE_MAX - 20)} · ${describeState(state, t)}`;
  if (input.tobe !== undefined) return `To-be ${describeParagraph(input.tobe, input.tobeIndex, false)}`;
  return `Assign · ${t("manualChat.sit.nothing")}`;
}

// --- Documents ---

export function buildDocumentsSituation(documents: readonly SopDocument[], canWrite: boolean, t: TFunc): ManualSituation {
  const nAsis = documents.filter((document) => document.side === "asis").length;
  const nTobe = documents.length - nAsis;
  const nPlant = documents.filter((document) => document.axis?.plant_undecided === true).length;
  const nOld = documents.filter((document) => document.template?.old_format === true).length;
  const nFailed = documents.filter((document) => document.status !== "ready").length;
  const rows: SituationRow[] = [["screen", "Documents"], ["documents", `As-is ${nAsis} · To-be ${nTobe}`]];
  const codes: SituationCode[] = [];
  const checks: string[] = [];
  if (!canWrite) {
    rows.push(["access", t("manualChat.sit.readOnly")]);
    codes.push("read_only");
  }
  if (documents.length === 0) codes.push("no_documents");
  codes.push("documents");
  if (nFailed > 0) {
    checks.push(t("manualChat.sit.failedDocs", { n: nFailed }));
    codes.push("failed_documents");
  }
  if (nPlant > 0) {
    checks.push(t("manualChat.sit.noPlant", { n: nPlant }));
    codes.push("no_plant");
  }
  if (nOld > 0) {
    checks.push(t("manualChat.sit.oldFormat", { n: nOld }));
    codes.push("old_format");
  }
  rows.push(["toCheck", checks.join(" · ")]);
  return finishSituation(t, `Documents · As-is ${nAsis} · To-be ${nTobe}`, rows, codes);
}

// --- Export ---

export function buildExportSituation(preview: ExportPreview, t: TFunc): ManualSituation {
  const items = preview.unresolved.filter((item) => item.count > 0);
  const codes: SituationCode[] = [];
  if (preview.remaining > 0) codes.push("remaining");
  if (items.some((item) => item.key === "tobeOnly")) codes.push("tobe_only");
  codes.push("export");
  const remaining = items.length === 0 ? t("export.remaining.none") : items.map((item) => `${t(`export.unresolved.${item.key}`)} ${item.count}`).join(" · ");
  return finishSituation(t, t("manualChat.sit.exportSummary", { n: preview.remaining }), [["screen", "Export"], ["remaining", remaining]], codes);
}
