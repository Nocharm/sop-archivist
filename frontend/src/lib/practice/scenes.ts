// 연습의 장면 열일곱 - 장면마다 시작 · 끝 상태(녹화의 쓰기 차례, recording.json)와 스텝: 밝힐 자리 · 들을 글쇠 · 안내 글 · 넘어가는 때.
// 문단은 id가 아니라 녹화의 이름({asis_5_1} 등, recording.targets)으로 가리킨다 - 한 장면만 다시 녹화해도 나머지는 그대로다.
// 표 · 그림 처리가 바뀌면 "table" · "figure" 장면과 scripts/dump_practice.py의 _record_table · _record_figure, practice.table.* · figure.* 문구만 고친다(설계 2026-12-11 P-table).
// 문단 손질("cut" · "merged")은 줄 · 문단 끝의 ⋯ 메뉴로 한다 - 나머지 경우의 표는 설명서 {#misread}에 있고 "merged"의 끝 스텝이 그리로 잇는다.
// "hidden"은 미리 숨긴 As-is 2(번호가 1에서 3으로 건너뛴다)를 숨은 줄 보기로 찾아 보이게 하고 보낸다 - 숨은 문단을 빠진 문단으로 알지 않게(사용자 요청 2026-12-14).
// 숨은 줄 보기는 화면 안의 상태(저장하지 않음)라 끝에서 다시 눌러 끄고, 건너뛰면 화면을 다시 붙여 풀린다("filter"와 같다).
// "pair"는 As-is 둘 · To-be 셋을 Shift · Ctrl로 더 골라(isAddPick) 짝 보내기 창을 열고, 창 안에서 바꾸기 · 위 행에 얹기를 한 뒤 보낸다 - 창이 떠 있는 동안
// 연습은 누르기 · 글쇠를 막지 않으니(창의 것) 창 안의 일은 쓰기를 기다리는 스텝 하나다.
// 쓰기가 없는 장면("tour" · "filter" · "result")은 start와 end가 같다. "filter"가 켠 상태 필터는 화면 안의 상태라, 끝 스텝이 다시 눌러 끄고 건너뛰면 화면을 다시 붙여 풀린다.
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
    id: "line",
    titleKey: "practice.line.title",
    start: 4,
    end: 5,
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
    id: "table",
    titleKey: "practice.table.title",
    start: 5,
    end: 6,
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
    start: 6,
    end: 7,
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
    start: 7,
    end: 10,
    cursor: "asis_5_5",
    steps: [
      { textKey: "practice.deleted.asis", focus: [para("asis_5_5")], keys: [], until: "act" },
      { textKey: "practice.deleted.send", focus: [testId("assign-do-deleted")], show: [para("asis_5_5")], keys: ["deleted"], until: "write" },
      { textKey: "practice.deleted.undo", focus: [testId("assign-undo")], keys: ["undo"], until: "write" },
      { textKey: "practice.deleted.again", focus: [testId("assign-do-deleted")], show: [para("asis_5_5")], keys: ["deleted"], until: "write" },
    ],
  },
  {
    id: "cut",
    titleKey: "practice.cut.title",
    start: 10,
    end: 11,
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
    start: 11,
    end: 13,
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
    id: "hidden",
    titleKey: "practice.hidden.title",
    start: 13,
    end: 15,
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
    start: 15,
    end: 17,
    cursor: "asis_5_1",
    steps: [
      { textKey: "practice.texts.asis", focus: [para("asis_5_2")], keys: [], until: "act" },
      { textKey: "practice.texts.summary", focus: [`[data-fly="{card_5_2}:change_summary"]`], keys: ["pick_summary"], until: "act" },
      { textKey: "practice.texts.summaryPick", focus: [testId("assign-fly-item-1")], keys: ["pick_1"], until: "write" },
      { textKey: "practice.texts.reason", focus: [`[data-fly="{card_5_2}:justification"]`], keys: ["pick_justification"], until: "act" },
      { textKey: "practice.texts.reasonPick", focus: [testId("assign-fly-item-1")], keys: ["pick_1"], until: "write" },
    ],
  },
  {
    id: "justification",
    titleKey: "practice.justification.title",
    start: 17,
    end: 18,
    cursor: "asis_5_2",
    steps: [
      { textKey: "practice.justification.tab", focus: [testId("assign-tab-batch")], keys: ["tab_batch"], until: "act" },
      // Batch의 다른 보기(Same text)는 가르치지 않는다 - 지나서 Justification으로 간다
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
    start: 18,
    end: 19,
    cursor: "asis_5_2",
    steps: [
      { textKey: "practice.added.tab", focus: [testId("assign-tab-new")], keys: ["tab_new"], until: "act" },
      { textKey: "practice.added.pick", focus: [`[data-testid="assign-new-item-{wi_2_4}"]`], keys: [], until: "act" },
      { textKey: "practice.added.send", focus: [testId("assign-new-put")], show: [`[data-testid="assign-new-item-{wi_2_4}"]`], keys: ["assign"], until: "write" },
    ],
  },
  {
    id: "result",
    titleKey: "practice.result.title",
    start: 19,
    end: 19,
    cursor: "asis_5_2",
    isFresh: true,
    steps: [
      { textKey: "practice.result.open", focus: [], show: [para("asis_5_2")], keys: ["sheet_result"], until: "act" },
      { textKey: "practice.result.read", focus: [testId("assign-sheet")], keys: ["sheet_result"], until: "next" },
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
