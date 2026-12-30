// 연습의 장면 스물둘 - 장면마다 시작 · 끝 상태(녹화의 쓰기 차례, recording.json)와 스텝: 밝힐 자리 · 들을 글쇠 · 안내 글 · 넘어가는 때.
// 문단은 id가 아니라 녹화의 이름({asis_5_1} 등, recording.targets)으로 가리킨다 - 한 장면만 다시 녹화해도 나머지는 그대로다.
// 표 · 그림 처리가 바뀌면 "table" · "figure" 장면과 scripts/dump_practice.py의 _record_table · _record_figure, practice.table.* · figure.* 문구만 고친다(설계 2026-12-11 P-table).
// 문단 손질("cut" · "merged")은 줄 · 문단 끝의 ⋯ 메뉴로 한다 - 나머지 경우의 표는 설명서 {#misread}에 있고 "merged"의 끝 스텝이 그리로 잇는다.
// "hidden"은 미리 숨긴 As-is 2(번호가 1에서 3으로 건너뛴다)를 숨은 줄 보기로 찾아 보이게 하고 보낸다 - 숨은 문단을 빠진 문단으로 알지 않게(사용자 요청 2026-12-14).
// 숨은 줄 보기는 화면 안의 상태(저장하지 않음)라 끝에서 다시 눌러 끄고, 건너뛰면 화면을 다시 붙여 풀린다("filter"와 같다).
// "pair"는 As-is 둘 · To-be 셋을 Shift · Ctrl로 더 골라(isAddPick) 짝 보내기 창을 열고, 창 안에서 바꾸기 · 위 행에 얹기를 한 뒤 보낸다 - 창이 떠 있는 동안
// 연습은 누르기 · 글쇠를 막지 않으니(창의 것) 창 안의 일은 쓰기를 기다리는 스텝 하나다.
// "find"는 찾기 줄에 글을 치게 두고(밝힌 글 칸의 글쇠는 칸의 것) Esc로 지운다 - 연습의 Esc는 그만두기를 묻지만 clear_find를 듣는 스텝에서만 화면으로 보낸다(use-practice.ts).
// "batch"는 Batch 탭의 Same · Similar 목록에서 미리 체크된 Same text 둘만 보내고(Similar인 5.7은 보기만 - 사용자 결정 2026-12-15 q1), S로 Send 탭에 돌아와 끝낸다.
// "lineSuggestion"은 그 5.7을 첫 추천 카드의 줄 칸(긴 섹션에서 추천이 짚은 줄로만 보내기)으로 보낸다. 줄 칸은 카드의 근거 줄에 올려야 뜬다.
// 보낸 뒤 그 카드의 Compare(C)를 본다 - 한 줄은 같고 한 줄은 낱말이 바뀌어 줄 그은 말 · 초록 말이 다 나온다(5.2는 글이 통째로 달라 줄만 그어진다).
// "notes"는 번호가 없어 앞 스텝에 묻힌 참고 · 노트 줄을 골라 줄마다 새 문단으로 나누고(사용자 피드백 49번) 둘을 함께 보낸다.
// "result"는 바닥 시트를 연 채 표의 칸에 쓰고(5.3 - 두 곳이 한 행이라 글 하나가 두 곳에 간다) Step No.를 번호만으로 줄이고 Excel 모양 창을 본다 - 쓰기 둘. Excel 모양 단추는
// 누르는 순간 창(aria-modal)이 떠 연습이 그 누르기를 세지 못하니, 끝 스텝은 다음 단추로 넘어간다.
// "deleted"의 셋째 쓰기는 다시 하기(Ctrl+Y)다 - 되돌린 저장을 그대로 다시 보내니 녹화의 쓰기는 첫째와 같다.
// "texts"는 필터 ▾의 Texts to write로 글을 쓸 문단만 남기고 두 칸을 채운 뒤 All로 돌려놓고 끝낸다("filter"와 같은 까닭).
// "ask"는 막힌 문단의 ⋯ 메뉴에서 설명서에 묻기 창을 연다(사용자 요청 2026-12-15 - 막혔을 때 지금 상황을 실어 묻기). 창은 배정 화면 밖(상단 바)에 그려져
// 연습이 막지 않으니 질문 제안을 누르거나 직접 물을 수 있고(묻기는 서버로 간다 - player.ts MANUAL_ASK), 마지막 스텝을 떠날 때 연습이 창을 닫는다(closesManualChat).
// 쓰기가 없는 장면("tour" · "filter" · "find" · "ask")은 start와 end가 같다. "filter"가 켠 상태 필터는 화면 안의 상태라, 끝 스텝이 다시 눌러 끄고 건너뛰면 화면을 다시 붙여 풀린다.
import type { AssignKeyId } from "../assign-keys";
import { MANUAL_PATH } from "../manual";

/** 넘어가는 때 - next: 안내의 다음 단추, act: 밝힌 자리를 누르거나 들을 글쇠를 눌렀다, write: 그 쓰기가 저장됐다 */
export type PracticeUntil = "next" | "act" | "write";

export interface PracticeStep {
  textKey: string;
  /** 밝히고 누를 수 있게 둘 자리들(CSS 선택자, {이름}은 recording.targets) */
  focus: readonly string[];
  /** 밝히기만 하는 자리들 - 무엇이 어디로 가는지 함께 보인다. 안내 상자는 focus와 show를 모두 비켜 선다 */
  show?: readonly string[];
  /** 화면으로 보낼 글쇠 - 나머지 배정 글쇠는 막는다 */
  keys: readonly AssignKeyId[];
  until: PracticeUntil;
  /** 밝힌 자리를 Shift · Ctrl(⌘)로 눌러 더 고른다 - 그냥 누르기는 앞서 고른 것을 풀어 다음 쓰기가 어긋나니 막는다 */
  isAddPick?: boolean;
  /** 새 탭으로 여는 설명서 자리 - 연습에 다 담지 못한 경우 */
  link?: { href: string; textKey: string };
  /** 이 스텝을 떠날 때 설명서에 묻기 창을 닫는다 - 창은 배정 화면 밖에 있어 다음 장면까지 남는다 */
  closesManualChat?: boolean;
}

export interface PracticeScene {
  id: string;
  titleKey: string;
  /** 녹화의 상태 번호 - end는 다음 장면의 start */
  start: number;
  end: number;
  /** 이 장면에서 화면을 다시 붙일 때의 As-is 문단(recording.targets의 이름) */
  cursor: string;
  /** 앞 장면을 끝내고 와도 화면을 다시 붙인다 - 앞 장면이 남긴 탭이 이 장면의 글쇠를 먹을 때 */
  isFresh?: boolean;
  steps: readonly PracticeStep[];
}

const para = (name: string) => `[data-testid="assign-para-{${name}}"]`;
const ASIS_LINE_MENU = "assign-menu-line-{buried_line}";
const ASIS_PARAGRAPH_MENU = "assign-menu-paragraph-{asis_miscut}";
const testId = (id: string) => `[data-testid="${id}"]`;
const FILTER_MORE = testId("assign-filter-more");
const SEARCH = testId("assign-tree-search");
const TOBE_FILTER = testId("assign-filter-tobe-unassigned");
// 결과 표에서 5.3의 Change summary 칸(열 7) - 두 곳으로 갔어도 한 행이다
const SHEET_ROW = `[data-testid="assign-sheet"] tr[data-hv="g:{asis_5_3}"]`;
const SHEET_CELL = `${SHEET_ROW} [data-testid$="-cell-7"]`;
const FIRST_CARD_LINES = testId("assign-recommend-1-lines");

export const SCENES: readonly PracticeScene[] = [
  {
    id: "tour",
    titleKey: "practice.tour.title",
    start: 0,
    end: 0,
    cursor: "asis_5_1",
    steps: [
      { textKey: "practice.tour.asis", focus: [], show: [testId("assign-asis")], keys: [], until: "next" },
      { textKey: "practice.tour.tobe", focus: [], show: [testId("assign-tobe")], keys: [], until: "next" },
      { textKey: "practice.tour.send", focus: [], show: [testId("assign-panel")], keys: [], until: "next" },
      // 정하는 길 셋 - Deleted와 숨기기를 처음부터 가른다(사용자 요청 2026-12-15: Deleted는 Excel에 남고 숨긴 것은 빠진다)
      { textKey: "practice.tour.kinds", focus: [], show: [testId("assign-do-assign"), testId("assign-do-deleted")], keys: [], until: "next" },
    ],
  },
  {
    id: "suggestion",
    titleKey: "practice.suggestion.title",
    start: 0,
    end: 1,
    cursor: "asis_5_1",
    steps: [
      // 보기만 - show로 둔다. 연습의 모델 목록은 하나라(player.ts PRACTICE_AI_MODELS) 칩은 열 것이 없는 글자이고, 그 사람이 이 탭에 고른 모델은 건드리지 않는다
      { textKey: "practice.suggestion.model", focus: [], show: [testId("assign-recommend-ai-model")], keys: [], until: "next" },
      { textKey: "practice.suggestion.picture", focus: [], show: [testId("assign-picture-slot")], keys: [], until: "next" },
      { textKey: "practice.suggestion.send", focus: [testId("assign-do-assign")], show: [testId("assign-recommend-1"), para("asis_5_1")], keys: ["assign"], until: "write" },
    ],
  },
  {
    id: "own",
    titleKey: "practice.own.title",
    start: 1,
    end: 2,
    cursor: "asis_5_1",
    steps: [
      // Enter로 보내면 커서가 5.2로 넘어와 있지만 단추로 보내면 5.1에 남는다 - 어느 쪽으로 와도 5.2에서 시작하게
      { textKey: "practice.own.asis", focus: [para("asis_5_2")], keys: [], until: "act" },
      { textKey: "practice.own.pick", focus: [para("wi_2_2")], keys: [], until: "act" },
      { textKey: "practice.own.send", focus: [testId("assign-do-assign")], show: [para("wi_2_2")], keys: ["assign"], until: "write" },
    ],
  },
  {
    id: "filter",
    titleKey: "practice.filter.title",
    start: 2,
    end: 2,
    cursor: "asis_5_3",
    steps: [
      { textKey: "practice.filter.on", focus: [testId("assign-filter-unassigned")], keys: [], until: "act" },
      { textKey: "practice.filter.look", focus: [], show: [testId("assign-asis-list")], keys: [], until: "next" },
      // 끄고 끝낸다 - 다음 장면들이 가리키는 문단(이미 보낸 5.3 등)이 필터에 숨지 않게
      { textKey: "practice.filter.off", focus: [testId("assign-filter-unassigned")], keys: [], until: "act" },
    ],
  },
  {
    id: "find",
    titleKey: "practice.find.title",
    start: 2,
    end: 2,
    cursor: "asis_5_3",
    steps: [
      { textKey: "practice.find.open", focus: [SEARCH], keys: ["find"], until: "act" },
      // 글은 사람이 친다 - 밝힌 글 칸의 글쇠는 칸의 것이라 배정 글쇠와 같은 글자도 쳐진다
      { textKey: "practice.find.type", focus: [SEARCH], show: [testId("assign-search-counts")], keys: [], until: "next" },
      // 지우고 끝낸다 - 다음 장면들이 가리키는 문단이 찾기에 접히지 않게(건너뛰면 화면을 다시 붙여 풀린다)
      { textKey: "practice.find.clear", focus: [], show: [SEARCH], keys: ["clear_find"], until: "act" },
    ],
  },
  {
    id: "two",
    titleKey: "practice.two.title",
    start: 2,
    end: 3,
    cursor: "asis_5_4",
    steps: [
      { textKey: "practice.two.asis", focus: [para("asis_5_3")], keys: [], until: "act" },
      { textKey: "practice.two.tobe", focus: [para("sop_4_2")], keys: [], until: "act" },
      { textKey: "practice.two.send", focus: [testId("assign-do-also")], show: [para("sop_4_2")], keys: ["also"], until: "write" },
    ],
  },
  {
    id: "pair",
    titleKey: "practice.pair.title",
    start: 3,
    end: 4,
    cursor: "asis_4",
    steps: [
      { textKey: "practice.pair.asis", focus: [para("asis_4")], keys: [], until: "act" },
      { textKey: "practice.pair.asisMore", focus: [para("asis_5")], show: [para("asis_4")], keys: [], until: "act", isAddPick: true },
      { textKey: "practice.pair.tobe", focus: [para("sop_4")], keys: [], until: "act" },
      { textKey: "practice.pair.tobeMore", focus: [para("wi_ch_1")], show: [para("sop_4")], keys: [], until: "act", isAddPick: true },
      { textKey: "practice.pair.tobeLast", focus: [para("wi_ch_2")], show: [para("wi_ch_1")], keys: [], until: "act", isAddPick: true },
      { textKey: "practice.pair.open", focus: [testId("assign-do-assign")], show: [testId("assign-multi-head")], keys: ["assign"], until: "act" },
      // 창 안 - S · ↓ · [ · Enter는 창의 글쇠라 연습이 막지 않는다. 다른 길로 보내면 녹화와 달라 거절된다
      { textKey: "practice.pair.fix", focus: [testId("assign-pair-table")], show: [testId("assign-pair-send")], keys: [], until: "write" },
    ],
  },
  {
    id: "batch",
    titleKey: "practice.batch.title",
    start: 4,
    end: 5,
    cursor: "asis_6_4",
    steps: [
      { textKey: "practice.batch.tab", focus: [testId("assign-tab-batch")], keys: ["tab_batch"], until: "act" },
      // 목록은 셋이다 - Same text 둘(미리 체크)과 Similar 하나(backend tests/test_practice_recording.py가 본다)
      { textKey: "practice.batch.look", focus: [], show: [testId("assign-batch-list")], keys: [], until: "next" },
      { textKey: "practice.batch.send", focus: [testId("assign-batch-send")], show: [testId("assign-batch-count")], keys: ["assign"], until: "write" },
      // Send 탭으로 돌아와 끝낸다 - 다음 장면의 보내기 단추와 추천은 그 탭에 있다
      { textKey: "practice.batch.back", focus: [testId("assign-tab-send")], show: [testId("assign-batch-result")], keys: ["tab_send"], until: "act" },
    ],
  },
  {
    id: "line",
    titleKey: "practice.line.title",
    start: 5,
    end: 6,
    cursor: "asis_5_6",
    steps: [
      { textKey: "practice.line.asis", focus: [para("asis_5_6")], keys: [], until: "act" },
      // 줄은 두 번 눌러 고른다 - 첫 누르기는 겨누기만 한다("figure"와 같다)
      { textKey: "practice.line.aim", focus: [testId("assign-line-{moved_line}")], keys: [], until: "act" },
      { textKey: "practice.line.pick", focus: [testId("assign-line-{moved_line}")], keys: [], until: "act" },
      { textKey: "practice.line.tobe", focus: [para("wi_2_3")], keys: [], until: "act" },
      { textKey: "practice.line.send", focus: [testId("assign-do-assign")], show: [para("wi_2_3")], keys: ["assign"], until: "write" },
    ],
  },
  {
    id: "lineSuggestion",
    titleKey: "practice.lineSuggestion.title",
    start: 6,
    end: 7,
    cursor: "asis_5_7",
    steps: [
      { textKey: "practice.lineSuggestion.asis", focus: [para("asis_5_7")], keys: [], until: "act" },
      // 보기만 - 가리킨 카드를 누르면 문단째로 보내진다(suggest-model.ts)
      { textKey: "practice.lineSuggestion.look", focus: [], show: [testId("assign-recommend-1")], keys: [], until: "next" },
      { textKey: "practice.lineSuggestion.slot", focus: [FIRST_CARD_LINES], show: [testId("assign-recommend-1-reason")], keys: [], until: "act" },
      { textKey: "practice.lineSuggestion.send", focus: [testId("assign-do-assign")], show: [FIRST_CARD_LINES], keys: ["assign"], until: "write" },
      // Enter로 보내면 커서가 다음 문단으로 넘어가 있다 - 어느 쪽으로 와도 5.7의 카드에서 견주게
      { textKey: "practice.lineSuggestion.again", focus: [para("asis_5_7")], keys: [], until: "act" },
      { textKey: "practice.lineSuggestion.compare", focus: [testId("assign-target-{card_5_7}-summary-edit")], keys: ["compare"], until: "act" },
      // 보기만 - 창의 다른 단추(Change summary로 넣기 · 저장)는 누를 자리로 두지 않는다. Esc는 연습의 것이라 취소로 닫고 끝낸다
      { textKey: "practice.lineSuggestion.compareRead", focus: [testId("assign-edit-cancel")], show: [testId("assign-compare-{card_5_7}")], keys: [], until: "act" },
    ],
  },
  {
    id: "table",
    titleKey: "practice.table.title",
    start: 7,
    end: 8,
    cursor: "asis_5_4",
    steps: [
      { textKey: "practice.table.asis", focus: [para("asis_5_4")], keys: [], until: "act" },
      { textKey: "practice.table.head", focus: [`[data-testid^="assign-table-box-{asis_5_4}-"][data-testid$="-head"]`], keys: [], until: "act" },
      { textKey: "practice.table.tobe", focus: [para("wi_2_1")], keys: [], until: "act" },
      { textKey: "practice.table.send", focus: [testId("assign-do-assign")], show: [testId("assign-gate")], keys: ["assign"], until: "write" },
    ],
  },
  {
    id: "figure",
    titleKey: "practice.figure.title",
    start: 8,
    end: 9,
    cursor: "asis_6_1",
    steps: [
      { textKey: "practice.figure.asis", focus: [para("asis_6_1")], keys: [], until: "act" },
      // 줄은 두 번 눌러 고른다 - 첫 누르기는 겨누기만 한다
      { textKey: "practice.figure.aim", focus: [testId("assign-line-{figure_line}")], keys: [], until: "act" },
      { textKey: "practice.figure.pick", focus: [testId("assign-line-{figure_line}")], keys: [], until: "act" },
      { textKey: "practice.figure.tobe", focus: [para("sop_4_3")], keys: [], until: "act" },
      { textKey: "practice.figure.send", focus: [testId("assign-do-assign")], show: [testId("assign-gate")], keys: ["assign"], until: "write" },
    ],
  },
  {
    id: "deleted",
    titleKey: "practice.deleted.title",
    start: 9,
    end: 12,
    cursor: "asis_5_5",
    steps: [
      { textKey: "practice.deleted.asis", focus: [para("asis_5_5")], keys: [], until: "act" },
      { textKey: "practice.deleted.send", focus: [testId("assign-do-deleted")], show: [para("asis_5_5")], keys: ["deleted"], until: "write" },
      { textKey: "practice.deleted.undo", focus: [testId("assign-undo")], keys: ["undo"], until: "write" },
      // 다시 하기는 되돌린 저장을 그대로 다시 보낸다 - 녹화의 이 쓰기는 첫 Deleted와 같다
      { textKey: "practice.deleted.redo", focus: [testId("assign-redo")], show: [para("asis_5_5")], keys: ["redo"], until: "write" },
    ],
  },
  {
    id: "cut",
    titleKey: "practice.cut.title",
    start: 12,
    end: 13,
    cursor: "asis_6_2",
    steps: [
      { textKey: "practice.cut.asis", focus: [para("asis_miscut")], show: [para("asis_6_2")], keys: [], until: "act" },
      { textKey: "practice.cut.menu", focus: [testId("assign-para-{asis_miscut}-menu")], show: [para("asis_miscut")], keys: [], until: "act" },
      { textKey: "practice.cut.attach", focus: [testId(`${ASIS_PARAGRAPH_MENU}-para-attach_up`)], keys: [], until: "write" },
    ],
  },
  {
    id: "merged",
    titleKey: "practice.merged.title",
    start: 13,
    end: 15,
    cursor: "asis_6_3",
    steps: [
      { textKey: "practice.merged.asis", focus: [para("asis_6_3")], keys: [], until: "act" },
      { textKey: "practice.merged.menu", focus: [testId("assign-line-{buried_line}-menu")], show: [testId("assign-line-{buried_line}")], keys: [], until: "act" },
      { textKey: "practice.merged.split", focus: [testId(`${ASIS_LINE_MENU}-para-new_paragraph`)], keys: [], until: "write" },
      { textKey: "practice.merged.pick", focus: [para("asis_buried")], keys: [], until: "act" },
      { textKey: "practice.merged.send", focus: [testId("assign-do-assign")], show: [testId("assign-recommend-1")], keys: ["assign"], until: "write" },
      { textKey: "practice.merged.more", focus: [], show: [para("asis_buried")], keys: [], until: "next", link: { href: `${MANUAL_PATH}#misread`, textKey: "practice.merged.manual" } },
    ],
  },
  {
    id: "notes",
    titleKey: "practice.notes.title",
    start: 15,
    end: 17,
    cursor: "asis_6_6",
    steps: [
      { textKey: "practice.notes.asis", focus: [para("asis_6_6")], keys: [], until: "act" },
      // 줄은 두 번 눌러 고른다 - 첫 누르기는 겨누기만 한다("line"과 같다)
      { textKey: "practice.notes.aim", focus: [testId("assign-line-{note_line_1}")], keys: [], until: "act" },
      { textKey: "practice.notes.pick", focus: [testId("assign-line-{note_line_1}")], keys: [], until: "act" },
      { textKey: "practice.notes.pickMore", focus: [testId("assign-line-{note_line_2}")], show: [testId("assign-line-{note_line_1}")], keys: [], until: "act", isAddPick: true },
      { textKey: "practice.notes.menu", focus: [testId("assign-line-{note_line_2}-menu")], show: [testId("assign-line-{note_line_1}"), testId("assign-line-{note_line_2}")], keys: [], until: "act" },
      { textKey: "practice.notes.each", focus: [testId("assign-menu-line-{note_line_2}-para-new_each")], keys: [], until: "write" },
      { textKey: "practice.notes.first", focus: [para("asis_note_1")], show: [para("asis_note_2")], keys: [], until: "act" },
      { textKey: "practice.notes.second", focus: [para("asis_note_2")], show: [para("asis_note_1")], keys: [], until: "act", isAddPick: true },
      { textKey: "practice.notes.tobe", focus: [para("wi_1_4")], keys: [], until: "act" },
      { textKey: "practice.notes.send", focus: [testId("assign-do-assign")], show: [para("wi_1_4")], keys: ["assign"], until: "write" },
    ],
  },
  {
    id: "hidden",
    titleKey: "practice.hidden.title",
    start: 17,
    end: 19,
    cursor: "asis_1",
    steps: [
      { textKey: "practice.hidden.gap", focus: [testId("assign-hidden")], show: [para("asis_1"), para("asis_3")], keys: [], until: "act" },
      { textKey: "practice.hidden.menu", focus: [testId("assign-para-{asis_2}-menu")], show: [para("asis_2")], keys: [], until: "act" },
      { textKey: "practice.hidden.show", focus: [testId("assign-menu-paragraph-{asis_2}-para-show")], keys: [], until: "write" },
      { textKey: "practice.hidden.off", focus: [testId("assign-hidden")], show: [para("asis_2")], keys: [], until: "act" },
      { textKey: "practice.hidden.pick", focus: [para("asis_2")], keys: [], until: "act" },
      { textKey: "practice.hidden.send", focus: [testId("assign-do-assign")], show: [testId("assign-recommend-1")], keys: ["assign"], until: "write" },
    ],
  },
  {
    id: "texts",
    titleKey: "practice.texts.title",
    start: 19,
    end: 21,
    cursor: "asis_5_1",
    steps: [
      { textKey: "practice.texts.filter", focus: [FILTER_MORE], keys: [], until: "act" },
      { textKey: "practice.texts.filterPick", focus: [testId("assign-filter-textsToWrite")], keys: [], until: "act" },
      { textKey: "practice.texts.asis", focus: [para("asis_5_2")], keys: [], until: "act" },
      { textKey: "practice.texts.summary", focus: [`[data-fly="{card_5_2}:change_summary"]`], keys: ["pick_summary"], until: "act" },
      { textKey: "practice.texts.summaryPick", focus: [testId("assign-fly-item-1")], keys: ["pick_1"], until: "write" },
      { textKey: "practice.texts.reason", focus: [`[data-fly="{card_5_2}:justification"]`], keys: ["pick_justification"], until: "act" },
      { textKey: "practice.texts.reasonPick", focus: [testId("assign-fly-item-1")], keys: ["pick_1"], until: "write" },
      // 끄고 끝낸다 - 뒤 장면이 가리키는 문단이 거름에 숨지 않게(건너뛰면 화면을 다시 붙여 풀린다)
      { textKey: "practice.texts.filterOff", focus: [FILTER_MORE], keys: [], until: "act" },
      { textKey: "practice.texts.filterAll", focus: [testId("assign-filter-all")], keys: [], until: "act" },
    ],
  },
  {
    id: "justification",
    titleKey: "practice.justification.title",
    start: 21,
    end: 22,
    cursor: "asis_5_2",
    steps: [
      { textKey: "practice.justification.tab", focus: [testId("assign-tab-batch")], keys: ["tab_batch"], until: "act" },
      // 첫 보기(Same · Similar)는 "batch" 장면이 했다 - 둘째 보기로 간다
      { textKey: "practice.justification.view", focus: [testId("assign-batch-mode-justification")], keys: [], until: "act" },
      // 글은 하나뿐이다(backend tests/test_practice_recording.py가 본다)
      { textKey: "practice.justification.pick", focus: [testId("assign-batch-just-edit-0")], show: [testId("assign-batch-just-n-0")], keys: [], until: "act" },
      // 새 글은 사람이 친다 - 녹화의 이 쓰기는 to를 비우지만 않으면 받는다(recording.writes[].free)
      {
        textKey: "practice.justification.edit",
        focus: [testId("assign-batch-just-input"), testId("assign-batch-just-confirm")],
        show: [testId("assign-batch-just-plan")],
        keys: [],
        until: "write",
      },
      { textKey: "practice.justification.done", focus: [], show: [testId("assign-batch-just-item-0")], keys: [], until: "next" },
    ],
  },
  {
    id: "added",
    titleKey: "practice.added.title",
    start: 22,
    end: 23,
    cursor: "asis_5_2",
    steps: [
      { textKey: "practice.added.filter", focus: [TOBE_FILTER], show: [testId("assign-tobe")], keys: [], until: "act" },
      { textKey: "practice.added.tab", focus: [testId("assign-tab-new")], keys: ["tab_new"], until: "act" },
      { textKey: "practice.added.pick", focus: [`[data-testid="assign-new-item-{wi_2_4}"]`], keys: [], until: "act" },
      { textKey: "practice.added.send", focus: [testId("assign-new-put")], show: [`[data-testid="assign-new-item-{wi_2_4}"]`], keys: ["assign"], until: "write" },
      // 끄고 끝낸다 - 켠 거름은 화면 안의 상태다("filter"와 같다)
      { textKey: "practice.added.filterOff", focus: [TOBE_FILTER], keys: [], until: "act" },
    ],
  },
  {
    id: "ask",
    titleKey: "practice.ask.title",
    start: 23,
    end: 23,
    cursor: "asis_5_6",
    steps: [
      { textKey: "practice.ask.asis", focus: [para("asis_5_6")], keys: [], until: "act" },
      { textKey: "practice.ask.menu", focus: [testId("assign-para-{asis_5_6}-menu")], show: [para("asis_5_6")], keys: [], until: "act" },
      { textKey: "practice.ask.open", focus: [testId("assign-menu-paragraph-{asis_5_6}-ask")], keys: [], until: "act" },
      // 보기만이 아니다 - 창 안은 연습이 막지 않아 질문 제안을 누르거나 직접 물을 수 있다. 떠날 때 창을 닫는다
      { textKey: "practice.ask.look", focus: [], show: [testId("manual-chat")], keys: [], until: "next", closesManualChat: true },
    ],
  },
  {
    id: "result",
    titleKey: "practice.result.title",
    start: 23,
    end: 25,
    cursor: "asis_5_3",
    isFresh: true,
    steps: [
      { textKey: "practice.result.open", focus: [], show: [para("asis_5_3")], keys: ["sheet_result"], until: "act" },
      // Space를 누르고 있다 떼면 시트가 닫힌다 - 시트를 할 자리로 두어 닫히면 여는 스텝으로 돌아간다
      { textKey: "practice.result.row", focus: [testId("assign-sheet")], show: [SHEET_ROW], keys: ["sheet_result"], until: "next" },
      { textKey: "practice.result.cell", focus: [`${SHEET_ROW} [data-testid$="-edit-7"]`], show: [SHEET_CELL], keys: [], until: "act" },
      // 글은 사람이 친다. 빈 채로 Enter나 Tab을 누르면 다른 칸이 열리니 이 칸만 밝힌다(닫히면 여는 스텝으로) - 녹화의 이 쓰기는 text를 비우지만 않으면 받는다(recording.writes[].free)
      { textKey: "practice.result.write", focus: [`${SHEET_CELL} [data-testid="sheet-cell-input"]`, `${SHEET_CELL} [data-testid="sheet-cell-next"]`], show: [`${SHEET_CELL} [data-testid="sheet-cell-editor"]`], keys: [], until: "write" },
      { textKey: "practice.result.step", focus: [testId("assign-sheet-result-step-head")], keys: [], until: "act" },
      { textKey: "practice.result.stepPick", focus: [testId("step-window-rule-number")], keys: [], until: "write" },
      { textKey: "practice.result.look", focus: [testId("assign-sheet-result-look")], show: [SHEET_ROW, testId("assign-sheet-result-look-window")], keys: [], until: "next" },
    ],
  },
];

/** 선택자의 {이름}을 녹화의 id로 - 모르는 이름이면 던진다(장면과 녹화가 어긋났다) */
export function fillTargets(selector: string, targets: Readonly<Record<string, number>>): string {
  return selector.replace(/\{(\w+)\}/g, (_, name: string) => {
    const id = targets[name];
    if (id === undefined) throw new Error(`practice: no recorded target "${name}" (backend/scripts/dump_practice.py)`);
    return String(id);
  });
}
